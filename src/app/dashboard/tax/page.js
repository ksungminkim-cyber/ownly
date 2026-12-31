"use client"; import { useState, useMemo } from "react"; import { useRouter } from "next/navigation"; import { SectionLabel } from "../../../components/shared"; import { C } from "../../../lib/constants"; import { isVatSeparate } from "../../../lib/rent"; import { vatPeriods, vatSummary, VAT_DEEMED_RATE } from "../../../lib/vat"; import { useApp } from "../../../context/AppContext"; import PlanGate from "../../../components/PlanGate"; import HoldingTaxTab from "../../../components/HoldingTaxTab"; import SeparateTaxCompare from "../../../components/SeparateTaxCompare"; const TAX_BRACKETS = [ { limit: 1400, rate: 0.06, base: 0 }, { limit: 5000, rate: 0.15, base: 84 }, { limit: 8800, rate: 0.24, base: 624 }, { limit: 15000, rate: 0.35, base: 1536 }, { limit: 30000, rate: 0.38, base: 3706 }, { limit: 50000, rate: 0.40, base: 9406 }, { limit: Infinity, rate: 0.42, base: 17406 } ]; function calcIncomeTaxCorrect(income) { if (income <= 0) return 0; if (income <= 1400) return Math.round(income * 0.06); if (income <= 5000) return Math.round(84 + (income - 1400) * 0.15); if (income <= 8800) return Math.round(624 + (income - 5000) * 0.24); if (income <= 15000) return Math.round(1536 + (income - 8800) * 0.35); if (income <= 30000) return Math.round(3706 + (income - 15000) * 0.38); if (income <= 50000) return Math.round(9406 + (income - 30000) * 0.40); if (income <= 100000) return Math.round(17406 + (income - 50000) * 0.42); return Math.round(38406 + (income - 100000) * 0.45); } function effectiveRate(tax, income) { if (!income) return 0; return ((tax / income) * 100).toFixed(1); } export default function TaxPage() { return <PlanGate feature="tax"><TaxContent /></PlanGate>; }

// ✅ 토지 임대 세금 시뮬레이터 컴포넌트
function LandTaxTab({ tenants }) {
  const router = useRouter();
  const landTenants = tenants.filter(t => (t.p_type || t.pType) === "토지");

  // 토지 기본 입력
  const [landType, setLandType] = useState("나대지"); // 나대지 | 농지 | 임야 | 대지
  const [publicPrice, setPublicPrice] = useState(""); // 공시지가 (만원)
  const [area, setArea] = useState(""); // 면적 (㎡)
  const [annualRentLand, setAnnualRentLand] = useState(""); // 연 임대료 (만원)
  const [otherIncome, setOtherIncome] = useState(""); // 임대 외 소득
  const [isFarmer, setIsFarmer] = useState(false); // 농업인 여부
  const [holdingYears, setHoldingYears] = useState(""); // 보유 기간

  const LAND_TYPES = [
    { id: "나대지", label: "나대지", desc: "건물 없는 도시지역 토지", vatRequired: false, exemption: false },
    { id: "농지", label: "농지", desc: "농업진흥지역 내 전·답", vatRequired: false, exemption: true },
    { id: "임야", label: "임야", desc: "산지·산림", vatRequired: false, exemption: true },
    { id: "대지", label: "대지", desc: "건축물 부지", vatRequired: false, exemption: false },
  ];

  const pub = Number(publicPrice) || 0;
  const areaVal = Number(area) || 0;
  const rent = Number(annualRentLand) || 0;
  const other = Number(otherIncome) || 0;
  const holding = Number(holdingYears) || 0;

  // 1. 논·밭을 작물 생산에 이용하게 하고 받는 임대료는 비과세 (소득세법 제12조 제2호 가목). 임야·나대지·대지는 해당 없음
  const hasExemption = landType === "농지" && isFarmer;
  const taxableRent = hasExemption ? 0 : rent;

  // 2. 종합소득세 — 임대료 때문에 늘어나는 세금만 본다 (임대 외 소득의 세금은 임대와 무관하게 내는 돈)
  const withLocal = (v) => { const t = calcIncomeTaxCorrect(v); return t + Math.round(t * 0.1); };
  const finalIncomeTax = Math.max(0, withLocal(taxableRent + other) - withLocal(other));

  // ⚠️ 종합부동산세 / 재산세 등 보유세는 별도 '보유세' 탭에서 모든 자산 통합 계산
  //    (이전엔 여기에 토지분 계산이 있었으나 보유세 탭과 중복되어 분리)

  // 3. 총 세금 (토지 임대 소득세만)
  const totalTax = finalIncomeTax;
  const afterTaxRent = rent - totalTax;

  // 6. 실효 수익률
  const yieldRate = pub > 0 ? ((rent / pub) * 100).toFixed(2) : null;
  const afterTaxYield = pub > 0 && afterTaxRent > 0 ? ((afterTaxRent / pub) * 100).toFixed(2) : null;

  const cardStyle = { background: "#fff", border: "1px solid #ebe9e3", borderRadius: 12, padding: "14px 16px" };
  const labelStyle = { fontSize: 10, color: "#8a8a9a", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 6 };

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>

        {/* 왼쪽: 입력 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

          {/* 토지 유형 */}
          <div style={cardStyle}>
            <p style={labelStyle}>토지 유형</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {LAND_TYPES.map(lt => (
                <button key={lt.id} onClick={() => setLandType(lt.id)} style={{ padding: "10px 12px", borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer", border: `2px solid ${landType === lt.id ? "#0d9488" : "#ebe9e3"}`, background: landType === lt.id ? "rgba(13,148,136,0.08)" : "transparent", color: landType === lt.id ? "#0d9488" : "#8a8a9a", textAlign: "left" }}>
                  <div>{lt.label}</div>
                  <div style={{ fontSize: 10, fontWeight: 400, color: "#a0a0b0", marginTop: 2 }}>{lt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 기본 정보 */}
          <div style={cardStyle}>
            <p style={labelStyle}>토지 기본 정보</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                { label: "공시지가 합계 (만원)", val: publicPrice, set: setPublicPrice, ph: "예: 50000 (5억)" },
                { label: "면적 (㎡)", val: area, set: setArea, ph: "예: 330" },
                { label: "연 임대료 (만원)", val: annualRentLand, set: setAnnualRentLand, ph: "예: 1200" },
                { label: "임대 외 소득 (만원/년)", val: otherIncome, set: setOtherIncome, ph: "근로소득 등" },
                { label: "보유 기간 (년)", val: holdingYears, set: setHoldingYears, ph: "예: 5" },
              ].map(({ label, val, set, ph }) => (
                <div key={label}>
                  <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 600, marginBottom: 4 }}>{label}</p>
                  <input type="number" value={val} onChange={e => set(e.target.value)} placeholder={ph} style={{ width: "100%", padding: "9px 12px", fontSize: 13, color: "#1a2744", background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 9, outline: "none", boxSizing: "border-box" }} />
                </div>
              ))}

              {landType === "농지" && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: "rgba(13,148,136,0.06)", borderRadius: 9, border: "1px solid rgba(13,148,136,0.2)", cursor: "pointer" }} onClick={() => setIsFarmer(!isFarmer)}>
                  <div style={{ width: 20, height: 20, borderRadius: 5, border: `2px solid ${isFarmer ? "#0d9488" : "#d0d0d0"}`, background: isFarmer ? "#0d9488" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {isFarmer && <span style={{ color: "#fff", fontSize: 13, fontWeight: 900 }}>✓</span>}
                  </div>
                  <div>
                    <p style={{ fontSize: 12, fontWeight: 700, color: "#0d9488", margin: 0 }}>작물 재배용으로 빌려준 논·밭</p>
                    <p style={{ fontSize: 11, color: "#8a8a9a", margin: 0 }}>이 임대료는 소득세 비과세 (소득세법 제12조)</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 세입자 연동 */}
          {landTenants.length > 0 && (
            <div style={cardStyle}>
              <p style={labelStyle}>등록된 토지 세입자</p>
              {landTenants.map(t => (
                <div key={t.id} style={{ display: "flex", justifyContent: "space-between", padding: "7px 0", borderBottom: "1px solid #f0efe9" }}>
                  <span style={{ fontSize: 13, color: "#1a2744" }}>{t.name}</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#0d9488" }}>{((t.rent||0)*12).toLocaleString()}만원/년</span>
                </div>
              ))}
              <button onClick={() => setAnnualRentLand(String(landTenants.reduce((s,t) => s+(t.rent||0)*12, 0)))} style={{ marginTop: 10, width: "100%", padding: "8px", borderRadius: 9, background: "rgba(13,148,136,0.08)", border: "1px solid rgba(13,148,136,0.2)", color: "#0d9488", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                ↑ 세입자 임대료 자동 입력
              </button>
            </div>
          )}
        </div>

        {/* 오른쪽: 결과 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>

          {/* 수익률 */}
          {pub > 0 && rent > 0 && (
            <div style={{ background: "rgba(13,148,136,0.06)", border: "1.5px solid rgba(13,148,136,0.25)", borderRadius: 14, padding: "18px 20px" }}>
              <p style={labelStyle}>임대 수익률</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <p style={{ fontSize: 11, color: "#8a8a9a", marginBottom: 4 }}>세전 수익률</p>
                  <p style={{ fontSize: 26, fontWeight: 900, color: "#0d9488" }}>{yieldRate}%</p>
                  <p style={{ fontSize: 11, color: "#8a8a9a" }}>연 {rent.toLocaleString()}만원 ÷ 공시가</p>
                </div>
                <div>
                  <p style={{ fontSize: 11, color: "#8a8a9a", marginBottom: 4 }}>세후 수익률</p>
                  <p style={{ fontSize: 26, fontWeight: 900, color: afterTaxRent > 0 ? "#0d9488" : C.rose }}>{afterTaxYield || "—"}%</p>
                  <p style={{ fontSize: 11, color: "#8a8a9a" }}>세금 차감 후 순수익</p>
                </div>
              </div>
            </div>
          )}

          {/* 세금 내역 (토지 임대 소득세) */}
          <div style={cardStyle}>
            <p style={labelStyle}>토지 임대 소득세</p>
            <div style={{ padding: "12px 0", borderBottom: "1px solid #f0efe9" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                <span style={{ fontSize: 14, color: "#1a2744", fontWeight: 700 }}>임대료로 늘어나는 소득세 (지방소득세 포함)</span>
                <span style={{ fontSize: 16, fontWeight: 800, color: finalIncomeTax > 0 ? C.rose : C.emerald }}>{finalIncomeTax.toLocaleString()}만원</span>
              </div>
              <p style={{ fontSize: 12, color: finalIncomeTax === 0 ? C.emerald : "#8a8a9a" }}>
                {hasExemption ? "논·밭 작물 생산 임대료 비과세 적용" : rent > 0 ? `임대료 대비 ${((finalIncomeTax / rent) * 100).toFixed(1)}% · 임대 외 소득의 세금은 제외` : "연 임대료를 입력하면 계산됩니다"}
              </p>
            </div>
          </div>

          {/* 보유세는 보유세 탭에서 안내 */}
          <div style={{ background: "rgba(91,79,207,0.05)", border: "1px solid rgba(91,79,207,0.2)", borderRadius: 12, padding: "14px 16px" }}>
            <p style={{ fontSize: 12, fontWeight: 800, color: "#5b4fcf", marginBottom: 6 }}>토지 보유세는 별도 탭에서</p>
            <p style={{ fontSize: 12, color: "#6a6a7a", lineHeight: 1.6 }}>
              <b>재산세 + 종합부동산세(토지분)</b>는 모든 자산을 통합 합산하는<br/>
              <b style={{ color: "#5b4fcf" }}>보유세 탭</b>에서 정확하게 계산됩니다.<br/>
              본 탭은 토지 <b>임대 소득세</b> 및 농지·임야 감면 분석에 집중합니다.
            </p>
          </div>

          {/* 총 세금 + 세후 수입 */}
          <div style={{ background: "#fff", border: "1px solid rgba(13,148,136,0.3)", borderRadius: 16, padding: "20px 22px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
              <div>
                <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, marginBottom: 6 }}>총 납부 세액 추정</p>
                <p style={{ fontSize: 28, fontWeight: 900, color: C.rose }}>{totalTax.toLocaleString()}만원</p>
              </div>
              <div style={{ textAlign: "right" }}>
                <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, marginBottom: 6 }}>세후 임대 수입</p>
                <p style={{ fontSize: 28, fontWeight: 900, color: afterTaxRent >= 0 ? "#0d9488" : C.rose }}>{afterTaxRent.toLocaleString()}만원</p>
              </div>
            </div>
            {pub > 0 && (
              <div style={{ background: "rgba(255,255,255,0.6)", borderRadius: 10, padding: "10px 12px" }}>
                <p style={{ fontSize: 12, color: "#1a2744", fontWeight: 700, marginBottom: 2 }}>보유 vs 매각 참고</p>
                <p style={{ fontSize: 11, color: "#8a8a9a", lineHeight: 1.6 }}>
                  현재 공시가 {pub.toLocaleString()}만원 기준 세전 수익률 {yieldRate || "—"}% →
                  시중금리(연 4~5%)와 비교해 보유 가치를 판단하세요.
                  {holding > 5 && " 5년 이상 보유로 장기보유특별공제 대상일 수 있습니다."}
                </p>
              </div>
            )}
          </div>

          {/* 감면 안내 */}
          {(landType === "농지" || landType === "임야") && (
            <div style={{ background: "rgba(13,148,136,0.05)", border: "1px solid rgba(13,148,136,0.2)", borderRadius: 12, padding: "14px 16px" }}>
              <p style={{ fontSize: 12, fontWeight: 800, color: "#0d9488", marginBottom: 8 }}>농지·임야 주요 감면 제도</p>
              {[
                { title: "자경 농지 양도세 감면", desc: "8년 이상 재촌·자경 시 양도세 100% 감면 (1년 1억 · 5년 2억 한도)" },
                { title: "농지 취득세 감면", desc: "농업인의 농지 취득 시 50% 감면" },
                { title: "종부세 분리과세", desc: "농지·임야는 종부세 종합합산 배제" },
                { title: "임야 재산세 감면", desc: "보전산지 등 일부 임야 재산세 50% 감면" },
              ].map(({ title, desc }) => (
                <div key={title} style={{ padding: "7px 0", borderBottom: "1px solid rgba(13,148,136,0.1)" }}>
                  <p style={{ fontSize: 12, fontWeight: 700, color: "#0d9488", marginBottom: 2 }}>✓ {title}</p>
                  <p style={{ fontSize: 11, color: "#8a8a9a" }}>{desc}</p>
                </div>
              ))}
            </div>
          )}

          <div style={{ background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 12, padding: "12px 14px" }}>
            <p style={{ fontSize: 11, color: "#8a8a9a", lineHeight: 1.7 }}>본 시뮬레이션은 참고용 추정치입니다. 토지 세금은 용도·지목·지역·보유기간에 따라 복잡하게 달라집니다. 정확한 계산은 세무사 상담을 권장합니다.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TaxContent() { const { tenants, repairs, ledger, payments } = useApp(); const router = useRouter(); const [tab, setTab] = useState("income"); const vatP = vatPeriods(); const [period, setPeriod] = useState(vatP.defaultKey); /* 부가세 과세기간 — 신고하는 달(1월·7월)에는 직전 기간이 먼저 보인다 */ const [deductions, setDeductions] = useState({ insurance: "", repair: "", interest: "", depreciation: "", other: "" }); const [otherIncome, setOtherIncome] = useState(""); const [useDeemed, setUseDeemed] = useState(false); const currentYear = new Date().getFullYear(); const [taxYear, setTaxYear] = useState(() => (new Date().getMonth() >= 5 ? currentYear : currentYear - 1)); const filingYear = taxYear + 1; const setD = (k, v) => setDeductions((d) => ({ ...d, [k]: v })); const commercialTenants = tenants.filter((t) => t.p_type === "상가" || t.pType === "상가"); const allTenants = tenants.filter((t) => t.status !== "공실" && t.status !== "퇴거"); /* 공실의 기대 월세는 수입이 아님 */ const monthlyTotal = allTenants.reduce((s, t) => s + (Number(t.rent) || 0), 0); const annualRent = monthlyTotal * 12; const totalDeductAmt = Object.values(deductions).reduce((s, v) => s + (Number(v) || 0), 0); const otherIncomeAmt = Number(otherIncome) || 0;
  // 필요경비 자동 집계: repairs + ledger
  const thisYearRepairs = (repairs||[]).filter(r => r.date?.startsWith(String(taxYear))).reduce((s, r) => s + (Number(r.cost) || 0), 0);
  const thisYearInterest = (ledger||[]).filter(l => l.type === "expense" && (l.category === "대출이자" || l.category === "이자비용") && l.date?.startsWith(String(taxYear))).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const thisYearInsurance = (ledger||[]).filter(l => l.type === "expense" && l.category === "보험료" && l.date?.startsWith(String(taxYear))).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const ledgerSum = (cats) => (ledger||[]).filter(l => l.type === "expense" && cats.includes(l.category) && l.date?.startsWith(String(taxYear))).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const thisYearRepairAll = Math.max(thisYearRepairs, ledgerSum(["수리비"])); // 수리 이력은 장부에도 자동 기록되므로 더하지 않고 큰 쪽
  const thisYearOther = ledgerSum(["관리비", "광고비", "기타지출"]); // "세금" 항목은 소득세처럼 경비가 아닌 것이 섞일 수 있어 자동으로 넣지 않는다
  const autoFillAll = () => setDeductions(d => ({ ...d, repair: String(thisYearRepairAll), interest: String(thisYearInterest), insurance: String(thisYearInsurance), other: String(thisYearOther) }));
  // 간주임대료: 주택 3채 이상 + 보증금 합계 3억 초과분 × 3.1% × 60%
  const housingTenants = allTenants.filter(t => (t.p_type || t.pType) === "주거");
  const housingDepositSum = housingTenants.reduce((s, t) => s + (Number(t.deposit || t.dep) || 0), 0);
  const deemedBase = Math.max(0, housingDepositSum - 30000); // 만원 단위, 3억=30000만원
  const deemedRentAmt = useDeemed && housingTenants.length >= 3 ? Math.round(deemedBase * 0.031 * 0.6) : 0;
  const taxableIncome = Math.max(0, annualRent + otherIncomeAmt + deemedRentAmt - totalDeductAmt); const incomeTax = calcIncomeTaxCorrect(taxableIncome); const localTax = Math.round(incomeTax * 0.1); const totalTax = incomeTax + localTax; const otherOnlyTax = otherIncomeAmt > 0 ? Math.round(calcIncomeTaxCorrect(otherIncomeAmt) * 1.1) : 0; /* 임대소득이 없어도 내는 세금 (소득세+지방소득세) */ const rentTax = Math.max(0, totalTax - otherOnlyTax); const afterTax = annualRent - rentTax; const vatTenants = commercialTenants;
  // 부가세: "부가세 별도" 상가는 월세가 공급가액이고 세입자가 10%를 따로 낸다. 그 외 상가는 받는 월세에 부가세가 들어 있다고 보고(일반과세자) 월세 ÷ 1.1 을 공급가액으로 계산
  const vatSupplyOf = (t) => { const r = Number(t.rent) || 0; return isVatSeparate(t) ? r : r / 1.1; };
  // 과세기간별 계산(부가세 탭)은 lib/vat.js — 계약 시작일 이후 납부일만 세고 보증금 간주임대료를 더한다
  const vatPeriod = vatP.list.find((p) => p.key === period) || vatP.list[1]; const vat = vatSummary(vatTenants, vatPeriod);
  // 연간 요약은 종합소득세 탭과 같은 "현재 월세 × 12개월" 가정 — 지금 임대 중인 상가만, 간주임대료 1년치 포함
  const vatActive = vatTenants.filter((t) => t.status !== "공실" && t.status !== "퇴거"); const vatAnnual = Math.round(vatActive.reduce((s, t) => s + vatSupplyOf(t) * 12 + (Number(t.dep) || 0) * VAT_DEEMED_RATE, 0) * 0.1);
  const vatOnTop = Math.round(vatActive.filter(isVatSeparate).reduce((s, t) => s + (Number(t.rent) || 0), 0) * 12 * 0.1); /* 세입자에게 월세와 별도로 받는 부가세 (연) */
  const eRate = effectiveRate(incomeTax, taxableIncome); const numStyle = (v, color = C.text) => ({ fontSize: 22, fontWeight: 800, color }); const card = (label, value, color, sub) => ( <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "18px 20px" }}> <p style={{ fontSize: 10, color: "#8a8a9a", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 8 }}>{label}</p> <p style={numStyle(value, color)}>{value}</p> {sub && <p style={{ fontSize: 11, color: "#8a8a9a", marginTop: 4 }}>{sub}</p>} </div> ); const inp = (key, ph) => ( <input type="number" value={deductions[key]} onChange={(e) => setD(key, e.target.value)} placeholder={ph} style={{ width: "100%", padding: "10px 13px", fontSize: 13, color: "#1a2744", background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 9, outline: "none", boxSizing: "border-box" }} /> ); const lbl = (txt, hint) => ( <div style={{ marginBottom: 7 }}> <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase" }}>{txt}</p> {hint && <p style={{ fontSize: 11, color: "#8a8a9a", marginTop: 2 }}>{hint}</p>} </div> ); const bracketLabel = (income) => { if (income <= 1400) return "6%"; if (income <= 5000) return "15%"; if (income <= 8800) return "24%"; if (income <= 15000) return "35%"; if (income <= 30000) return "38%"; if (income <= 50000) return "40%"; if (income <= 100000) return "42%"; return "45%"; }; return ( <div className="page-in page-padding" style={{ padding: "36px 40px", maxWidth: 980 }}> <div style={{ marginBottom: 22 }}> <SectionLabel>TAX SIMULATION</SectionLabel> <h1 style={{ fontSize: 24, fontWeight: 800, color: "#1a2744" }}>세금 시뮬레이터</h1> <p style={{ fontSize: 13, color: "#8a8a9a", marginTop: 3 }}>{taxYear}년 귀속 ({filingYear}년 5월 신고) · 현재 월세 × 12개월 기준 · 참고용 추정치 (실제 세무사 상담 권장)</p> <div style={{ display: "flex", gap: 6, marginTop: 10 }}>{[currentYear - 1, currentYear].map((y) => ( <button key={y} onClick={() => setTaxYear(y)} className={`chip ${taxYear === y ? "is-active" : ""}`}>{y}년 귀속</button> ))}</div> </div> {tenants.length > 0 && ( <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 22 }}> {[ { label: "주거 임대", count: tenants.filter((t) => (t.p_type || t.pType) === "주거").length, color: "#1a2744", tags: ["종합소득세", "주택임대소득세", "건보료 추가부과"], tip: "연 2천만원 이하 분리과세 선택 가능" }, { label: "상가 임대", count: tenants.filter((t) => (t.p_type || t.pType) === "상가").length, color: "#e8960a", tags: ["종합소득세", "부가가치세(10%)", "사업자 등록 필수"], tip: "간이과세 vs 일반과세 선택에 따라 세부담 차이" }, { label: "토지 임대", count: tenants.filter((t) => (t.p_type || t.pType) === "토지").length, color: "#0d9488", tags: ["종합소득세", "종합부동산세 검토", "농지/임야 감면 확인"], tip: "토지 용도·지목에 따라 감면 혜택 다름" }, ].map(({ label, count, color, tags, tip }) => ( <div key={label} style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 13, padding: "14px 16px" }}> <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10 }}> <div> <p style={{ fontSize: 12, fontWeight: 800, color }}>{label}</p> <p style={{ fontSize: 10, color: "#8a8a9a" }}>{count}건 등록</p> </div> </div> <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}> {tags.map((t) => ( <span key={t} style={{ fontSize: 10, fontWeight: 700, color, background: `${color}15`, padding: "2px 8px", borderRadius: 5, display: "inline-block", width: "fit-content" }}>{t}</span> ))} </div> <p style={{ fontSize: 10, color: "#8a8a9a", lineHeight: 1.5, borderTop: `1px solid ${color}15`, paddingTop: 8 }}>{tip}</p> </div> ))} </div> )} <div style={{ display: "flex", gap: 8, marginBottom: 24, flexWrap: "wrap" }}> {[{ k: "income", l: "종합소득세" }, { k: "rental", l: "분리과세 비교·간편장부" }, { k: "vat", l: "부가가치세" }, { k: "holding", l: "보유세 (재산세·종부세)" }, { k: "land", l: "토지 세금" }, { k: "summary", l: "세금 요약" }, { k: "invoice", l: "세무사 연결" }].map((t) => ( <button key={t.k} onClick={() => { if (t.k === "invoice") { router.push("/dashboard/premium/tax-invoice"); } else { setTab(t.k); } }} className={`chip ${tab === t.k ? "is-active" : ""}`} style={{ padding: "8px 14px", fontSize: 13 }}> {t.l} {t.k === "invoice" && <span style={{ fontSize: 9, fontWeight: 800, background: "#c9920a", color: "#fff", padding: "2px 7px", borderRadius: 10, marginLeft: 4 }}>사전 신청</span>} </button> ))} </div>
  {tab === "income" && ( <div className="tax-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}> <div style={{ display: "flex", flexDirection: "column", gap: 16 }}> <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "18px 20px" }}> <p style={{ fontSize: 11, color: "#1a2744", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase", marginBottom: 14 }}>임대 수입 (자동 계산)</p> {allTenants.length === 0 ? ( <p style={{ fontSize: 13, color: "#8a8a9a" }}>등록된 세입자가 없습니다</p> ) : allTenants.map((t) => ( <div key={t.id} style={{ display: "flex", justifyContent: "space-between", padding: "7px 0", borderBottom: "1px solid #ebe9e3" }}> <span style={{ fontSize: 13, color: "#1a2744" }}>{t.name} <span style={{ fontSize: 11, color: "#8a8a9a" }}>({t.addr})</span></span> <span style={{ fontSize: 13, fontWeight: 700, color: "#0fa573" }}>{(t.rent * 12).toLocaleString()}만원/년</span> </div> ))} <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10 }}> <span style={{ fontSize: 13, fontWeight: 700, color: "#1a2744" }}>연간 임대 수입 합계</span> <span style={{ fontSize: 15, fontWeight: 800, color: "#1a2744" }}>{annualRent.toLocaleString()}만원</span> </div> </div> <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "18px 20px" }}> <p style={{ fontSize: 11, color: "#e8960a", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase", marginBottom: 12 }}>임대 외 소득 (만원/년)</p> <input type="number" value={otherIncome} onChange={(e) => setOtherIncome(e.target.value)} placeholder="근로소득, 사업소득 등" style={{ width: "100%", padding: "10px 13px", fontSize: 13, color: "#1a2744", background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 9, outline: "none", boxSizing: "border-box" }} />{housingTenants.length >= 3 && (<div style={{ marginTop: 12, padding: "10px 12px", background: "rgba(232,150,10,0.06)", border: "1px solid rgba(232,150,10,0.2)", borderRadius: 9 }}><label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}><input type="checkbox" checked={useDeemed} onChange={(e) => setUseDeemed(e.target.checked)} style={{ marginTop: 2 }} /><div style={{ flex: 1 }}><p style={{ fontSize: 12, fontWeight: 700, color: "#1a2744", marginBottom: 3 }}>간주임대료 포함</p><p style={{ fontSize: 10, color: "#8a8a9a", lineHeight: 1.6 }}>주택 3채 이상 + 보증금 3억 초과 시 적용. (보증금 합계 - 3억) × 3.1% × 60% ≈ {deemedRentAmt.toLocaleString()}만원/년</p></div></label></div>)} </div> <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "18px 20px" }}> <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}><p style={{ fontSize: 11, color: "#0fa573", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase" }}>필요경비 공제 (만원/년)</p>{(thisYearRepairAll + thisYearInterest + thisYearInsurance + thisYearOther) > 0 && <button onClick={autoFillAll} style={{ fontSize: 10, fontWeight: 700, color: "#5b4fcf", background: "rgba(91,79,207,0.1)", border: "1px solid rgba(91,79,207,0.3)", padding: "4px 10px", borderRadius: 6, cursor: "pointer" }}>{taxYear}년 장부에서 채우기</button>}</div> <div style={{ display: "flex", flexDirection: "column", gap: 11 }}> {[ { k: "insurance", label: "보험료", hint: "화재보험 등" }, { k: "repair", label: "수선비", hint: "수리·보수비용" }, { k: "interest", label: "이자 비용", hint: "대출이자" }, { k: "depreciation", label: "감가상각비", hint: "건물 감가상각" }, { k: "other", label: "기타 경비", hint: "관리비·광고비 등" }, ].map(({ k, label, hint }) => ( <div key={k}>{lbl(label, hint)}{inp(k, "0")}</div> ))} <div style={{ borderTop: "1px solid #ebe9e3", paddingTop: 10, display: "flex", justifyContent: "space-between" }}> <span style={{ fontSize: 13, color: "#8a8a9a" }}>총 공제액</span> <span style={{ fontSize: 14, fontWeight: 700, color: "#0fa573" }}>{totalDeductAmt.toLocaleString()}만원</span> </div> </div> </div> </div> <div style={{ display: "flex", flexDirection: "column", gap: 14 }}> <div className="tax-cards" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}> {card("과세표준", taxableIncome.toLocaleString() + "만원", C.text, "임대+기타소득 - 공제")} {card("적용 세율 구간", bracketLabel(taxableIncome), C.amber, "한계세율")} {card("종합소득세", incomeTax.toLocaleString() + "만원", C.rose, `과세표준 대비 ${eRate}%`)} {card("지방소득세", localTax.toLocaleString() + "만원", C.amber, "소득세의 10%")} </div> <div style={{ background: `linear-gradient(135deg,${C.rose}18,${C.purple}18)`, border: `1px solid ${C.rose}30`, borderRadius: 16, padding: "22px" }}> <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 10 }}>총 납부 세액 추정</p> <p style={{ fontSize: 32, fontWeight: 900, color: "#e8445a" }}>{totalTax.toLocaleString()}만원</p> <p style={{ fontSize: 13, color: "#8a8a9a", marginTop: 6 }}>세후 임대 수입: <span style={{ color: "#0fa573", fontWeight: 700 }}>{afterTax.toLocaleString()}만원/년</span></p> {otherOnlyTax > 0 && <p style={{ fontSize: 11, color: "#8a8a9a", marginTop: 4, lineHeight: 1.6 }}>임대 외 소득만 있을 때의 세금 {otherOnlyTax.toLocaleString()}만원을 뺀, 임대소득으로 늘어나는 세금 {rentTax.toLocaleString()}만원 기준입니다.</p>} </div>  <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "18px 20px" }}> <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 14 }}>소득세 세율 구간</p> {[ { range: "~1,400만원", rate: 6, limit: 1400 }, { range: "~5,000만원", rate: 15, limit: 5000 }, { range: "~8,800만원", rate: 24, limit: 8800 }, { range: "~1.5억원", rate: 35, limit: 15000 }, { range: "~3억원", rate: 38, limit: 30000 }, { range: "~5억원", rate: 40, limit: 50000 }, { range: "~10억원", rate: 42, limit: 100000 }, { range: "10억원 초과", rate: 45, limit: Infinity }, ].map(({ range, rate, limit }) => { const isActive = taxableIncome > 0 && ( limit === 1400 ? taxableIncome <= 1400 : limit === 5000 ? taxableIncome > 1400 && taxableIncome <= 5000 : limit === 8800 ? taxableIncome > 5000 && taxableIncome <= 8800 : limit === 15000 ? taxableIncome > 8800 && taxableIncome <= 15000 : limit === 30000 ? taxableIncome > 15000 && taxableIncome <= 30000 : limit === 50000 ? taxableIncome > 30000 && taxableIncome <= 50000 : taxableIncome > 50000 ); return ( <div key={range} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #ebe9e3" }}> <div style={{ width: 8, height: 8, borderRadius: 2, background: isActive ? C.rose : "#ebe9e3", flexShrink: 0 }} /> <span style={{ fontSize: 12, color: isActive ? C.text : C.muted, flex: 1, fontWeight: isActive ? 700 : 400 }}>{range}</span> <span style={{ fontSize: 13, fontWeight: 700, color: isActive ? C.rose : C.muted }}>{rate}%</span> </div> ); })} </div> <div style={{ background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 12, padding: "14px 16px" }}> <p style={{ fontSize: 12, color: "#8a8a9a", lineHeight: 1.7 }}>본 시뮬레이션은 <strong style={{ color: "#1a2744" }}>참고용 추정치</strong>입니다.<br />주택 수, 기준시가, 분리과세 여부 등에 따라 실제 세액이 달라질 수 있습니다.<br />정확한 세금 신고는 세무사 상담을 권장합니다.</p> </div> </div> </div> )}
  {tab === "rental" && <SeparateTaxCompare tenants={tenants} payments={payments} ledger={ledger} repairs={repairs} />}
  {tab === "vat" && ( <div style={{ maxWidth: 640 }}> <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}> {vatP.list.map((p) => ( <button key={p.key} onClick={() => setPeriod(p.key)} className={`chip ${period === p.key ? "is-active" : ""}`}>{p.label}</button> ))} </div> <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "22px", marginBottom: 16 }}> <p style={{ fontSize: 11, color: "#e8960a", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase", marginBottom: 14 }}>과세 대상 (상가 임대) · {vatPeriod.label}</p> {vatTenants.length === 0 ? ( <p style={{ fontSize: 13, color: "#8a8a9a" }}>등록된 상가 세입자가 없습니다</p> ) : vat.rows.map(({ t, months, deemed, supply }) => ( <div key={t.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "9px 0", borderBottom: "1px solid #ebe9e3" }}> <div style={{ minWidth: 0 }}> <p style={{ fontSize: 13, color: "#1a2744", margin: 0 }}>{t.name} <span style={{ fontSize: 11, color: "#8a8a9a" }}>({t.addr})</span></p> <p style={{ fontSize: 11, color: "#8a8a9a", margin: "2px 0 0" }}>{supply > 0 ? `월세 ${months}개월${months < 6 ? " (계약 기간만 계산)" : ""}${deemed > 0 ? ` · 보증금 간주임대료 ${deemed.toLocaleString()}만원` : ""}` : "이 기간에는 임대 기록이 없습니다"}</p> </div> <span className="num" style={{ fontSize: 13, fontWeight: 700, color: "#1a2744", whiteSpace: "nowrap", textAlign: "right" }}>{supply.toLocaleString()}만원 <span style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 600 }}>{isVatSeparate(t) ? "부가세 별도" : "부가세 포함으로 계산"}</span></span> </div> ))} </div> <div className="dash-grid-3" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 16 }}> {card("공급가액", vat.supply.toLocaleString() + "만원", C.text, `월세 ${vat.rentSupply.toLocaleString()} + 간주임대료 ${vat.deemed.toLocaleString()}`)} {card("부가세율", "10%", C.amber, "일반과세자")} {card("매출 부가세", vat.vat.toLocaleString() + "만원", C.rose, "매입세액 공제 전")} </div> <div style={{ background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 12, padding: "14px 16px" }}> <p style={{ fontSize: 12, color: "#8a8a9a", lineHeight: 1.7 }}><strong style={{ color: "#1a2744" }}>{vatPeriod.label} 확정신고: {vatPeriod.due}까지</strong><br />월세는 지금 등록된 금액으로, 납부일이 계약 시작일 이후인 달만 셉니다. 기간 중에 월세가 바뀌었거나 아직 지나지 않은 달이 있으면 실제와 다를 수 있습니다.<br />보증금은 간주임대료(보증금 × 임대 일수 × 정기예금이자율 {(VAT_DEEMED_RATE * 100).toFixed(1)}% ÷ 365)를 공급가액에 더했습니다. 이 부분의 부가세는 세금계산서를 발급하지 않고 보통 임대인이 부담합니다.<br />&ldquo;부가세 별도&rdquo;로 등록한 상가는 월세를 공급가액으로, 그 외 상가는 받는 월세에 부가세가 포함된 것으로 보고 계산합니다 (물건 수정에서 변경).<br />관리비, 매입세액 공제(수리비 등), 간이과세·면세 여부는 반영하지 않은 참고용 추정치입니다. 실제 신고는 홈택스·세무사 확인이 필요합니다.</p> </div> </div> )}
  {/* 보유세 (재산세 + 종합부동산세) */}
  {tab === "holding" && <HoldingTaxTab tenants={tenants} />}
  {/* 토지 세금 탭 */}
  {tab === "land" && <LandTaxTab tenants={tenants} />}
  {tab === "summary" && ( <div style={{ maxWidth: 640 }}> <div style={{ background: "#ffffff", border: "1px solid #ebe9e3", borderRadius: 16, overflow: "hidden", marginBottom: 16 }}> <div style={{ padding: "18px 22px", borderBottom: "1px solid #ebe9e3", background: "#f8f7f4" }}> <p style={{ fontSize: 13, fontWeight: 700, color: "#1a2744" }}>연간 세금 요약</p> </div> {[ { l: "연간 임대 수입", v: annualRent.toLocaleString() + "만원", c: C.emerald }, { l: "필요경비 공제", v: "- " + totalDeductAmt.toLocaleString() + "만원", c: C.amber }, { l: "과세표준", v: taxableIncome.toLocaleString() + "만원", c: C.text }, { l: "종합소득세", v: "- " + incomeTax.toLocaleString() + "만원", c: C.rose }, { l: "지방소득세", v: "- " + localTax.toLocaleString() + "만원", c: C.rose }, { l: "부가가치세 (연간 납부)", v: "- " + vatAnnual.toLocaleString() + "만원", c: C.rose }, ...(vatOnTop > 0 ? [{ l: "세입자에게 별도로 받는 부가세", v: "+ " + vatOnTop.toLocaleString() + "만원", c: C.emerald }] : []), ...(otherOnlyTax > 0 ? [{ l: "임대 외 소득분 세금 (제외)", v: "+ " + otherOnlyTax.toLocaleString() + "만원", c: C.text }] : []), ].map(({ l, v, c }) => ( <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "14px 22px", borderBottom: "1px solid #ebe9e3" }}> <span style={{ fontSize: 13, color: "#8a8a9a" }}>{l}</span> <span style={{ fontSize: 14, fontWeight: 700, color: c }}>{v}</span> </div> ))} <div style={{ display: "flex", justifyContent: "space-between", padding: "18px 22px", background: "#f8f7f4" }}> <span style={{ fontSize: 14, fontWeight: 800, color: "#1a2744" }}>실수령 추정</span> <span style={{ fontSize: 18, fontWeight: 900, color: "#0fa573" }}>{(annualRent + vatOnTop - rentTax - vatAnnual).toLocaleString()}만원</span> </div> </div> <div style={{ background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 12, padding: "14px 16px" }}> <p style={{ fontSize: 12, color: "#8a8a9a", lineHeight: 1.7 }}>본 요약은 <strong style={{ color: "#1a2744" }}>단순 추정치</strong>이며 실제 세액과 다를 수 있습니다.<br />종합소득세 신고: 매년 5월 / 부가세 신고: 1월·7월</p> </div> <div style={{ background: "linear-gradient(135deg,rgba(26,39,68,0.04),rgba(15,165,115,0.04))", border: "1px solid #e0ede8", borderRadius: 14, padding: "18px 20px" }}> <p style={{ fontSize: 12, fontWeight: 800, color: "#1a2744", marginBottom: 12 }}>세금 신고 전 체크리스트</p> <div style={{ display: "flex", flexDirection: "column", gap: 8 }}> {[ { icon: "💰", text: "수금 현황 확인", sub: "미납 세입자 없는지 최종 점검", page: "/dashboard/payments" }, { icon: "📋", text: "리포트 출력", sub: "연간 수입·지출 내역 PDF 저장", page: "/dashboard/reports" }, { icon: "📨", text: "내용증명 발송", sub: "미납 세입자 법적 대응 준비", page: "/dashboard/certified" }, ].map(({ icon, text, sub, page }) => ( <div key={text} onClick={() => router.push(page)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", background: "#fff", borderRadius: 10, border: "1px solid #ebe9e3", cursor: "pointer" }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#1a2744"; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#ebe9e3"; }}> <span style={{ fontSize: 18 }}>{icon}</span> <div style={{ flex: 1 }}> <p style={{ fontSize: 12, fontWeight: 700, color: "#1a2744" }}>{text}</p> <p style={{ fontSize: 10, color: "#8a8a9a" }}>{sub}</p> </div> <span style={{ fontSize: 12, color: "#a0a0b0" }}>→</span> </div> ))} </div> </div> </div> )}
</div> ); }
