// 수금 확인 메일(src/lib/payCheck.js) 검증 — DB·네트워크 없이 순수 함수만 실행한다.
// 실행: node scripts/test-pay-check.mjs
import assert from "node:assert/strict";

process.env.CRON_SECRET = "test-secret-for-pay-check";
const { payCheckTargets, payCheckHeldIds, signPayToken, verifyPayToken, payCheckEmail, PAY_TOKEN_TTL_DAYS, PAY_CHECK_HOLD_DAYS } = await import("../src/lib/payCheck.js");

const DAY = 86400000;
const kst = (iso) => Date.parse(`${iso}+09:00`); // "2026-12-06T09:00:00" (KST) → ms
const T = (o = {}) => ({ id: "t1", user_id: "u1", name: "김세입", address: "서울 마포구 합정동 1-1 201호", rent: 50, pay_day: 5, status: "정상", created_at: "2026-10-01T00:00:00Z", ...o });
const ids = (r) => r.flatMap((g) => g.tenants.map((t) => t.id));
const run = (o) => payCheckTargets({ tenants: [T()], payments: [], logs: [], ...o });

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok ${n} - ${name}`); };

// ── 요청된 6케이스 (납부일 5일) ──
test("납부일 전(12/4)에는 묻지 않는다", () => assert.deepEqual(ids(run({ now: kst("2026-12-04T09:00:00") })), []));
test("납부일 당일(12/5)에는 묻지 않는다", () => assert.deepEqual(ids(run({ now: kst("2026-12-05T09:00:00") })), []));
test("납부일 다음 날(12/6)에 한 번 묻는다 — 회차 2026-12, 임대인별 묶음", () => {
  const r = run({ now: kst("2026-12-06T09:00:00") });
  assert.equal(r.length, 1);
  assert.deepEqual({ userId: r[0].userId, year: r[0].year, month: r[0].month, day: r[0].day }, { userId: "u1", year: 2026, month: 12, day: 5 });
  assert.deepEqual(ids(r), ["t1"]);
  assert.deepEqual(ids(run({ now: kst("2026-12-07T09:00:00") })), [], "이틀 뒤에는 다시 묻지 않는다");
});
test("이미 납부 기록(완납·부분납부)이 있으면 묻지 않는다", () => {
  const now = kst("2026-12-06T09:00:00");
  assert.deepEqual(ids(run({ now, payments: [{ tenant_id: "t1", year: 2026, month: 12, status: "paid" }] })), []);
  assert.deepEqual(ids(run({ now, payments: [{ tenant_id: "t1", year: 2026, month: 12, status: "partial" }] })), []);
  assert.deepEqual(ids(run({ now, payments: [{ tenant_id: "t1", year: 2026, month: 11, status: "paid" }] })), ["t1"], "지난달 기록은 이번 회차와 무관");
  assert.deepEqual(ids(run({ now, payments: [{ tenant_id: "t1", year: 2026, month: 12, status: "unpaid" }] })), ["t1"], "관리비만 받은 행(status unpaid)은 월세 기록이 아니다");
});
test("샘플·공실·퇴거·월세 0 은 제외한다", () => {
  const now = kst("2026-12-06T09:00:00");
  const tenants = [
    T({ id: "s1", address: "[샘플] 서울 강남구 역삼동 1" }),
    T({ id: "s2", name: "[샘플] 홍길동" }),
    T({ id: "v1", status: "공실" }),
    T({ id: "o1", status: "퇴거" }),
    T({ id: "j1", rent: 0 }),
    T({ id: "ok" }),
  ];
  assert.deepEqual(ids(payCheckTargets({ tenants, payments: [], logs: [], now })), ["ok"]);
});
test("같은 회차에 pay_check 로그가 있으면 다시 묻지 않는다", () => {
  const now = kst("2026-12-06T18:00:00"); // 같은 날 크론이 한 번 더 돌아도
  assert.deepEqual(ids(run({ now, logs: [{ tenant_id: "t1", type: "pay_check", sent_at: new Date(kst("2026-12-06T09:00:05")).toISOString() }] })), []);
  assert.deepEqual(ids(run({ now, logs: [{ tenant_id: "t1", type: "pay_check", sent_at: new Date(kst("2026-11-06T09:00:05")).toISOString() }] })), ["t1"], "지난 회차 로그는 무관");
  assert.deepEqual(ids(run({ now, logs: [{ tenant_id: "t1", type: "unpaid", sent_at: new Date(kst("2026-12-06T09:00:05")).toISOString() }] })), ["t1"], "다른 종류 로그는 무관");
});

// ── 경계 ──
test("말일(99)·31일·30일 납부는 다음 달 1일에 지난달 회차로 묻는다", () => {
  const r = payCheckTargets({ tenants: [T({ id: "a", pay_day: 99 }), T({ id: "b", pay_day: 31 }), T({ id: "c", pay_day: 30 }), T({ id: "d", pay_day: 1 })], now: kst("2026-12-01T09:00:00") });
  assert.deepEqual(ids(r), ["a", "b", "c"]);
  assert.deepEqual([r[0].year, r[0].month, r[0].day], [2026, 11, 30]);
  const jan = payCheckTargets({ tenants: [T({ pay_day: 99 })], now: kst("2027-01-01T09:00:00") });
  assert.deepEqual([jan[0].year, jan[0].month, jan[0].day], [2026, 12, 31], "해가 바뀌어도 지난해 12월 회차");
});
test("납부일이 지난 뒤에 등록한 물건은 묻지 않는다", () => {
  const now = kst("2026-12-06T09:00:00");
  assert.deepEqual(ids(run({ now, tenants: [T({ created_at: new Date(kst("2026-12-06T08:00:00")).toISOString() })] })), []);
  assert.deepEqual(ids(run({ now, tenants: [T({ created_at: new Date(kst("2026-12-05T23:00:00")).toISOString() })] })), ["t1"]);
});
test("임대인이 여러 명이면 임대인별로 묶는다", () => {
  const r = payCheckTargets({ tenants: [T({ id: "a", user_id: "u1" }), T({ id: "b", user_id: "u2" }), T({ id: "c", user_id: "u1" })], now: kst("2026-12-06T09:00:00") });
  assert.deepEqual(r.map((g) => [g.userId, g.tenants.map((t) => t.id)]), [["u1", ["a", "c"]], ["u2", ["b"]]]);
});
test(`미납 메일 보류: 발송일 포함 ${PAY_CHECK_HOLD_DAYS}일(달력 기준), 그다음 날부터 풀린다`, () => {
  const logs = [{ tenant_id: "t1", type: "pay_check", sent_at: new Date(kst("2026-12-06T09:00:07")).toISOString() }];
  assert.deepEqual([...payCheckHeldIds(logs, kst("2026-12-06T09:00:08"))], ["t1"]);
  assert.deepEqual([...payCheckHeldIds(logs, kst("2026-12-08T09:00:00"))], ["t1"]);
  assert.deepEqual([...payCheckHeldIds(logs, kst("2026-12-09T09:00:00"))], [], "3일 뒤 크론이 몇 초 일찍 돌아도 풀려 있어야 한다");
});

test("관리비만 받는 상가 — 관리비로 묻고, 관리비 기록이 있으면 묻지 않는다", () => {
  const now = kst("2026-12-06T09:00:00");
  const fee = T({ rent: 0, maintenance: 12, p_type: "상가", deposit: 3500 });
  const [g] = run({ now, tenants: [fee] });
  const m = payCheckEmail(g, now);
  assert.equal(m.subject, "[온리] 12월 관리비, 들어왔는지 한 번만 눌러 주세요");
  assert.ok(m.body.includes("12월분 관리비 12만원"));
  assert.deepEqual(ids(run({ now, tenants: [fee], payments: [{ tenant_id: "t1", year: 2026, month: 12, status: "unpaid", maintenance_paid: true }] })), []);
  assert.deepEqual(ids(run({ now, tenants: [T({ rent: 0, maintenance: 12, p_type: "주거", deposit: 20000 })] })), [], "주거 전세는 묻지 않는다");
});

// ── 토큰 ──
test("토큰: 서명·검증 왕복, 만료, 위조", () => {
  const now = kst("2026-12-06T09:00:00");
  const token = signPayToken({ tenantId: "3f1c2b9e-0000-4000-8000-000000000001", year: 2026, month: 12 }, now);
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "URL 에 그대로 넣을 수 있는 문자만");
  const v = verifyPayToken(token, now + DAY);
  assert.deepEqual([v.ok, v.tenantId, v.year, v.month], [true, "3f1c2b9e-0000-4000-8000-000000000001", 2026, 12]);
  assert.equal(v.exp, now + PAY_TOKEN_TTL_DAYS * DAY);
  assert.deepEqual(verifyPayToken(token, now + PAY_TOKEN_TTL_DAYS * DAY + 1), { ok: false, reason: "expired" });

  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ tenantId: "other-tenant", year: 2026, month: 12, exp: now + 999 * DAY })).toString("base64url");
  assert.deepEqual(verifyPayToken(`${forged}.${sig}`, now), { ok: false, reason: "invalid" }, "내용을 바꾸면 무효");
  assert.deepEqual(verifyPayToken(`${body}.${sig.slice(0, -2)}xx`, now), { ok: false, reason: "invalid" }, "서명을 바꾸면 무효");
  for (const junk of ["", "abc", "a.b.c", null, undefined, `${body}.`]) assert.equal(verifyPayToken(junk, now).ok, false);

  process.env.CRON_SECRET = "another-secret";
  assert.deepEqual(verifyPayToken(token, now), { ok: false, reason: "invalid" }, "다른 시크릿으로는 검증 실패");
  delete process.env.CRON_SECRET;
  assert.equal(signPayToken({ tenantId: "x", year: 2026, month: 12 }, now), null, "시크릿이 없으면 발급하지 않는다");
  assert.equal(verifyPayToken(token, now).ok, false);
  process.env.CRON_SECRET = "test-secret-for-pay-check";
});

// ── 메일 ──
test("메일: 세입자마다 받았어요/아직이에요 링크, 링크의 토큰이 그 세입자·회차로 검증된다", () => {
  const now = kst("2026-12-06T09:00:00");
  const [g] = payCheckTargets({ tenants: [T({ id: "a", name: "김<b>세입" }), T({ id: "b", name: "이세입", rent: 1200 })], now });
  const m = payCheckEmail(g, now);
  assert.equal(m.subject, "[온리] 12월 월세, 들어왔는지 한 번만 눌러 주세요");
  const links = [...m.body.matchAll(/https:\/\/www\.ownly\.kr\/pay-check\?token=([A-Za-z0-9_.-]+)&a=(paid|unpaid)/g)].map((x) => [verifyPayToken(x[1], now).tenantId, x[2]]);
  assert.deepEqual(links, [["a", "paid"], ["a", "unpaid"], ["b", "paid"], ["b", "unpaid"]]);
  assert.ok(m.body.includes("김&lt;b&gt;세입"), "이름은 HTML 이스케이프");
  assert.ok(m.body.includes("12월분 월세 1,200만원"));
  assert.ok(m.body.includes("어제(12월 5일)"));
});

console.log(`\n${n}개 전부 통과`);
