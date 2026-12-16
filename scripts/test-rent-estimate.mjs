// AI 임대료 분석의 계산부 검증 — 네트워크·AI 없이 순수 함수만 실행한다.
// 실행: node scripts/test-rent-estimate.mjs
import assert from "node:assert/strict";
const { floorOf, rentStats, saleStats, positionOf, SHOP_YIELD } = await import("../src/lib/rentEstimate.js");

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log("✓", name); };
const PY = 3.3058;
const shop = (perPy, py, o = {}) => ({ dealAmount: Math.round(perPy * py).toLocaleString(), buildingAr: String(py * PY), buildingType: "집합", buildingUse: "제2종근린생활", floor: "3", cdealType: "", ...o });
const rent = (m, dep, py) => ({ monthlyRent: String(m), deposit: dep.toLocaleString(), excluUseAr: String(py * PY) });
const many = (k, f) => Array.from({ length: k }, (_, i) => f(i));

t("층 읽기", () => {
  assert.equal(floorOf("서울 강남구 언주로 114길9 B1 상호"), -1);
  assert.equal(floorOf("논현동 지하 1층"), -1);
  assert.equal(floorOf("언주로114길 9 (논현동) 3층"), 3);
  assert.equal(floorOf("언주로 114길 9 401호"), 4);
  assert.equal(floorOf("서울 강남구 언주로114길 9"), null);
});

t("상가: 면적에 비례한다", () => {
  const rows = many(10, () => shop(5000, 10));
  const a = saleStats(rows, { propertyType: "상가", areaPyeong: 10 }), b = saleStats(rows, { propertyType: "상가", areaPyeong: 50 });
  assert.equal(a.median, Math.round((5000 * 10 * SHOP_YIELD) / 12));
  assert.ok(Math.abs(b.median - a.median * 5) <= 3);
});

t("상가: 해제 거래·숙박시설·통건물은 빠진다", () => {
  const rows = [...many(10, () => shop(5000, 10)), ...many(30, () => shop(900, 10, { buildingUse: "숙박" })), ...many(5, () => shop(90000, 10, { cdealType: "O" })), ...many(5, () => shop(20000, 10, { buildingType: "일반" }))];
  const s = saleStats(rows, { propertyType: "상가", areaPyeong: 10 });
  assert.equal(s.count, 10);
  assert.equal(s.salesData.medianPerPy, 5000);
});

t("상가: 1층이면 1층 거래만, 표본이 모자라면 전체", () => {
  const up = many(10, () => shop(3000, 10));
  const s = saleStats([...up, ...many(8, () => shop(9000, 10, { floor: "1" }))], { propertyType: "상가", areaPyeong: 10, floor: 1 });
  assert.equal(s.count, 8); assert.equal(s.salesData.medianPerPy, 9000);
  const few = saleStats([...up, ...many(3, () => shop(9000, 10, { floor: "1" }))], { propertyType: "상가", areaPyeong: 10, floor: 1 });
  assert.equal(few.count, 13);
});

t("상가: 면적이 없거나 표본이 없으면 null", () => {
  assert.equal(saleStats([shop(5000, 10)], { propertyType: "상가", areaPyeong: 0 }), null);
  assert.equal(saleStats([], { propertyType: "상가", areaPyeong: 10 }), null);
});

t("매매 역산으로는 고평가·저평가를 판정하지 않는다", () => {
  const s = saleStats(many(10, () => shop(5000, 10)), { propertyType: "상가", areaPyeong: 50 });
  assert.equal(positionOf(s, { myRent: 300, myDeposit: 0 }), null);
});

t("주거: 비슷한 면적만 비교한다", () => {
  const rows = [...many(20, (i) => rent(50 + i, 1000, 8)), ...many(12, (i) => rent(200 + i, 5000, 30))];
  const s = rentStats(rows, { areaPyeong: 30 });
  assert.equal(s.similarArea, true); assert.equal(s.count, 12);
  assert.equal(positionOf(s, { myRent: 205 }).label, "적정");
  assert.equal(positionOf(s, { myRent: 150 }).label, "저평가");
  assert.equal(positionOf(s, { myRent: 260 }).label, "고평가");
});

t("주거: 보증금이 크면 환산해서 비교한다", () => {
  const s = rentStats(many(12, (i) => rent(100 + i, 1000, 20)), { areaPyeong: 20 });
  assert.equal(positionOf(s, { myRent: 60, myDeposit: 11000 }).label, "적정"); // 월세만 보면 저평가로 보이는 계약
  assert.equal(positionOf(s, { myRent: 60, myDeposit: 1000 }).label, "저평가");
});

t("주거: 월세·면적을 모르면 판정하지 않는다", () => {
  const rows = many(12, () => rent(100, 1000, 20));
  assert.equal(positionOf(rentStats(rows), { myRent: 100 }), null);
  assert.equal(positionOf(rentStats(rows, { areaPyeong: 20 }), {}), null);
  assert.equal(rentStats([]), null);
});

console.log(`\n${n}개 통과`);
