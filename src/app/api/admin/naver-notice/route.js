// 네이버 로그인 오류 수정 안내 메일 — 1회용 (2026-12-30)
// 대상: 네이버로 가입했지만 로그인이 끝난 적 없는 계정(닉네임 없음 = /auth/callback 을 통과한 적 없음). 실제 메일 주소가 있는 계정만.
// 기본은 미리보기(대상 수만 반환). 실제 발송은 ?send=1 — 한 번 보낸 계정은 notification_logs(type=naver_login_fixed)로 걸러 다시 보내지 않는다.
// 인증: CRON_SECRET (Bearer 또는 ?token=)
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE = "naver_login_fixed";
const SUBJECT = "[온리] 네이버 로그인 오류를 고쳤습니다";
const HTML = `
<div style="font-family:'Apple SD Gothic Neo',sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e8e6e0;border-radius:12px;">
  <p style="margin:0 0 18px;font-size:14px;font-weight:800;color:#1a2744;">온리</p>
  <h1 style="margin:0 0 16px;font-size:19px;font-weight:800;color:#1a2744;line-height:1.45;">네이버 로그인이 되지 않았던 문제를 고쳤습니다</h1>
  <p style="font-size:14px;color:#3a3a4a;line-height:1.75;margin:0 0 14px;">온리에 네이버로 가입해 주셨는데, 저희 쪽 오류로 가입 직후 로그인이 완료되지 않고 첫 화면으로 돌아가는 문제가 있었습니다. 불편을 드려 죄송합니다.</p>
  <p style="font-size:14px;color:#3a3a4a;line-height:1.75;margin:0 0 14px;">지금은 고쳐져서, 아래 버튼에서 <b style="color:#1a2744;">네이버로 로그인</b>을 누르시면 바로 이용하실 수 있습니다. 가입은 이미 되어 있어 다시 가입하실 필요는 없습니다.</p>
  <a href="https://www.ownly.kr/login" style="display:inline-block;margin-top:6px;padding:12px 22px;background:#1a2744;color:#ffffff;text-decoration:none;border-radius:9px;font-size:13px;font-weight:700;">온리 로그인하기</a>
  <p style="margin:20px 0 0;padding-top:14px;border-top:1px solid #f0efe9;font-size:12px;color:#8a8a9a;line-height:1.7;">물건 3개까지는 무료로 쓰실 수 있습니다. 그래도 로그인이 안 되면 inquiry@mclean21.com 으로 알려 주세요.<br/>이 메일은 로그인 오류 안내를 위해 한 번만 보내드립니다.</p>
</div>`;

function authorized(req) {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return false;
  const auth = req.headers.get("authorization") || "";
  const token = (auth.startsWith("Bearer ") ? auth.slice(7) : null) || new URL(req.url).searchParams.get("token");
  return token === secret;
}

export async function GET(req) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const send = new URL(req.url).searchParams.get("send") === "1";
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const { data: logs } = await sb.from("notification_logs").select("user_id").eq("type", TYPE);
  const done = new Set((logs || []).map((l) => l.user_id));

  const naver = (data?.users || []).filter((u) => u.user_metadata?.provider === "naver");
  const stuck = naver.filter((u) => !u.user_metadata?.nickname);
  const targets = stuck.filter((u) => u.email && !u.email.endsWith("@ownly.naver") && !done.has(u.id));
  const summary = { naverUsers: naver.length, neverLoggedIn: stuck.length, alreadySent: stuck.filter((u) => done.has(u.id)).length, targets: targets.length };
  if (!send) return Response.json({ dryRun: true, ...summary });
  if (!process.env.RESEND_API_KEY) return Response.json({ error: "RESEND_API_KEY 미설정", ...summary }, { status: 500 });

  let sent = 0;
  const failed = [];
  for (const u of targets) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: JSON.stringify({ from: "온리 <noreply@ownly.kr>", to: [u.email], subject: SUBJECT, html: HTML }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.id) {
      sent++;
      await sb.from("notification_logs").insert({ user_id: u.id, type: TYPE, channel: "email", status: "sent", message: "네이버 로그인 오류 수정 안내" });
    } else {
      failed.push({ user: u.id.slice(0, 6), status: res.status, message: String(json?.message || "").slice(0, 120) });
    }
    await new Promise((r) => setTimeout(r, 600)); // Resend 초당 요청 제한
  }
  return Response.json({ dryRun: false, ...summary, sent, failed });
}
