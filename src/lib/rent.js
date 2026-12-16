// 월세 청구액·납부 회차 계산 — 화면(수금·대시보드·포털)과 서버(알림톡·수금 확인 메일·미납 알림)가 같은 값을 쓴다

// 상가 부가 정보. tenants.business_name(앱에서는 biz)에 JSON({"industry":…,"vatSeparate":…}) 또는 과거 평문 업종명으로 저장돼 있다
export function bizMeta(t) {
  const raw = t?.biz ?? t?.business_name;
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    if (o && typeof o === "object" && !Array.isArray(o)) return o;
  } catch { /* 평문 업종명 */ }
  return { industry: String(raw) };
}
export const bizLabel = (t) => bizMeta(t).industry || "";

// 매달 실제로 받을 월세(만원). "부가세 별도" 상가는 월세의 10%를 더한다 — payments.amount 가 정수(만원)라 반올림
export const isVatSeparate = (t) => (t?.pType ?? t?.p_type) === "상가" && !!bizMeta(t).vatSeparate;
export function rentDue(t) {
  const rent = Number(t?.rent) || 0;
  return isVatSeparate(t) ? Math.round(rent + rent / 10) : rent;
}

// 만원 단위 금액 표기: 3900 → "3,900만", 13500 → "1억 3,500만"
export function fmtManwon(v) {
  const n = Math.round(Number(v) || 0);
  const eok = Math.floor(n / 10000), man = n % 10000;
  if (!eok) return `${man.toLocaleString()}만`;
  return man ? `${eok}억 ${man.toLocaleString()}만` : `${eok}억`;
}

// 갱신 안내문에 넣을 인상 상한 근거. 환산보증금이 9억(서울 기준, 가장 높은 지역)을 넘는 상가와 토지는 5% 상한이 없어 빈 문자열
export function renewalCapText(t) {
  const type = t?.pType ?? t?.p_type;
  if (type === "토지") return "";
  if (type === "상가") return (Number(t.dep) || 0) + (Number(t.rent) || 0) * 100 > 90000 ? "" : "상가건물 임대차보호법상 환산보증금이 지역 기준 이내인 상가는 갱신 시 임대료 인상 상한이 5%입니다.";
  return "주택임대차보호법상 계약 갱신 시 임대료 인상 상한은 5%입니다.";
}

export const prevCycle = (year, month) => (month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 });

// 이 달에 입금됐지만 다른 달 몫으로 기록된 월세 — "12/1 입금 · 11월분" 표시용
export function crossMonthPayments(payments, tid, year, month) {
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  return (payments || []).filter((p) => (p.tid ?? p.tenant_id) === tid && (p.status === "paid" || p.status === "partial")
    && String(p.paid ?? p.paid_date ?? "").startsWith(ym) && !(Number(p.year) === year && Number(p.month) === month));
}

// 계약 만료일까지 남은 일수. 지났으면 음수, 만료일이 없으면 null (constants.daysLeft 는 둘 다 0 이라 구분이 안 된다)
export function endDays(t) {
  const end = t?.end_date || t?.end || t?.contract_end;
  if (!end) return null;
  const d = Math.ceil((new Date(end) - new Date()) / 86400000);
  return Number.isNaN(d) ? null : d;
}
export function endLabel(t) {
  const d = endDays(t);
  return d === null ? "만료일 미입력" : d < 0 ? "만료일 지남" : `만료 D-${d}`;
}
