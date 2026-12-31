// 카카오페이 정기결제 — 결제 승인 (2단계)
// success 페이지에서 pg_token 받아 호출 → sid(빌링키) 발급 → 구독 활성화

export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { KAKAOPAY_BASE, KAKAOPAY_CID, KAKAOPAY_SECRET, authHeaders, adminClient, userClientFrom, PLAN_PRICE_KRW, fmtKakaoError, cycleAmount, nextPeriodDate } from "../_helpers";
import { firstPeriodBase } from "../../../../../lib/plan";

export async function POST(req) {
  if (!KAKAOPAY_SECRET) {
    return NextResponse.json({ error: "KAKAOPAY_SECRET_KEY 환경변수가 설정되지 않았습니다" }, { status: 500 });
  }

  const userClient = userClientFrom(req);
  if (!userClient) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return NextResponse.json({ error: "인증 실패" }, { status: 401 });
  const user = userData.user;

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "잘못된 요청" }, { status: 400 }); }
  const { pg_token, orderId } = body;
  if (!pg_token || !orderId) {
    return NextResponse.json({ error: "pg_token / orderId 가 필요합니다" }, { status: 400 });
  }

  const admin = adminClient();

  // 1) pending 구독에서 tid 조회
  const { data: pending } = await admin
    .from("subscriptions")
    .select("*")
    .eq("user_id", user.id)
    .eq("toss_order_id", orderId)
    .single();
  if (!pending?.kakao_tid) {
    return NextResponse.json({ error: "결제 준비 정보를 찾을 수 없습니다. 처음부터 다시 시도해주세요." }, { status: 400 });
  }
  // 플랜·주기는 URL/본문이 아니라 ready 가 저장한 값만 신뢰 (URL 을 고쳐 월간 결제로 연간 기간을 얻는 우회 차단)
  const planId = pending.plan;
  const cycle = pending.billing_cycle === "annual" ? "annual" : "monthly";

  // 멱등: success 페이지 새로고침 등으로 같은 주문을 다시 승인하려는 경우 — 이미 활성화됐으면 그대로 성공 응답
  if (pending.status === "active" && pending.kakao_sid) {
    return NextResponse.json({
      ok: true, alreadyApproved: true, sid: pending.kakao_sid, plan: planId, cycle,
      amount: cycleAmount(pending.monthly_amount || PLAN_PRICE_KRW[planId], cycle),
      next_payment_at: pending.next_payment_at,
    });
  }

  // 2) 카카오페이 승인 호출
  let resp, kbody;
  try {
    resp = await fetch(`${KAKAOPAY_BASE}/online/v1/payment/approve`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        cid: KAKAOPAY_CID,
        tid: pending.kakao_tid,
        partner_order_id: orderId,
        partner_user_id: user.id,
        pg_token,
      }),
    });
    kbody = await resp.json();
  } catch (e) {
    return NextResponse.json({ error: "카카오페이 승인 호출 실패: " + e.message }, { status: 502 });
  }

  if (!resp.ok) return NextResponse.json(fmtKakaoError(resp, kbody), { status: resp.status });

  // 카카오페이 응답 주요 필드
  // - aid: 결제 승인 ID (취소·환불 시 필요)
  // - sid: 정기결제 빌링키 (매월 자동 청구에 사용)
  // - payment_method_type: "MONEY" | "CARD"
  // - amount.total, approved_at
  // - card_info: { issuer_corp, kakaopay_purchase_corp, ... }
  const sid = kbody.sid;
  const aid = kbody.aid;
  const monthly = pending.monthly_amount || PLAN_PRICE_KRW[planId];
  const approvedAmount = kbody?.amount?.total ?? cycleAmount(monthly, cycle);
  const methodLabel = kbody?.card_info?.kakaopay_purchase_corp
    ? `카드 (${kbody.card_info.kakaopay_purchase_corp})`
    : kbody?.payment_method_type === "MONEY" ? "카카오페이 머니" : "카카오페이";

  // 3) 구독 활성화
  // 체험·해지 예약의 남은 기간은 유지 — 그 종료일부터 한 주기 (ready 가 이 경우 status 를 그대로 두므로 pending 에 남아 있다)
  const periodEnd = nextPeriodDate(cycle, firstPeriodBase(pending));
  {
    const { error: actErr } = await admin.from("subscriptions").upsert({
      user_id: user.id,
      plan: planId,
      pg: "kakao",
      status: "active",
      billing_cycle: cycle,
      monthly_amount: monthly,
      price_locked_until: null,
      kakao_cid: KAKAOPAY_CID,
      kakao_tid: pending.kakao_tid,
      kakao_sid: sid,
      payment_method_label: methodLabel,
      current_period_end: periodEnd.toISOString(),
      next_payment_at: periodEnd.toISOString(),
      last_payment_at: new Date().toISOString(),
      toss_order_id: orderId,
      cancelled_at: null,
      cancel_reason: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    // supabase-js 는 throw 하지 않고 error 를 반환 — 결제는 됐는데 저장이 실패한 경우를 성공으로 응답하지 않는다
    if (actErr) {
      console.error("subscription activate failed:", actErr.message, "| order", orderId, "| tid", pending.kakao_tid);
      return NextResponse.json({ error: "결제는 승인됐지만 구독 활성화 저장에 실패했습니다. inquiry@mclean21.com 으로 문의해 주세요 (주문번호 " + orderId + ")." }, { status: 500 });
    }
  }

  // 4) 결제 이력 기록
  try {
    await admin.from("billing_history").insert({
      user_id: user.id,
      plan: planId,
      amount: approvedAmount,
      status: "paid",
      method: kbody?.payment_method_type === "MONEY" ? "money" : "card",
      pg: "kakao",
      kakao_tid: pending.kakao_tid,
      kakao_aid: aid,
      receipt_url: null,
      paid_at: kbody?.approved_at || new Date().toISOString(),
    });
  } catch (e) {
    console.warn("billing_history insert failed:", e?.message);
  }

  // 5) billing_waitlist 정리 (있으면 converted 로 변경)
  try {
    await admin.from("billing_waitlist").update({ status: "converted" }).eq("user_id", user.id);
  } catch {}

  return NextResponse.json({
    ok: true,
    sid,
    plan: planId,
    cycle,
    amount: approvedAmount,
    next_payment_at: periodEnd.toISOString(),
  });
}
