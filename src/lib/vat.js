// 상가 임대 부가가치세 — 과세기간(반기)별 매출 공급가액 추정. 순수 계산 (금액 단위: 만원)
//
// 예전엔 "현재 월세 × 6개월"이라 과세기간 중간에 시작한 계약도 6개월치로 잡혔고, 보증금 간주임대료가 빠져 있었다 (2026-12-31).
//  - 월세분: 과세기간 안에서 납부일(받기로 한 날 = 공급시기, 부가가치세법 시행령 제29조)이 계약 시작일 이후인 달만 센다
//  - 간주임대료: 보증금 × 과세기간 중 임대 일수 × 정기예금이자율 ÷ 365(윤년 366) (부가가치세법 시행령 제65조)
//  - 월세는 지금 등록된 금액으로 계산한다 — 기간 중 인상·인하, 관리비, 매입세액 공제, 간이과세는 반영하지 않는다
import { isVatSeparate } from "./rent.js"; // 확장자 명시 — 검증 스크립트가 node 로 직접 불러온다
import { effectivePayDay } from "./unpaid.js";
import { DEEMED } from "./rentalIncomeTax.js";

// 간주임대료 이자율 — 소득세와 같은 정기예금이자율 고시값을 쓴다 (매년 3월경 개정, rentalIncomeTax.js 한 곳에서 관리)
export const VAT_DEEMED_RATE = DEEMED.defaultInterestRate;

const DAY = 86400000;
const r1 = (v) => Math.round(v * 10) / 10;
const dateOf = (s) => { const d = s ? new Date(`${String(s).slice(0, 10)}T00:00:00`) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

/** 화면에 보여줄 과세기간 2개(직전·현재)와 기본 선택 — 신고하는 달(1월·7월)에는 직전 기간이 기본 */
export function vatPeriods(now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth() + 1;
  const current = { year: y, half: m <= 6 ? 1 : 2 };
  const previous = current.half === 1 ? { year: y - 1, half: 2 } : { year: y, half: 1 };
  const make = (p) => ({ ...p, key: `${p.year}-${p.half}`, label: `${p.year}년 ${p.half}기 (${p.half === 1 ? "1~6월" : "7~12월"})`, due: p.half === 1 ? `${p.year}년 7월 25일` : `${p.year + 1}년 1월 25일` });
  const list = [make(previous), make(current)];
  return { list, defaultKey: (m === 1 || m === 7 ? list[0] : list[1]).key };
}

/** 세입자 한 명의 과세기간 공급가액 { months, rentSupply, days, deemed, supply } */
export function vatOfTenant(t, { year, half }) {
  const first = half === 1 ? 1 : 7;
  const pStart = new Date(year, first - 1, 1), pEnd = new Date(year, first + 5, 0);
  const start = dateOf(t.start_date || t.start);
  // 나간 세입자(공실·퇴거)만 종료일에서 끊는다 — 지금도 등록돼 있는 세입자는 만기가 지났어도 계속 임대 중(묵시적 갱신)으로 본다
  const gone = t.status === "공실" || t.status === "퇴거";
  const end = gone ? dateOf(t.end_date || t.contract_end || t.end) : null;
  if (gone && !end) return { months: 0, rentSupply: 0, days: 0, deemed: 0, supply: 0 };

  const rent = Number(t.rent) || 0;
  const monthly = isVatSeparate(t) ? rent : rent / 1.1;
  let months = 0;
  for (let m = first; m < first + 6; m++) {
    const due = new Date(year, m - 1, effectivePayDay(t.pay_day ?? t.payment_day ?? 5, year, m));
    if ((!start || due >= start) && (!end || due <= end)) months++;
  }
  const from = start && start > pStart ? start : pStart, to = end && end < pEnd ? end : pEnd;
  const days = to >= from ? Math.round((to - from) / DAY) + 1 : 0;
  const yearDays = new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
  const deposit = Number(t.dep ?? t.deposit) || 0;
  const rentSupply = r1(monthly * months);
  const deemed = r1(deposit * VAT_DEEMED_RATE * days / yearDays);
  return { months, rentSupply, days, deemed, supply: r1(rentSupply + deemed) };
}

/** 상가 세입자 목록의 과세기간 합계 { rows:[{ t, ...vatOfTenant }], rentSupply, deemed, supply, vat } */
export function vatSummary(tenants, period) {
  const rows = (tenants || []).map((t) => ({ t, ...vatOfTenant(t, period) }));
  const sum = (k) => r1(rows.reduce((s, r) => s + r[k], 0));
  const supply = sum("supply");
  return { rows, rentSupply: sum("rentSupply"), deemed: sum("deemed"), supply, vat: r1(supply * 0.1) };
}
