// 보유세 계산·정책 매칭·갱신 안내문 검사 — node scripts/test-tax-policy.mjs
import assert from "assert";
import { calcHousingComprehensiveTax, calcLandComprehensiveTax, calcHousingPropertyTax, calcTotalHoldingTax } from "../src/lib/holdingTax.js";
import { matchPolicies, POLICIES } from "../src/lib/policies.js";
import { renewalCapText } from "../src/lib/rent.js";

let n = 0;
const ok = (name, a, b) => { assert.deepStrictEqual(a, b, name); n++; };
// 종부세: (합계 − 공제) × 60% (단위 만원)
ok("2주택 20억", calcHousingComprehensiveTax({ publicPriceSum: 200000 }).tax, 420);
ok("1주택 15억", calcHousingComprehensiveTax({ publicPriceSum: 150000, is1Home: true }).tax, 90);
ok("1주택 12억 이하 0", calcHousingComprehensiveTax({ publicPriceSum: 120000, is1Home: true }).tax, 0);
ok("토지 100억", calcLandComprehensiveTax(1000000).tax, 1000);
ok("토지 380억 누진", calcLandComprehensiveTax(3800000).tax, 10000 + 6000);
ok("1주택 공동명의 18억 = 각 9억 공제", calcTotalHoldingTax({ housingPriceSum: 180000, is1Home: true, isJointOwnership: true }).comprehensiveTax.housing, 0);
ok("1주택 재산세 5억 44%", calcHousingPropertyTax(50000, true), Math.round(19.5 + 7000 * 0.0025));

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
