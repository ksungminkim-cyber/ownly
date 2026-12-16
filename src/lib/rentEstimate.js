// AI 임대료 분석(/api/ai-pricing)의 숫자 계산 — 월세 범위와 고평가/저평가 판정은 모델이 아니라 여기서 정한다.
// 2026-12-16: 상가를 "구 전체 매매 총액의 중위값 × 5%"로 역산하면서 면적을 무시해 50평 상가에 적정 월세 155만원을 내던 문제를 고치며 분리.
import { LEGAL_CONVERSION_RATE } from "./constants.js";

// 한국부동산원 상업용부동산 임대동향조사 2026년 3분기 — 전국 집합상가 소득수익률 분기 0.84% × 4. 분기 발표 때 두 줄을 함께 고친다.
export const SHOP_YIELD = 0.0336;
export const SHOP_YIELD_SOURCE = "한국부동산원 2026년 3분기 전국 집합상가 소득수익률(분기 0.84%)을 연으로 환산";
const LAND_YIELD = 0.02; // 공식 통계가 없어 가정한 값 — 화면에도 가정이라고 적는다

const MIN_SAMPLE = 8; // 좁힌 표본(비슷한 면적·같은 층대)이 이보다 적으면 좁히지 않는다

// MOLIT 숫자는 "57,700" 처럼 콤마가 있다
export const num = (v) => Number(String(v ?? 0).replace(/,/g, "").trim()) || 0;
const toPyeong = (sqm) => (sqm > 0 ? Math.round((sqm / 3.3058) * 10) / 10 : 0);
const r1 = (v) => Math.round(v * 10) / 10;
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const byArea = (py, areaOf) => (a, b) => (py > 0 ? Math.abs(areaOf(a) - py) - Math.abs(areaOf(b) - py) : 0); // 비교 물건은 면적이 가까운 순
const quantile = (sorted, p) => sorted[Math.floor((sorted.length - 1) * p)] ?? 0;

/** 주소에 적힌 층 — "B1"·"지하" → -1, "3층" → 3, "401호" → 4, 없으면 null */
export function floorOf(address) {
  const a = String(address || "");
  if (/지하|(^|\s)B\d/i.test(a)) return -1;
  const f = a.match(/(\d{1,2})\s*층/);
  if (f) return Number(f[1]);
  const ho = a.match(/(^|\s)(\d{1,2})\d{2}\s*호/);
  return ho ? Number(ho[2]) : null;
}

const rentArea = (r) => toPyeong(num(r.excluUseAr || r.totalFloorAr || r.bldArea));

/** 전월세 실거래 → 월세 통계. 면적을 알면 ±30% 안의 비슷한 크기만 본다 (표본이 모자라면 전체) */
export function rentStats(rows, { areaPyeong = 0 } = {}) {
  const wolse = rows.filter((r) => num(r.monthlyRent) > 0);
  if (wolse.length === 0) return null;
  const near = areaPyeong > 0 ? wolse.filter((r) => { const py = rentArea(r); return py >= areaPyeong * 0.7 && py <= areaPyeong * 1.3; }) : [];
  const similarArea = near.length >= MIN_SAMPLE;
  const base = similarArea ? near : wolse;

  const rents = base.map((r) => num(r.monthlyRent)).sort((a, b) => a - b);
  // 보증금 크기가 제각각이라, 내 보증금을 아는 경우엔 월세로 환산한 값끼리 비교한다
  const converted = base.map((r) => num(r.monthlyRent) + (num(r.deposit) * LEGAL_CONVERSION_RATE) / 1200).sort((a, b) => a - b);
  const deposits = base.map((r) => num(r.deposit)).filter((v) => v > 0).sort((a, b) => a - b);
  const sized = base.filter((r) => rentArea(r) > 0);

  return {
    median: quantile(rents, 0.5), avg: Math.round(mean(rents)), p25: quantile(rents, 0.25), p75: quantile(rents, 0.75),
    converted: { p25: Math.round(quantile(converted, 0.25)), p75: Math.round(quantile(converted, 0.75)) },
    medDep: quantile(deposits, 0.5), depP25: quantile(deposits, 0.25), depP75: quantile(deposits, 0.75),
    avgRentPerPy: r1(mean(sized.map((r) => num(r.monthlyRent) / rentArea(r)))),
    avgAreaPy: r1(mean(sized.map(rentArea))),
    count: base.length, totalRows: rows.length, similarArea,
    samples: [...sized].sort(byArea(areaPyeong, rentArea)).slice(0, 3).map((r) => ({
      type: `${r.aptNm || r.aptName || r.mhouseNm || r.houseType || r.offiNm || "인근 실거래"}${r.floor ? ` ${r.floor}층` : ""}`,
      rent: num(r.monthlyRent), deposit: num(r.deposit), areaPyeong: rentArea(r),
      note: `${r.dealYear || ""}.${String(r.dealMonth || "").padStart(2, "0")} 실거래${r.buildYear ? ` · ${r.buildYear}년 준공` : ""}`,
    })),
  };
}

/** 상가·토지는 월세 실거래가 공개되지 않는다 → 평당 매매가 × 내 면적 × 수익률 ÷ 12. 보증금 없이 전부 월세로 받는 경우의 값 */
export function saleStats(rows, { propertyType, areaPyeong, floor = null }) {
  const isShop = propertyType === "상가";
  const yieldRate = isShop ? SHOP_YIELD : LAND_YIELD;
  const valid = rows
    .map((r) => ({ r, price: num(r.dealAmount), py: toPyeong(num(r.buildingAr || r.bldArea || r.dealArea || r.plottageAr)) }))
    .filter((x) => x.price > 0 && x.py > 0 && !String(x.r.cdealType || "").trim()) // 해제된 거래 제외
    .filter((x) => !isShop || x.r.buildingUse !== "숙박"); // 분양형 호텔 객실이 상가 시세를 왜곡한다 (해운대는 표본의 73%)
  if (valid.length === 0 || !(areaPyeong > 0)) return null;

  let base = valid, basis = "";
  if (isShop) {
    const units = valid.filter((x) => x.r.buildingType === "집합"); // 호실 단위 거래 — 통건물(일반)보다 임대 호실과 비교하기 맞다
    if (units.length >= MIN_SAMPLE) { base = units; basis = "호실 단위 거래"; }
    const sameFloor = floor === 1 ? base.filter((x) => num(x.r.floor) === 1) : floor >= 2 ? base.filter((x) => num(x.r.floor) >= 2) : [];
    if (sameFloor.length >= MIN_SAMPLE) { base = sameFloor; basis += `${basis ? " · " : ""}${floor === 1 ? "1층" : "2층 이상"}`; }
  }
  const perPy = base.map((x) => x.price / x.py).sort((a, b) => a - b);
  const rentFor = (pp, py) => Math.round((pp * py * yieldRate) / 12);
  const median = rentFor(quantile(perPy, 0.5), areaPyeong);

  return {
    median, avg: median, p25: rentFor(quantile(perPy, 0.25), areaPyeong), p75: rentFor(quantile(perPy, 0.75), areaPyeong),
    medDep: 0,
    avgRentPerPy: r1((quantile(perPy, 0.5) * yieldRate) / 12),
    avgAreaPy: r1(mean(base.map((x) => x.py))),
    count: base.length, totalRows: rows.length, basis,
    salesData: { medianPerPy: Math.round(quantile(perPy, 0.5)), yieldRate },
    isEstimatedFromSales: true,
    basement: isShop && floor !== null && floor < 0,
    samples: [...base].sort(byArea(areaPyeong, (x) => x.py)).slice(0, 3).map(({ r, price, py }) => ({
      type: `${r.umdNm || "인근"} ${isShop ? r.buildingUse || "상가" : r.jimok || "토지"} 매매${r.floor ? ` ${r.floor}층` : ""}`,
      rent: Math.round((price * yieldRate) / 12), deposit: 0, areaPyeong: py,
      note: `${r.dealYear || ""}.${String(r.dealMonth || "").padStart(2, "0")} 매매 ${(price / 10000).toFixed(1)}억 · 수익률 ${(yieldRate * 100).toFixed(1)}% 역산`,
    })),
  };
}

/** 내 월세가 비슷한 면적의 실거래 구간(25~75%)에서 어디인지. 비교할 근거가 없으면 null — 판정을 지어내지 않는다 */
export function positionOf(stats, { myRent = 0, myDeposit = null } = {}) {
  if (!stats || stats.isEstimatedFromSales || !stats.similarArea || !(myRent > 0)) return null;
  const known = myDeposit !== null;
  const mine = known ? myRent + (myDeposit * LEGAL_CONVERSION_RATE) / 1200 : myRent;
  const { p25, p75 } = known ? stats.converted : stats;
  if (mine < p25) return { label: "저평가", score: -1 };
  if (mine > p75) return { label: "고평가", score: 1 };
  return { label: "적정", score: 0 };
}
