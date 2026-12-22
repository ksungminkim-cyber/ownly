// 결제 후 돌아갈 곳 — 미납 알림톡처럼 "하려던 일" 도중에 결제한 유저를 결제 완료 화면에서 그 일로 바로 돌려보낸다.
// 결제 화면 주소의 ?next=/dashboard/... 를 결제 버튼을 누를 때 저장하고, 결제 완료 화면이 꺼내 쓴다.
// 카카오페이가 모바일에서 새 탭으로 돌아오는 경우가 있어 sessionStorage 대신 localStorage (1시간 유효).
const KEY = "ownly_after_checkout";
const TTL_MS = 60 * 60 * 1000;

const isSafePath = (p) => typeof p === "string" && p.startsWith("/dashboard/") && !p.startsWith("//");

/** 결제 화면 주소의 next·label 을 저장 (결제 버튼 클릭 시) */
export function rememberAfterCheckout(search) {
  try {
    const q = new URLSearchParams(search || "");
    const next = q.get("next");
    if (!isSafePath(next)) { localStorage.removeItem(KEY); return; }
    // 문구는 주소에 넣지 않는다 (세입자 이름 같은 개인정보가 URL·로그에 남지 않게) — 행선지로 정한다
    const label = next.startsWith("/dashboard/premium/kakao-alert") ? "미납 알림톡 보내러 가기" : "하던 일 이어서 하기";
    localStorage.setItem(KEY, JSON.stringify({ next, label, at: Date.now() }));
  } catch {}
}

/** 저장된 다음 행선지 (없거나 만료면 null) */
export function readAfterCheckout() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!v || !isSafePath(v.next) || Date.now() - v.at > TTL_MS) return null;
    return v;
  } catch { return null; }
}

export function clearAfterCheckout() {
  try { localStorage.removeItem(KEY); } catch {}
}

/** 결제 화면 주소 — next 로 결제 후 돌아올 곳, from 으로 유입 지점(pay_click 이벤트)을 넘긴다 */
export function checkoutHref(planId, { next, from } = {}) {
  const q = new URLSearchParams();
  if (next) q.set("next", next);
  if (from) q.set("from", from);
  const s = q.toString();
  return `/dashboard/checkout/${planId}${s ? `?${s}` : ""}`;
}
