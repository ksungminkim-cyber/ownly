// 부동산 보유세 계산 (재산세 + 종합부동산세)
//
// 기준 연도: 2026년 과세분 (지방세법 시행령 §109, 종합부동산세법 §8·§9·§13·§14, 시행령 §2의4 — 2026-12 확인)
// 2026-12-02 국회를 통과한 종부세 개정(실거주 1주택 공제 14억 등)은 2027년분부터라 여기에는 반영하지 않았다.
// 단위: 만원
//
// ⚠️ 미반영 항목 (정확한 신고는 반드시 세무사·홈택스로 확인):
//   · 농어촌특별세 (종부세의 20%)
//   · 도시지역분 (재산세의 0.14% 가산)
//   · 지방교육세 (재산세의 20% 가산)
//   · 세부담상한제 (전년 대비 105~150% 한도)
//   · 1세대1주택 고령자 공제 (60세 이상 20~40%)
//   · 장기보유공제 (5년 이상 20~50%)
//   · 종부세에서 빼 주는 재산세 상당액 (종부세법 §9③)
//   · 1세대1주택 재산세 특례세율
//   · 신축감면, 임대주택 등록사업자 감면 등 정책 감면
//
// 따라서 이 계산기는 "대략적인 보유세 부담을 가늠하기 위한 참고용"이며,
// 실제 고지서 금액과 차이가 날 수 있습니다.

export const HOLDING_TAX_BASIS_YEAR = "2026";
export const HOLDING_TAX_DISCLAIMER =
  "본 계산은 2026년 과세 기준 참고용 추정치입니다. 농어촌특별세·도시지역분·지방교육세·세부담상한제와 종부세의 재산세 중복분 공제·고령자·장기보유 공제는 반영되지 않았고, 주택이 여러 채면 재산세는 주택별로 매겨져 실제보다 높게 나올 수 있으니 실제 신고는 홈택스 또는 세무사 검증을 받으세요.";

// ─── 재산세 (지방세) ───

/**
 * 주택 재산세 계산
 * 과세표준 = 시가표준액(공시가격) × 공정시장가액비율 (60%, 1세대1주택은 2026년 43~45%)
 * 4구간 누진세율
 */
export function calcHousingPropertyTax(publicPrice, is1Home = false) {
  if (!publicPrice || publicPrice <= 0) return 0;
  const ratio = !is1Home ? 0.6 : publicPrice <= 30000 ? 0.43 : publicPrice <= 60000 ? 0.44 : 0.45;
  const base = Math.round(publicPrice * ratio);
  let tax = 0;
  if (base <= 6000) {
    tax = base * 0.001;
  } else if (base <= 15000) {
    tax = 6 + (base - 6000) * 0.0015;
  } else if (base <= 30000) {
    tax = 19.5 + (base - 15000) * 0.0025;
  } else {
    tax = 57 + (base - 30000) * 0.004;
  }
  return Math.round(tax);
}

/**
 * 건축물(상가) 재산세
 * 과세표준 = 시가표준액 × 70%
 * 일반 0.25%
 */
export function calcCommercialPropertyTax(publicPrice) {
  if (!publicPrice || publicPrice <= 0) return 0;
  const base = Math.round(publicPrice * 0.7);
  return Math.round(base * 0.0025);
}

/**
 * 토지 재산세 (별도합산)
 * 과세표준 = 공시가 × 70%
 * 3구간: 2억/10억
 */
export function calcLandPropertyTaxSeparate(publicPrice) {
  if (!publicPrice || publicPrice <= 0) return 0;
  const base = Math.round(publicPrice * 0.7);
  let tax = 0;
  if (base <= 20000) {
    tax = base * 0.002;
  } else if (base <= 100000) {
    tax = 40 + (base - 20000) * 0.003;
  } else {
    tax = 280 + (base - 100000) * 0.004;
  }
  return Math.round(tax);
}

// ─── 종합부동산세 (국세) ───

/**
 * 주택 종합부동산세
 * 과세표준 = (공시가 합계 − 공제) × 60% — 공제를 먼저 뺀다 (종부세법 §8①).
 * 예전엔 공시가×60% 에서 공제를 빼 세액이 실제보다 적게 나왔다 (2026-12-16 수정)
 * 1세대1주택자: 12억 공제 / 다주택자: 9억 공제
 * 7구간 누진세율 (2026년 과세분)
 */
export function calcHousingComprehensiveTax({
  publicPriceSum,    // 보유 주택 공시가 합계
  is1Home = false,   // 1세대1주택자 여부
  is3Plus = false,   // 3주택 이상 (조정대상지역 포함)
}) {
  if (!publicPriceSum || publicPriceSum <= 0) return { tax: 0, base: 0, exemption: 0 };
  const exemption = is1Home ? 120000 : 90000; // 12억 또는 9억
  const base = Math.round(Math.max(0, publicPriceSum - exemption) * 0.6);
  if (base === 0) return { tax: 0, base: 0, exemption };

  // 세율 (2026년 과세분)
  const RATES_NORMAL = [
    { upTo: 30000,  rate: 0.005, base: 0    },   // 3억 이하
    { upTo: 60000,  rate: 0.007, base: 150  },   // 3~6억
    { upTo: 120000, rate: 0.010, base: 360  },   // 6~12억
    { upTo: 250000, rate: 0.013, base: 960  },   // 12~25억
    { upTo: 500000, rate: 0.015, base: 2650 },   // 25~50억
    { upTo: 940000, rate: 0.020, base: 6400 },   // 50~94억
    { upTo: Infinity, rate: 0.027, base: 15200 },// 94억 초과
  ];
  const RATES_HEAVY = [
    { upTo: 30000,  rate: 0.005, base: 0     },
    { upTo: 60000,  rate: 0.007, base: 150   },
    { upTo: 120000, rate: 0.010, base: 360   },
    { upTo: 250000, rate: 0.020, base: 960   },
    { upTo: 500000, rate: 0.030, base: 3560  },
    { upTo: 940000, rate: 0.040, base: 11060 },
    { upTo: Infinity, rate: 0.050, base: 28660 },
  ];
  const rates = is3Plus ? RATES_HEAVY : RATES_NORMAL;
  let tax = 0;
  for (const r of rates) {
    if (base <= r.upTo) {
      const excess = base - (rates[rates.indexOf(r) - 1]?.upTo || 0);
      tax = r.base + excess * r.rate;
      break;
    }
  }
  return { tax: Math.round(tax), base, exemption };
}

/**
 * 토지 종합부동산세 (별도합산)
 * 과세표준 = (공시지가 합계 − 80억) × 100% (시행령 §2의4②)
 * 200억 이하 0.5% · 200~400억 0.6% · 400억 초과 0.7% 누진 (§14④)
 */
export function calcLandComprehensiveTax(publicPriceSum) {
  if (!publicPriceSum || publicPriceSum <= 0) return { tax: 0, base: 0, exemption: 800000 };
  const exemption = 800000; // 80억
  const base = Math.max(0, publicPriceSum - exemption);
  if (base === 0) return { tax: 0, base: 0, exemption };
  const tax = Math.min(base, 2000000) * 0.005 + Math.max(0, Math.min(base, 4000000) - 2000000) * 0.006 + Math.max(0, base - 4000000) * 0.007;
  return { tax: Math.round(tax), base, exemption };
}

// ─── 종합 보유세 계산 ───

export function calcTotalHoldingTax({
  housingPriceSum = 0,
  commercialPriceSum = 0,
  landPriceSum = 0,
  is1Home = false,
  is3Plus = false,
  isJointOwnership = false,
}) {
  // 재산세는 명의와 무관하게 합산 과세
  const housingPropertyTax = calcHousingPropertyTax(housingPriceSum, is1Home);
  const commercialPropertyTax = calcCommercialPropertyTax(commercialPriceSum);
  const landPropertyTax = calcLandPropertyTaxSeparate(landPriceSum);

  // 종부세는 인별 과세이므로 부부공동명의일 때는 각 1/2씩 보유한 것으로
  // 분리 계산해 두 사람의 세액을 합산하는 것이 실제 세법에 가깝습니다.
  // (단순 50% 감면 가정은 부정확하므로 사용하지 않습니다.)
  let housingComprehensive, landComprehensive;
  if (isJointOwnership) {
    const halfHousing = Math.round(housingPriceSum / 2);
    const halfLand = Math.round(landPriceSum / 2);
    // 공동명의는 각자 9억 공제 — 1세대1주택 12억 공제는 한 사람 명의이거나 특례를 신청한 경우에만 (그때는 단독 명의로 계산)
    const hOwner = calcHousingComprehensiveTax({ publicPriceSum: halfHousing, is1Home: false, is3Plus });
    const lOwner = calcLandComprehensiveTax(halfLand);
    housingComprehensive = {
      tax: hOwner.tax * 2,
      base: hOwner.base * 2,
      exemption: hOwner.exemption * 2,
    };
    landComprehensive = {
      tax: lOwner.tax * 2,
      base: lOwner.base * 2,
      exemption: lOwner.exemption * 2,
    };
  } else {
    housingComprehensive = calcHousingComprehensiveTax({ publicPriceSum: housingPriceSum, is1Home, is3Plus });
    landComprehensive = calcLandComprehensiveTax(landPriceSum);
  }

  const housingCompFinal = housingComprehensive.tax;
  const landCompFinal = landComprehensive.tax;

  const totalProperty = housingPropertyTax + commercialPropertyTax + landPropertyTax;
  const totalComprehensive = housingCompFinal + landCompFinal;
  const grandTotal = totalProperty + totalComprehensive;

  return {
    propertyTax: {
      housing: housingPropertyTax,
      commercial: commercialPropertyTax,
      land: landPropertyTax,
      total: totalProperty,
    },
    comprehensiveTax: {
      housing: housingCompFinal,
      housingDetail: housingComprehensive,
      land: landCompFinal,
      landDetail: landComprehensive,
      total: totalComprehensive,
    },
    grandTotal,
    meta: {
      basisYear: HOLDING_TAX_BASIS_YEAR,
      disclaimer: HOLDING_TAX_DISCLAIMER,
      jointOwnershipMode: isJointOwnership ? "명의별 1/2 분할 합산" : "단독 명의",
    },
  };
}
