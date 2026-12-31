// 상가 임대 부가세 추정(src/lib/vat.js) 검증 — DB·네트워크 없이 순수 함수만 실행한다.
// 실행: node scripts/test-vat.mjs
import assert from "node:assert/strict";
const { vatPeriods, vatOfTenant, vatSummary, VAT_DEEMED_RATE } = await import("../src/lib/vat.js");

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok", name); };
const T = (o = {}) => ({ id: "t1", pType: "상가", name: "가게", rent: 100, dep: 0, pay_day: 10, status: "정상", start_date: "2025-01-01", biz: JSON.stringify({ vatSeparate: true }), ...o });
const P2 = { year: 2026, half: 2 }, P1 = { year: 2026, half: 1 };

ok("과세기간 목록 — 12월엔 [1기, 2기], 기본 2기", () => {
  const { list, defaultKey } = vatPeriods(new Date(2026, 11, 31));
  assert.deepEqual(list.map((p) => p.key), ["2026-1", "2026-2"]);
  assert.equal(defaultKey, "2026-2");
});
ok("과세기간 목록 — 1월엔 [전년 2기, 올해 1기], 기본은 신고 대상인 전년 2기", () => {
  const { list, defaultKey } = vatPeriods(new Date(2027, 0, 5));
  assert.deepEqual(list.map((p) => p.key), ["2026-2", "2027-1"]);
  assert.equal(defaultKey, "2026-2");
  assert.equal(list[0].due, "2027년 1월 25일");
});
ok("과세기간 목록 — 7월은 1기 신고 달, 3월은 진행 중인 1기", () => {
  assert.equal(vatPeriods(new Date(2027, 6, 3)).defaultKey, "2027-1");
  assert.equal(vatPeriods(new Date(2027, 2, 3)).defaultKey, "2027-1");
});
ok("기간 내내 임대한 부가세 별도 상가 — 월세 × 6", () => {
  const r = vatOfTenant(T(), P2);
  assert.equal(r.months, 6);
  assert.equal(r.rentSupply, 600);
  assert.equal(r.deemed, 0);
});
ok("부가세 포함 상가 — 월세 ÷ 1.1 이 공급가액", () => {
  const r = vatOfTenant(T({ biz: "카페", rent: 110 }), P2);
  assert.equal(r.rentSupply, 600);
});
ok("기간 중간에 시작한 계약 — 시작일 이후 납부일만 센다", () => {
  assert.equal(vatOfTenant(T({ start_date: "2026-12-01" }), P2).months, 1);   // 12/10 한 번
  assert.equal(vatOfTenant(T({ start_date: "2026-12-15" }), P2).months, 0);   // 첫 납부일이 다음 달
  assert.equal(vatOfTenant(T({ start_date: "2026-09-10" }), P2).months, 4);   // 9·10·11·12월
  assert.equal(vatOfTenant(T({ start_date: "2027-02-01" }), P2).months, 0);   // 기간 뒤에 시작
});
ok("시작일이 없으면 기간 전체", () => {
  assert.equal(vatOfTenant(T({ start_date: "" }), P1).months, 6);
});
ok("만기가 지났어도 등록돼 있는 세입자는 계속 임대 중", () => {
  assert.equal(vatOfTenant(T({ end_date: "2026-08-31" }), P2).months, 6);
});
ok("나간 세입자 — 종료일까지만, 종료일 없으면 0", () => {
  assert.equal(vatOfTenant(T({ status: "퇴거", end_date: "2026-09-30" }), P2).months, 3); // 7·8·9월
  assert.equal(vatOfTenant(T({ status: "공실", end_date: "" }), P2).supply, 0);
  assert.equal(vatOfTenant(T({ status: "퇴거", end_date: "2026-03-31" }), P2).supply, 0);
});
ok("간주임대료 — 보증금 × 일수 × 이자율 ÷ 365", () => {
  const r = vatOfTenant(T({ dep: 10000 }), P2); // 7/1~12/31 = 184일
  assert.equal(r.days, 184);
  assert.equal(r.deemed, Math.round(10000 * VAT_DEEMED_RATE * 184 / 365 * 10) / 10);
  const h1 = vatOfTenant(T({ dep: 10000 }), P1); // 1/1~6/30 = 181일
  assert.equal(h1.days, 181);
});
ok("간주임대료 — 중간 시작이면 시작일부터, 윤년은 366일", () => {
  assert.equal(vatOfTenant(T({ dep: 10000, start_date: "2026-12-01" }), P2).days, 31);
  const leap = vatOfTenant(T({ dep: 36600 }), { year: 2028, half: 1 }); // 1/1~6/30 = 182일
  assert.equal(leap.days, 182);
  assert.equal(leap.deemed, Math.round(36600 * VAT_DEEMED_RATE * 182 / 366 * 10) / 10);
});
ok("말일 납부(99) — 짧은 달도 한 번씩", () => {
  assert.equal(vatOfTenant(T({ pay_day: 99 }), P1).months, 6);
  assert.equal(vatOfTenant(T({ pay_day: 99, start_date: "2026-06-30" }), P1).months, 1);
});
ok("합계 — 공급가액 = 월세분 + 간주임대료, 부가세 10%", () => {
  const s = vatSummary([T({ dep: 10000 }), T({ id: "t2", start_date: "2026-12-01", rent: 200 })], P2);
  assert.equal(s.rentSupply, 800);
  assert.equal(s.deemed, s.rows[0].deemed);
  assert.equal(s.supply, Math.round((800 + s.deemed) * 10) / 10);
  assert.equal(s.vat, Math.round(s.supply) / 10);
});

console.log(`\n${n}개 통과`);
