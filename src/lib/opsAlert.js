// 운영자 알림 메일 — 헬스체크·정기결제 크론이 함께 쓴다. 고객에게 보내는 메일이 아니다.
const ALERT_TO = process.env.HEALTH_ALERT_EMAIL || "k.sungminkim@gmail.com";

/** @param {string} subject @param {string[]} lines @param {{ok?: boolean}} [o] ok=true 면 제목을 초록으로 */
export async function sendOpsAlert(subject, lines, { ok = false } = {}) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { skipped: true };
  const html = `<div style="font-family:sans-serif;max-width:560px"><h2 style="color:${ok ? "#0fa573" : "#e8445a"}">${subject}</h2><pre style="background:#f5f4f0;padding:14px;border-radius:8px;white-space:pre-wrap">${lines.join("\n")}</pre><p style="font-size:12px;color:#888">ownly 운영 알림 · ${new Date().toISOString()}</p></div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ from: "온리 <noreply@ownly.kr>", to: [ALERT_TO], subject, html }),
  });
  return res.json().catch(() => ({}));
}
