// 기존 가입자 무료 혜택 종료 안내 — 크론 /api/notify 가 메일로, 대시보드 TrialBanner 가 화면으로 쓴다.
// - 대상: LEGACY_SIGNUP_BEFORE 이전 가입 · 아직 결제 수단으로 구독하지 않은 유저
// - 메일: 종료 10일 전 · 3일 전 · 당일, 단계마다 한 통. 크론이 며칠 빠져도 지금 단계 한 통만 보내고 지난 단계는 건너뛴다
// - 약관 제5조 ④항의 이용 조건 변경 고지이므로 바뀌는 점을 사실대로 먼저 적고, 구독 안내는 그 뒤에 한 줄로 둔다
import { PLANS, PAID_PLAN_ID, LEGACY_FREE_UNTIL, LEGACY_FREE_UNTIL_LABEL } from "./constants";

const DAY_MS = 86400000;

export const LEGACY_NOTICE_STAGES = [
  { stage: "d10", daysLeft: 10 },
  { stage: "d3", daysLeft: 3 },
  { stage: "d0", daysLeft: 0 },
];

/** 종료까지 남은 날 (마지막 날 = 0, 끝났으면 음수) */
export function legacyDaysLeft(now = Date.now()) {
  return Math.floor((Date.parse(LEGACY_FREE_UNTIL) - now) / DAY_MS);
}

/** 이번에 보낼 단계 (없으면 null). sentStages: 이미 보낸 단계 이름 배열 */
export function nextLegacyStage({ daysLeft, sentStages = [] }) {
  if (!(daysLeft >= 0)) return null;
  const reached = LEGACY_NOTICE_STAGES.filter((s) => daysLeft <= s.daysLeft);
  if (reached.length === 0) return null;
  const current = reached[reached.length - 1];
  const currentIdx = LEGACY_NOTICE_STAGES.indexOf(current);
  // 지금 단계나 더 급한 단계를 이미 보냈으면 보내지 않는다
  if (LEGACY_NOTICE_STAGES.slice(currentIdx).some((s) => sentStages.includes(s.stage))) return null;
  return current.stage;
}

/** 1월 1일부터 무료 플랜에서 바뀌는 점 — 메일·화면 공용 문구 */
export function legacyChanges({ propertyCount = 0 } = {}) {
  const limit = PLANS.free.limits.properties;
  const over = propertyCount > limit;
  return {
    over,
    lost: [
      over
        ? `물건은 ${limit}개까지 — 지금 등록된 ${propertyCount}개는 그대로 보고 수정할 수 있지만, 새 물건은 추가할 수 없습니다`
        : `물건은 ${limit}개까지 등록할 수 있습니다`,
      "세입자 카카오 알림톡(미납 독촉·납부일 안내) 발송이 멈춥니다 — 자동 알림톡을 켜 두셨다면 함께 멈춥니다",
      "내용증명 정식 발급이 막힙니다 (작성·미리보기는 계속 가능)",
      "세금 시뮬레이터 · 수익 분석 · 공실 관리 · PDF 내보내기를 쓸 수 없습니다",
      `AI 임대료 분석은 월 ${PLANS.free.limits.aiPricing}회로 줄어듭니다`,
    ],
    kept: ["등록한 물건·세입자·수금 기록은 하나도 지워지지 않습니다", "수금 현황 · 계약 · 캘린더 관리", "미납·계약 만료 메일 알림"],
  };
}

const p = (t) => `<p style="font-size:14px;color:#3a3a4a;line-height:1.75;margin:0 0 12px;">${t}</p>`;
const li = (items) => `<ul style="margin:0 0 14px;padding-left:18px;font-size:13.5px;color:#3a3a4a;line-height:1.9;">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;

/** { subject, title, body, cta } — HTML 틀은 크론의 baseHtml 이 감싼다 */
export function legacyNoticeEmail(stage, { daysLeft, propertyCount = 0 }) {
  const plus = PLANS[PAID_PLAN_ID];
  const { lost, kept } = legacyChanges({ propertyCount });
  const when = daysLeft <= 0 ? "오늘" : `${daysLeft}일 뒤`;
  const cta = { href: `https://www.ownly.kr/dashboard/checkout/${PAID_PLAN_ID}?utm_source=email&utm_campaign=legacy_end_${stage}`, label: "플러스로 계속 쓰기 →" };
  const subject = daysLeft <= 0
    ? `[온리] 기존 가입자 무료 혜택이 오늘(${LEGACY_FREE_UNTIL_LABEL}) 끝납니다`
    : `[온리] 기존 가입자 무료 혜택이 ${LEGACY_FREE_UNTIL_LABEL}에 끝납니다 (D-${daysLeft})`;
  return {
    subject,
    title: daysLeft <= 0 ? "플러스 무료 이용이 오늘로 끝납니다" : `플러스 무료 이용이 ${when} 끝납니다`,
    cta,
    body:
      p(`2026년 9월 10일 이전에 가입해 주신 분께 약속드린 <b>플러스 기능 무료 이용이 ${LEGACY_FREE_UNTIL_LABEL}에 끝납니다</b>. 그동안 온리를 써 주셔서 감사합니다.`) +
      p("<b>1월 1일부터 무료 플랜으로 바뀌면</b>") +
      li(lost) +
      p("<b>그대로 유지되는 것</b>") +
      li(kept) +
      p(`지금처럼 계속 쓰시려면 플러스(월 ${plus.price.toLocaleString()}원, VAT 포함)로 구독하시면 됩니다. 카카오페이로 결제하며 언제든 해지할 수 있습니다. 구독하지 않으셔도 데이터는 그대로 남습니다.`),
  };
}
