// src/app/api/pay-check/route.js
// 수금 확인 메일의 "받았어요 / 아직이에요" 처리 — 로그인 없이 서명 토큰(src/lib/payCheck.js)만으로 동작한다.
//  GET  ?token=        : 확인 화면에 보여줄 내용만 돌려준다. 아무것도 기록하지 않는다 — 메일 보안 스캐너가 링크를 미리 열어도 수금이 잡히지 않게.
//  POST { token, action } : paid → 그 회차 완납 기록, unpaid → 기록 없이 다음 행동만 안내. 둘 다 events 에 pay_check_click(세입자·회차 포함)을 남긴다.
//                           unpaid 응답은 크론(/api/notify)이 읽어, 자동 미납 알림톡을 켠 임대인이면 다음 날 아침 세입자에게 독촉을 보낸다.
// 토큰에 세입자·회차가 서명돼 있으므로 요청 본문의 다른 값은 믿지 않는다. 이미 완납·부분납부가 기록된 회차는 덮어쓰지 않는다.
import { createClient } from "@supabase/supabase-js";
import { verifyPayToken } from "../../../lib/payCheck";
import { feeOnly, cycleDue, cyclePaid } from "../../../lib/rent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

// 토큰 → 세입자·회차·기존 납부 기록. 실패하면 { error, status }
async function load(db, token) {
  const v = verifyPayToken(token);
  if (!v.ok) return { error: v.reason, status: v.reason === "expired" ? 410 : 400 };
  const { data: tenant } = await db.from("tenants").select("id, user_id, name, address, rent, maintenance, deposit, p_type, business_name").eq("id", v.tenantId).maybeSingle();
  if (!tenant) return { error: "not_found", status: 404 }; // 메일을 받은 뒤 물건을 지운 경우
  const { data: rows } = await db.from("payments").select("status, amount, paid_date, maintenance_paid").eq("tenant_id", tenant.id).eq("year", v.year).eq("month", v.month);
  const fee = feeOnly(tenant); // 관리비만 받는 상가 — 월세 대신 관리비 납부를 묻고 기록한다
  const recorded = (rows || []).some((p) => cyclePaid(tenant, p)) ? "paid" : !fee && (rows || []).some((p) => p.status === "partial") ? "partial" : null;
  return {
    tenant, year: v.year, month: v.month, recorded,
    view: { name: tenant.name || "세입자", address: tenant.address || "", what: fee ? "관리비" : "월세", rent: cycleDue(tenant), year: v.year, month: v.month, recorded },
  };
}

export async function GET(req) {
  const r = await load(admin(), new URL(req.url).searchParams.get("token"));
  if (r.error) return json({ error: r.error }, r.status);
  return json(r.view);
}

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== "paid" && action !== "unpaid") return json({ error: "invalid" }, 400);
  const db = admin();
  const r = await load(db, body?.token);
  if (r.error) return json({ error: r.error }, r.status);

  let result = action; // "paid" | "unpaid" | "already"
  let paidDate = null;
  if (r.recorded) result = "already";
  else if (action === "paid") {
    if (!(r.view.rent > 0)) return json({ error: "not_found" }, 404); // 월세가 0 으로 바뀐 계약 — 기록할 금액이 없다
    paidDate = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); // 오늘 (KST)
    // 관리비만 받은 행(status "unpaid")이 이미 있을 수 있어 upsert — 보낸 컬럼만 바뀌고 관리비 기록은 그대로 남는다
    const record = feeOnly(r.tenant) ? { maintenance_paid: true, maintenance_paid_date: paidDate } : { status: "paid", amount: r.view.rent, paid_date: paidDate };
    const { error } = await db.from("payments").upsert([{ tenant_id: r.tenant.id, year: r.year, month: r.month, ...record }], { onConflict: "tenant_id,month,year" });
    if (error) { console.error("[pay-check] upsert failed:", error.message); return json({ error: "save_failed" }, 500); }
  }

  // 퍼널 계측 — 클라이언트용 track() 은 로그인 세션이 필요해 여기서 service role 로 직접 남긴다 (실패해도 응답에는 영향 없음)
  const { error: evErr } = await db.from("events").insert({ user_id: r.tenant.user_id, event: "pay_check_click", props: { action, tenant_id: r.tenant.id, year: r.year, month: r.month }, path: "/pay-check" });
  if (evErr) console.error("[pay-check] event insert failed:", evErr.message);

  return json({ ...r.view, result, paidDate });
}
