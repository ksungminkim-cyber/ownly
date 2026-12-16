// 미납 판정(src/lib/unpaid.js)·세입자 자동 미납 알림톡 대상(src/lib/alimtalk.js) 검증 — DB·네트워크 없이 순수 함수만 실행한다.
// 실행: node scripts/test-unpaid.mjs   (날짜 계산이 KST 기준이라 TZ 를 고정한다)
process.env.TZ = "Asia/Seoul";
import assert from "node:assert/strict";

const { dueCycle, getUnpaidTenantIds } = await import("../src/lib/unpaid.js");
const { autoAlimtalkTargets, buildVariables, TEMPLATE_MAP } = await import("../src/lib/alimtalk.js");

const at = (iso) => new Date(`${iso}+09:00`); // KST 시각
const T = (o = {}) => ({ id: "t1", name: "김세입", address: "서울 마포구 합정동 1-1 201호", phone: "010-1234-5678", rent: 50, pay_day: 5, status: "정상", created_at: "2026-06-01T00:00:00Z", ...o });

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok ${n} - ${name}`); };

// ── dueCycle: 기존 동작 유지 ──
test("납부일 5일 — 납부일 전에는 판정하지 않고, 지나면 이번 달 회차", () => {
  assert.equal(dueCycle(T(), at("2026-12-05T10:00:00")), null);
  assert.deepEqual(dueCycle(T(), at("2026-12-06T10:00:00")), { year: 2026, month: 12 });
  assert.equal(dueCycle(T(), at("2027-01-03T10:00:00")), null, "다음 달 납부일 전에는 지난달 몫을 다시 꺼내지 않는다");
});
test("말일(99)·31일 납부 — 한 달 내내 지난달 회차", () => {
  assert.deepEqual(dueCycle(T({ pay_day: 99 }), at("2026-12-15T10:00:00")), { year: 2026, month: 11 });
  assert.deepEqual(dueCycle(T({ pay_day: 31 }), at("2027-01-10T10:00:00")), { year: 2026, month: 12 });
});
test("납부일이 지난 뒤 등록한 물건은 그 회차를 보지 않는다 (샘플은 예외)", () => {
  assert.equal(dueCycle(T({ created_at: "2026-12-10T03:00:00Z" }), at("2026-12-11T10:00:00")), null);
  assert.deepEqual(dueCycle(T({ created_at: "2026-12-10T03:00:00Z", address: "[샘플] 서울 강남구" }), at("2026-12-11T10:00:00")), { year: 2026, month: 12 });
});

// ── dueCycle: 납부일 29·30일 + 짧은 달 (그동안 한 번도 판정되지 않던 회차) ──
test("납부일 30일 — 11월(30일까지) 회차는 12월 30일까지 판정한다", () => {
  const t = T({ pay_day: 30 });
  assert.deepEqual(dueCycle(t, at("2026-12-01T10:00:00")), { year: 2026, month: 11 });
  assert.deepEqual(dueCycle(t, at("2026-12-30T10:00:00")), { year: 2026, month: 11 });
  assert.deepEqual(dueCycle(t, at("2026-12-31T10:00:00")), { year: 2026, month: 12 });
  assert.equal(dueCycle(t, at("2027-01-15T10:00:00")), null, "12월 몫은 12/31 에 판정 기간이 있었으므로 1월에는 기존 동작 그대로");
});
test("납부일 29·30일 — 2월(28일까지) 회차는 3월 납부일 전까지 판정한다", () => {
  assert.deepEqual(dueCycle(T({ pay_day: 29 }), at("2027-03-10T10:00:00")), { year: 2027, month: 2 });
  assert.deepEqual(dueCycle(T({ pay_day: 30 }), at("2027-03-30T10:00:00")), { year: 2027, month: 2 });
  assert.deepEqual(dueCycle(T({ pay_day: 29 }), at("2027-03-30T10:00:00")), { year: 2027, month: 3 });
});
test("납부일 30일 — 11월 회차를 완납 기록하면 미납에서 빠진다", () => {
  const t = T({ pay_day: 30 });
  const now = at("2026-12-10T10:00:00");
  assert.deepEqual([...getUnpaidTenantIds([t], [], now)], ["t1"]);
  assert.deepEqual([...getUnpaidTenantIds([t], [{ tenant_id: "t1", year: 2026, month: 11, status: "paid" }], now)], []);
  assert.equal(dueCycle(T({ pay_day: 30, created_at: "2026-12-02T03:00:00Z" }), now), null, "12월에 등록한 물건은 11월 몫을 보지 않는다");
});

// ── dueCycle: 월세를 나중에 입력한 물건 (tenants.rent_set_at) ──
test("주소만 저장했다가 납부일 뒤에 월세를 넣으면 그 회차는 미납이 아니다", () => {
  const t = T({ created_at: "2026-11-28T03:00:00Z", rent_set_at: "2026-12-10T03:00:00Z" });
  assert.equal(dueCycle(t, at("2026-12-10T13:00:00")), null);
  assert.equal(dueCycle(t, at("2026-12-25T10:00:00")), null);
  assert.deepEqual(dueCycle(t, at("2027-01-06T10:00:00")), { year: 2027, month: 1 }, "다음 회차부터 추적한다");
  assert.deepEqual([...getUnpaidTenantIds([t], [], at("2026-12-11T10:00:00"))], []);
});
test("납부일 전에 월세를 넣었으면 그 회차부터 추적한다", () => {
  const t = T({ created_at: "2026-11-28T03:00:00Z", rent_set_at: "2026-12-02T03:00:00Z" });
  assert.deepEqual(dueCycle(t, at("2026-12-06T10:00:00")), { year: 2026, month: 12 });
});
test("말일 납부 — 이번 달에 월세를 넣었으면 지난달 몫을 보지 않는다", () => {
  const t = T({ pay_day: 99, created_at: "2026-11-10T03:00:00Z", rent_set_at: "2026-12-03T03:00:00Z" });
  assert.equal(dueCycle(t, at("2026-12-04T10:00:00")), null);
});

// ── 자동 미납 알림톡: 임대인 확인 전에는 세입자에게 보내지 않는다 ──
const auto = (o) => autoAlimtalkTargets({ tenants: [T()], payments: [], logs: [], settings: { unpaid: true }, ...o }).map((x) => `${x.tab}:${x.tenant.id}`);
test("납부일 다음 날~3일째에는 보내지 않고, 4일째에 보낸다", () => {
  assert.deepEqual(auto({ now: at("2026-12-06T09:00:00").getTime() }), []);
  assert.deepEqual(auto({ now: at("2026-12-08T09:00:00").getTime() }), []);
  assert.deepEqual(auto({ now: at("2026-12-09T09:00:00").getTime() }), ["unpaid:t1"]);
});
test("임대인이 그 회차에 '아직이에요'를 눌렀으면 다음 크론에서 바로 보낸다", () => {
  const now = at("2026-12-07T09:00:00").getTime();
  assert.deepEqual(auto({ now, unpaidConfirmed: [{ tenant_id: "t1", year: 2026, month: 12 }] }), ["unpaid:t1"]);
  assert.deepEqual(auto({ now, unpaidConfirmed: [{ tenant_id: "t1", year: 2026, month: 11 }] }), [], "지난 회차 응답은 무관");
  assert.deepEqual(auto({ now, unpaidConfirmed: [{ tenant_id: "other", year: 2026, month: 12 }] }), [], "다른 세입자 응답은 무관");
});
test("완납 기록이 있으면 '아직이에요'를 눌렀어도 보내지 않는다", () => {
  const now = at("2026-12-09T09:00:00").getTime();
  assert.deepEqual(auto({ now, unpaidConfirmed: [{ tenant_id: "t1", year: 2026, month: 12 }], payments: [{ tenant_id: "t1", year: 2026, month: 12, status: "paid" }] }), []);
});
test("같은 회차에 이미 보냈으면 다시 보내지 않고, 7일 넘게 미납이면 한 번 더", () => {
  const first = { tenant_id: "t1", type: "auto_unpaid", sent_at: at("2026-12-09T09:00:05").toISOString() };
  assert.deepEqual(auto({ now: at("2026-12-10T09:00:00").getTime(), logs: [first] }), []);
  assert.deepEqual(auto({ now: at("2026-12-14T09:00:10").getTime(), logs: [first] }), ["unpaid:t1"]);
});
test("납부일 뒤에 등록했거나 월세를 넣은 물건은 그 회차 독촉을 보내지 않는다", () => {
  const now = at("2026-12-12T09:00:00").getTime();
  assert.deepEqual(auto({ now, tenants: [T({ created_at: "2026-12-08T03:00:00Z" })] }), []);
  assert.deepEqual(auto({ now, tenants: [T({ created_at: "2026-11-28T03:00:00Z", rent_set_at: "2026-12-10T03:00:00Z" })] }), []);
  assert.deepEqual(auto({ now, tenants: [T({ created_at: "2026-11-28T03:00:00Z", rent_set_at: "2026-12-02T03:00:00Z" })] }), ["unpaid:t1"]);
});
test("납부일 전날 안내(upcoming)는 그대로 — 내일이 납부일이면 보낸다", () => {
  const r = autoAlimtalkTargets({ tenants: [T()], payments: [], logs: [], settings: { upcoming: true, unpaid: true }, now: at("2026-12-04T09:00:00").getTime() });
  assert.deepEqual(r.map((x) => x.tab), ["upcoming"]);
});

// ── 관리비만 받는 상가 (월세 0) ──
const F = (o = {}) => T({ rent: 0, maintenance: 12, p_type: "상가", deposit: 3500, ...o });              // DB 형태
const FA = (o = {}) => T({ rent: 0, maintenance: 12, pType: "상가", dep: 3500, ...o });                  // 앱 형태
const feeRow = (o) => ({ tenant_id: "t1", year: 2026, month: 12, status: "unpaid", ...o });
test("관리비만 받는 상가 — 납부일이 지나고 관리비 기록이 없으면 미납, 받으면 풀린다", () => {
  const now = at("2026-12-06T10:00:00");
  for (const t of [F(), FA()]) {
    assert.deepEqual([...getUnpaidTenantIds([t], [], now)], ["t1"]);
    assert.deepEqual([...getUnpaidTenantIds([t], [feeRow({ maintenance_paid: true })], now)], []);
    assert.deepEqual([...getUnpaidTenantIds([t], [feeRow({ month: 11, maintenance_paid: true })], now)], ["t1"], "지난달 관리비는 무관");
  }
});
test("월세 0 이어도 주거 전세·관리비 없는 상가·월세 미입력(보증금 0)은 미납이 아니다", () => {
  const now = at("2026-12-06T10:00:00");
  assert.deepEqual([...getUnpaidTenantIds([F({ p_type: "주거" }), F({ maintenance: 0 }), F({ deposit: 0 })], [], now)], []);
});
test("월세가 있는 상가는 관리비를 받았어도 월세가 없으면 미납", () => {
  assert.deepEqual([...getUnpaidTenantIds([F({ rent: 50 })], [feeRow({ maintenance_paid: true })], at("2026-12-06T10:00:00"))], ["t1"]);
});
test("자동 알림톡 — 관리비만 받는 상가도 보내고, 금액은 월세 0·관리비 12·합계 12", () => {
  const now = at("2026-12-09T09:00:00").getTime();
  const run = (payments) => autoAlimtalkTargets({ tenants: [FA()], payments, logs: [], settings: { upcoming: true, unpaid: true }, now });
  const [x] = run([]);
  assert.equal(x.tab, "unpaid");
  const v = buildVariables("unpaid_with_mgt", { ...x.tenant, dueAmount: x.remain });
  assert.deepEqual([v["#{금액}"], v["#{관리비}"], v["#{총금액}"]], ["0", "12", "12"]);
  assert.deepEqual(run([feeRow({ maintenance_paid: true })]), []);
  assert.deepEqual(autoAlimtalkTargets({ tenants: [FA()], payments: [], logs: [], settings: { upcoming: true }, now: at("2026-12-04T09:00:00").getTime() }).map((r) => r.tab), ["upcoming"]);
});
test("자동 알림톡 — 관리비를 이미 받은 세입자에게는 월세만 안내한다", () => {
  const now = at("2026-12-09T09:00:00").getTime();
  const [x] = autoAlimtalkTargets({ tenants: [FA({ rent: 50 })], payments: [feeRow({ maintenance_paid: true })], logs: [], settings: { unpaid: true }, now });
  assert.deepEqual([x.remain, x.tenant.maintenance], [50, 0]);
});
test("알림톡 템플릿 ID 는 전부 Solapi 형식(KA01TP + 26자) — 한 글자 빠진 ID 로 미납 알림톡이 계속 거부됐다", () => {
  for (const [k, id] of Object.entries(TEMPLATE_MAP)) assert.match(id, /^KA01TP[0-9A-Za-z]{26}$/, k);
});

console.log(`\n${n}개 전부 통과`);
