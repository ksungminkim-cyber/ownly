// 지역별 실시간 시장 통계 API
// MOLIT 실거래 데이터로 직접 계산 (외부 API 의존 없음)
//   - 임대수익률 (연 임대료 / 매매가)
//   - 평당 매매가
//   - 거래량 추이 (공실 프록시)
//   - 월별 가격 트렌드
// 캐싱: 24시간 ISR + fetch cache

export const runtime = "edge";
import { isRateLimited } from "../../../../lib/ratelimit";
import { LEGAL_CONVERSION_RATE } from "../../../../lib/constants";
import { fetchMolitRows as fetchMolitRowsSafe, expandLawdCd } from "../../../../lib/molitParse";
export const revalidate = 86400; // 24h

const MOLIT_BASE = "http://apis.data.go.kr/1613000/";
const MOLIT_ENDPOINTS = {
  apt_rent:   "RTMSDataSvcAptRent/getRTMSDataSvcAptRent",
  apt_trade:  "RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade",
  offi_rent:  "RTMSDataSvcOffiRent/getRTMSDataSvcOffiRent",
  offi_trade: "RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade",
  villa_rent: "RTMSDataSvcRHRent/getRTMSDataSvcRHRent",
  villa_trade:"RTMSDataSvcRHTrade/getRTMSDataSvcRHTrade",
};

function getKey() {
  return process.env.MOLIT_SERVICE_KEY;
}

function monthsBack(n) {
  const out = [];
  const now = new Date();
  for (let i = 1; i <= n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

async function fetchMolit(type, lawdCd, ym, errs) {
  const key = getKey();
  const path = MOLIT_ENDPOINTS[type];
  if (!key || !path || !lawdCd) return [];
  const urlFor = (cd) => `${MOLIT_BASE}${path}?serviceKey=${encodeURIComponent(key)}&LAWD_CD=${cd}&DEAL_YMD=${ym}&pageNo=1&numOfRows=300&_type=json`;
  // 오류 본문(한도 초과·키 오류·점검)을 "데이터 없음"과 구분 — src/lib/molitParse.js
  // 시 단위 코드(성남시 41130 등)는 구 단위로 풀어 조회·합산
  const local = []; // 시 단위는 구마다 한 번씩 부르므로, 요청(유형·월) 하나당 오류는 한 건으로만 센다
  const parts = await Promise.all(expandLawdCd(lawdCd).map(cd => fetchMolitRowsSafe(urlFor(cd), local, `${type} ${ym}`)));
  if (local.length) errs?.push(local[0]);
  return parts.flat();
}

const SQM_PER_PYEONG = 3.3058;
const sqmToPy = (sqm) => sqm > 0 ? sqm / SQM_PER_PYEONG : 0;
const parseArea = (r) => Number(String(r.excluUseAr || r.totalFloorAr || 0).replace(/,/g, "").trim());
// 국토부 금액 필드는 "10,000" 처럼 콤마가 섞인 문자열 — 그대로 Number() 하면 NaN
const num = (v) => Number(String(v ?? "").replace(/,/g, "").trim()) || 0;
const parsePrice = (r) => Number(String(r.dealAmount || "0").replace(/,/g, "").trim());

function median(nums) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function avg(nums) {
  return nums.length ? Math.round(nums.reduce((s, v) => s + v, 0) / nums.length) : 0;
}

// 보증금을 월세로 환산 (법정 전환율 — lib/constants LEGAL_CONVERSION_RATE)
const CONVERSION_RATE = LEGAL_CONVERSION_RATE / 100;
const depositToMonthly = (deposit) => Math.round(deposit * CONVERSION_RATE / 12);

export async function POST(req) {
  if (isRateLimited(req, "regional", 60)) return Response.json({ error: "요청이 너무 많습니다. 잠시 후 다시 시도해주세요." }, { status: 429 });
  const { lawdCd, propTypes = ["apt", "officetel"] } = await req.json();
  if (!lawdCd) return Response.json({ error: "lawdCd 필수" }, { status: 400 });
  if (!getKey()) return Response.json({ error: "MOLIT_SERVICE_KEY 미설정" }, { status: 500 });

  // 최근 6개월 (수익률·트렌드 계산용)
  const months = monthsBack(6);

  // 유형별 데이터 로딩 (병렬)
  const errs = []; // 국토부 오류(한도 초과·키·점검) — 빈 배열로 삼키면 화면이 "표본 없음"으로 잘못 보여준다
  const tasks = [];
  for (const ym of months) {
    if (propTypes.includes("apt")) {
      tasks.push(fetchMolit("apt_rent", lawdCd, ym, errs).then(rows => ({ type: "apt", kind: "rent", ym, rows })));
      tasks.push(fetchMolit("apt_trade", lawdCd, ym, errs).then(rows => ({ type: "apt", kind: "trade", ym, rows })));
    }
    if (propTypes.includes("officetel")) {
      tasks.push(fetchMolit("offi_rent", lawdCd, ym, errs).then(rows => ({ type: "officetel", kind: "rent", ym, rows })));
      tasks.push(fetchMolit("offi_trade", lawdCd, ym, errs).then(rows => ({ type: "officetel", kind: "trade", ym, rows })));
    }
  }
  const chunks = await Promise.all(tasks);
  // 절반 넘게 실패하면 평균·수익률이 일부 달 표본으로 왜곡되므로 통계를 내지 않고 오류로 돌려준다
  if (errs.length > tasks.length / 2) {
    return Response.json({ error: "국토부 실거래 조회에 실패했습니다. 잠시 후 다시 시도해주세요.", failed: errs.length, sample: errs[0] }, { status: 502 });
  }

  // 유형별 합산
  const byType = {};
  for (const t of propTypes) {
    byType[t] = { rentRows: [], tradeRows: [], monthlyVolume: {} };
  }
  chunks.forEach(({ type, kind, ym, rows }) => {
    const bucket = byType[type];
    if (!bucket) return;
    if (kind === "rent") bucket.rentRows.push(...rows);
    else bucket.tradeRows.push(...rows);
    bucket.monthlyVolume[ym] = (bucket.monthlyVolume[ym] || 0) + rows.length;
  });

  // 유형별 통계 계산
  const result = {};
  for (const type of propTypes) {
    const { rentRows, tradeRows, monthlyVolume } = byType[type];

    // 1) 임대 통계
    const rents = rentRows
      .map(r => ({ rent: num(r.monthlyRent), dep: num(r.deposit), area: parseArea(r) }))
      .filter(x => (x.rent > 0 || x.dep > 0) && x.area > 0);

    // 보증금 환산 포함 월세 (법정 전환율)
    const effectiveMonthly = rents.map(x => x.rent + depositToMonthly(x.dep));
    const avgMonthlyRent = avg(effectiveMonthly);
    const medianMonthlyRent = median(effectiveMonthly);

    // 2) 매매 통계
    const trades = tradeRows
      .map(r => ({ price: parsePrice(r), area: parseArea(r) }))
      .filter(x => x.price > 0 && x.area > 0);
    const avgSalePrice = avg(trades.map(x => x.price));
    const medianSalePrice = median(trades.map(x => x.price));

    // 평당가 (만원/평)
    const pricePerPyeongList = trades.map(x => x.price / sqmToPy(x.area));
    const avgPricePerPyeong = Math.round(avg(pricePerPyeongList));
    const medianPricePerPyeong = Math.round(median(pricePerPyeongList));

    // 평당 월세 (만원/평/월)
    const rentPerPyeongList = rents.filter(x => x.area > 0).map(x => (x.rent + depositToMonthly(x.dep)) / sqmToPy(x.area));
    const avgRentPerPyeong = Math.round(avg(rentPerPyeongList) * 10) / 10;

    // 3) 임대수익률 = 연 임대료 / 매매가 × 100
    // 평당가 vs 평당 월세로 비교 (동일 면적 비교 가능)
    let yieldRate = 0;
    if (avgPricePerPyeong > 0 && avgRentPerPyeong > 0) {
      const annualRentPerPyeong = avgRentPerPyeong * 12;
      yieldRate = Math.round((annualRentPerPyeong / avgPricePerPyeong) * 1000) / 10; // %.1f
    }

    // 4) 거래량 추이 (공실 프록시)
    const sortedMonths = months.slice().sort();
    const recent3 = sortedMonths.slice(-3);
    const prior3 = sortedMonths.slice(-6, -3);
    const sumVolume = (mList) => mList.reduce((s, ym) => s + (monthlyVolume[ym] || 0), 0);
    const recentVol = sumVolume(recent3);
    const priorVol = sumVolume(prior3);
    const volumeChangePct = priorVol > 0
      ? Math.round(((recentVol - priorVol) / priorVol) * 100)
      : 0;

    // 5) 월별 매매 평균가 추이 (최근 6개월)
    const monthlyTradePrice = {};
    tradeRows.forEach(r => {
      const dy = r.dealYear, dm = String(r.dealMonth || "").padStart(2, "0");
      if (!dy || !dm) return;
      const ym = `${dy}${dm}`;
      const price = parsePrice(r);
      if (!monthlyTradePrice[ym]) monthlyTradePrice[ym] = [];
      if (price > 0) monthlyTradePrice[ym].push(price);
    });
    const priceTrend = sortedMonths.map(ym => ({
      ym,
      avgPrice: avg(monthlyTradePrice[ym] || []),
      count: (monthlyTradePrice[ym] || []).length,
    }));

    result[type] = {
      yieldRate,
      avgMonthlyRent,
      medianMonthlyRent,
      avgSalePrice,
      medianSalePrice,
      avgPricePerPyeong,
      medianPricePerPyeong,
      avgRentPerPyeong,
      sampleSize: { rent: rents.length, trade: trades.length },
      transactionVolume: {
        recent: recentVol,
        prior: priorVol,
        changePct: volumeChangePct,
      },
      priceTrend,
    };
  }

  return Response.json({
    lawdCd,
    period: { from: months[months.length - 1], to: months[0] },
    types: result,
    failedRequests: errs.length,
    updatedAt: new Date().toISOString(),
  });
}
