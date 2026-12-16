// 청구액·전월분·건물 묶기·위험도 검증 — DB·네트워크 없이 순수 함수만 실행한다.
// 실행: node scripts/test-rent.mjs
import assert from "node:assert/strict";
const { rentDue, bizLabel, fmtManwon, prevCycle, crossMonthPayments } = await import("../src/lib/rent.js");
const { cycleTracked, dueCycle, rentCycles, getUnpaidTenantIds } = await import("../src/lib/unpaid.js");
const { calcPaymentRisk } = await import("../src/lib/paymentRisk.js");
const { buildingKey } = await import("../src/lib/constants.js");
const { buildVariables, autoAlimtalkTargets } = await import("../src/lib/alimtalk.js");
const { summarizeRisk } = await import("../src/lib/depositRisk.js");

const vat = JSON.stringify({ industry: "카페·디저트", vatSeparate: true });
// 첫 유료 고객과 같은 구성: 12/15 등록, 말일 납부, 부가세 별도 300만원
const T = (o = {}) => ({ id: "t1", name: "김세입", pType: "상가", sub: "지하", rent: 300, pay_day: 99, status: "정상", phone: "01000000000", created_at: "2026-12-15T03:00:00Z", start_date: "2026-08-01", biz: vat, ...o });
const now = new Date("2026-12-16T10:00:00");
let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok ${n} - ${name}`); };

test("부가세 별도 상가만 10% 를 더하고 만원 단위로 반올림한다 (DB 필드명도 동일)", () => {
  assert.equal(rentDue(T()), 330);
  assert.equal(rentDue(T({ rent: 155 })), 171);
  assert.equal(rentDue(T({ biz: JSON.stringify({ vatIncluded: true }) })), 300);
  assert.equal(rentDue(T({ biz: "음식점" })), 300);
  assert.equal(rentDue(T({ pType: "주거" })), 300);
  assert.equal(rentDue({ p_type: "상가", rent: 300, business_name: vat }), 330);
  assert.equal(rentDue(T({ rent: 0 })), 0);
});
test("업종명은 JSON·평문 모두 이름만 꺼낸다", () => {
  assert.equal(bizLabel(T()), "카페·디저트");
  assert.equal(bizLabel({ business_name: "음식점" }), "음식점");
  assert.equal(bizLabel({ business_name: null }), "");
});
test("금액 표기", () => {
  assert.deepEqual([3900, 10000, 13500, 0].map(fmtManwon), ["3,900만", "1억", "1억 3,500만", "0만"]);
});
test("전월 — 1월의 전월은 지난해 12월", () => {
  assert.deepEqual(prevCycle(2027, 1), { year: 2026, month: 12 });
  assert.deepEqual(prevCycle(2026, 12), { year: 2026, month: 11 });
});
test("12/1 에 받은 11월분은 12월 화면에 보이고, 12월분으로 세지 않는다", () => {
  const nov = { tid: "t1", year: 2026, month: 11, status: "paid", paid: "2026-12-01", amt: 330 };
  const dec = { tid: "t1", year: 2026, month: 12, status: "paid", paid: "2026-12-31", amt: 330 };
  assert.deepEqual(crossMonthPayments([nov, dec], "t1", 2026, 12), [nov]);
  assert.deepEqual(crossMonthPayments([nov, dec], "t1", 2026, 11), []);
  assert.deepEqual(crossMonthPayments([{ ...nov, status: "unpaid" }], "t1", 2026, 12), []);
});
test("전월분으로 옮기면 12월 미납이 1월에 정상적으로 잡힌다", () => {
  const jan = new Date("2027-01-03T10:00:00");
  const p = (month) => [{ tid: "t1", year: 2026, month, status: "paid", paid: "2026-12-01", amt: 330 }];
  assert.equal(getUnpaidTenantIds([T()], p(12), jan).size, 0, "12월분으로 잘못 기록하면 12월 미납이 가려진다");
  assert.equal(getUnpaidTenantIds([T()], p(11), jan).size, 1);
});
test("등록 전 회차와 계약 시작 전 회차는 추적 대상이 아니다", () => {
  assert.equal(cycleTracked(T(), 2026, 11), false);
  assert.equal(cycleTracked(T(), 2026, 12), true);
  assert.equal(cycleTracked(T({ start_date: "2027-01-10" }), 2026, 12), false);
  const early = T({ pay_day: 5, created_at: "2026-12-01T03:00:00Z", start_date: "2026-12-20" });
  assert.equal(dueCycle(early, now), null, "12/20 시작 계약의 12/5 납부일은 청구 대상이 아니다");
});
test("새로 등록한 세입자는 기록이 1건뿐이어도 고위험이 아니다", () => {
  const pays = [{ tid: "t1", year: 2026, month: 12, status: "paid", paid: "2026-12-01", amt: 330 }];
  assert.equal(calcPaymentRisk(T(), pays, now).level, "unknown");
  const moved = [{ ...pays[0], month: 11 }];
  assert.equal(calcPaymentRisk(T(), moved, now).level, "low", "11월분을 하루 늦게 낸 것은 정상");
  assert.equal(calcPaymentRisk(T({ rent: 0 }), pays, now).level, "unknown", "관리비만 받는 계약");
  const old = T({ created_at: "2026-06-01T00:00:00Z", start_date: "2026-01-01" });
  assert.ok(["high", "critical"].includes(calcPaymentRisk(old, pays, now).level), "추적 중에 계속 미납이면 그대로 경고");
});
test("수납률 회차 — 기록이 있거나 추적 중 납부일이 지난 달만 센다", () => {
  assert.equal(rentCycles(T(), [], 12, now).length, 0);
  assert.equal(rentCycles(T(), [{ tid: "t1", year: 2026, month: 11, status: "paid", amt: 330 }], 12, now).length, 1);
  assert.equal(rentCycles(T({ created_at: "2026-09-10T00:00:00Z" }), [], 12, now).length, 3); // 9·10·11월
  assert.equal(rentCycles(T({ rent: 0 }), [], 12, now).length, 0);
});
test("같은 건물은 도로명 띄어쓰기·층·호가 달라도 하나로 묶고, 단지의 동은 나눈다", () => {
  const same = ["서울특별시 강남구 언주로114길 9 (논현동) 2층 더원복싱", "서울특별시 강남구 언주로 114길9 B1 힐송한국", "서울 강남구 언주로 114길 9 401호"].map(buildingKey);
  assert.equal(new Set(same).size, 1, same.join(" | "));
  assert.notEqual(buildingKey("서울 마포구 월드컵북로 400 101동 1201호"), buildingKey("서울 마포구 월드컵북로 400 102동 1201호"));
  assert.notEqual(buildingKey("서울 강남구 테헤란로 15"), buildingKey("서울 강남구 테헤란로 152"));
  assert.equal(buildingKey("서울 마포구 합정동 123-4 201호"), "서울 마포구 합정동 123-4", "지번 주소는 예전과 같다");
});
test("알림톡 금액 — 부가세 별도는 포함 금액, 부분납부는 잔액", () => {
  assert.equal(buildVariables("unpaid", T())["#{금액}"], "330");
  assert.equal(buildVariables("unpaid", T({ dueAmount: 130 }))["#{금액}"], "130");
  assert.equal(buildVariables("unpaid_with_mgt", T({ maintenance: 12 }))["#{총금액}"], "342");
  const r = autoAlimtalkTargets({ tenants: [T({ pay_day: 5, created_at: "2026-10-01T00:00:00Z" })], payments: [{ tenant_id: "t1", year: 2026, month: 12, status: "partial", amount: 200 }], logs: [], settings: { unpaid: true }, now: now.getTime() });
  assert.equal(r[0].remain, 130);
});
test("상가는 전세가율·보증보험 점검에서 제외한다", () => {
  const s = summarizeRisk([T({ dep: 3000 }), T({ id: "h", pType: "주거", dep: 20000 })], now);
  assert.deepEqual([s.insuranceMissing, s.missingBase], [1, 1]);
});

console.log(`\n${n}개 전부 통과`);
