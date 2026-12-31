"use client";
import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp } from "../../../../context/AppContext";
import { LEGAL_CONVERSION_RATE, BOK_BASE_RATE, BOK_BASE_RATE_AS_OF } from "../../../../lib/constants";
import { renewalCapText } from "../../../../lib/rent";
import { compareRentalIncomeTax, RENTAL_TAX_BASIS } from "../../../../lib/rentalIncomeTax";
import { Calculator } from "lucide-react";

const C = {
  navy:"#1a2744", purple:"#5b4fcf", emerald:"#0fa573",
  rose:"#e8445a", amber:"#e8960a",
  surface:"var(--surface)", border:"var(--border)",
  muted:"var(--text-muted)", faint:"var(--surface2)",
};

const TABS = [
  { key:"roi",      label:"수익률 계산기",       plan:"plus" },
  { key:"rent",     label:"임대료 인상 계산기",   plan:"plus" },
  { key:"deposit",  label:"보증금 반환 계산기",   plan:"plus" },
  { key:"vacancy",  label:"공실 손실 계산기",     plan:"plus" },
];

// ── 법정 상한 계산 — 반올림하면 상한을 넘으므로 원 단위로 계산해 버린다 ──
// 상가 전환율 상한 = min(연 12%, 기준금리 × 4.5배) — 상가건물 임대차보호법 제12조 · 시행령 제5조
const SHOP_CONVERSION_RATE = Math.min(12, BOK_BASE_RATE * 4.5);
const toWon = (man) => Math.round((Number(man) || 0) * 10000);
// 증액 한도 5% = 20분의 1 (주택임대차보호법 제7조 ② · 상가건물 임대차보호법 시행령 제4조)
const cap5Won = (man) => Math.floor(toWon(man) / 20);
// 보증금 → 월세 전환 상한(원/월) = 보증금 × 전환율 ÷ 12
const convWon = (depMan, ratePct) => Math.floor(toWon(depMan) * Math.round(ratePct * 1000) / 1200000);
function fmtWon(won) {
  const man = Math.floor(won / 10000), rest = won % 10000;
  if (!man) return `${rest.toLocaleString()}원`;
  return rest ? `${man.toLocaleString()}만 ${rest.toLocaleString()}원` : `${man.toLocaleString()}만원`;
}

// 주택/상가 전환 — 적용 법과 세율 가정이 달라진다
function KindSwitch({ kind, onChange, shopLabel = "상가" }) {
  return (
    <div style={{ display:"flex", gap:6 }}>
      {[["주택","주택"],["상가",shopLabel]].map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`chip ${kind===k ? "is-active" : ""}`} style={{ padding:"5px 12px", fontSize:12 }}>{l}</button>
      ))}
    </div>
  );
}

// 수정 가능한 가정값 한 줄 — 근거를 바로 아래에 적는다
function AssumptionRow({ label, value, setter, unit, step, basis }) {
  return (
    <div style={{ padding:"10px 0", borderTop:`1px solid ${C.border}` }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8 }}>
        <span style={{ fontSize:12, fontWeight:700, color:C.navy }}>{label}</span>
        <div style={{ display:"flex", alignItems:"center", gap:4 }}>
          <input type="number" value={value} min={0} step={step} onChange={e => { const v=Number(e.target.value); if(!isNaN(v)&&v>=0) setter(v); }}
            style={{ width:80, padding:"4px 8px", borderRadius:7, border:`1px solid ${C.border}`, fontSize:13, fontWeight:700, color:C.navy, textAlign:"right", outline:"none", background:"#fff" }} />
          <span style={{ fontSize:12, color:C.muted }}>{unit}</span>
        </div>
      </div>
      <p style={{ fontSize:11, color:C.muted, lineHeight:1.6, marginTop:4 }}>{basis}</p>
    </div>
  );
}

// ── 시나리오 저장/불러오기 (localStorage, 계산기별 최대 10개) ───────────
function loadScenariosFromStorage(calcType) {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`ownly_calc_${calcType}`);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function useScenarios(calcType) {
  const [scenarios, setScenarios] = useState(() => loadScenariosFromStorage(calcType));
  const persist = (next) => {
    setScenarios(next);
    try { localStorage.setItem(`ownly_calc_${calcType}`, JSON.stringify(next)); } catch {}
  };
  const save = (name, data) => {
    const s = { id: Date.now(), name: name || `시나리오 ${scenarios.length + 1}`, data, createdAt: new Date().toISOString() };
    persist([s, ...scenarios].slice(0, 10));
    return s;
  };
  const remove = (id) => persist(scenarios.filter(s => s.id !== id));
  return { scenarios, save, remove };
}

// 내 물건 선택 + 시나리오 저장/불러오기 공통 바
function ScenarioBar({ calcType, state, onLoadProperty, onLoadScenario }) {
  const { tenants } = useApp();
  const { scenarios, save, remove } = useScenarios(calcType);
  const [showSave, setShowSave] = useState(false);
  const [name, setName] = useState("");
  return (
    <div style={{ background: C.faint, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 14px", marginBottom: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
      <span style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: "0.5px", textTransform: "uppercase" }}>🔗 연동</span>
      {tenants.length > 0 && (
        <select defaultValue="" onChange={e => { const t = tenants.find(x => String(x.id) === e.target.value); if (t) { onLoadProperty(t); e.target.value = ""; } }}
          style={{ padding: "6px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#fff", fontSize: 12, fontWeight: 600, color: C.navy, cursor: "pointer" }}>
          <option value="">내 물건에서 불러오기 ▾</option>
          {tenants.map(t => <option key={t.id} value={t.id}>{(t.addr || "").slice(0, 20)} · {t.name || "공실"}</option>)}
        </select>
      )}
      {scenarios.length > 0 && (
        <select defaultValue="" onChange={e => { const s = scenarios.find(x => String(x.id) === e.target.value); if (s) { onLoadScenario(s.data); e.target.value = ""; } }}
          style={{ padding: "6px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#fff", fontSize: 12, fontWeight: 600, color: C.navy, cursor: "pointer" }}>
          <option value="">📂 저장된 시나리오 ({scenarios.length}) ▾</option>
          {scenarios.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <button onClick={() => setShowSave(true)}
        style={{ padding: "6px 12px", borderRadius: 8, border: "none", background: C.navy, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>💾 현재 저장</button>
      {scenarios.length > 0 && (
        <details style={{ fontSize: 11 }}>
          <summary style={{ cursor: "pointer", color: C.muted, fontWeight: 600 }}>관리</summary>
          <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4, maxHeight: 120, overflow: "auto" }}>
            {scenarios.map(s => (
              <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "3px 8px", background: "#fff", borderRadius: 6 }}>
                <span style={{ fontSize: 11, color: C.navy }}>{s.name}</span>
                <button onClick={() => remove(s.id)} style={{ padding: "2px 6px", fontSize: 10, color: C.rose, background: "transparent", border: "none", cursor: "pointer" }}>삭제</button>
              </div>
            ))}
          </div>
        </details>
      )}
      {showSave && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }} onClick={() => setShowSave(false)}>
          <div onClick={e => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, padding: 20, width: 320, display: "flex", flexDirection: "column", gap: 12 }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: C.navy }}>시나리오 이름</p>
            <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="예: 강남 오피스 공실 3개월"
              style={{ padding: "10px 12px", borderRadius: 8, border: `1px solid ${C.border}`, fontSize: 13, outline: "none" }}
              onKeyDown={e => { if (e.key === "Enter") { save(name, state); setName(""); setShowSave(false); } }} />
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setShowSave(false)} style={{ flex: 1, padding: "9px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>취소</button>
              <button onClick={() => { save(name, state); setName(""); setShowSave(false); }}
                style={{ flex: 2, padding: "9px", borderRadius: 8, border: "none", background: C.navy, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>저장</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── 공통 슬라이더 ────────────────────────────────────────────────
function Slider({ label, value, setter, min, max, step=100, unit="만원", tip }) {
  return (
    <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
        <div>
          <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>{label}</span>
          {tip && <span style={{ fontSize:11, color:C.muted, marginLeft:6 }}>{tip}</span>}
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:4 }}>
          <input type="number" value={value} min={min} onChange={e => { const v=Number(e.target.value); if(!isNaN(v)&&v>=0) setter(v); }}
            style={{ width:100, padding:"4px 8px", borderRadius:7, border:`1px solid ${C.border}`, fontSize:13, fontWeight:700, color:C.navy, textAlign:"right", outline:"none", background:"#fff" }} />
          <span style={{ fontSize:12, fontWeight:600, color:C.muted }}>{unit}</span>
        </div>
      </div>
      <input type="range" min={min} max={max} step={step} value={Math.min(value,max)} onChange={e => setter(Number(e.target.value))}
        style={{ width:"100%", accentColor:C.navy, height:4 }} />
      <div style={{ display:"flex", justifyContent:"space-between", marginTop:4 }}>
        <span style={{ fontSize:10, color:C.muted }}>{min.toLocaleString()}</span>
        <span style={{ fontSize:10, color:C.muted }}>{max.toLocaleString()}+</span>
      </div>
    </div>
  );
}

function ResultRow({ label, value, color, bold, separator }) {
  return (
    <>
      {separator && <div style={{ height:1, background:C.border, margin:"8px 0" }} />}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"7px 0" }}>
        <span style={{ fontSize:13, color:C.muted }}>{label}</span>
        <span style={{ fontSize: bold?17:14, fontWeight: bold?900:700, color: color||C.navy }}>{value}</span>
      </div>
    </>
  );
}

// ── 수익률 계산기 ─────────────────────────────────────────────────
// 취득세율 기본 가정 — 주택은 일반세율 1~3%(가액·주택 수에 따라 다름) 중 3%, 상가·토지는 4.6%. 화면에서 수정 가능
const ACQ_RATE_DEFAULT = { "주택": 3, "상가": 4.6 };
function ROICalc() {
  const [price, setPrice] = useState(50000);
  const [rent,  setRent]  = useState(300);
  const [dep,   setDep]   = useState(5000);
  const [loan,  setLoan]  = useState(30000);
  const [rate,  setRate]  = useState(4.5);
  const [kind,  setKind]  = useState("주택"); // 주택 | 상가(토지 포함)
  const [acqRate,     setAcqRate]     = useState(ACQ_RATE_DEFAULT["주택"]);
  const [healthRate,  setHealthRate]  = useState(3.4);
  const [otherIncome, setOtherIncome] = useState(0);
  const changeKind = (k) => { setKind(k); setAcqRate(ACQ_RATE_DEFAULT[k]); };

  const loadProperty = (t) => {
    if (t.dep) setDep(Number(t.dep));
    if (t.rent) setRent(Number(t.rent));
    if (Number(t.purchase_price) > 0) setPrice(Number(t.purchase_price));
    changeKind(t.pType === "상가" || t.pType === "토지" ? "상가" : "주택");
  };
  const loadScenario = (d) => {
    if (d.price !== undefined) setPrice(d.price);
    if (d.rent !== undefined) setRent(d.rent);
    if (d.dep !== undefined) setDep(d.dep);
    if (d.loan !== undefined) setLoan(d.loan);
    if (d.rate !== undefined) setRate(d.rate);
    if (d.kind !== undefined) setKind(d.kind);
    if (d.acqRate !== undefined) setAcqRate(d.acqRate);
    if (d.healthRate !== undefined) setHealthRate(d.healthRate);
    if (d.otherIncome !== undefined) setOtherIncome(d.otherIncome);
  };

  const annualRent    = rent * 12;
  const loanInterest  = (loan * rate) / 100;
  const acquisitionTax = Math.round(price * acqRate / 100);
  const healthIns     = Math.round(annualRent * healthRate / 100);
  // 소득세는 lib/rentalIncomeTax 의 계산을 그대로 쓴다 — 필요경비는 대출 이자만, 미등록 임대 기준
  const taxCmp        = compareRentalIncomeTax({ rentIncome: annualRent, registered: false, otherIncome, expenseMode: "actual", actualExpense: loanInterest });
  const useSeparate   = kind === "주택" && taxCmp.separate.eligible && taxCmp.separate.total <= taxCmp.comprehensive.total;
  const incomeTax     = Math.round(useSeparate ? taxCmp.separate.total : taxCmp.comprehensive.total);
  const totalExpense  = Math.round(loanInterest + healthIns + incomeTax);
  const netIncome     = annualRent - totalExpense;
  const invested      = price + acquisitionTax - dep - loan;
  const roi           = invested > 0 ? ((netIncome / invested) * 100).toFixed(2) : "0";
  const grossRoi      = ((annualRent / price) * 100).toFixed(2);
  const roiNum        = Number(roi);
  const roiColor      = roiNum >= 5 ? C.emerald : roiNum >= 3 ? C.amber : C.rose;

  return (
    <>
    <ScenarioBar calcType="roi" state={{ price, rent, dep, loan, rate, kind, acqRate, healthRate, otherIncome }} onLoadProperty={loadProperty} onLoadScenario={loadScenario} />
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20 }}>
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", textTransform:"uppercase" }}>물건 정보 입력</p>
        <Slider label="매매가" value={price} setter={setPrice} min={5000}  max={300000} step={1000} />
        <Slider label="월세"   value={rent}  setter={setRent}  min={20}    max={2000}   step={10}   />
        <Slider label="보증금" value={dep}   setter={setDep}   min={0}     max={100000} step={500}  />
        <Slider label="대출금" value={loan}  setter={setLoan}  min={0}     max={200000} step={1000} />
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
            <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>대출 금리</span>
            <div style={{ display:"flex", alignItems:"center", gap:4 }}>
              <input type="number" value={rate} min={0} step={0.1} onChange={e => { const v=Number(e.target.value); if(!isNaN(v)&&v>=0) setRate(v); }}
                style={{ width:70, padding:"4px 8px", borderRadius:7, border:`1px solid ${C.border}`, fontSize:13, fontWeight:700, color:C.navy, textAlign:"right", outline:"none", background:"#fff" }} />
              <span style={{ fontSize:12, color:C.muted }}>%</span>
            </div>
          </div>
          <input type="range" min={0} max={20} step={0.1} value={Math.min(rate,20)} onChange={e => setRate(Number(e.target.value))}
            style={{ width:"100%", accentColor:C.navy }} />
        </div>
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px 6px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:10 }}>
            <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>세금·보험료 가정 <span style={{ fontSize:11, fontWeight:600, color:C.muted }}>직접 수정 가능</span></span>
            <KindSwitch kind={kind} onChange={changeKind} shopLabel="상가·토지" />
          </div>
          <AssumptionRow label="취득세율" value={acqRate} setter={setAcqRate} unit="%" step={0.1}
            basis={kind === "주택"
              ? "주택 1~3% (가액·주택 수에 따라 다름) 중 3%로 가정했습니다. 6억원 이하 1%, 9억원 초과 3%이고 다주택·법인은 8~12%로 중과되며, 지방교육세·농어촌특별세는 별도입니다 (지방세법 제11조·제13조의2). 실제 세율로 바꿔 주세요."
              : "상가·토지 유상취득 4.6% = 취득세 4% + 농어촌특별세 0.2% + 지방교육세 0.4% (지방세법 제11조 등)."} />
          <AssumptionRow label="임대 외 종합소득금액" value={otherIncome} setter={setOtherIncome} unit="만원" step={100}
            basis="근로·사업 등 임대 외 소득금액(연)입니다. 0이면 임대소득만 있는 것으로 계산해 세액이 낮게 나옵니다." />
          <AssumptionRow label="건강보험료 가정" value={healthRate} setter={setHealthRate} unit="%" step={0.1}
            basis="법정 산식이 아니라 연 임대수익 대비 비율로 둔 단순 가정값입니다. 실제 보험료는 직장·지역 가입 여부와 소득·재산에 따라 달라지니 본인 수치로 바꿔 주세요." />
        </div>
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div style={{ background:`linear-gradient(135deg,${roiColor}15,${roiColor}05)`, border:`2px solid ${roiColor}30`, borderRadius:20, padding:24, textAlign:"center" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:8 }}>실질 수익률</p>
          <p style={{ fontSize:52, fontWeight:900, color:roiColor, letterSpacing:"-2px", lineHeight:1 }}>{roi}<span style={{ fontSize:22 }}>%</span></p>
          <p style={{ fontSize:12, color:C.muted, marginTop:8 }}>표면 수익률 {grossRoi}%</p>
          <div style={{ marginTop:14, padding:"8px 14px", background:roiColor+"15", borderRadius:10 }}>
            <p style={{ fontSize:12, fontWeight:700, color:roiColor }}>
              {roiNum >= 5 ? "✅ 우수한 수익률" : roiNum >= 3 ? "📊 평균 수익률" : "⚠️ 낮은 수익률"}
            </p>
          </div>
        </div>
        <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:"16px 20px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:12 }}>수익 상세</p>
          <ResultRow label="연 임대수익"       value={annualRent.toLocaleString()+"만원"}            color={C.emerald} />
          <ResultRow label="대출 이자"          value={"-"+Math.round(loanInterest).toLocaleString()+"만원"} color={C.rose} />
          <ResultRow label={`소득세·지방소득세 (추정 · ${useSeparate ? "분리과세" : "종합과세"})`}  value={"-"+incomeTax.toLocaleString()+"만원"}         color={C.rose} />
          <ResultRow label={`건강보험료 (가정 ${healthRate}%)`}  value={"-"+healthIns.toLocaleString()+"만원"}         color={C.rose} />
          <ResultRow label="총 비용"            value={"-"+totalExpense.toLocaleString()+"만원"}      color={C.rose} bold separator />
          <ResultRow label="순 수익"            value={netIncome.toLocaleString()+"만원"}             color={netIncome>=0?C.emerald:C.rose} bold separator />
          <p style={{ fontSize:11, color:C.muted, lineHeight:1.7, marginTop:8 }}>
            소득세 근거 ({RENTAL_TAX_BASIS.year}년 귀속 · {RENTAL_TAX_BASIS.filingLabel} 기준): {useSeparate
              ? "주택임대 총수입 2,000만원 이하 분리과세 14% — 미등록 임대 필요경비 50%, 임대 외 소득금액 2,000만원 이하이면 기본공제 200만원 (소득세법 제64조의2)."
              : "종합과세 — 임대 외 소득금액에 임대소득(연 임대수익 − 대출 이자)을 더했을 때 늘어나는 세액. 기본세율(소득세법 제55조)과 본인 기본공제 150만원만 반영했습니다."}
            {" "}지방소득세 10% 포함. 보증금 간주임대료와 그 밖의 필요경비·공제는 넣지 않은 추정치입니다.
            {incomeTax === 0 && " 지금 입력값에서는 과세표준이 0으로 계산됐을 뿐이며, 임대 외 소득이 있으면 세금이 생깁니다."}
          </p>
        </div>
        <div style={{ background:C.faint, border:`1px solid ${C.border}`, borderRadius:16, padding:"14px 18px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, marginBottom:8 }}>실투자금 분석</p>
          <ResultRow label="매매가"      value={price.toLocaleString()+"만원"} />
          <ResultRow label={`취득세 (가정 ${acqRate}%)`} value={"+"+acquisitionTax.toLocaleString()+"만원"} color={C.rose} />
          <ResultRow label="보증금 차감" value={"-"+dep.toLocaleString()+"만원"}  color={C.emerald} />
          <ResultRow label="대출 차감"   value={"-"+loan.toLocaleString()+"만원"} color={C.emerald} />
          <ResultRow label="실투자금"    value={invested.toLocaleString()+"만원"} bold separator />
        </div>
      </div>
    </div>
    </>
  );
}

// ── 임대료 인상 계산기 ────────────────────────────────────────────
function RentIncreaseCalc() {
  const [currentRent, setCurrentRent] = useState(100);
  const [dep, setDep]       = useState(5000);
  const [method, setMethod] = useState("monthly"); // monthly | deposit | mixed
  const [targetIncrease, setTargetIncrease] = useState(5);
  const [kind, setKind]     = useState("주택"); // 주택 | 상가

  const loadProperty = (t) => {
    if (t.rent) setCurrentRent(Number(t.rent));
    if (t.dep) setDep(Number(t.dep));
    setKind(t.pType === "상가" ? "상가" : "주택");
  };
  const loadScenario = (d) => {
    if (d.currentRent !== undefined) setCurrentRent(d.currentRent);
    if (d.dep !== undefined) setDep(d.dep);
    if (d.method !== undefined) setMethod(d.method);
    if (d.kind !== undefined) setKind(d.kind);
  };

  // 금액은 모두 원 단위 — 5%(20분의 1)와 전환율 상한을 넘지 않도록 버림
  const isShop        = kind === "상가";
  const convRate      = isShop ? SHOP_CONVERSION_RATE : LEGAL_CONVERSION_RATE;
  const maxIncrease   = cap5Won(currentRent);
  const legalMax      = toWon(currentRent) + maxIncrease;
  const depositToRent = convWon(dep, convRate);
  const newDep5       = toWon(dep) + cap5Won(dep);
  // 환산보증금이 가장 높은 지역 기준도 넘는 상가는 5% 한도 적용 대상이 아니다 (lib/rent 의 판정을 그대로 사용)
  const shopOverCap   = isShop && renewalCapText({ pType: "상가", dep, rent: currentRent }) === "";

  return (
    <>
    <ScenarioBar calcType="rent" state={{ currentRent, dep, method, kind }} onLoadProperty={loadProperty} onLoadScenario={loadScenario} />
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20 }}>
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", textTransform:"uppercase" }}>현재 계약 정보</p>
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:8 }}>
            <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>물건 유형</span>
            <KindSwitch kind={kind} onChange={setKind} />
          </div>
          <p style={{ fontSize:11, color:C.muted, lineHeight:1.7 }}>
            {isShop
              ? "상가의 5% 증액 한도는 환산보증금(보증금 + 월세 × 100)이 지역별 기준 이내인 임대차에 적용됩니다 (상가건물 임대차보호법 제2조·제11조, 시행령 제4조). 임차인의 계약갱신요구권은 최초 임대차 기간을 포함해 10년까지입니다 (같은 법 제10조)."
              : "주택은 증액 한도 5%가 적용되고(주택임대차보호법 제7조), 임차인의 계약갱신요구권은 1회·2년입니다 (같은 법 제6조의3)."}
            {" "}토지 임대차에는 두 법의 상한이 적용되지 않습니다.
          </p>
        </div>
        <Slider label="현재 월세" value={currentRent} setter={setCurrentRent} min={10} max={2000} step={5} />
        <Slider label="현재 보증금" value={dep} setter={setDep} min={0} max={100000} step={500} />
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
          <p style={{ fontSize:13, fontWeight:700, color:C.navy, marginBottom:10 }}>전환 방식</p>
          {[
            { key:"monthly",  label:"월세 인상", desc:"월세를 5% 인상" },
            { key:"deposit",  label:"보증금 인상", desc:"보증금을 5% 인상" },
            { key:"mixed",    label:"보증금 → 월세 전환", desc:"보증금 줄이고 월세로" },
          ].map(m => (
            <div key={m.key} onClick={() => setMethod(m.key)}
              style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", borderRadius:10, border:`1.5px solid ${method===m.key ? C.navy : C.border}`, background: method===m.key ? "rgba(26,39,68,0.04)" : "transparent", cursor:"pointer", marginBottom:8 }}>
              <div style={{ width:16, height:16, borderRadius:"50%", border:`2px solid ${method===m.key ? C.navy : C.border}`, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                {method===m.key && <div style={{ width:8, height:8, borderRadius:"50%", background:C.navy }} />}
              </div>
              <div>
                <p style={{ fontSize:13, fontWeight:700, color:"var(--text)" }}>{m.label}</p>
                <p style={{ fontSize:11, color:C.muted }}>{m.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div style={{ background:"linear-gradient(135deg,rgba(26,39,68,0.06),rgba(26,39,68,0.02))", border:`2px solid rgba(26,39,68,0.15)`, borderRadius:20, padding:24 }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:16 }}>{isShop ? "상가건물 임대차보호법 제11조 · 시행령 제4조" : "주택임대차보호법 제7조"} (증액 한도 5%)</p>
          <ResultRow label="현재 월세"   value={fmtWon(toWon(currentRent))} />
          <ResultRow label="5% 상한 인상액" value={"+"+fmtWon(maxIncrease)} color={C.amber} />
          <ResultRow label="법정 최대 월세" value={fmtWon(legalMax)}   color={C.navy} bold separator />
          <p style={{ fontSize:11, color:C.muted, lineHeight:1.6, marginTop:6 }}>5%를 넘지 않도록 원 단위에서 버림했습니다.</p>
          {shopOverCap && (
            <p style={{ fontSize:12, color:C.amber, fontWeight:700, lineHeight:1.6, marginTop:8 }}>
              입력하신 금액의 환산보증금({fmtWon(toWon(dep + currentRent * 100))})은 기준이 가장 높은 서울의 기준도 넘어, 5% 한도가 적용되지 않는 계약으로 보입니다.
            </p>
          )}
        </div>
        <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:"16px 20px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:12 }}>
            {method === "monthly" ? "월세 인상 결과" : method === "deposit" ? "보증금 인상 결과" : "전환 시나리오"}
          </p>
          {method === "monthly" && <>
            <ResultRow label="현재 월세"  value={fmtWon(toWon(currentRent))} />
            <ResultRow label="인상 후"    value={fmtWon(legalMax)} color={C.emerald} bold separator />
            <ResultRow label="연간 추가 수익" value={fmtWon(maxIncrease*12)} color={C.emerald} />
          </>}
          {method === "deposit" && <>
            <ResultRow label="현재 보증금" value={dep.toLocaleString()+"만원"} />
            <ResultRow label="인상 후"     value={fmtWon(newDep5)} color={C.emerald} bold separator />
            <ResultRow label="추가 보증금" value={fmtWon(cap5Won(dep))} color={C.emerald} />
            <ResultRow label="월세 전환 시" value={"최대 +"+fmtWon(depositToRent)+"/월"} color={C.amber} />
          </>}
          {method === "mixed" && <>
            <ResultRow label="현재 보증금"    value={dep.toLocaleString()+"만원"} />
            <ResultRow label="보증금 1,000만원 감소 시" value={"월세 최대 +"+fmtWon(convWon(1000, convRate))} color={C.amber} />
            <ResultRow label="법정 전환율 상한"  value={`연 ${convRate}% (기준금리 ${BOK_BASE_RATE_AS_OF} 기준)`} color={C.muted} />
            <div style={{ marginTop:12, padding:"12px", background:"rgba(232,150,10,0.06)", borderRadius:10 }}>
              <p style={{ fontSize:12, color:C.amber, fontWeight:700 }}>보증금 1,000만원 = 월세 최대 {fmtWon(convWon(1000, convRate))} (법정 상한)</p>
            </div>
          </>}
        </div>
        <div style={{ background:"rgba(15,165,115,0.06)", border:"1px solid rgba(15,165,115,0.2)", borderRadius:14, padding:"14px 16px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.emerald, marginBottom:6 }}>환산 월세 (참고)</p>
          <p style={{ fontSize:13, color:C.muted, lineHeight:1.7 }}>
            현재 보증금 {dep.toLocaleString()}만원을 월세로 환산하면<br/>
            <strong style={{ color:C.emerald }}>최대 +{fmtWon(depositToRent)}/월</strong> (법정 전환율 상한 연 {convRate}% 기준)
          </p>
          <p style={{ fontSize:11, color:C.muted, lineHeight:1.7, marginTop:8 }}>
            {isShop
              ? `상가 전환율 상한 = 연 12%와 "기준금리 ${BOK_BASE_RATE}% × 4.5배 = ${BOK_BASE_RATE * 4.5}%" 중 낮은 값 = 연 ${SHOP_CONVERSION_RATE}% (상가건물 임대차보호법 제12조 · 시행령 제5조)`
              : `주택 전환율 상한 = 연 10%와 "기준금리 ${BOK_BASE_RATE}% + 2%p" 중 낮은 값 = 연 ${LEGAL_CONVERSION_RATE}% (주택임대차보호법 제7조의2 · 시행령 제9조)`}
            {" "}· 한국은행 기준금리 {BOK_BASE_RATE_AS_OF} 기준이며 기준금리가 바뀌면 달라집니다.
          </p>
        </div>
      </div>
    </div>
    </>
  );
}

// ── 보증금 반환 계산기 ────────────────────────────────────────────
function DepositReturnCalc() {
  const [dep,    setDep]    = useState(10000);
  const [unpaid, setUnpaid] = useState(0);
  const [repair, setRepair] = useState(0);
  const [months, setMonths] = useState(0);

  const lateRate    = 0.05; // 민법 제379조 법정이율. 연 12%는 소송촉진법 — 소장이 송달된 다음 날부터다
  const deductions  = unpaid + repair;
  const returnAmt   = Math.max(0, dep - deductions);
  const lateAmount  = Math.round(returnAmt * (lateRate / 12) * months);
  const netReturn   = Math.max(0, returnAmt + lateAmount);

  const loadProperty = (t) => {
    if (t.dep) setDep(Number(t.dep));
  };
  const loadScenario = (d) => {
    if (d.dep !== undefined) setDep(d.dep);
    if (d.unpaid !== undefined) setUnpaid(d.unpaid);
    if (d.repair !== undefined) setRepair(d.repair);
    if (d.months !== undefined) setMonths(d.months);
  };

  return (
    <>
    <ScenarioBar calcType="deposit" state={{ dep, unpaid, repair, months }} onLoadProperty={loadProperty} onLoadScenario={loadScenario} />
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20 }}>
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", textTransform:"uppercase" }}>보증금 정보</p>
        <Slider label="보증금"       value={dep}    setter={setDep}    min={0} max={100000} step={500} />
        <Slider label="미납 월세"    value={unpaid} setter={setUnpaid} min={0} max={10000}  step={10}  />
        <Slider label="수리비 공제"  value={repair} setter={setRepair} min={0} max={5000}   step={10}  />
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
            <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>연체 개월 수</span>
            <div style={{ display:"flex", alignItems:"center", gap:4 }}>
              <input type="number" value={months} min={0} max={36} onChange={e => setMonths(Number(e.target.value))}
                style={{ width:70, padding:"4px 8px", borderRadius:7, border:`1px solid ${C.border}`, fontSize:13, fontWeight:700, color:C.navy, textAlign:"right", outline:"none", background:"#fff" }} />
              <span style={{ fontSize:12, color:C.muted }}>개월</span>
            </div>
          </div>
          <p style={{ fontSize:11, color:C.muted }}>민법 법정이율 연 5% 적용 (공제 후 금액 기준)</p>
        </div>
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div style={{ background:`linear-gradient(135deg,rgba(15,165,115,0.08),rgba(15,165,115,0.02))`, border:`2px solid rgba(15,165,115,0.2)`, borderRadius:20, padding:24 }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:8 }}>반환해야 할 보증금</p>
          <p style={{ fontSize:48, fontWeight:900, color:C.emerald, letterSpacing:"-2px", lineHeight:1 }}>
            {returnAmt.toLocaleString()}<span style={{ fontSize:20 }}>만원</span>
          </p>
          {lateAmount > 0 && (
            <p style={{ fontSize:13, color:C.amber, marginTop:8 }}>
              연체이자 +{lateAmount.toLocaleString()}만원 포함 시 {netReturn.toLocaleString()}만원
            </p>
          )}
        </div>
        <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:"16px 20px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:12 }}>계산 내역</p>
          <ResultRow label="보증금"         value={dep.toLocaleString()+"만원"} color={C.emerald} />
          <ResultRow label="미납 월세 공제" value={"-"+unpaid.toLocaleString()+"만원"} color={C.rose} />
          <ResultRow label="수리비 공제"    value={"-"+repair.toLocaleString()+"만원"} color={C.rose} />
          <ResultRow label="반환 보증금"    value={returnAmt.toLocaleString()+"만원"} bold separator />
          {months > 0 && (
            <ResultRow label={`연체이자 (${months}개월 × 연 5%)`} value={"+"+lateAmount.toLocaleString()+"만원"} color={C.amber} />
          )}
          {months > 0 && (
            <ResultRow label="최종 반환액" value={netReturn.toLocaleString()+"만원"} color={C.emerald} bold separator />
          )}
        </div>
        <div style={{ background:"rgba(232,150,10,0.06)", border:"1px solid rgba(232,150,10,0.2)", borderRadius:14, padding:"14px 16px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.amber, marginBottom:6 }}>⚖️ 법적 기준</p>
          <p style={{ fontSize:12, color:C.muted, lineHeight:1.8 }}>
            • 보증금 반환 기한: 퇴거일로부터 즉시<br/>
            • 지연이자: 민법 법정이율 연 5%, 소송이 제기되면 소장 송달 다음 날부터 연 12%<br/>
            • 임차인이 집을 비워 준 다음부터 붙습니다 (반환과 인도는 동시이행)<br/>
            • 미반환 시 임차인은 내용증명 → 소송 가능
          </p>
        </div>
      </div>
    </div>
    </>
  );
}

// ── 공실 손실 계산기 ─────────────────────────────────────────────
function VacancyCalc() {
  const [rent,     setRent]     = useState(200);
  const [mgt,      setMgt]      = useState(20);
  const [loan,     setLoan]     = useState(20000);
  const [rate,     setRate]     = useState(4.5);
  const [vacancy,  setVacancy]  = useState(3);
  const [taxRate,  setTaxRate]  = useState(15);

  const loadProperty = (t) => {
    if (t.rent) setRent(Number(t.rent));
    if (t.maintenance) setMgt(Number(t.maintenance));
  };
  const loadScenario = (d) => {
    if (d.rent !== undefined) setRent(d.rent);
    if (d.mgt !== undefined) setMgt(d.mgt);
    if (d.loan !== undefined) setLoan(d.loan);
    if (d.rate !== undefined) setRate(d.rate);
    if (d.vacancy !== undefined) setVacancy(d.vacancy);
    if (d.taxRate !== undefined) setTaxRate(d.taxRate);
  };

  const monthlyLost   = rent + mgt;
  const totalLost     = monthlyLost * vacancy;
  const loanCost      = Math.round((loan * rate / 100) / 12) * vacancy;
  const taxSaving     = Math.round(totalLost * taxRate / 100);
  const netLoss       = totalLost + loanCost - taxSaving;
  // 공실 기간 비율은 1년 기준이라 12개월 이하일 때만 표시한다 (24개월을 "200%"로 적지 않는다)
  const vacancyShare  = vacancy <= 12 ? ((vacancy / 12) * 100).toFixed(1) : null;
  const lossInMonths  = monthlyLost > 0 ? (netLoss / monthlyLost).toFixed(1) : null;

  return (
    <>
    <ScenarioBar calcType="vacancy" state={{ rent, mgt, loan, rate, vacancy, taxRate }} onLoadProperty={loadProperty} onLoadScenario={loadScenario} />
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20 }}>
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", textTransform:"uppercase" }}>물건 정보</p>
        <Slider label="월세"      value={rent}    setter={setRent}    min={10}  max={2000}  step={10}  />
        <Slider label="관리비"    value={mgt}     setter={setMgt}     min={0}   max={500}   step={5}   />
        <Slider label="대출금"    value={loan}    setter={setLoan}    min={0}   max={200000} step={1000} />
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
            <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>대출 금리</span>
            <div style={{ display:"flex", alignItems:"center", gap:4 }}>
              <input type="number" value={rate} step={0.1} min={0} onChange={e => setRate(Number(e.target.value))}
                style={{ width:70, padding:"4px 8px", borderRadius:7, border:`1px solid ${C.border}`, fontSize:13, fontWeight:700, color:C.navy, textAlign:"right", outline:"none", background:"#fff" }} />
              <span style={{ fontSize:12, color:C.muted }}>%</span>
            </div>
          </div>
        </div>
        <Slider label="공실 예상 기간" value={vacancy} setter={setVacancy} min={1} max={24} step={1} unit="개월" />
        <div style={{ background:C.faint, borderRadius:14, padding:"16px 18px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
            <span style={{ fontSize:13, fontWeight:700, color:C.navy }}>소득세율 (절세 계산용)</span>
            <div style={{ display:"flex", alignItems:"center", gap:4 }}>
              <input type="number" value={taxRate} min={0} max={50} onChange={e => setTaxRate(Number(e.target.value))}
                style={{ width:70, padding:"4px 8px", borderRadius:7, border:`1px solid ${C.border}`, fontSize:13, fontWeight:700, color:C.navy, textAlign:"right", outline:"none", background:"#fff" }} />
              <span style={{ fontSize:12, color:C.muted }}>%</span>
            </div>
          </div>
        </div>
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div style={{ background:`linear-gradient(135deg,rgba(232,68,90,0.08),rgba(232,68,90,0.02))`, border:`2px solid rgba(232,68,90,0.2)`, borderRadius:20, padding:24, textAlign:"center" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:8 }}>예상 순 손실</p>
          <p style={{ fontSize:48, fontWeight:900, color:C.rose, letterSpacing:"-2px", lineHeight:1 }}>
            {netLoss.toLocaleString()}<span style={{ fontSize:20 }}>만원</span>
          </p>
          <p style={{ fontSize:12, color:C.muted, marginTop:8 }}>공실 {vacancy}개월{vacancyShare && ` (1년 중 ${vacancyShare}%)`}{lossInMonths && ` · 월 임대수입 약 ${lossInMonths}개월분`}</p>
        </div>
        <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:"16px 20px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.muted, letterSpacing:"1px", marginBottom:12 }}>손실 상세</p>
          <ResultRow label="월 임대수입 손실"  value={"-"+monthlyLost.toLocaleString()+"만원/월"} color={C.rose} />
          <ResultRow label={`총 임대 손실 (${vacancy}개월)`} value={"-"+totalLost.toLocaleString()+"만원"} color={C.rose} bold separator />
          <ResultRow label="이자 비용"         value={"-"+loanCost.toLocaleString()+"만원"} color={C.rose} />
          <ResultRow label="세금 절감 (추정)"  value={"+"+taxSaving.toLocaleString()+"만원"} color={C.emerald} />
          <ResultRow label="순 손실"           value={netLoss.toLocaleString()+"만원"} color={C.rose} bold separator />
        </div>
        <div style={{ background:"rgba(15,165,115,0.06)", border:"1px solid rgba(15,165,115,0.2)", borderRadius:14, padding:"14px 16px" }}>
          <p style={{ fontSize:12, fontWeight:700, color:C.emerald, marginBottom:6 }}>💡 공실 최소화 전략</p>
          <p style={{ fontSize:12, color:C.muted, lineHeight:1.8 }}>
            • 만료 90일 전 세입자에게 갱신 의향 확인<br/>
            • 직방·다방·네이버 동시 등록으로 노출 극대화<br/>
            • 공실 2개월 이상 시 월세 5% 인하 검토
          </p>
        </div>
      </div>
    </div>
    </>
  );
}

// ── 메인 내부 컴포넌트 (useSearchParams 사용) ─────────────────────
function CalculatorContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { userPlan } = useApp();
  const [tab, setTab] = useState(params?.get("tab") || "roi");
  const isPro = userPlan === "plus";

  if (!isPro) {
    return (
      <div className="page-in page-padding" style={{ maxWidth:680, fontFamily:"'Pretendard','DM Sans',sans-serif" }}>
        <button onClick={() => router.back()} style={{ background:"none", border:"none", color:C.muted, fontSize:13, fontWeight:600, cursor:"pointer", marginBottom:14, padding:0 }}>
          ← 대시보드로
        </button>
        <div style={{ textAlign:"center", padding:"60px 20px" }}>
          <div style={{ fontSize:56, marginBottom:20 }}>🔒</div>
          <h1 style={{ fontSize:22, fontWeight:900, color:"var(--text)", marginBottom:10 }}>플러스 플랜 전용 기능</h1>
          <p style={{ fontSize:14, color:C.muted, lineHeight:1.8, marginBottom:28 }}>수익률·임대료·보증금·공실 계산기는<br/>플러스 플랜 이상에서 이용 가능합니다.</p>
          <button onClick={() => router.push("/dashboard/pricing")}
            style={{ padding:"14px 32px", borderRadius:12, background:"linear-gradient(135deg,#4f46e5,#7c3aed)", color:"#fff", border:"none", fontWeight:800, fontSize:15, cursor:"pointer" }}>
            플러스 업그레이드 →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-in page-padding" style={{ maxWidth:960, fontFamily:"'Pretendard','DM Sans',sans-serif" }}>
      <button onClick={() => router.back()} style={{ background:"none", border:"none", color:C.muted, fontSize:13, fontWeight:600, cursor:"pointer", marginBottom:14, padding:0 }}>
        ← 대시보드로
      </button>

      <div style={{ display:"flex", alignItems:"center", gap:14, marginBottom:24 }}>
        <div style={{ width:48, height:48, borderRadius:14, background:"var(--surface2)", border:"1px solid var(--border)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}><Calculator size={22} color={C.navy} /></div>
        <div>
          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:3 }}>
            <h1 style={{ fontSize:22, fontWeight:900, color:"var(--text)", letterSpacing:"-.4px" }}>임대 계산기</h1>
            <span style={{ fontSize:10, fontWeight:800, color:"#4f46e5", background:"rgba(79,70,229,0.12)", padding:"3px 8px", borderRadius:6 }}>PLUS</span>
          </div>
          <p style={{ fontSize:13, color:C.muted }}>수익률 · 임대료 인상 · 보증금 반환 · 공실 손실 계산</p>
        </div>
      </div>

      {/* 탭 */}
      <div style={{ display:"flex", gap:8, marginBottom:28, overflowX:"auto", WebkitOverflowScrolling:"touch" }}>
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`chip ${tab===t.key ? "is-active" : ""}`} style={{ padding:"8px 14px", fontSize:13 }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "roi"     && <ROICalc />}
      {tab === "rent"    && <RentIncreaseCalc />}
      {tab === "deposit" && <DepositReturnCalc />}
      {tab === "vacancy" && <VacancyCalc />}

      <p style={{ fontSize:11, color:C.muted, marginTop:24, textAlign:"center", lineHeight:1.7 }}>
        ※ 모든 계산 결과는 참고용 추정치입니다. 정확한 세무·법률 판단은 전문가에게 문의하세요.
      </p>
    </div>
  );
}

// ✅ Suspense로 감싸서 useSearchParams 빌드 에러 해결
export default function CalculatorPage() {
  return (
    <Suspense fallback={<div className="page-in page-padding" style={{ color:"#8a8a9a", fontSize:13 }}>불러오는 중...</div>}>
      <CalculatorContent />
    </Suspense>
  );
}
