// 카카오페이 정기결제 — 결제 준비 (1단계)
// 사용자: 결제 버튼 클릭 → 이 API 호출 → 응답의 next_redirect_*_url 로 이동 → 카카오페이 화면에서 인증

export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { KAKAOPAY_BASE, KAKAOPAY_CID, KAKAOPAY_SECRET, authHeaders, adminClient, userClientFrom, PLAN_PRICE_KRW, fmtKakaoError, itemNameFor } from "../_helpers";

export async function POST(req) {
  if (!KAKAOPAY_SECRET) {
    return NextResponse.json({ error: "KAKAOPAY_SECRET_KEY 환경변수가 설정되지 않았습니다" }, { status: 500 });
  }

  // 1) 본인 인증
  const userClient = userClientFrom(req);
  if (!userClient) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return NextResponse.json({ error: "인증 실패" }, { status: 401 });
  const user = userData.user;

  // 2) 요청 파싱
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "잘못된 요청" }, { status: 400 }); }
  const planId = (body.planId || "").toString();
  const cycle = "monthly"; // 결제 주기는 월간 하나 (2026-09-10 단순화 — 연간 옵션 없음)
  if (!PLAN_PRICE_KRW[planId]) return NextResponse.json({ error: "유효하지 않은 플랜" }, { status: 400 });
  // 이미 결제 수단이 등록된 활성 구독이 있으면 덮어쓰지 않는다 (결제창 이탈만으로 기존 구독이 pending 으로 사라지는 사고 방지)
  let keepStatus = false;
  {
    const { data: existing } = await adminClient().from("subscriptions").select("status,kakao_sid,plan").eq("user_id", user.id).maybeSingle();
    if (existing && existing.kakao_sid && existing.status === "active") {
      return NextResponse.json({ error: "이미 구독 중입니다. 플랜 변경은 설정 → 결제 관리 또는 inquiry@mclean21.com 으로 문의해 주세요." }, { status: 409 });
    }
    // 갱신 결제에 실패한(past_due) 고객은 다른 결제 수단으로 다시 결제할 수 있어야 한다 — 예전엔 여기서 막혀 결제 관리의 "결제 재시도"가 동작하지 않았다 (2026-12-16)
    // 체험·해지 예약(잔여 기간)·결제 실패 중이면 결제창만 열고 닫아도 남은 기간이 사라지지 않게 status 는 그대로 둔다
    keepStatus = Boolean(existing && ["trial", "cancelled", "past_due"].includes(existing.status));
  }

  const monthly = PLAN_PRICE_KRW[planId];
  const amount = monthly;
  const itemName = itemNameFor(planId, cycle);
  const orderId = `ownly_${planId}_${cycle}_${user.id.slice(0,8)}_${Date.now()}`;

  // 3) 콜백 URL — 현재 호스트 기준
  const origin = (() => {
    const h = req.headers.get("host") || "ownly.kr";
    const proto = h.includes("localhost") ? "http" : "https";
    return `${proto}://${h}`;
  })();
  const successUrl = `${origin}/dashboard/checkout/success?plan=${encodeURIComponent(planId)}&cycle=${encodeURIComponent(cycle)}&order=${encodeURIComponent(orderId)}`;
  const failUrl    = `${origin}/dashboard/checkout/${encodeURIComponent(planId)}?failed=1`;
  const cancelUrl  = `${origin}/dashboard/checkout/${encodeURIComponent(planId)}?cancelled=1`;

  // 4) 카카오페이 결제 준비 호출
  let kakaoResp, kakaoBody;
  try {
    kakaoResp = await fetch(`${KAKAOPAY_BASE}/online/v1/payment/ready`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        cid: KAKAOPAY_CID,
        partner_order_id: orderId,
        partner_user_id: user.id,
        item_name: itemName,
        quantity: 1,
        total_amount: amount,
        tax_free_amount: 0,
        approval_url: successUrl,
        fail_url: failUrl,
        cancel_url: cancelUrl,
      }),
    });
    kakaoBody = await kakaoResp.json();
  } catch (e) {
    return NextResponse.json({ error: "카카오페이 호출 실패: " + e.message }, { status: 502 });
  }

  if (!kakaoResp.ok) return NextResponse.json(fmtKakaoError(kakaoResp, kakaoBody), { status: kakaoResp.status });

  // 5) tid + orderId 를 임시 저장 (approve 단계에서 검증)
  {
    const admin = adminClient();
    const { error: saveErr } = await admin.from("subscriptions").upsert({
      user_id: user.id,
      plan: planId,
      pg: "kakao",
      kakao_cid: KAKAOPAY_CID,
      kakao_tid: kakaoBody.tid,
      toss_order_id: orderId, // 컬럼명은 toss_order_id 지만 일반 partner_order_id 용으로 재사용
      ...(keepStatus ? {} : { status: "pending" }),
      billing_cycle: cycle,
      monthly_amount: monthly,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    // 저장에 실패하면 승인 단계가 주문을 찾지 못한다 → 결제창으로 보내기 전에 중단 (supabase-js 는 throw 하지 않고 error 를 반환)
    if (saveErr) {
      console.error("subscription pending upsert failed:", saveErr.message);
      return NextResponse.json({ error: "결제 준비 정보를 저장하지 못했습니다. 잠시 후 다시 시도해주세요." }, { status: 500 });
    }
  }

  // 6) 클라이언트가 카카오페이 결제창으로 이동할 URL 반환
  return NextResponse.json({
    tid: kakaoBody.tid,
    orderId,
    next_redirect_pc_url: kakaoBody.next_redirect_pc_url,
    next_redirect_mobile_url: kakaoBody.next_redirect_mobile_url,
    next_redirect_app_url: kakaoBody.next_redirect_app_url,
    android_app_scheme: kakaoBody.android_app_scheme,
    ios_app_scheme: kakaoBody.ios_app_scheme,
    created_at: kakaoBody.created_at,
  });
}
