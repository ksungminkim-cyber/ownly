// 보유세 계산·정책 매칭·갱신 안내문 검사 — node scripts/test-tax-policy.mjs
import assert from "assert";
import { calcHousingComprehensiveTax, calcLandComprehensiveTax, calcHousingPropertyTax, calcTotalHoldingTax } from "../src/lib/holdingTax.js";
import { matchPolicies, POLICIES } from "../src/lib/policies.js";
import { renewalCapText } from "../src/lib/rent.js";

let n = 0;
const ok = (name, a, b) => { assert.deepStrictEqual(a, b, name); n++; };
// 종부세: (합계 − 공제) × 60% (단위 만원)
ok("2주택 20억", calcHousingComprehensiveTax({ publicPriceSum: 200000, year: "2026" }).tax, 420);
ok("1주택 15억", calcHousingComprehensiveTax({ publicPriceSum: 150000, is1Home: true, year: "2026" }).tax, 90);
ok("1주택 12억 이하 0", calcHousingComprehensiveTax({ publicPriceSum: 120000, is1Home: true, year: "2026" }).tax, 0);
ok("토지 100억", calcLandComprehensiveTax(1000000).tax, 1000);
ok("토지 380억 누진", calcLandComprehensiveTax(3800000).tax, 10000 + 6000);
ok("1주택 공동명의 18억 = 각 9억 공제", calcTotalHoldingTax({ housingPriceSum: 180000, is1Home: true, isJointOwnership: true, year: "2026" }).comprehensiveTax.housing, 0);
ok("1주택 재산세 5억 44%", calcHousingPropertyTax(50000, true), Math.round(19.5 + 7000 * 0.0025));
// 2027년 과세분 — 법률 제22153호 (§7 문턱, §8 공제, §9 세율, 공정시장가액비율 70%)
const h27 = (o) => calcHousingComprehensiveTax({ year: "2027", ...o });
ok("27 1주택 거주 15억: (15−14)×70%×0.5%", h27({ publicPriceSum: 150000, is1Home: true, residencePrice: 150000 }).tax, 35);
ok("27 1주택 비거주 14억: 문턱 이하 0", h27({ publicPriceSum: 140000, is1Home: true }).tax, 0);
ok("27 1주택 비거주 15억: 12억만 공제", h27({ publicPriceSum: 150000, is1Home: true }).tax, 105);
ok("27 2주택 20억 비거주: 공제 4억", h27({ publicPriceSum: 200000 }).tax, 1036);
ok("27 2주택 20억 중 10억 거주: 공제 6.5억", h27({ publicPriceSum: 200000, residencePrice: 100000 }).exemption, 65000);
ok("27 2주택 20억 중 10억 거주: 세액", h27({ publicPriceSum: 200000, residencePrice: 100000 }).tax, Math.round(360 + 34500 * 0.013));
ok("27 다주택 합계 9억: 문턱 이하 0", h27({ publicPriceSum: 90000 }).tax, 0);
ok("27 2주택 30억 비거주: 12억 초과 1.5%", h27({ publicPriceSum: 300000 }).tax, 2070);
ok("27 3주택 30억 비거주: 12억 초과 2.0%", h27({ publicPriceSum: 300000, is3Plus: true }).tax, 2380);
ok("27 2주택 94억 초과 누적세액", h27({ publicPriceSum: 40000 + 1000000 / 0.7 }).tax, 19970 + Math.round(60000 * 0.035));
const t27 = (o) => calcTotalHoldingTax({ year: "2027", ...o });
ok("27 공동명의 1주택 거주 18억: 각 9억 문턱 이하", t27({ housingPriceSum: 180000, is1Home: true, isJointOwnership: true, residencePrice: 180000 }).comprehensiveTax.housing, 0);
ok("27 공동명의 1주택 비거주 20억: 각 6억 공제", t27({ housingPriceSum: 200000, is1Home: true, isJointOwnership: true }).comprehensiveTax.housing, 280);
ok("27 공동명의 1주택 거주 30억: 각 9억 공제", t27({ housingPriceSum: 300000, is1Home: true, isJointOwnership: true, residencePrice: 300000 }).comprehensiveTax.housing, 468);
ok("27 공동명의 2주택 20억 중 10억 거주: 각 6.5억 공제", t27({ housingPriceSum: 200000, isJointOwnership: true, residencePrice: 100000 }).comprehensiveTax.housingDetail.exemption, 130000);
ok("기본 연도는 2027", calcTotalHoldingTax({ housingPriceSum: 200000 }).meta.basisYear, "2027");
ok("재산세 주택별 계산: 5억 2채", t27({ housingPriceSum: 100000, housingPrices: [50000, 50000] }).propertyTax.housing, 114);
ok("재산세 합계 계산(주택별 값 없음): 10억", t27({ housingPriceSum: 100000 }).propertyTax.housing, 177);

const ids = (ts) => matchPolicies(ts).map(m => m.item.id);
const shop = { pType: "상가", sub: "상가", addr: "서울 강남구 언주로114길 9", rent: 300, dep: 3000, maintenance: 20, end_date: "2025-01-01" };
ok("상가 임대인에게는 상가 항목만", ids([shop]), ["shop-fee", "shop-renewal", "shop-vat", "public-price-2027"]);
ok("관리비·만료 조건 없으면 빠짐", ids([{ ...shop, maintenance: 0, end_date: "2099-01-01" }]), ["shop-vat", "public-price-2027"]);
ok("빌라에는 허가구역 아파트 항목 없음", ids([{ pType: "주거", sub: "빌라", addr: "서울 마포구", rent: 50 }]).includes("tohuh"), false);
ok("항목 id 중복 없음", new Set(POLICIES.flatMap(p => p.items.map(i => i.id))).size, POLICIES.flatMap(p => p.items).length);

ok("주거 안내문", renewalCapText({ pType: "주거" }).startsWith("주택임대차보호법"), true);
ok("상가 기준 이내", renewalCapText(shop).startsWith("상가건물"), true);
ok("상가 기준 초과", renewalCapText({ pType: "상가", dep: 50000, rent: 500 }), "");
console.log(`${n} passed`);
