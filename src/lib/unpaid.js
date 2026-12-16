import { cycleDue, cyclePaid } from "./rent.js"; // 확장자 명시 — 검증 스크립트가 node 로 직접 불러온다

// 이번 달 미납 판정 — 대시보드 KPI·알림·네비 배지·세입자 필터가 공통으로 사용
//
// 배경: tenants.status 에 "미납" 을 쓰는 코드는 샘플 데이터뿐이라, 실제 임대인은 대시보드에서
// 미납이 절대 표시되지 않았다(수금 페이지만 payments 기준으로 정확). 여기서 payments 기준으로 통일한다.
// 규칙(서버 크론 /api/notify 의 computeUnpaid 와 동일): 공실·퇴거 제외, 청구액(월세, 관리비만 받는 상가는 관리비) > 0, 판정 회차(dueCycle — 보통 이번 달,
// 납부일이 월말이면 지난달)의 납부일이 지났고 그 회차 paid 기록이 없음. 부분납부(status "partial")는 잔액이 남았으므로 완납이 아니라 미납으로 잡는다.
// 납부일(1~31, 99=말일)을 해당 월의 실제 날짜로 — 짧은 달에서는 그달 마지막 날
export function effectivePayDay(payDay, year, month1) {
  const last = new Date(year, month1, 0).getDate();
  const d = Number(payDay) || 5;
  return Math.min(d >= 99 ? last : d, last);
}

// 수금 추적 시작 시각(ms) — 물건 등록 시각과 월세 입력 시각 중 늦은 쪽. 없으면 null.
// rent_set_at 은 월세가 0 → 양수로 바뀔 때 DB 트리거가 기록한다(supabase/migrations/20261201_tenant_rent_set_at.sql).
// 주소만 저장해 둔 물건에 납부일이 지난 뒤 월세를 넣어도 그 회차가 곧바로 "미납"이 되지 않게 하는 기준 (2026-12-01)
export function trackedSince(t) {
  const a = Date.parse(t.created_at), b = Date.parse(t.rent_set_at);
  return Math.max(Number.isNaN(a) ? 0 : a, Number.isNaN(b) ? 0 : b) || null;
}

// 그 회차의 월세 납부 여부를 온리가 알 수 있는지 — 납부일이 지난 뒤에 등록(월세 입력)했거나 계약 시작 전인 회차는 알 수 없다
export function cycleTracked(t, year, month) {
  const dueEnd = new Date(year, month - 1, effectivePayDay(t.pay_day ?? t.payment_day ?? 5, year, month), 23, 59, 59).getTime();
  const since = trackedSince(t), start = Date.parse(t.start_date || t.start || "");
  return !(since && since > dueEnd) && !(start > dueEnd);
}

/**
 * 판정 대상 회차(연·월).
 *  - 이번 달 납부일이 지났으면 이번 달 몫.
 *  - 아직 안 지났으면 보통은 null(판정할 회차 없음). 다만 지난달 몫을 지난달 안에 판정할 날이 없었던 경우에는 지난달 몫을 본다:
 *    ① 이번 달 납부일이 그달 마지막 날(말일·31일 등) — 이번 달 몫은 월말이 지나야 연체이므로 한 달 내내 지난달 몫
 *    ② 지난달 납부일이 그달 마지막 날이었던 경우(납부일 29·30일 + 2월·30일까지인 달) — 예전엔 이 회차가 한 번도 미납으로 잡히지 않았다 (2026-12-01)
 */
export function dueCycle(t, now = new Date()) {
  const year = now.getFullYear(), month = now.getMonth() + 1, today = now.getDate();
  const raw = t.pay_day ?? t.payment_day ?? 5;
  const lastDay = new Date(year, month, 0).getDate();
  const eff = effectivePayDay(raw, year, month);
  const since = trackedSince(t);
  if (today > eff) {
    // 납부일이 지난 뒤에 등록했거나 월세를 넣은 물건은 그 회차를 미납으로 보지 않는다 — 그 전 납부는 온리가 알 수 없는데,
    // 예전엔 첫 물건을 등록하자마자 대시보드·배지·메일이 "미납"으로 떠서 첫 화면이 거짓 경고였다 (2026-11-13). 샘플은 미납 예시를 보여줘야 하므로 예외.
    const start = Date.parse(t.start_date || t.start || ""); // 계약 시작 전 납부일은 청구 대상이 아니다 (2026-12-16)
    if (start > new Date(year, month - 1, eff, 23, 59, 59).getTime()) return null;
    const isSample = String(t.addr || t.address || "").includes("[샘플]");
    if (!isSample && since && since > new Date(year, month - 1, eff, 23, 59, 59).getTime()) return null;
    return { year, month };
  }
  const py = month === 1 ? year - 1 : year, pm = month === 1 ? 12 : month - 1;
  if (eff < lastDay && effectivePayDay(raw, py, pm) < new Date(py, pm, 0).getDate()) return null;
  // 지난달 말 이후에 등록했거나 월세를 넣은 물건은 지난달 몫을 미납으로 보지 않는다
  if (since && since > new Date(year, month - 1, 1).getTime()) return null;
  if (Date.parse(t.start_date || t.start || "") >= new Date(year, month - 1, 1).getTime()) return null; // 계약이 이번 달에 시작
  return { year: py, month: pm };
}

export function getUnpaidTenantIds(tenants = [], payments = [], now = new Date()) {
  const ids = new Set();
  for (const t of tenants) {
    if (t.status === "공실" || t.status === "퇴거") continue;
    if (!(cycleDue(t) > 0)) continue;
    const c = dueCycle(t, now);
    if (!c) continue;
    const paid = payments.some((p) => (p.tid ?? p.tenant_id) === t.id && cyclePaid(t, p) && (p.month || 0) === c.month && (p.year || c.year) === c.year);
    if (!paid) ids.add(t.id);
  }
  return ids;
}

// 해당 연·월 납부일로부터 지난 일수 (연체 표시용, 저장하지 않음). 납부일 전이면 0
export function overdueDays(t, year, month, now = new Date()) {
  const due = new Date(year, month - 1, effectivePayDay(t.pay_day ?? t.payment_day ?? 5, year, month)); // 말일(99)·31일도 그달 실제 날짜로
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - due) / 86400000);
  return days > 0 ? days : 0;
}

// 최근 N개월 중 월세 납부를 따질 수 있는 회차 — 입금 기록이 있거나, 온리가 추적하는 동안 납부일이 지난 회차 (수납률·미수금 집계용)
export function rentCycles(t, payments, months = 12, now = new Date()) {
  if (!(Number(t.rent) > 0)) return [];
  const out = [];
  for (let i = 0; i < months; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1), year = d.getFullYear(), month = d.getMonth() + 1;
    const p = (payments || []).find((x) => (x.tid ?? x.tenant_id) === t.id && x.month === month && (x.year || year) === year && (x.status === "paid" || x.status === "partial"));
    if (p || (t.status !== "공실" && t.status !== "퇴거" && cycleTracked(t, year, month) && overdueDays(t, year, month, now) > 0)) out.push({ year, month, got: Number(p?.amt ?? p?.amount) || 0, paid: p?.status === "paid" });
  }
  return out;
}

// 월세 미입력 물건 — 첫 화면에서 주소만 저장한 경우(rent 0·dep 0). 전세는 dep > 0 이라 해당하지 않는다.
// 미납 판정·수금 대상이 아니며(rent > 0 조건), 대시보드가 "월세 입력하기" 안내(RentPrompt)를 띄우는 기준
export function rentMissing(t) {
  return t.status !== "공실" && t.status !== "퇴거" && !(Number(t.rent) > 0) && !(Number(t.dep) > 0);
}

// 화면 표시용 상태: 실제 미납이면 "미납", 아니면 저장된 상태
export function displayStatus(t, unpaidIds) {
  if (unpaidIds && unpaidIds.has(t.id) && t.status !== "공실" && t.status !== "퇴거") return "미납";
  return t.status;
}
