// 부동산 보유세 계산 (재산세 + 종합부동산세)
//
// 기준 연도: 2027년 과세분(과세기준일 2027-06-01)이 기본, 2026년 과세분도 비교용으로 계산한다. 단위: 만원
//  · 2026년: 지방세법 시행령 §109, 종합부동산세법 §8·§9·§13·§14, 시행령 §2의4 (2026-12 확인)
//  · 2027년 종부세: 법률 제22153호(2026-12-22 공포, 2027-01-01 시행) — 국가법령정보센터 조문으로 확인 (2026-12-31)
//      §7 납세의무 문턱: 1세대1주택 14억 · 그 외 개인 9억
//      §8 공제: 1세대1주택 거주 14억/비거주 12억 · 공동명의 1주택 거주 각 9억/비거주 각 6억 · 그 외 4억 + 5억 × 거주주택가액 ÷ 주택가액합계
//      §9 세율: 과표 6~12억 1.0% → 1.3%, 2주택 이하 12억 초과 1.5·2.0·2.7·3.5% (3주택 이상은 2.0~5.0% 그대로). 2028년분부터 주택 수 구분 없이 3주택 이상 표로 통일
//      §10의2 공동명의 1주택 특례: 신청하면 "각자 계산한 합계"와 "1세대1주택으로 계산" 중 적은 금액 (세액공제를 반영하지 않아 여기서는 계산하지 않는다)
//  · 2027년에 아직 정해지지 않은 것 (정해지면 아래 상수만 고친다)
//      종부세 주택 공정시장가액비율 — 법정 범위가 70~100%로 바뀌었으나 시행령(§2의4)은 60% 그대로. 법정 하한이자 정부 발표값인 70%로 계산
//      "거주" 판정 기준·거주주택가액 계산방법 — 시행령 위임(§8⑦), 미공포. 사용자가 입력한 대로 계산
//      재산세 1주택 공정시장가액비율 43~45% — 시행령이 2026년분 한정(매년 5~6월 개정). 2026년 값을 그대로 적용
//      재산세 9억 이하 1주택 특례세율 — 원래 반영하지 않는다 (2026-12-28 일몰, 연장 법안 국회 계류)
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

export const HOLDING_TAX_BASIS_YEAR = "2027";
export const HOLDING_TAX_YEARS = ["2027", "2026"];
export const COMPREHENSIVE_FAIR_RATIO = { "2026": 0.6, "2027": 0.7 }; // 종부세 주택분 공정시장가액비율 (2027년은 시행령 개정 전 — 법정 하한)
const NOT_REFLECTED = "농어촌특별세·도시지역분·지방교육세·세부담상한제와 종부세의 재산세 중복분 공제·고령자·장기보유(거주) 세액공제는 반영되지 않았습니다. 실제 세액은 고지서·홈택스 또는 세무사 검증을 받으세요.";
export function holdingTaxDisclaimer(year = HOLDING_TAX_BASIS_YEAR) {
  return String(year) === "2026"
    ? `2026년 과세분 기준 참고용 추정치입니다. ${NOT_REFLECTED}`
    : `2027년 과세분(과세기준일 2027년 6월 1일) 참고용 추정치입니다. 종부세는 2026년 12월 22일 공포된 개정법의 공제·세율을 적용했고, 공정시장가액비율은 법정 하한인 70%로 계산했습니다(시행령 개정 전). 거주 여부는 판정 기준(시행령)이 아직 나오지 않아 입력하신 대로 계산합니다. 재산세의 1주택 공정시장가액비율(43~45%)은 2026년 값을 그대로 썼으며 2027년분은 5~6월에 정해집니다. ${NOT_REFLECTED}`;
}
export const HOLDING_TAX_DISCLAIMER = holdingTaxDisclaimer();

// ─── 재산세 (지방세) ───

/**
 * 주택 재산세 계산
 * 과세표준 = 시가표준액(공시가격) × 공정시장가액비율 (60%, 1세대1주택은 2026년 43~45% — 2027년분은 5~6월 시행령으로 정해져 같은 값을 쓴다)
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

// 주택분 세율표 { upTo: 과표 상한, rate, base: 그 구간 시작까지의 누적세액 }
const RATES = {
  "2026": {
    normal: [
      { upTo: 30000,  rate: 0.005, base: 0    },   // 3억 이하
      { upTo: 60000,  rate: 0.007, base: 150  },   // 3~6억
      { upTo: 120000, rate: 0.010, base: 360  },   // 6~12억
      { upTo: 250000, rate: 0.013, base: 960  },   // 12~25억
      { upTo: 500000, rate: 0.015, base: 2650 },   // 25~50억
      { upTo: 940000, rate: 0.020, base: 6400 },   // 50~94억
      { upTo: Infinity, rate: 0.027, base: 15200 },// 94억 초과
    ],
    heavy: [ // 3주택 이상
      { upTo: 30000,  rate: 0.005, base: 0     },
      { upTo: 60000,  rate: 0.007, base: 150   },
      { upTo: 120000, rate: 0.010, base: 360   },
      { upTo: 250000, rate: 0.020, base: 960   },
      { upTo: 500000, rate: 0.030, base: 3560  },
      { upTo: 940000, rate: 0.040, base: 11060 },
      { upTo: Infinity, rate: 0.050, base: 28660 },
    ],
  },
  "2027": { // 법률 제22153호 §9①
    normal: [ // 2주택 이하
      { upTo: 30000,  rate: 0.005, base: 0    },
      { upTo: 60000,  rate: 0.007, base: 150  },
      { upTo: 120000, rate: 0.013, base: 360  },
      { upTo: 250000, rate: 0.015, base: 1140 },
      { upTo: 500000, rate: 0.020, base: 3090 },
      { upTo: 940000, rate: 0.027, base: 8090 },
      { upTo: Infinity, rate: 0.035, base: 19970 },
    ],
    heavy: [ // 3주택 이상 (2028년분부터는 주택 수와 무관하게 이 표)
      { upTo: 30000,  rate: 0.005, base: 0     },
      { upTo: 60000,  rate: 0.007, base: 150   },
      { upTo: 120000, rate: 0.013, base: 360   },
      { upTo: 250000, rate: 0.020, base: 1140  },
      { upTo: 500000, rate: 0.030, base: 3740  },
      { upTo: 940000, rate: 0.040, base: 11240 },
      { upTo: Infinity, rate: 0.050, base: 28840 },
    ],
  },
};

/**
 * 주택 종합부동산세 (한 사람 몫)
 * 과세표준 = (공시가 합계 − 공제) × 공정시장가액비율 — 공제를 먼저 뺀다 (종부세법 §8①).
 * 예전엔 공시가×60% 에서 공제를 빼 세액이 실제보다 적게 나왔다 (2026-12-16 수정)
 *  2026년: 1세대1주택 12억 · 그 외 9억 공제, 비율 60%
 *  2027년: 문턱(1세대1주택 14억 · 그 외 9억)을 넘을 때만 과세. 공제는 1세대1주택 거주 14억/비거주 12억,
 *          공동명의 1주택(jointOneHome) 거주 9억/비거주 6억, 그 외 4억 + 5억 × 거주주택 비중. 비율 70%
 */
export function calcHousingComprehensiveTax({
  publicPriceSum,      // 보유 주택 공시가 합계 (거주 주택 포함)
  is1Home = false,     // 1세대1주택자 여부
  is3Plus = false,     // 3주택 이상
  year = HOLDING_TAX_BASIS_YEAR,
  residencePrice = 0,  // 그중 본인이 거주하는 주택의 공시가 (2027년 공제 계산용)
  jointOneHome = false,// 부부 공동명의 1주택의 한 사람 몫 (2027년)
}) {
  const y = String(year) === "2026" ? "2026" : "2027";
  const ratio = COMPREHENSIVE_FAIR_RATIO[y];
  if (!publicPriceSum || publicPriceSum <= 0) return { tax: 0, base: 0, exemption: 0, ratio };
  let exemption;
  if (y === "2026") {
    exemption = is1Home ? 120000 : 90000; // 12억 또는 9억
  } else {
    const resident = residencePrice > 0;
    exemption = jointOneHome ? (resident ? 90000 : 60000)
      : is1Home ? (resident ? 140000 : 120000)
      : Math.round(40000 + 50000 * Math.min(1, Math.max(0, residencePrice) / publicPriceSum));
    const threshold = is1Home && !jointOneHome ? 140000 : 90000; // §7 — 문턱 이하는 납세의무 없음
    if (publicPriceSum <= threshold) return { tax: 0, base: 0, exemption, ratio };
  }
  const base = Math.round(Math.max(0, publicPriceSum - exemption) * ratio);
  if (base === 0) return { tax: 0, base: 0, exemption, ratio };

  const rates = RATES[y][is3Plus ? "heavy" : "normal"];
  let tax = 0;
  for (const r of rates) {
    if (base <= r.upTo) {
      const excess = base - (rates[rates.indexOf(r) - 1]?.upTo || 0);
      tax = r.base + excess * r.rate;
      break;
    }
  }
  return { tax: Math.round(tax), base, exemption, ratio };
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
  housingPriceSum = 0,      // 주택 공시가 합계 (본인 거주 주택 포함)
  housingPrices = null,     // 주택별 공시가 배열 — 주면 재산세를 주택별로 계산한다 (재산세는 물건별 과세)
  commercialPriceSum = 0,
  landPriceSum = 0,
  is1Home = false,
  is3Plus = false,
  isJointOwnership = false,
  year = HOLDING_TAX_BASIS_YEAR,
  residencePrice = 0,       // 본인이 거주하는 주택의 공시가 (2027년 종부세 공제)
}) {
  const y = String(year) === "2026" ? "2026" : "2027";
  // 재산세는 명의와 무관하게 물건별 과세 — 주택별 값이 없으면(합계만 입력) 합계로 계산해 여러 채일 때 실제보다 높게 나올 수 있다
  const housingPropertyTax = Array.isArray(housingPrices) && housingPrices.length > 0
    ? housingPrices.reduce((s, p) => s + calcHousingPropertyTax(Number(p) || 0, is1Home), 0)
    : calcHousingPropertyTax(housingPriceSum, is1Home);
  const commercialPropertyTax = calcCommercialPropertyTax(commercialPriceSum);
  const landPropertyTax = calcLandPropertyTaxSeparate(landPriceSum);

  // 종부세는 인별 과세이므로 부부공동명의일 때는 각 1/2씩 보유한 것으로
  // 분리 계산해 두 사람의 세액을 합산하는 것이 실제 세법에 가깝습니다.
  // (단순 50% 감면 가정은 부정확하므로 사용하지 않습니다.)
  let housingComprehensive, landComprehensive;
  if (isJointOwnership) {
    const halfHousing = Math.round(housingPriceSum / 2);
    const halfLand = Math.round(landPriceSum / 2);
    // 2026년: 공동명의는 각자 9억 공제 — 1세대1주택 12억 공제는 한 사람 명의이거나 특례를 신청한 경우에만 (그때는 단독 명의로 계산)
    // 2027년: 공동명의 1주택은 거주 각 9억/비거주 각 6억, 여러 채면 각자 "4억 + 5억 × 거주 비중"
    const hOwner = y === "2026"
      ? calcHousingComprehensiveTax({ publicPriceSum: halfHousing, is1Home: false, is3Plus, year: y })
      : calcHousingComprehensiveTax({ publicPriceSum: halfHousing, is1Home, is3Plus, year: y, residencePrice: residencePrice / 2, jointOneHome: is1Home });
    const lOwner = calcLandComprehensiveTax(halfLand);
    housingComprehensive = {
      tax: hOwner.tax * 2,
      base: hOwner.base * 2,
      exemption: hOwner.exemption * 2,
      ratio: hOwner.ratio,
    };
    // 공동명의 1주택 특례(§10의2, 1세대1주택으로 계산해 적은 쪽 부과)는 넣지 않았다 — 고령자·장기보유 세액공제를 반영하지 않는 한 각자 계산이 항상 같거나 적다
    landComprehensive = {
      tax: lOwner.tax * 2,
      base: lOwner.base * 2,
      exemption: lOwner.exemption * 2,
    };
  } else {
    housingComprehensive = calcHousingComprehensiveTax({ publicPriceSum: housingPriceSum, is1Home, is3Plus, year: y, residencePrice });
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
      basisYear: y,
      disclaimer: holdingTaxDisclaimer(y),
      jointOwnershipMode: isJointOwnership ? "명의별 1/2 분할 합산" : "단독 명의",
    },
  };
}
