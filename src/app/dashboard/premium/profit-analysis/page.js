"use client"; import { useState, useMemo } from "react"; import { useRouter } from "next/navigation"; import { SectionLabel } from "../../../../components/shared"; import { useApp } from "../../../../context/AppContext"; import PlanGate from "../../../../components/PlanGate";

// ✅ F 컴포넌트 외부 정의 — 리렌더링 시 unmount 방지
function FieldInput({ label, name, placeholder, unit = "만원", icon, value, onChange }) {
  return (
    <div>
      <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase", marginBottom: 7 }}>{label}</p>
      <div style={{ position: "relative" }}>
        {icon && <span style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)", fontSize: 14 }}>{icon}</span>}
        <input
          type="number"
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          style={{ width: "100%", padding: `11px 13px 11px ${icon ? "36px" : "13px"}`, border: "1px solid #ebe9e3", borderRadius: 10, fontSize: 13, color: "#1a2744", background: "#f8f7f4", boxSizing: "border-box" }}
        />
        {unit && <span style={{ position: "absolute", right: 13, top: "50%", transform: "translateY(-50%)", fontSize: 12, color: "#8a8a9a" }}>{unit}</span>}
      </div>
    </div>
  );
}

export default function ProfitAnalysisPage() {
  return <PlanGate feature="profitAnalysis"><ProfitAnalysisContent /></PlanGate>;
}

function ProfitAnalysisContent() {
  const router = useRouter();
  const { tenants } = useApp();
  const [selectedTenant, setSelectedTenant] = useState(null);
  const [form, setForm] = useState({
    buyPrice: "",        // 취득가 (만원)
    currentPrice: "",   // 현재 추정 매각가 (만원)
    loanBalance: "",    // 대출 잔액 (만원)
    holdingYears: "",   // 보유 기간 (년)
    isMain: false,      // 1세대 1주택 여부
    annualRent: "",     // 연간 임대 수입 (만원, 자동 계산 가능)
    annualCost: "",     // 연간 비용 (수리비 등, 만원)
    expectedRentYears: "5", // 향후 임대 예정 기간
    reinvestRate: "3",  // 매각 대금을 굴릴 때의 연 수익률 가정 (%)
  });

  // 선택된 세입자로 자동 채우기
  const fillFromTenant = (t) => {
    setSelectedTenant(t);
    setForm(f => ({
      ...f,
      annualRent: String(Math.round((t.rent || 0) * 12)),
      buyPrice: t.purchase_price ? String(t.purchase_price) : f.buyPrice, // 물건에 입력해 둔 매입가(만원). 보증금으로는 취득가를 추정할 수 없음
    }));
  };

  const calc = useMemo(() => {
    const buy = Number(form.buyPrice) || 0;
    const cur = Number(form.currentPrice) || 0;
    const loan = Number(form.loanBalance) || 0;
    const years = Number(form.holdingYears) || 1;
    const rentYears = Number(form.expectedRentYears) || 5;
    const annualRent = Number(form.annualRent) || 0;
    const annualCost = Number(form.annualCost) || 0;
    const reinvest = Math.max(0, Number(form.reinvestRate) || 0) / 100;
    if (!buy || !cur) return null;

    // ── 양도세 계산 (간이) ──
    // 기본세율(누진공제 방식) + 기본공제 250만원 + 지방소득세 10%. 장기보유특별공제·단기 중과·12억 초과 고가주택은 반영하지 않는다.
    // (예전엔 한계세율을 차익 전체에 곱하고 구간도 한 칸씩 밀려 있어 세액이 크게 과대 계산됐다)
    const taxOn = (g) => {
      if (g <= 0 || (form.isMain && (form.holdingYears === "" || years >= 2))) return 0; // 1세대1주택 2년 보유 비과세 (간이)
      const base = Math.max(0, g - 250);
      const [rate, ded] = base <= 1400 ? [0.06, 0] : base <= 5000 ? [0.15, 126] : base <= 8800 ? [0.24, 576] : base <= 15000 ? [0.35, 1544]
        : base <= 30000 ? [0.38, 1994] : base <= 50000 ? [0.40, 2594] : base <= 100000 ? [0.42, 3594] : [0.45, 6594];
      return Math.round((base * rate - ded) * 1.1);
    };
    const gain = cur - buy; // 양도차익
    const transferTax = taxOn(gain);
    const taxRate = gain > 0 ? transferTax / gain : 0; // 실효세율 (표시용)
    const netSaleGain = gain - transferTax; // 세후 양도차익
    const netSaleProceeds = cur - loan - transferTax; // 실수령액 (대출 상환 후)

    // ── 계속 임대 시 ── 매각과 같은 기준(대출 상환·양도세 후 손에 남는 돈)으로 비교한다.
    // 예전엔 매각은 원금 포함 실수령액, 보유는 차익만 더해 비교해서 결론이 항상 매각 쪽으로 기울었다.
    const annualNet = annualRent - annualCost;
    const rentTotalNet = annualNet * rentYears; // 임대 순수익 합계
    const futureValue = cur * Math.pow(1.03, rentYears); // 3% 상승 가정
    const futureProceeds = futureValue - loan - taxOn(futureValue - buy); // 그때 매각 시 실수령액 (대출 잔액은 그대로라고 가정)
    const holdTotalGain = rentTotalNet + futureProceeds; // 임대 수익 + 그때 매각 실수령액
    const saleFuture = Math.round(netSaleProceeds * Math.pow(1 + reinvest, rentYears)); // 지금 팔고 대금을 같은 기간 굴렸을 때

    // ── 수익률 비교 ──
    const saleROI = buy > 0 ? ((netSaleGain / buy) * 100).toFixed(1) : 0;
    const rentROI = buy > 0 && rentYears > 0 ? ((annualNet / buy) * 100).toFixed(2) : 0;

    return { gain, transferTax, taxRate, netSaleGain, netSaleProceeds, saleFuture, rentYears, reinvestPct: Math.round(reinvest * 1000) / 10, annualNet, rentTotalNet, holdTotalGain, saleROI, rentROI, cur, buy, loan };
  }, [form]);

  const recommendation = useMemo(() => {
    if (!calc) return null;
    const saleScore = calc.saleFuture;
    const basis = `${calc.rentYears}년 뒤 기준 — 매각: 실수령액을 연 ${calc.reinvestPct}%로 운용 ${calc.saleFuture.toLocaleString()}만원 / 보유: 임대 순수익 + 그때 매각 실수령액 ${Math.round(calc.holdTotalGain).toLocaleString()}만원 (연 3% 상승 가정).`;
    const holdScore = calc.holdTotalGain;
    if (holdScore > saleScore * 1.2) return { action: "보유 쪽이 유리", reason: basis, color: "#0fa573", icon: "" };
    if (saleScore > holdScore * 1.2) return { action: "매각 쪽이 유리", reason: basis, color: "#3b5bdb", icon: "" };
    return { action: "차이가 크지 않음", reason: basis + " 두 쪽의 차이가 20% 안쪽입니다. 유동성 필요 여부와 세금 상황을 함께 보세요.", color: "#e8960a", icon: "" };
  }, [calc]);

  // F 컴포넌트는 아래 외부에 정의됨

  return (
    <div className="page-in page-padding" style={{ maxWidth: 960 }}>
      <div style={{ marginBottom: 24 }}>
        <SectionLabel>SELL VS HOLD ANALYSIS</SectionLabel>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: "#1a2744", letterSpacing: "-.4px" }}>팔 것인가 vs 계속 임대할 것인가</h1>
        <p style={{ fontSize: 13, color: "#8a8a9a", marginTop: 3 }}>양도세 계산 · 임대 수익 분석 · 의사결정 지원 — 플러스 플랜</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, alignItems: "start" }}>
        {/* 입력 패널 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* 세입자 연결 */}
          {tenants.length > 0 && (
            <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 16, padding: "18px" }}>
              <p style={{ fontSize: 12, fontWeight: 800, color: "#8a8a9a", letterSpacing: "1px", textTransform: "uppercase", marginBottom: 12 }}>물건 선택 (선택)</p>
              <select onChange={e => { const t = tenants.find(t => t.id === e.target.value); if (t) fillFromTenant(t); }} defaultValue="" style={{ width: "100%", padding: "10px 13px", border: "1px solid #ebe9e3", borderRadius: 10, fontSize: 13, color: "#1a2744", background: "#f8f7f4" }}>
                <option value="">직접 입력</option>
                {tenants.map(t => <option key={t.id} value={t.id}>{t.name} — {t.addr}</option>)}
              </select>
            </div>
          )}

          {/* 매각 정보 */}
          <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 16, padding: "18px" }}>
            <p style={{ fontSize: 12, fontWeight: 800, color: "#3b5bdb", letterSpacing: "1px", textTransform: "uppercase", marginBottom: 14 }}>매각 정보</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <FieldInput label="취득가 (매입가)" name="buyPrice" placeholder="30000" value={form.buyPrice} onChange={e => setForm(f => ({ ...f, buyPrice: e.target.value }))} />
              <FieldInput label="현재 추정 매각가" name="currentPrice" placeholder="45000" value={form.currentPrice} onChange={e => setForm(f => ({ ...f, currentPrice: e.target.value }))} />
              <FieldInput label="대출 잔액" name="loanBalance" placeholder="20000" value={form.loanBalance} onChange={e => setForm(f => ({ ...f, loanBalance: e.target.value }))} />
              <FieldInput label="보유 기간" name="holdingYears" placeholder="3" unit="년" value={form.holdingYears} onChange={e => setForm(f => ({ ...f, holdingYears: e.target.value }))} />
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", padding: "8px 0" }}>
                <div onClick={() => setForm(f => ({ ...f, isMain: !f.isMain }))} style={{ width: 22, height: 22, borderRadius: 6, border: `2px solid ${form.isMain ? "#0fa573" : "#ebe9e3"}`, background: form.isMain ? "#0fa573" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, cursor: "pointer" }}>
                  {form.isMain && <span style={{ color: "#fff", fontSize: 13, fontWeight: 900 }}>✓</span>}
                </div>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 700, color: "#1a2744", margin: 0 }}>1세대 1주택 (2년 이상 보유)</p>
                  <p style={{ fontSize: 11, color: "#8a8a9a", margin: "2px 0 0" }}>비과세 요건 충족 시 양도세 없음</p>
                </div>
              </label>
            </div>
          </div>

          {/* 임대 정보 */}
          <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 16, padding: "18px" }}>
            <p style={{ fontSize: 12, fontWeight: 800, color: "#0fa573", letterSpacing: "1px", textTransform: "uppercase", marginBottom: 14 }}>계속 임대 정보</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <FieldInput label="연간 임대 수입" name="annualRent" placeholder="1440" value={form.annualRent} onChange={e => setForm(f => ({ ...f, annualRent: e.target.value }))} />
              <FieldInput label="연간 비용 (수리비 등)" name="annualCost" placeholder="200" value={form.annualCost} onChange={e => setForm(f => ({ ...f, annualCost: e.target.value }))} />
              <div>
                <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, letterSpacing: ".5px", textTransform: "uppercase", marginBottom: 7 }}>향후 임대 예정 기간</p>
                <div style={{ display: "flex", gap: 8 }}>
                  {["3", "5", "10"].map(y => (
                    <button key={y} onClick={() => setForm(f => ({ ...f, expectedRentYears: y }))} style={{ flex: 1, padding: "9px", borderRadius: 9, fontSize: 13, fontWeight: 700, cursor: "pointer", border: `1.5px solid ${form.expectedRentYears === y ? "#0fa573" : "#ebe9e3"}`, background: form.expectedRentYears === y ? "rgba(15,165,115,0.1)" : "transparent", color: form.expectedRentYears === y ? "#0fa573" : "#8a8a9a" }}>{y}년</button>
                  ))}
                </div>
              </div>
              <FieldInput label="매각 대금 운용 수익률 (가정)" name="reinvestRate" placeholder="3" unit="%/년" value={form.reinvestRate} onChange={e => setForm(f => ({ ...f, reinvestRate: e.target.value }))} />
            </div>
          </div>
        </div>

        {/* 결과 패널 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {!calc ? (
            <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 16, padding: "40px 20px", textAlign: "center" }}>
                            <p style={{ fontSize: 15, fontWeight: 700, color: "#1a2744", marginBottom: 8 }}>취득가와 현재 매각가를 입력하세요</p>
              <p style={{ fontSize: 13, color: "#8a8a9a" }}>양도세 추정과 임대 수익 비교 분석이 자동으로 계산됩니다</p>
            </div>
          ) : (
            <>
              {/* AI 추천 */}
              {recommendation && (
                <div style={{ background: recommendation.color + "10", border: `1.5px solid ${recommendation.color}30`, borderRadius: 16, padding: "18px 20px" }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: 28 }}>{recommendation.icon}</span>
                    <div>
                      <p style={{ fontSize: 11, color: recommendation.color, fontWeight: 800, letterSpacing: "1px", textTransform: "uppercase", margin: "0 0 3px" }}>온리 분석 결과</p>
                      <p style={{ fontSize: 20, fontWeight: 900, color: recommendation.color, margin: 0 }}>{recommendation.action}</p>
                    </div>
                  </div>
                  <p style={{ fontSize: 13, color: "#4a5568", lineHeight: 1.7, margin: 0 }}>{recommendation.reason}</p>
                  <p style={{ fontSize: 11, color: "#8a8a9a", marginTop: 8, margin: 0 }}>※ 간이 계산 결과이며, 정확한 세무 판단은 세무사에게 문의하세요</p>
                </div>
              )}

              {/* 매각 분석 */}
              <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 16, padding: "18px 20px" }}>
                <p style={{ fontSize: 12, fontWeight: 800, color: "#3b5bdb", letterSpacing: "1px", textTransform: "uppercase", marginBottom: 14 }}>즉시 매각 시</p>
                {[
                  { l: "매각가", v: `${calc.cur.toLocaleString()}만원`, c: "#1a2744" },
                  { l: "양도차익", v: `${calc.gain > 0 ? "+" : ""}${calc.gain.toLocaleString()}만원`, c: calc.gain > 0 ? "#e8445a" : "#0fa573" },
                  { l: `양도세 추정 (${(calc.taxRate * 100).toFixed(0)}%)`, v: `-${calc.transferTax.toLocaleString()}만원`, c: "#e8445a" },
                  { l: "대출 상환", v: `-${calc.loan.toLocaleString()}만원`, c: "#8a8a9a" },
                  { l: "세후 실수령액", v: `${calc.netSaleProceeds.toLocaleString()}만원`, c: "#3b5bdb", bold: true },
                  { l: "투자 수익률", v: `${calc.saleROI}%`, c: Number(calc.saleROI) > 0 ? "#0fa573" : "#e8445a", bold: true },
                ].map(row => (
                  <div key={row.l} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #f0efe9" }}>
                    <span style={{ fontSize: 13, color: "#8a8a9a" }}>{row.l}</span>
                    <span style={{ fontSize: 13, fontWeight: row.bold ? 800 : 600, color: row.c }}>{row.v}</span>
                  </div>
                ))}
              </div>

              {/* 계속 임대 분석 */}
              <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 16, padding: "18px 20px" }}>
                <p style={{ fontSize: 12, fontWeight: 800, color: "#0fa573", letterSpacing: "1px", textTransform: "uppercase", marginBottom: 14 }}>{form.expectedRentYears}년 계속 임대 시</p>
                {[
                  { l: "연간 임대 순수익", v: `${calc.annualNet.toLocaleString()}만원/년`, c: "#1a2744" },
                  { l: `${form.expectedRentYears}년 임대 수익 합계`, v: `${calc.rentTotalNet.toLocaleString()}만원`, c: "#0fa573" },
                  { l: "자산가치 상승 추정 (3%/년)", v: `+${Math.round((calc.cur * Math.pow(1.03, Number(form.expectedRentYears)) - calc.cur)).toLocaleString()}만원`, c: "#3b5bdb" },
                  { l: "임대 수익 + 그때 매각 실수령액 (세후)", v: `${Math.round(calc.holdTotalGain).toLocaleString()}만원`, c: "#0fa573", bold: true },
                  { l: "연 임대 수익률", v: `${calc.rentROI}%`, c: Number(calc.rentROI) > 4 ? "#0fa573" : "#e8960a", bold: true },
                ].map(row => (
                  <div key={row.l} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #f0efe9" }}>
                    <span style={{ fontSize: 13, color: "#8a8a9a" }}>{row.l}</span>
                    <span style={{ fontSize: 13, fontWeight: row.bold ? 800 : 600, color: row.c }}>{row.v}</span>
                  </div>
                ))}
              </div>

              <div style={{ background: "rgba(26,39,68,0.04)", borderRadius: 12, padding: "12px 16px" }}>
                <p style={{ fontSize: 11, color: "#8a8a9a", lineHeight: 1.7, margin: 0 }}>
                  ※ 양도세는 기본세율·기본공제 250만원·지방소득세만 반영한 추정값입니다 (장기보유특별공제·단기 중과·고가주택 미반영).<br/>
                  ※ 계속 임대 금액은 대출 잔액이 그대로라고 보고, 기간 뒤 매각했을 때의 세후 실수령액에 임대 순수익을 더한 값입니다.<br/>
                  ※ 자산가치 상승은 연 3% 가정 — 지역에 따라 다를 수 있습니다.<br/>
                  ※ 세무사 상담을 통한 정확한 계산을 권장합니다.
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
