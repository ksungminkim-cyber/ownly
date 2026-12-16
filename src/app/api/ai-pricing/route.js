// AI 임대료 분석: MOLIT 실거래 데이터 선조회 → LLM 분석 (src/lib/llm.js — Claude 우선, Groq 폴백)
// 상가·토지처럼 월세 실거래가 없는 유형은 매매가 기반 수익률 역산
//
// 한도 정책 (서버에서 강제 — 클라이언트 체크는 UX 용):
//  - 로그인 유저(Authorization: Bearer <supabase access token>): 월 한도 = entitlementsOf (플러스 60 · 무료 3 · 기존 가입자 무료 기간 30).
//    성공 시 ai_usage 에 서버가 기록.
//  - 비로그인(/diagnose 공개 진단): IP 당 시간당 10회
export const runtime = "nodejs";
export const maxDuration = 60;

import { createClient } from "@supabase/supabase-js";
import { callLLM, extractJson, llmConfigured } from "../../../lib/llm";
import { PLANS, PAID_PLAN_ID } from "../../../lib/constants";
import { entitlementsOf } from "../../../lib/plan";
import { internalHeaders } from "../../../lib/ratelimit";
import { rentStats, saleStats, positionOf, floorOf, SHOP_YIELD_SOURCE } from "../../../lib/rentEstimate";

const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// Bearer 토큰 → 유저 + 이번 달 AI 분석 한도/사용량
async function resolveQuota(req) {
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return null;
  const user = data.user;

  const { data: sub } = await sb.from("subscriptions").select("plan,status,current_period_end,kakao_sid,billing_key").eq("user_id", user.id).maybeSingle();
  const ent = entitlementsOf(user, sub); // 플러스 / 무료 / 기존 가입자 무료 기간 — 화면(AppContext)과 같은 판정
  const plan = ent.plan;
  const limit = ent.limits.aiPricing || 0;

  const now = new Date();
  const { count } = await sb.from("ai_usage").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("feature", "aiPricing").eq("year", now.getFullYear()).eq("month", now.getMonth() + 1);
  return { user, plan, limit, used: count || 0, canUpgrade: !ent.paid };
}

// MOLIT 접근은 검증된 내부 프록시(/api/market/molit — XML 파싱·키 관리 단일 지점)를 통해서만 한다.
// 직접 호출 시 응답 포맷(JSON/XML) 차이로 실거래가 누락되던 문제를 없애기 위함.
const SITE_BASE = process.env.SITE_URL || "https://www.ownly.kr";
const MOLIT_TYPES = new Set(["apt_rent", "apt_trade", "villa_rent", "villa_trade", "offi_rent", "offi_trade", "house_rent", "house_trade", "nrg_trade", "land_trade"]);

function last3MonthsYM() {
  const now = new Date();
  const out = [];
  for (let i = 1; i <= 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

// diag: 운영 진단용 수집기 (x-debug-token 헤더가 CRON_SECRET 과 일치할 때만 응답에 포함)
async function fetchMolitRows(type, lawdCd, base = SITE_BASE, diag = null, numMonths = 3) {
  if (!MOLIT_TYPES.has(type) || !lawdCd) return [];
  const months = last3MonthsYM().slice(0, numMonths);
  // 월별 조회를 병렬로 — 응답 시간 단축 (LLM 호출 전 대기 최소화)
  const perMonth = await Promise.all(months.map(async (ym) => {
    const url = `${base}/api/market/molit?type=${type}&lawdCd=${encodeURIComponent(lawdCd)}&dealYm=${ym}&numOfRows=100`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: internalHeaders() });
      if (!res.ok) { diag?.errors.push(`${type} ${ym} HTTP ${res.status}`); return []; }
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      if (diag) diag.rows[`${type}:${ym}`] = items.length;
      return items;
    } catch (e) {
      console.warn("[ai-pricing] MOLIT proxy failed:", type, ym, e?.message);
      diag?.errors.push(`${type} ${ym} ${e?.name || ""} ${e?.message || ""}`.trim());
      return [];
    }
  }));
  return perMonth.flat();
}

// 유형별 MOLIT 데이터 집계
async function fetchMarketData(propertyType, lawdCd, base, diag, { areaPyeong, floor }) {
  if (propertyType === "주거") {
    // 아파트 + 빌라 + 단독 임대 합산
    const [apt, villa, house] = await Promise.all([
      fetchMolitRows("apt_rent", lawdCd, base, diag),
      fetchMolitRows("villa_rent", lawdCd, base, diag),
      fetchMolitRows("house_rent", lawdCd, base, diag),
    ]);
    const all = [...apt, ...villa, ...house];
    const stats = rentStats(all, { areaPyeong });
    return stats ? { ...stats, source: "apt+villa+house rent", hasRealData: true } : null;
  }
  if (propertyType === "오피스텔") {
    const rows = await fetchMolitRows("offi_rent", lawdCd, base, diag);
    const stats = rentStats(rows, { areaPyeong });
    return stats ? { ...stats, source: "offi_rent", hasRealData: true } : null;
  }
  if (propertyType === "상가") {
    // 월세 데이터 없음 → 상업·업무용 매매가 기반 역산
    const rows = await fetchMolitRows("nrg_trade", lawdCd, base, diag);
    const stats = saleStats(rows, { propertyType, areaPyeong, floor });
    return stats ? { ...stats, source: "상업·업무용 매매 실거래", hasRealData: true } : null;
  }
  if (propertyType === "토지") {
    const rows = await fetchMolitRows("land_trade", lawdCd, base, diag);
    const stats = saleStats(rows, { propertyType, areaPyeong });
    return stats ? { ...stats, source: "토지 매매 실거래", hasRealData: true } : null;
  }
  return null;
}

function buildPricingPrompt(address, propertyType, marketStats, options = {}) {
  const myAreaHint = options.areaPyeong ? `전용면적: ${options.areaPyeong}평` : "";
  const sales = marketStats?.isEstimatedFromSales;
  // 매매 역산 추정치와 현재 월세를 함께 주면 모델이 '월세를 낮추라'고 단정한다 → 실거래로 판정된 경우에만 결과를 알려 준다
  const myRentHint = options.position ? `현재 월세 ${options.myRent}만원은 비슷한 면적 실거래와 비교해 "${options.position}"입니다(서버 계산). 이 판정과 어긋나는 설명은 쓰지 마세요.` : "";

  const dataBlock = marketStats
    ? `
🏢 **실거래 데이터 근거 (국토교통부)**:
- 데이터 소스: ${marketStats.source}
- 분석 거래 수: ${marketStats.totalRows}건 (유효 ${marketStats.count}건)
- 월세 중위값: ${marketStats.median.toLocaleString()}만원
- 월세 평균: ${marketStats.avg.toLocaleString()}만원
- 25%~75% 구간: ${marketStats.p25}~${marketStats.p75}만원
${sales ? "" : `- 중위 보증금: ${marketStats.medDep.toLocaleString()}만원\n`}- 표본 평균 면적: ${marketStats.avgAreaPy || "집계 불가"}평
- 평당 월세 (계산값): ${marketStats.avgRentPerPy || "집계 불가"}만원/평
${sales ? `- ⚠️ 위 월세는 평당 매매가(중위 ${marketStats.salesData.medianPerPy.toLocaleString()}만원) × 면적 × 연 수익률 ${(marketStats.salesData.yieldRate * 100).toFixed(1)}%로 역산한 추정치이며, 보증금 없이 전부 월세로 받는 경우입니다. 실제 임대료는 층·위치·업종에 따라 크게 다릅니다.
- 현재 월세가 높다·낮다고 단정하거나 인상·인하를 권하지 마세요. 확인할 조건(같은 건물 다른 호실, 1층 대비 층, 관리비·부가세, 보증금)을 안내하세요.${marketStats.basement ? "\n- 이 물건은 지하인데 표본은 지상 거래입니다. 지하는 통상 이보다 낮다고 안내하세요." : ""}` : ""}

**중요**: 위 실제 수치를 근거로 답하세요. comparables는 반드시 areaPyeong(전용면적 평) 포함.`
    : `
⚠️ **주의**: 이 지역의 실거래 데이터를 조회할 수 없었습니다.
일반 시장 지식에 근거해 **추정치**로 분석하되, 보수적으로 수치를 제시하세요.`;

  return `당신은 15년 경력의 한국 부동산 임대료 전문 감정평가사입니다.
아래 주소의 ${new Date().getFullYear()}년 현재 시점 적정 임대료를 추정하세요.

주소: "${address}"
물건 유형: ${propertyType}
${myRentHint}
${myAreaHint}
${dataBlock}

추정 방법:
1) 실거래 데이터가 있으면 월세 범위는 위 25%~75% 구간을 그대로 쓰고, 설명에 다른 금액을 새로 만들지 않기
2) 없으면 일반 시장 지식 + 지역 특성으로 추정
3) 상가라면 1층 vs 상층, 유동인구, 주차, 간판 노출도를 반영
4) 토지라면 용도지역·도로 접면을 기반으로 농지·주차장 수준 임대료 범위

단위 규칙:
- rent/avgRent/comparables.rent: "만원/월" 단위 정수 (예: 120 = 120만원/월)
- deposit/avgDeposit/comparables.deposit: "만원" 단위 정수 (예: 5000 = 5,000만원)
- pricePerSqm: "만원/평" 단위

JSON 형식으로만 응답 (마크다운·코드블록·주석 금지):
{
  "rentRange": { "min": 80, "max": 120, "unit": "만원/월" },
  "depositRange": { "min": 3000, "max": 5000, "unit": "만원" },
  "marketPosition": "적정",
  "marketPositionScore": 0,
  "avgRent": 100,
  "avgDeposit": 4000,
  "avgAreaPy": 20,
  "rentPerPy": 5.0,
  "comparables": [
    { "type": "인근 유사 매물 A", "rent": 90, "deposit": 3000, "areaPyeong": 18, "note": "반경 300m 내" },
    { "type": "인근 유사 매물 B", "rent": 100, "deposit": 4000, "areaPyeong": 20, "note": "최근 6개월 거래" },
    { "type": "인근 프리미엄 매물", "rent": 115, "deposit": 5000, "areaPyeong": 22, "note": "리모델링 완료" }
  ],
  "strategy": "임대 전략 3문장",
  "vacancyRisk": "보통",
  "bestTiming": "최적 시기 1문장",
  "negotiationTip": "협상 팁 1~2문장",
  "priceTrend": "보합",
  "trendReason": "추세 이유 1문장"
}

규칙:
- marketPosition: "고평가" | "적정" | "저평가" 중 하나
- marketPositionScore: -2~2 정수
- vacancyRisk: "낮음" | "보통" | "높음"
- priceTrend: "상승" | "보합" | "하락"
- 제공된 데이터에 없는 사실(재개발, 유동인구, 교통, 공급량, 최근 시세 변동)을 쓰지 않기. trendReason 은 제공된 데이터로 추세를 알 수 없으면 "이 자료만으로는 추세를 판단하기 어렵습니다"라고 쓰기
- 모든 텍스트 순수 한글, 존댓말
- JSON 객체만 반환`;
}

// 간이 레이트리밋 — 비로그인 호출(/diagnose)로 Groq·MOLIT 비용이 무제한 노출되는 것 방지.
// 서버리스 인스턴스별 메모리 기준이라 완전하지 않지만 대량 남용은 차단됨.
const RATE_LIMIT = 10;                  // IP당 허용 횟수
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1시간
const rateMap = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  if (rateMap.size > 5000) {
    for (const [k, v] of rateMap) if (now - v.start > RATE_WINDOW_MS) rateMap.delete(k);
  }
  const rec = rateMap.get(ip);
  if (!rec || now - rec.start > RATE_WINDOW_MS) {
    rateMap.set(ip, { start: now, count: 1 });
    return false;
  }
  rec.count += 1;
  return rec.count > RATE_LIMIT;
}

export async function POST(req) {
  try {
    if (!llmConfigured()) return Response.json({ error: "AI 분석이 일시적으로 준비되지 않았습니다. 잠시 후 다시 시도해주세요." }, { status: 503 });

    // 로그인 유저는 월 한도, 비로그인은 IP 시간당 한도
    const quota = await resolveQuota(req);
    if (quota) {
      if (quota.limit <= 0) {
        return Response.json({ error: `AI 임대료 분석은 플러스 플랜(월 ${PLANS[PAID_PLAN_ID].price.toLocaleString()}원) 기능입니다.`, code: "plan_required" }, { status: 403 });
      }
      if (quota.used >= quota.limit) {
        return Response.json({
          error: quota.canUpgrade
            ? `이번 달 AI 분석 ${quota.limit}회를 모두 사용했습니다. 플러스 구독 시 월 ${PLANS[PAID_PLAN_ID].limits.aiPricing}회로 늘어납니다.`
            : `이번 달 AI 분석 ${quota.limit}회를 모두 사용했습니다. 다음 달 1일에 초기화됩니다.`,
          code: "quota_exceeded", used: quota.used, limit: quota.limit,
        }, { status: 429 });
      }
    } else {
      const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
      if (isRateLimited(ip)) {
        return Response.json({ error: "요청이 너무 많습니다. 잠시 후 다시 시도해주세요." }, { status: 429 });
      }
    }

    const body = await req.json();
    const { address, propertyType = "주거", lawdCd } = body;
    if (!address) return Response.json({ error: "주소를 입력해주세요." }, { status: 400 });
    const myRent = Number(body.myRent) || 0, areaPyeong = Number(body.areaPyeong) || 0;
    const myDeposit = body.myDeposit == null || body.myDeposit === "" ? null : Number(body.myDeposit) || 0;
    // 상가·토지는 평당 매매가에 면적을 곱해 계산하므로 면적 없이는 답을 낼 수 없다
    if (["상가", "토지"].includes(propertyType) && !(areaPyeong > 0)) {
      return Response.json({ error: `${propertyType}는 면적(평)을 입력해야 계산할 수 있습니다.`, code: "area_required" }, { status: 400 });
    }
    // 내부 MOLIT 프록시 호출용 베이스 — 현재 배포 호스트 우선 (프리뷰·로컬에서도 동작)
    const host = req.headers.get("host") || "";
    const reqBase = host ? `${host.includes("localhost") ? "http" : "https"}://${host}` : SITE_BASE;
    // 운영 진단: x-debug-token 이 CRON_SECRET 과 일치하면 MOLIT 조회 결과/오류를 응답에 동봉
    const dbg = req.headers.get("x-debug-token");
    const diag = dbg && process.env.CRON_SECRET && dbg === process.env.CRON_SECRET ? { version: "2026-09-09a", base: reqBase, rows: {}, errors: [] } : null;

    // 1. MOLIT 실거래 데이터 선조회
    let marketStats = null;
    if (lawdCd) {
      try {
        marketStats = await fetchMarketData(propertyType, lawdCd, reqBase, diag, { areaPyeong, floor: floorOf(address) });
      } catch (e) {
        console.warn("MOLIT fetch 실패:", e.message);
      }
    }

    // 고평가/저평가는 비슷한 면적의 전월세 실거래와 비교할 수 있을 때만 — 그 밖에는 판정하지 않는다
    const pos = positionOf(marketStats, { myRent, myDeposit });

    // 2. LLM 호출 (Claude 우선 → Groq 폴백). 실거래 통계가 있으면 금액은 서버가 이미 계산했으므로 AI 가 실패해도 결과를 돌려준다
    let llm = null, result = null;
    try {
      llm = await callLLM({
        system: "You are a Korean real estate pricing expert. Output ONLY valid JSON. No markdown. All rent/deposit in 만원 units. All text in Korean.",
        user: buildPricingPrompt(address, propertyType, marketStats, { myRent, areaPyeong, position: pos?.label }),
        json: true, maxTokens: 1800, effort: "medium", temperature: 0.3,
        // 비로그인(/diagnose 공개 진단)은 무료 제공자(Groq)만 — 광고·봇 트래픽이 유료 Claude 비용으로 이어지지 않게. 운영 진단(x-debug-token)은 로그인과 같은 경로
        freeOnly: !quota && !diag,
      });
      result = extractJson(llm.text);
      if (!result || typeof result !== "object" || !result.rentRange) throw new Error("응답 형식 오류");
    } catch (e) {
      console.error("[ai-pricing] llm failed:", e?.message, llm?.text?.slice(0, 200));
      diag?.errors.push(`llm: ${e?.message}`);
      if (!marketStats) {
        return Response.json({ error: "AI 분석 서버가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해주세요. (사용 횟수는 차감되지 않았습니다)", ...(diag ? { debug: diag } : {}) }, { status: 502 });
      }
      llm = null;
      result = {};
    }

    // 원 단위 자동 변환
    const toMan = (v) => (v && v >= 10000 ? Math.round(v / 10000) : v);
    const depToMan = (v) => (v && v >= 1000000 ? Math.round(v / 10000) : v); // 보증금 1만(만원) = 1억원은 정상값
    if (result.avgRent >= 10000) result.avgRent = toMan(result.avgRent);
    result.avgDeposit = depToMan(result.avgDeposit);
    if (result.rentRange) {
      result.rentRange.min = toMan(result.rentRange.min);
      result.rentRange.max = toMan(result.rentRange.max);
    }
    if (result.depositRange) {
      result.depositRange.min = depToMan(result.depositRange.min);
      result.depositRange.max = depToMan(result.depositRange.max);
    }

    // 비교 물건은 실거래 샘플만 보여준다. 샘플이 없으면 모델이 지어낸 "인근 유사 매물"을 내보내지 않는다 (가짜 매물 금지)
    result.comparables = marketStats?.samples?.length ? marketStats.samples : [];

    // 실거래 통계가 있으면 금액은 모델 값이 아니라 계산값을 쓴다
    if (marketStats) {
      result.rentRange = { min: marketStats.p25, max: marketStats.p75, unit: "만원/월" };
      result.avgRent = marketStats.median;
      result.rentPerPy = marketStats.avgRentPerPy;
      result.avgAreaPy = marketStats.avgAreaPy;
      if (marketStats.isEstimatedFromSales) { result.avgDeposit = null; result.depositRange = null; } // 보증금은 역산할 근거가 없다
      else if (marketStats.medDep) { result.avgDeposit = marketStats.medDep; result.depositRange = { min: marketStats.depP25, max: marketStats.depP75, unit: "만원" }; }
    }
    result.marketPosition = pos?.label ?? null;
    result.marketPositionScore = pos?.score ?? 0;
    result.positionNote = pos ? null
      : marketStats?.isEstimatedFromSales ? "매매가 역산이라 판정하지 않음"
      : !marketStats || (myRent && areaPyeong) ? "비교할 실거래 부족" : "월세·면적 입력 시 비교";

    // 메타데이터 추가
    result.address = address;
    result.propertyType = propertyType;
    result.analysisDate = new Date().toLocaleDateString("ko-KR");
    result.hasRealData = !!marketStats;
    result.marketStats = marketStats;
    result.rawStats = marketStats ? {
      avgRentPerPy: marketStats.avgRentPerPy,
      avgAreaPy: marketStats.avgAreaPy,
      median: marketStats.median,
      medDep: marketStats.medDep,
      count: marketStats.count,
    } : null;
    result.dataNote = marketStats
      ? (marketStats.isEstimatedFromSales
          ? `${propertyType}는 월세 실거래가 공개되지 않아, 최근 3개월 ${marketStats.source} ${marketStats.count}건${marketStats.basis ? `(${marketStats.basis})` : ""}의 평당 매매가 × ${areaPyeong}평 × 연 ${(marketStats.salesData.yieldRate * 100).toFixed(1)}%로 역산했습니다. 보증금 없이 전부 월세로 받는 경우의 값입니다. 수익률은 ${propertyType === "상가" ? SHOP_YIELD_SOURCE + "한 값" : "공식 통계가 없어 가정한 값"}입니다.${marketStats.basement ? " 표본은 지상 거래라 지하는 이보다 낮은 것이 보통입니다." : ""}`
          : `국토부 전월세 실거래 최근 3개월 ${marketStats.count}건${marketStats.similarArea ? ` — ${areaPyeong}평과 비슷한 면적(±30%)만` : ""}, 평균 ${marketStats.avgAreaPy}평`)
      : null;

    result.engine = llm?.provider ?? null; // null = AI 설명 없이 실거래 계산만
    if (diag) result.debug = diag;

    // 3. 성공한 분석만 사용량 기록 (로그인 유저) — 실패·오류는 차감하지 않음
    if (quota && llm) {
      const now = new Date();
      const { error: usageErr } = await admin().from("ai_usage").insert({
        user_id: quota.user.id, feature: "aiPricing", year: now.getFullYear(), month: now.getMonth() + 1, used_at: now.toISOString(),
      });
      if (usageErr) console.error("[ai-pricing] ai_usage insert failed:", usageErr.message);
      result.usage = { used: quota.used + 1, limit: quota.limit };
    }

    return Response.json(result);
  } catch (err) {
    console.error("임대료 분석 오류:", err.message);
    return Response.json({ error: "분석 오류: " + err.message }, { status: 500 });
  }
}
