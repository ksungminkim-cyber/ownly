// 정기결제 실패·해지 안내 메일 (고객에게) — 갱신 크론(/api/billing/kakao/subscription)이 보낸다.
//  - renewalFailedEmail    : 처음 실패한 날 1회. 이후 매일 재시도가 실패해도 다시 보내지 않는다
//  - renewalCancelledEmail : 재시도 기간이 지나 해지된 날 1회
// 결제에 관한 안내라 이메일 알림 수신 설정과 관계없이 보낸다.
const CHECKOUT = "https://www.ownly.kr/dashboard/checkout/plus";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const kstDate = (ms) => { const d = new Date(ms + 9 * 3600000); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };
const p = (html) => `<p style="font-size:14px;color:#3a3a4a;line-height:1.75;margin:0 0 14px;">${html}</p>`;

const layout = (title, body, label) => `
<div style="font-family:'Apple SD Gothic Neo',sans-serif;max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e8e6e0;border-radius:12px;">
  <p style="margin:0 0 18px;font-size:14px;font-weight:800;color:#1a2744;">온리</p>
  <h1 style="margin:0 0 16px;font-size:19px;font-weight:800;color:#1a2744;line-height:1.45;">${title}</h1>
  ${body}
  <a href="${CHECKOUT}" style="display:inline-block;margin-top:6px;padding:12px 22px;background:#1a2744;color:#ffffff;text-decoration:none;border-radius:9px;font-size:13px;font-weight:700;">${label}</a>
  <p style="margin:20px 0 0;padding-top:14px;border-top:1px solid #f0efe9;font-size:12px;color:#8a8a9a;line-height:1.7;">구독 해지와 결제 내역은 온리 설정의 결제 관리에서 확인하실 수 있습니다.<br/>문의: inquiry@mclean21.com</p>
</div>`;

/** @param {{ amount: number, periodEnd?: string, graceDays: number, retryDays: number, reason?: string }} o graceDays: 기간 종료 후 플러스를 유지하는 날수(plan.js), reason: 카카오페이가 알려준 거절 사유 */
export function renewalFailedEmail({ amount, periodEnd, graceDays, retryDays, reason }) {
  const until = Date.parse(periodEnd) + graceDays * 86400000;
  return {
    subject: "[온리] 플러스 구독료가 결제되지 않았습니다",
    html: layout("플러스 구독료가 결제되지 않았습니다", [
      p(`이번 달 구독료 <b style="color:#1a2744;">${amount.toLocaleString("ko-KR")}원</b>이 카카오페이에서 결제되지 않았습니다.${reason ? `<br/>카카오페이가 알려준 사유: ${esc(reason)}` : ""}`),
      p(`카카오페이에 등록하신 카드의 유효기간과 한도, 또는 머니 잔액을 확인해 주세요. 문제가 해결되면 온리가 ${retryDays}일 동안 하루 한 번씩 자동으로 다시 결제하므로 따로 하실 일은 없습니다.`),
      p(`다른 결제 수단으로 바꾸시려면 아래 버튼에서 다시 결제해 주세요.`),
      p(`${Number.isNaN(until) ? "" : `플러스 기능은 ${kstDate(until)}까지 그대로 쓰실 수 있습니다. `}${retryDays}일 안에 결제되지 않으면 구독이 해지되고 무료 플랜으로 바뀝니다. 등록하신 물건과 수금 기록은 지워지지 않습니다.`),
    ].join(""), "결제 수단 바꿔서 결제하기"),
  };
}

export function renewalCancelledEmail({ retryDays }) {
  return {
    subject: "[온리] 플러스 구독이 해지되었습니다",
    html: layout("플러스 구독이 해지되었습니다", [
      p(`${retryDays}일 동안 다시 시도했지만 구독료가 결제되지 않아 플러스 구독을 해지하고 무료 플랜으로 바꾸었습니다. 앞으로 자동으로 결제되는 금액은 없습니다.`),
      p(`등록하신 물건과 수금 기록은 그대로 남아 있습니다. 다시 이용하시려면 아래에서 구독해 주세요.`),
    ].join(""), "플러스 다시 구독하기"),
  };
}

/** 고객 1명에게 발송. 성공하면 true — 실패해도 예외를 던지지 않는다(결제 처리에 영향을 주지 않게) */
export async function sendBillingEmail(admin, userId, { subject, html }) {
  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    const to = data?.user?.email;
    if (!to || !process.env.RESEND_API_KEY) return false;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: JSON.stringify({ from: "온리 <noreply@ownly.kr>", to: [to], subject, html }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.id) { console.error("[billing-email] failed:", res.status, json?.message || ""); return false; }
    return true;
  } catch (e) {
    console.error("[billing-email] failed:", e?.message);
    return false;
  }
}
