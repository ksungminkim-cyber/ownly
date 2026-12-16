// 수금 확인 메일 (서버 전용) — 납부일 다음 날 임대인에게 "월세 들어왔나요?" 를 먼저 묻고, 로그인 없이 한 번 눌러 수금을 기록하게 한다.
// 배경(2026-12-01): 물건을 등록한 임대인이 전부 1주 안에 접속을 끊었다. 임대인이 기억해서 들어와야만 수금이 기록되는 구조라
// 반복 사용 계기가 없었다 — 온리가 먼저 물어보는 쪽으로 바꾼다.
//  - payCheckTargets : 오늘 물어볼 세입자 (순수 함수, scripts/test-pay-check.mjs 로 검증)
//  - payCheckHeldIds : 수금 확인 메일을 보낸 직후라 미납 메일을 미뤄 둘 세입자
//  - signPayToken / verifyPayToken : 메일 링크용 서명 토큰 (HMAC-SHA256, CRON_SECRET)
//  - payCheckEmail   : 메일 제목·본문 (HTML 틀은 크론 /api/notify 의 baseHtml 이 감싼다)
import crypto from "crypto";
import { feeOnly, cycleDue, cyclePaid } from "./rent.js";
import { effectivePayDay, trackedSince } from "./unpaid.js"; // 확장자 명시 — 검증 스크립트가 node 로 이 파일을 직접 불러온다

export const PAY_TOKEN_TTL_DAYS = 14;  // 메일 링크 유효 기간
export const PAY_CHECK_HOLD_DAYS = 3;  // 수금 확인 메일을 보낸 회차는 이 기간 동안 미납 메일을 보내지 않는다

const DAY = 86400000;
const KST = 9 * 3600000;
const SAMPLE_MARK = "[샘플]";
const kstDayIndex = (ms) => Math.floor((ms + KST) / DAY); // KST 달력 날짜 번호 (날짜 차이 계산용)

/**
 * 오늘(KST) 수금 확인 메일로 물어볼 세입자 — 임대인별로 묶어 반환.
 * 조건: 어제가 납부일이었고(= 납부일 다음 날 하루만), 그 회차 납부 기록(완납·부분납부)이 없으며, 같은 회차에 이미 물어본 적이 없다.
 * 제외: 샘플([샘플])·공실·퇴거·월세 0(전세 등, 단 관리비만 받는 상가는 관리비로 묻는다)·납부일이 지난 뒤에 등록했거나 월세를 넣은 물건(그 전 납부는 온리가 알 수 없다 — unpaid.js dueCycle 과 같은 규칙).
 *
 * 회차는 dueCycle 대신 "어제 날짜 = 그달 납부일"로 직접 판정한다. dueCycle 은 납부일 30일 + 30일까지인 달(4·6·9·11월)의 회차를
 * 다음 달 1일에 null 로 돌려줘서(다음 달 납부일 전으로 봄) 그 회차를 놓치기 때문이다.
 *
 * @param tenants  DB 형태 세입자 [{ id, user_id, name, address, rent, maintenance, deposit, p_type, pay_day, status, created_at }]
 * @param payments DB 형태 [{ tenant_id, year, month, status, maintenance_paid }]
 * @param logs     최근 notification_logs [{ tenant_id, type, sent_at }]
 * @param now      현재 시각 (ms 또는 Date)
 * @returns [{ userId, year, month, day, tenants: [...] }]  year·month = 물어볼 회차, day = 그 회차 납부일
 */
export function payCheckTargets({ tenants = [], payments = [], logs = [], now = Date.now() }) {
  const y = new Date(Number(now) + KST - DAY); // 어제(KST)
  const year = y.getUTCFullYear(), month = y.getUTCMonth() + 1, day = y.getUTCDate();
  const dueStart = Date.UTC(year, month - 1, day) - KST; // 납부일 00:00 KST
  const dueEnd = dueStart + DAY;                          // 오늘 00:00 KST
  const groups = new Map();
  for (const t of tenants) {
    if (String(t.name || "").includes(SAMPLE_MARK) || String(t.address || t.addr || "").includes(SAMPLE_MARK)) continue;
    if (t.status === "공실" || t.status === "퇴거") continue;
    if (!(cycleDue(t) > 0)) continue;
    if (effectivePayDay(t.pay_day ?? t.payment_day ?? 5, year, month) !== day) continue;
    const since = trackedSince(t); // 등록 시각과 월세 입력 시각 중 늦은 쪽
    if (since && since >= dueEnd) continue;
    if (Date.parse(t.start_date || "") >= dueEnd) continue; // 계약 시작 전
    const recorded = payments.some((p) => (p.tenant_id ?? p.tid) === t.id && Number(p.month) === month && Number(p.year || year) === year && (cyclePaid(t, p) || (!feeOnly(t) && p.status === "partial")));
    if (recorded) continue;
    if (logs.some((l) => l.type === "pay_check" && l.tenant_id === t.id && Date.parse(l.sent_at) >= dueStart)) continue;
    const key = t.user_id ?? "";
    if (!groups.has(key)) groups.set(key, { userId: t.user_id ?? null, year, month, day, tenants: [] });
    groups.get(key).tenants.push(t);
  }
  return [...groups.values()];
}

/** 수금 확인 메일을 보낸 지 PAY_CHECK_HOLD_DAYS 일(KST 달력 기준)이 안 된 세입자 id — 같은 날 미납 메일이 겹치지 않게 미룬다 */
export function payCheckHeldIds(logs = [], now = Date.now()) {
  const today = kstDayIndex(Number(now));
  const ids = new Set();
  for (const l of logs) {
    if (l.type === "pay_check" && l.tenant_id && today - kstDayIndex(Date.parse(l.sent_at)) < PAY_CHECK_HOLD_DAYS) ids.add(l.tenant_id);
  }
  return ids;
}

// ── 메일 링크 토큰 ────────────────────────────────────────────────
// "<payload(base64url JSON)>.<HMAC-SHA256>" — DB 에 저장하지 않고 서명만으로 검증한다. CRON_SECRET 이 없으면 발급하지 않는다(null).
const mac = (body) => crypto.createHmac("sha256", process.env.CRON_SECRET).update(`pay-check:${body}`).digest("base64url");

export function signPayToken({ tenantId, year, month }, now = Date.now()) {
  if (!process.env.CRON_SECRET) return null;
  const body = Buffer.from(JSON.stringify({ tenantId, year, month, exp: Number(now) + PAY_TOKEN_TTL_DAYS * DAY })).toString("base64url");
  return `${body}.${mac(body)}`;
}

/** @returns {{ ok: true, tenantId, year, month, exp } | { ok: false, reason: "invalid" | "expired" }} */
export function verifyPayToken(token, now = Date.now()) {
  const bad = { ok: false, reason: "invalid" };
  if (!process.env.CRON_SECRET) return bad;
  const [body, sig, extra] = String(token || "").split(".");
  if (!body || !sig || extra !== undefined) return bad;
  const a = Buffer.from(sig), b = Buffer.from(mac(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return bad;
  let p;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return bad; }
  if (!p?.tenantId || !Number.isInteger(p.year) || !Number.isInteger(p.month) || !Number.isFinite(p.exp)) return bad;
  if (Number(now) > p.exp) return { ok: false, reason: "expired" };
  return { ok: true, tenantId: p.tenantId, year: p.year, month: p.month, exp: p.exp };
}

// ── 메일 본문 ─────────────────────────────────────────────────────
const SITE = "https://www.ownly.kr";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** payCheckTargets 의 한 묶음 → { subject, title, body, cta }. 토큰을 만들 수 없으면(CRON_SECRET 미설정) null */
export function payCheckEmail({ year, month, day, tenants }, now = Date.now()) {
  const rows = [];
  for (const t of tenants) {
    const token = signPayToken({ tenantId: t.id, year, month }, now);
    if (!token) return null;
    const link = (a) => `${SITE}/pay-check?token=${token}&a=${a}`;
    const addr = t.address || t.addr || "";
    rows.push(`
    <div style="border:1px solid #e8e6e0;border-radius:10px;padding:14px 16px;margin:0 0 10px;">
      <p style="margin:0;font-size:14px;font-weight:700;color:#1a2744;">${esc(t.name || "세입자")}${addr ? ` <span style="font-size:12px;font-weight:500;color:#8a8a9a;">· ${esc(addr)}</span>` : ""}</p>
      <p style="margin:4px 0 12px;font-size:13px;color:#3a3a4a;">${month}월분 ${feeOnly(t) ? "관리비" : "월세"} ${cycleDue(t).toLocaleString("ko-KR")}만원</p>
      <a href="${link("paid")}" style="display:inline-block;padding:10px 18px;background:#1a2744;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:700;">받았어요</a>
      <a href="${link("unpaid")}" style="display:inline-block;padding:9px 17px;margin-left:6px;border:1px solid #c9c7c0;color:#1a2744;text-decoration:none;border-radius:8px;font-size:13px;font-weight:700;">아직이에요</a>
    </div>`);
  }
  if (rows.length === 0) return null;
  const what = tenants.every(feeOnly) ? "관리비" : "월세";
  return {
    subject: `[온리] ${month}월 ${what}, 들어왔는지 한 번만 눌러 주세요`,
    title: `${month}월 ${what}, 들어왔나요?`,
    cta: { href: `${SITE}/dashboard/payments?utm_source=email&utm_campaign=pay_check`, label: "수금 현황에서 직접 기록하기 →" },
    body: `
    <p style="font-size:14px;color:#3a3a4a;line-height:1.75;margin:0 0 14px;">
      어제(${month}월 ${day}일)가 납부일이었던 세입자입니다. 통장을 확인하신 뒤 아래에서 한 번만 눌러 주세요. 로그인하지 않아도 온리가 수금 기록을 남겨 둡니다.
    </p>
    ${rows.join("")}
    <p style="font-size:12px;color:#8a8a9a;line-height:1.7;margin:14px 0 0;">
      버튼을 누르면 확인 화면이 열리고, 그 화면에서 한 번 더 누르셔야 기록됩니다. 링크는 ${PAY_TOKEN_TTL_DAYS}일 동안 쓸 수 있습니다.<br/>
      아무것도 누르지 않으시면 며칠 뒤 미납 알림 메일로 다시 알려드립니다.
    </p>`,
  };
}
