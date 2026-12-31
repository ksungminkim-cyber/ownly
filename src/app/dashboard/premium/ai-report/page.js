"use client";
import { useState, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BarChart3, Printer, AlertTriangle } from "lucide-react";
import { useApp } from "../../../../context/AppContext";
import { supabase } from "../../../../lib/supabase";
import { PLANS, PAID_PLAN_ID } from "../../../../lib/constants";

const C = {
  navy: "#1a2744", navyLight: "#2d4270", purple: "#5b4fcf",
  emerald: "#0fa573", rose: "#e8445a", amber: "#e8960a", indigo: "#3b5bdb",
  bg: "#f5f4f0", surface: "#ffffff", border: "#e8e6e0",
  muted: "#8a8a9a", faint: "#f8f7f4",
};

const PROP_TYPES = ["주거", "상가", "오피스텔", "토지"];

// 등록한 물건(세입자 id · "t_id") 또는 공실("v_id")을 폼 값으로. 공실 관리에서 ?prefill= 로 넘어올 때도 같은 키를 쓴다 — 주소·금액을 URL 에 싣지 않기 위해 id 만 받는다
function formOf(key, tenants, vacancies) {
  const k = String(key || "").replace(/^t_/, "");
  if (!k) return null;
  const typeOf = (pType, sub) => (sub === "오피스텔" ? "오피스텔" : PROP_TYPES.includes(pType) ? pType : "주거");
  if (k.startsWith("v_")) {
    const v = (vacancies || []).find((x) => "v_" + x.id === k);
    if (!v) return null;
    return { addr: v.addr || v.address || "", type: typeOf(v.p_type || v.pType, v.sub_type || v.sub), area: "", rent: Number(v.expected_rent) > 0 ? String(v.expected_rent) : "", dep: Number(v.deposit) > 0 ? String(v.deposit) : "" };
  }
  const t = (tenants || []).find((x) => String(x.id) === k);
  if (!t) return null;
  return { addr: t.addr || "", type: typeOf(t.pType, t.sub), area: t.area_pyeong ? String(t.area_pyeong) : "", rent: Number(t.rent) > 0 ? String(t.rent) : "", dep: t.dep != null ? String(t.dep) : "" };
}

// 물건(주소+유형)별 마지막 분석 결과를 이 브라우저에 보관 — 계정별 키, 최근 10건. 로그인 정보가 없으면 보관하지 않는다
const HISTORY_MAX = 10;
const historyKey = (uid) => `ownly_ai_pricing_history_${uid}`;
function readHistory(uid) {
  if (!uid || typeof window === "undefined") return [];
  try { const a = JSON.parse(localStorage.getItem(historyKey(uid)) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}

function AddressInput({ value, onChange, onSelect, error }) {
  const [suggestions, setSuggestions] = useState([]);
  const [showDrop, setShowDrop] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const timerRef = useRef(null);
  const wrapRef = useRef(null);

  const search = async (q) => {
    if (q.length < 3) { setSuggestions([]); setShowDrop(false); return; }
    setLoading(true);
    try {
      const jusoKey = process.env.NEXT_PUBLIC_JUSO_API_KEY || "devU01TX0FVVEgyMDI1MDMxNzE0MjI1NjExNTI5MDc=";
      const url = `https://business.juso.go.kr/addrlink/addrLinkApi.do?currentPage=1&countPerPage=8&keyword=${encodeURIComponent(q)}&confmKey=${jusoKey}&resultType=json`;
      const res = await fetch(url);
      const data = await res.json();
      const results = data?.results?.juso || [];
      setSuggestions(results);
      setShowDrop(results.length > 0);
    } catch {
      setSuggestions([]); setShowDrop(false);
    }
    setLoading(false);
  };

  const handleChange = (e) => {
    const v = e.target.value;
    onChange(v);
    setActiveIdx(-1);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => search(v), 350);
  };

  const handleSelect = (juso) => {
    const fullAddr = juso.roadAddr;
    onChange(fullAddr);
    onSelect(fullAddr);
    setSuggestions([]); setShowDrop(false);
  };

  const handleKeyDown = (e) => {
    if (!showDrop) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx(i => Math.min(i + 1, suggestions.length - 1)); }
    if (e.key === "ArrowUp")   { e.preventDefault(); setActiveIdx(i => Math.max(i - 1, 0)); }
    if (e.key === "Enter" && activeIdx >= 0) { e.preventDefault(); handleSelect(suggestions[activeIdx]); }
    if (e.key === "Escape") setShowDrop(false);
  };

  return (
    <div ref={wrapRef} style={{ flex: 1, position: "relative" }}>
      <div style={{ position: "relative" }}>
        <input value={value} onChange={handleChange} onKeyDown={handleKeyDown}
          onFocus={() => suggestions.length > 0 && setShowDrop(true)}
          placeholder="예: 서울 마포구 합정동, 강남구 역삼동 823"
          autoComplete="off"
          style={{ width: "100%", padding: "13px 40px 13px 16px", borderRadius: 12, border: `1.5px solid ${error ? C.rose : showDrop ? C.navy : C.border}`, fontSize: 14, outline: "none", color: C.navy, background: C.faint, fontFamily: "inherit", boxSizing: "border-box", transition: "border .15s" }} />
        {loading && <div style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", width: 16, height: 16, border: "2px solid #e8e6e0", borderTopColor: C.navy, borderRadius: "50%", animation: "spin .6s linear infinite" }} />}
        {!loading && value && <button onClick={() => { onChange(""); onSelect(""); setSuggestions([]); setShowDrop(false); }} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: C.muted, fontSize: 16, padding: 2, lineHeight: 1 }}>✕</button>}
      </div>
      {showDrop && suggestions.length > 0 && (
        <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, zIndex: 200, background: C.surface, border: `1.5px solid ${C.navy}22`, borderRadius: 12, boxShadow: "0 8px 32px rgba(26,39,68,0.15)", overflow: "hidden" }}>
          <div style={{ padding: "8px 14px 6px", fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: "1px", borderBottom: `1px solid ${C.border}` }}>도로명주소 검색 결과 ({suggestions.length}건)</div>
          {suggestions.map((juso, i) => (
            <div key={i} onMouseDown={() => handleSelect(juso)}
              style={{ padding: "12px 16px", cursor: "pointer", background: i === activeIdx ? `${C.navy}08` : "transparent", borderBottom: i < suggestions.length - 1 ? `1px solid ${C.border}` : "none", transition: "background .1s" }}
              onMouseEnter={() => setActiveIdx(i)} onMouseLeave={() => setActiveIdx(-1)}>
              <p style={{ fontSize: 13, fontWeight: 700, color: C.navy, marginBottom: 2 }}>{juso.roadAddr}</p>
              <p style={{ fontSize: 11, color: C.muted }}>{juso.jibunAddr} · 우편번호 {juso.zipNo}</p>
            </div>
          ))}
          <div style={{ padding: "6px 14px 8px", fontSize: 10, color: C.muted, borderTop: `1px solid ${C.border}` }}>↑↓ 방향키로 선택 · Enter 확정 · Esc 닫기</div>
        </div>
      )}
      <style>{`@keyframes spin { to { transform: translateY(-50%) rotate(360deg); } }`}</style>
    </div>
  );
}

function AIReportContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { tenants, vacancies, user, checkAiUsage, refreshAiUsage, userPlan } = useApp();
  // ✅ 'location' (AI 입지 분석) 탭 제거 — 실데이터 미연동으로 정확도 낮아 비활성화
  // 적정 임대료 분석(MOLIT 실거래 기반)만 운영
  const propTypes = PROP_TYPES;

  // 진입 시 1회: 공실 관리에서 넘어온 물건(?prefill=)으로 폼을 채우고, 저장해 둔 이전 분석(그 물건 것, 없으면 가장 최근 것)을 다시 보여준다
  const [init] = useState(() => {
    const form = formOf(params?.get("prefill"), tenants, vacancies);
    const saved = readHistory(user?.id);
    const last = form ? saved.find((h) => h.address === form.addr.trim() && h.propertyType === form.type) : saved[0];
    return { form, saved, last: last || null };
  });
  const [history, setHistory] = useState(init.saved);

  // 프라이싱 탭 전용 state
  const [pInputAddr, setPInputAddr] = useState(init.form?.addr || "");
  const [pPropType, setPPropType] = useState(init.form?.type || "주거");
  const [pArea, setPArea] = useState(init.form?.area || "");
  const [pRent, setPRent] = useState(init.form?.rent || "");
  const [pDep, setPDep]   = useState(init.form?.dep || "");
  const [pLoading, setPLoading]       = useState(false);
  const [pLoadingStep, setPLoadingStep] = useState(0); // 0=지역조회 1=실거래 2=AI분석
  const [pResult, setPResult]           = useState(init.last);
  const [pRestored, setPRestored]       = useState(!!init.last); // 화면의 결과가 방금 분석한 것이 아니라 저장본인지
  const [pError, setPError]             = useState("");

  // 등록한 물건을 고르면 주소·유형·면적·월세·보증금을 한 번에 채운다
  const fillFrom = (id) => {
    const f = formOf(id, tenants, vacancies);
    if (!f) return;
    setPInputAddr(f.addr);
    setPPropType(f.type);
    setPArea(f.area);
    setPRent(f.rent);
    setPDep(f.dep);
    setPError("");
  };
  const openSaved = (i) => {
    const h = history[Number(i)];
    if (!h) return;
    setPResult(h); setPRestored(true); setPError("");
  };
  const areaNeeded = pPropType === "상가" || pPropType === "토지";
  // 현재 한도가 이미 플러스 한도(유료·체험)면 플러스를 권하지 않는다 — 플랜 id 가 아니라 실제 한도로 판단
  const plusLimit = PLANS[PAID_PLAN_ID].limits.aiPricing;
  const usageNow = checkAiUsage("aiPricing");
  const canUpsell = usageNow.limit < plusLimit;

  const generatePricing = async () => {
    if (!pInputAddr.trim()) { setPError("주소를 입력해주세요."); return; }
    if (areaNeeded && !(Number(pArea) > 0)) { setPError(`${pPropType}는 면적(평)을 입력해야 계산할 수 있습니다.`); return; }
    const usage = checkAiUsage("aiPricing");
    if (!usage.allowed) {
      // 무료 한도라면 플러스 안내는 오류 문구 아래 결제 링크로 보여준다
      setPError(usage.limit < plusLimit
        ? `이번 달 AI 임대료 분석 ${usage.limit}회를 모두 사용했습니다.`
        : `이번 달 AI 임대료 분석 ${usage.limit}회를 모두 사용했습니다. 다음 달 1일에 초기화됩니다.`);
      return;
    }
    setPLoading(true); setPLoadingStep(0); setPError(""); setPResult(null);
    try {
      // 1단계: 지역 코드 추출
      setPLoadingStep(0);
      let lawdCd = null;
      try {
        const geoRes = await fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: pInputAddr.trim() }),
        });
        const geoData = await geoRes.json();
        if (geoData.sigunguCode) lawdCd = geoData.sigunguCode;
      } catch (e) {
        console.warn("법정동코드 추출 실패, AI 추정으로 진행:", e.message);
      }

      // 2단계: 실거래가 기반 AI 분석
      setPLoadingStep(1);
      // 서버가 토큰으로 본인·월 한도를 검증하고, 성공한 분석만 사용량에 기록한다
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error("세션이 만료되었습니다. 다시 로그인해주세요.");
      const res = await fetch("/api/ai-pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ address: pInputAddr.trim(), propertyType: pPropType, lawdCd, areaPyeong: pArea, myRent: pRent, myDeposit: pDep }),
      });
      const data = await res.json().catch(() => ({ error: `서버 오류 (${res.status})` }));
      if (!res.ok || data.error) throw new Error(data.error || `서버 오류 (${res.status})`);
      setPLoadingStep(2);
      // 입력한 면적·월세·보증금을 결과와 함께 둔다 (입력 면적 기준 표시 · 저장본 다시 보기)
      const entry = { ...data, input: { area: pArea, rent: pRent, dep: pDep } };
      delete entry.debug;
      setPResult(entry); setPRestored(false);
      if (user?.id) {
        const next = [entry, ...readHistory(user.id).filter((h) => !(h.address === entry.address && h.propertyType === entry.propertyType))].slice(0, HISTORY_MAX);
        try { localStorage.setItem(historyKey(user.id), JSON.stringify(next)); } catch {}
        setHistory(next);
      }
      await refreshAiUsage();
    } catch (e) {
      setPError(e.message || "분석 중 오류가 발생했습니다.");
    }
    setPLoading(false);
  };

  return (
    <div className="page-in page-padding" style={{ maxWidth: 860, fontFamily: "'Pretendard','DM Sans',sans-serif" }}>
      {/* 입력 영역 */}
      <div className="no-print">
        <button onClick={() => router.back()} style={{ background: "none", border: "none", color: C.muted, fontSize: 13, fontWeight: 600, cursor: "pointer", marginBottom: 14, padding: 0 }}>← 뒤로가기</button>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
          <div style={{ width: 48, height: 48, borderRadius: 14, background: "var(--accent-light)", border: "1px solid var(--accent-border)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><BarChart3 size={24} strokeWidth={2} /></div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
              <h1 style={{ fontSize: 22, fontWeight: 900, color: C.navy, letterSpacing: "-.4px" }}>AI 적정 임대료 분석</h1>
              <span style={{ fontSize: 10, fontWeight: 800, color: C.purple, background: "rgba(91,79,207,0.1)", padding: "3px 8px", borderRadius: 6 }}>플러스</span>
            </div>
            <p style={{ fontSize: 13, color: C.muted }}>국토부 실거래 데이터 기반으로 적정 임대료 범위와 시장 포지션을 AI가 분석합니다</p>
            {(() => { const u = usageNow; return isFinite(u.limit) ? (
              <p style={{ fontSize: 12, color: u.allowed ? C.muted : C.rose, marginTop: 4 }}>
                이번 달 <b style={{ color: u.allowed ? C.navy : C.rose }}>{u.used}/{u.limit}회</b> 사용{canUpsell && ` · 플러스는 월 ${plusLimit}회`}
              </p>
            ) : null; })()}
          </div>
        </div>

        {/* ── 적정 임대료 분석 입력 ── */}
        <div style={{ background: C.surface, borderRadius: 20, padding: 24, border: `1px solid ${C.border}`, marginBottom: 20, boxShadow: "0 2px 12px rgba(26,39,68,0.06)" }}>
            <p style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 14 }}>임대료 분석 정보 입력</p>
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              {propTypes.map(t => (
                <button key={t} onClick={() => setPPropType(t)}
                  style={{ flex: 1, padding: "10px 0", borderRadius: 10, border: `1.5px solid ${pPropType === t ? C.emerald : C.border}`, background: pPropType === t ? C.emerald : C.surface, color: pPropType === t ? "#fff" : C.muted, fontSize: 13, fontWeight: 700, cursor: "pointer", transition: "all .15s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, position: "relative" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                    {t}
                  </div>
                  <span style={{ fontSize:8, fontWeight:600, opacity:0.7 }}>
                    {["주거","오피스텔"].includes(t) ? "전월세 실거래" : "매매가 역산"}
                  </span>
                </button>
              ))}
            </div>
            {(tenants.length > 0 || vacancies.length > 0) && (
              <select value="" onChange={(e) => fillFrom(e.target.value)} aria-label="내 물건에서 불러오기"
                style={{ width: "100%", padding: "11px 14px", borderRadius: 12, border: `1px solid ${C.border}`, fontSize: 13, color: C.navy, background: C.surface, marginBottom: 10, fontFamily: "inherit" }}>
                <option value="">내 물건에서 불러오기</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.addr}{t.name ? ` · ${t.name}` : ""}</option>)}
                {vacancies.map((v) => <option key={"v_" + v.id} value={"v_" + v.id}>{v.addr || v.address} · 공실</option>)}
              </select>
            )}
            {history.length > 0 && (
              <select value="" onChange={(e) => openSaved(e.target.value)} aria-label="이전 분석 결과 다시 보기"
                style={{ width: "100%", padding: "11px 14px", borderRadius: 12, border: `1px solid ${C.border}`, fontSize: 13, color: C.navy, background: C.surface, marginBottom: 10, fontFamily: "inherit" }}>
                <option value="">이전 분석 결과 다시 보기 (물건별 마지막 결과 {history.length}건 · 이 브라우저에 저장)</option>
                {history.map((h, i) => <option key={i} value={i}>{h.address} · {h.propertyType} · {h.analysisDate}</option>)}
              </select>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginBottom: 10 }}>
              {[
                { l: `면적 (평)${areaNeeded ? " · 필수" : ""}`, v: pArea, set: setPArea, ph: "20" },
                { l: "현재 월세 (만원)", v: pRent, set: setPRent, ph: "선택" },
                { l: "보증금 (만원)", v: pDep, set: setPDep, ph: "선택" },
              ].map((f) => (
                <label key={f.l} style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>
                  {f.l}
                  <input type="number" inputMode="decimal" min={0} value={f.v} onChange={(e) => f.set(e.target.value)} placeholder={f.ph}
                    style={{ width: "100%", marginTop: 5, padding: "11px 14px", borderRadius: 12, border: `1px solid ${C.border}`, fontSize: 14, color: C.navy, background: C.faint, fontFamily: "inherit", boxSizing: "border-box", outline: "none" }} />
                </label>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <AddressInput value={pInputAddr} onChange={setPInputAddr} onSelect={(addr) => setPInputAddr(addr)} error={!!pError} />
              <button onClick={generatePricing} disabled={pLoading}
                style={{ padding: "13px 24px", borderRadius: 12, background: pLoading ? C.muted : C.navy, color: "#fff", border: "none", cursor: pLoading ? "not-allowed" : "pointer", fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", transition: "all .2s", flexShrink: 0, height: 50 }}>
                {pLoading ? "분석 중…" : "분석하기"}
              </button>
            </div>
            {pError && <p style={{ fontSize: 12, color: C.rose, marginTop: 8, fontWeight: 600 }}>{pError}</p>}
            {pError && !usageNow.allowed && canUpsell && (
              <Link href="/dashboard/checkout/plus?from=ai_limit&next=/dashboard/premium/ai-report" style={{ display: "inline-block", fontSize: 12, fontWeight: 700, color: "var(--accent)", marginTop: 6, textDecoration: "underline" }}>
                플러스 구독 시 월 {plusLimit}회로 늘어납니다 →
              </Link>
            )}
            <p style={{ fontSize: 11, color: C.muted, marginTop: 10 }}>주소를 입력하면 해당 지역의 적정 임대료 범위와 시장 포지션을 AI가 분석합니다.</p>
          </div>
      </div>

      {/* ── 프라이싱 로딩 ── */}
      {pLoading && (
        <div style={{ background: C.surface, borderRadius: 20, border: `1px solid ${C.border}`, overflow: "hidden" }}>
          {/* 상단 진행 바 */}
          <div style={{ height: 2, background: "#f0efe9", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: 0, left: 0, height: "100%", width: "40%", background: `linear-gradient(90deg, transparent, ${C.emerald}, transparent)`, animation: "scan2 1.8s ease-in-out infinite" }} />
          </div>
          <div style={{ padding: "44px 40px 40px", display: "flex", alignItems: "flex-start", gap: 32 }}>
            {/* 왼쪽: 아이콘 + 텍스트 */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: C.emerald, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 10 }}>임대료 분석</p>
              <p style={{ fontSize: 17, fontWeight: 700, color: C.navy, marginBottom: 4, letterSpacing: "-.3px" }}>적정 임대료 산출 중</p>
              <p style={{ fontSize: 13, color: C.muted, marginBottom: 24, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pInputAddr}</p>
              {/* 단계 진행 */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {[
                  { step: 0, label: "지역 코드 조회", sub: "행정구역 코드 추출" },
                  { step: 1, label: "실거래가 수집", sub: "국토교통부 최근 3개월" },
                  { step: 2, label: "AI 분석", sub: "데이터 해석 및 리포트 생성" },
                ].map((s) => {
                  const isDone   = pLoadingStep > s.step;
                  const isActive = pLoadingStep === s.step;
                  return (
                    <div key={s.step} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      {/* 상태 인디케이터 */}
                      <div style={{ width: 20, height: 20, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", transition: "all .3s",
                        background: isDone ? C.emerald : isActive ? C.navy : "#e8e6e0",
                        border: isActive ? `3px solid ${C.navy}30` : "none",
                        animation: isActive ? "breathe 1.2s ease-in-out infinite" : "none",
                      }}>
                        {isDone && <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><polyline points="1.5,5 4,7.5 8.5,2" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                        {isActive && <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#fff" }} />}
                      </div>
                      <div style={{ flex: 1, opacity: isDone ? 0.5 : 1 }}>
                        <p style={{ fontSize: 12, fontWeight: 600, color: isDone ? C.muted : isActive ? C.navy : C.muted }}>{s.label}</p>
                        <p style={{ fontSize: 11, color: C.muted }}>{s.sub}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            {/* 오른쪽: 시각적 요소 */}
            <div style={{ width: 120, flexShrink: 0, display: "flex", flexDirection: "column", gap: 8, paddingTop: 4 }}>
              {["월세 범위", "보증금", "평당 임대료", "시장 포지션", "공실 리스크"].map((item, i) => (
                <div key={item} style={{ height: 28, background: `${C.navy}08`, borderRadius: 8, overflow: "hidden", position: "relative", animation: `fadein2 .4s ease ${i * .1}s both` }}>
                  <div style={{ position: "absolute", top: 0, left: 0, height: "100%", background: `linear-gradient(90deg, ${C.navy}18, ${C.navy}06)`, borderRadius: 8, animation: `shimmer 2s ease ${i * .2}s infinite`, width: "60%" }} />
                  <p style={{ position: "relative", fontSize: 10, color: C.muted, fontWeight: 600, padding: "7px 10px" }}>{item}</p>
                </div>
              ))}
            </div>
          </div>
          <style>{`
            @keyframes scan2 { 0%{left:-40%} 100%{left:100%} }
            @keyframes breathe { 0%,100%{transform:scale(1)} 50%{transform:scale(1.15)} }
            @keyframes fadein2 { from{opacity:0;transform:translateX(8px)} to{opacity:1;transform:translateX(0)} }
            @keyframes shimmer { 0%{opacity:1} 50%{opacity:.4} 100%{opacity:1} }
          `}</style>
        </div>
      )}

      {/* ── 프라이싱 결과 ── */}
      {pResult && !pLoading && (() => {
        const pos       = pResult.marketPosition; // 비교할 근거가 없으면 null
        const posColor  = !pos ? "rgba(255,255,255,0.75)" : pos === "저평가" ? C.emerald : pos === "고평가" ? C.rose : C.amber;
        const trendColor = pResult.priceTrend === "상승" ? C.emerald : pResult.priceTrend === "하락" ? C.rose : C.amber;
        const vacColor   = pResult.vacancyRisk === "낮음" ? C.emerald : pResult.vacancyRisk === "높음" ? C.rose : C.amber;
        const score = pResult.marketPositionScore || 0;
        const ms = pResult.marketStats; // 서버가 계산한 실거래 통계 (median·p25·p75·count·similarArea·isEstimatedFromSales)
        const myPy = Number(pResult.input?.area) || 0; // 분석할 때 입력한 면적(평)
        // 서버의 중위값·25~75% 구간이 입력 면적 기준인지 — 매매 역산은 항상 입력 면적으로 계산하고, 전월세는 비슷한 면적(±30%) 표본일 때만
        const areaBased = !!ms && myPy > 0 && ms.median > 0 && !!(ms.isEstimatedFromSales || ms.similarArea);
        const hasQ = !!ms && ms.median > 0 && ms.p25 > 0 && ms.p75 > 0;

        return (
          <div id="ai-report-print">
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16, gap:10, flexWrap:"wrap" }}>
              <div>
                <p style={{ fontSize:11, fontWeight:800, color:C.muted, letterSpacing:"1.5px", textTransform:"uppercase" }}>OWNLY AI 적정 임대료 분석 리포트</p>
                <p style={{ fontSize:13, color:C.muted }}>{pResult.address} · {pResult.analysisDate}</p>
              </div>
              <div className="no-print" style={{ display:"flex", gap:8 }}>
                <button onClick={() => window.print()} className="btn btn-ghost btn-sm"><Printer size={14} /> 인쇄 / PDF 저장</button>
                <button onClick={() => { setPResult(null); setPInputAddr(""); }}
                  style={{ padding:"9px 18px", borderRadius:10, background:"transparent", border:`1px solid ${C.border}`, color:C.muted, fontSize:13, fontWeight:600, cursor:"pointer" }}>
                  다시 분석
                </button>
              </div>
            </div>
            {pRestored && (
              <p className="no-print" style={{ fontSize:12, color:C.muted, background:C.faint, border:`1px solid ${C.border}`, borderRadius:12, padding:"10px 14px", marginBottom:12, lineHeight:1.7 }}>
                {pResult.analysisDate}에 분석해 이 브라우저에 저장해 둔 결과입니다. 이후 실거래가 달라졌을 수 있으니 최신 값은 &ldquo;분석하기&rdquo;로 다시 확인해 주세요.
              </p>
            )}

            {/* ① 핵심 요약 헤더 */}
            <div style={{ background:C.navy, borderRadius:20, padding:"24px 28px", marginBottom:14, color:"#fff" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:20 }}>
                <div>
                  <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6, flexWrap:"wrap" }}>
                    <span style={{ fontSize:10, fontWeight:800, letterSpacing:"2px", color:"rgba(255,255,255,0.4)" }}>
                      {pResult.propertyType} · AI 임대료 분석
                    </span>
                    {(() => {
                      const s = pResult.rawStats;
                      if (!pResult.hasRealData)
                        return <span style={{ fontSize:9, fontWeight:800, color:"#f87171", background:"rgba(248,113,113,0.2)", padding:"2px 8px", borderRadius:20 }}>✕ 실거래 없음 — AI 추정</span>;
                      if (pResult.marketStats?.isEstimatedFromSales) // 서버는 tradeCount·wolseCount 를 보내지 않는다 — 매매 역산 여부는 이 플래그로 판단
                        return <span style={{ fontSize:9, fontWeight:800, color:"#fbbf24", background:"rgba(251,191,36,0.2)", padding:"2px 8px", borderRadius:20 }}>⚠ 매매가 역산 {s?.count || 0}건 — 전월세 미공개</span>;
                      return <span style={{ fontSize:9, fontWeight:800, color:"#4ade80", background:"rgba(74,222,128,0.2)", padding:"2px 8px", borderRadius:20 }}>✓ 전월세 실거래 {s?.count || 0}건</span>;
                    })()}
                  </div>
                  <p style={{ fontSize:15, fontWeight:800, lineHeight:1.6 }}>{pResult.marketSummary || pResult.trendReason || ""}</p>
                </div>
                <div style={{ textAlign:"center", flexShrink:0, marginLeft:20 }}>
                  <div style={{ fontSize: pos ? 24 : 12, fontWeight: pos ? 900 : 600, color:posColor, maxWidth:120 }}>{pos || pResult.positionNote}</div>
                  <div style={{ display: pos ? "flex" : "none", gap:3, marginTop:6, justifyContent:"center" }}>
                    {[-2,-1,0,1,2].map(i=>(
                      <div key={i} style={{ width:12,height:5,borderRadius:3, background:i<=score?posColor:"rgba(255,255,255,0.15)" }} />
                    ))}
                  </div>
                  <div style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginTop:4 }}>시장 포지션</div>
                </div>
              </div>

              {/* 핵심 지표 — 평당 임대료 중심 */}
              {(() => {
                // 평당 임대료 계산 (우선순위: rawStats > AI > comparables)
                const fromStats = pResult.rawStats?.avgRentPerPy;
                const fromAI    = pResult.rentPerPy;
                const fromComps = (() => {
                  const valid = (pResult.comparables||[]).filter(x=>x.rent>0&&(x.areaPy||x.areaPyeong));
                  if (!valid.length) return null;
                  const vals = valid.map(x=>x.rent/(x.areaPy||x.areaPyeong));
                  return Math.round(vals.reduce((a,b)=>a+b,0)/vals.length*10)/10;
                })();
                const perPy = fromStats || (fromAI && fromAI < 200 ? fromAI : null) || fromComps;
                const perSqm = perPy ? Math.round(perPy/3.306*10)/10 : null;
                // 보증금 평당 역산 (avgDeposit / avgAreaPy)
                const avgDep = pResult.avgDeposit || pResult.depositRange?.min;
                const avgArea = pResult.avgAreaPy || pResult.rawStats?.avgAreaPy;
                const depPerPy = avgDep && avgArea ? Math.round(avgDep/avgArea) : null;

                return (
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10, marginBottom:14 }}>
                    {/* 평당 월세 — 핵심 */}
                    <div style={{ background:"rgba(255,255,255,0.1)", borderRadius:14, padding:"18px 16px" }}>
                      <p style={{ fontSize:10, color:"rgba(255,255,255,0.5)", marginBottom:6, letterSpacing:"1px" }}>평당 월세</p>
                      <p style={{ fontSize:22, fontWeight:900, color:perPy ? "#c4b5fd" : "rgba(255,255,255,0.3)", lineHeight:1.1 }}>
                        {perPy ? `${perPy}만원` : "-"}
                      </p>
                      <p style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginTop:4 }}>
                        {perSqm ? `㎡당 ${perSqm}만원` : "평/월"}
                      </p>
                    </div>
                    {/* 평당 보증금 */}
                    <div style={{ background:"rgba(255,255,255,0.07)", borderRadius:14, padding:"18px 16px" }}>
                      <p style={{ fontSize:10, color:"rgba(255,255,255,0.5)", marginBottom:6, letterSpacing:"1px" }}>평당 보증금</p>
                      <p style={{ fontSize:22, fontWeight:900, color:depPerPy ? C.amber : "rgba(255,255,255,0.3)", lineHeight:1.1 }}>
                        {depPerPy ? `${depPerPy.toLocaleString()}만원` : "-"}
                      </p>
                      <p style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginTop:4 }}>평/보증금</p>
                    </div>
                    {/* 면적 기준 월세 시나리오 */}
                    <div style={{ background:"rgba(255,255,255,0.07)", borderRadius:14, padding:"14px 16px" }}>
                      <p style={{ fontSize:10, color:"rgba(255,255,255,0.5)", marginBottom:8, letterSpacing:"1px" }}>면적별 예상 월세</p>
                      {perPy ? (
                        <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
                          {/* 입력한 면적을 맨 위에 — 서버 통계가 그 면적 기준이면 중위값, 아니면 평당 평균 × 면적 */}
                          {[...(myPy ? [myPy] : []), ...[10,20,30].filter(py => py !== myPy)].slice(0,3).map(py => (
                            <div key={py} style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                              <span style={{ fontSize:10, color: py === myPy ? "#fff" : "rgba(255,255,255,0.45)", fontWeight: py === myPy ? 800 : 600 }}>{py}평 {py === myPy ? "(입력 면적)" : `(${Math.round(py*3.3)}㎡)`}</span>
                              <span style={{ fontSize:12, fontWeight:800, color:"rgba(255,255,255,0.9)" }}>{(py === myPy && areaBased ? ms.median : Math.round(perPy*py)).toLocaleString()}만원</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p style={{ fontSize:11, color:"rgba(255,255,255,0.3)" }}>평당 데이터 필요</p>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* ② 시세 구간 */}
            {pResult.rentRange && (
              <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:"18px 22px", marginBottom:14 }}>
                <p style={{ fontSize:12, fontWeight:800, color:C.navy, letterSpacing:"1px", marginBottom:4 }}>시세 구간 분석</p>
                <p style={{ fontSize:11, color:C.muted, marginBottom:14 }}>
                  {!ms ? "실거래 표본이 없어 AI가 추정한 범위입니다"
                    : ms.isEstimatedFromSales ? `평당 매매가 표본 ${ms.count}건의 25%~75% 구간을 ${myPy ? `${myPy}평` : "입력 면적"}·수익률로 역산한 범위입니다`
                    : `국토부 전월세 실거래 ${ms.count}건${ms.similarArea ? ` (${myPy ? `${myPy}평과 ` : ""}비슷한 면적 ±30%)` : " (면적 구분 없는 전체 표본)"}의 25%~75% 구간입니다`}
                </p>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12 }}>
                  {[
                    { label: ms ? "월세 25% 지점" : "월세 하한", desc:`${Number(pResult.rentRange?.min || 0).toLocaleString()}만원/월`, color:C.emerald, bg:"rgba(15,165,115,0.06)", border:"rgba(15,165,115,0.2)" },
                    { label: ms ? "월세 75% 지점" : "월세 상한", desc:`${Number(pResult.rentRange?.max || 0).toLocaleString()}만원/월`, color:C.rose,   bg:"rgba(232,68,90,0.06)",   border:"rgba(232,68,90,0.2)" },
                    { label:"보증금 범위", desc: pResult.depositRange ? `${Number(pResult.depositRange.min || 0).toLocaleString()}~${Number(pResult.depositRange.max || 0).toLocaleString()}만원` : "—", color:C.amber,   bg:"rgba(232,150,10,0.06)",  border:"rgba(232,150,10,0.2)" },
                  ].map(r=>(
                    <div key={r.label} style={{ background:r.bg, border:`1px solid ${r.border}`, borderRadius:12, padding:"14px 16px" }}>
                      <p style={{ fontSize:11, fontWeight:800, color:r.color, marginBottom:6 }}>{r.label}</p>
                      <p style={{ fontSize:12, color:"#4a4a6a", lineHeight:1.7 }}>{r.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ③ 면적별 임대료 시나리오 테이블 */}
            {(() => {
              const fromStats = pResult.rawStats?.avgRentPerPy;
              const fromAI    = pResult.rentPerPy;
              const fromComps = (() => {
                const valid = (pResult.comparables||[]).filter(x=>x.rent>0&&(x.areaPy||x.areaPyeong));
                if (!valid.length) return null;
                const vals = valid.map(x=>x.rent/(x.areaPy||x.areaPyeong));
                return Math.round(vals.reduce((a,b)=>a+b,0)/vals.length*10)/10;
              })();
              const perPy = fromStats || (fromAI && fromAI < 200 ? fromAI : null) || fromComps;
              if (!perPy) return null;

              const avgDep = pResult.avgDeposit || pResult.depositRange?.min;
              const avgArea = pResult.avgAreaPy || pResult.rawStats?.avgAreaPy || 20;
              const depPerPy = avgDep && avgArea ? Math.round(avgDep/avgArea) : null;

              // 입력한 면적을 표 맨 위에 둔다. 범위는 서버 실거래 표본의 25%~75% 구간(중위값 대비 비율)을 쓰고, 표본이 없을 때만 ±25% 단순 범위
              const SCENARIOS = [...(myPy ? [myPy] : []), ...[5,10,15,20,25,30,40,50].filter(py => py !== myPy)];
              const lowR = hasQ ? ms.p25 / ms.median : 0.75;
              const highR = hasQ ? ms.p75 / ms.median : 1.25;
              const pct = (r) => Math.round(r * 100);
              const bandNote = !hasQ ? "실거래 표본이 없어 범위는 예상 월세의 ±25%를 단순 적용한 값입니다 (통계 근거 없음)"
                : ms.isEstimatedFromSales ? `범위는 평당 매매가 표본 ${ms.count}건의 25%~75% 구간을 각 면적에 곱해 역산한 값입니다`
                : ms.similarArea ? `범위는 ${myPy ? `${myPy}평과 ` : ""}비슷한 면적(±30%) 실거래 ${ms.count}건의 25%~75% 구간이며, 다른 면적 행에는 같은 비율(중위값의 ${pct(lowR)}%~${pct(highR)}%)을 적용했습니다`
                : `범위는 면적 구분 없는 실거래 ${ms.count}건의 25%~75% 구간 비율(중위값의 ${pct(lowR)}%~${pct(highR)}%)을 적용한 값이라 면적 차이에 따른 편차가 섞여 있습니다`;
              return (
                <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, overflow:"hidden", marginBottom:14 }}>
                  <div style={{ padding:"12px 20px", background:C.faint, borderBottom:`1px solid ${C.border}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <div>
                      <p style={{ fontSize:12, fontWeight:800, color:C.navy }}>면적별 임대료 시나리오</p>
                      <p style={{ fontSize:11, color:C.muted, marginTop:2 }}>평당 {perPy}만원 기준 자동 계산 — 컨디션·층수·건축연도에 따라 ±20~30% 차이 가능</p>
                      <p style={{ fontSize:11, color:C.muted, marginTop:2 }}>{bandNote}{myPy ? "" : " · 면적을 입력하고 분석하면 그 면적의 예상 월세를 맨 위에 보여드립니다"}</p>
                    </div>
                    <span style={{ fontSize:10, fontWeight:700, color:"#a78bfa", background:"rgba(167,139,250,0.1)", padding:"3px 10px", borderRadius:20 }}>평당 {perPy}만원/월</span>
                  </div>
                  <div style={{ overflowX:"auto" }}>
                    <table style={{ width:"100%", borderCollapse:"collapse" }}>
                      <thead>
                        <tr style={{ background:C.faint }}>
                          {["면적", "예상 월세", hasQ ? "실거래 25~75% 구간" : "±25% 단순 범위", "예상 보증금", "연간 임대료"].map(h => (
                            <th key={h} style={{ padding:"8px 16px", fontSize:10, fontWeight:800, color:C.muted, letterSpacing:".5px", textAlign: h==="면적" ? "left" : "right", borderBottom:`1px solid ${C.border}`, whiteSpace:"nowrap" }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {SCENARIOS.map((py, i) => {
                          const sqm      = Math.round(py * 3.3);
                          const isMine   = py === myPy;
                          const rent     = isMine && areaBased ? ms.median : Math.round(perPy * py); // 입력 면적은 서버 중위값(그 면적 기준일 때)
                          const rentLow  = Math.round(rent * lowR);
                          const rentHigh = Math.round(rent * highR);
                          const dep      = depPerPy ? Math.round(depPerPy * py) : null;
                          const annual   = rent * 12;
                          const isAvg    = avgArea && Math.abs(py - avgArea) < 3;
                          return (
                            <tr key={py} style={{ background: isMine ? "var(--accent-light)" : isAvg ? "rgba(167,139,250,0.05)" : "transparent", borderBottom: i < SCENARIOS.length-1 ? `1px solid ${C.border}` : "none" }}>
                              <td style={{ padding:"10px 16px", fontSize:13, fontWeight: isMine || isAvg ? 800 : 500, color:C.navy, whiteSpace:"nowrap" }}>
                                {py}평 <span style={{ fontSize:11, color:C.muted, fontWeight:400 }}>({sqm}㎡)</span>
                                {isMine && <span style={{ fontSize:9, fontWeight:800, color:"var(--accent)", background:"var(--surface)", border:"1px solid var(--accent-border)", padding:"1px 6px", borderRadius:10, marginLeft:6 }}>입력 면적{areaBased ? " · 실거래 중위값" : ""}</span>}
                                {isAvg && <span style={{ fontSize:9, fontWeight:800, color:"#7c3aed", background:"rgba(124,58,237,0.1)", padding:"1px 6px", borderRadius:10, marginLeft:6 }}>평균</span>}
                              </td>
                              <td style={{ padding:"10px 16px", fontSize:14, fontWeight:800, color:"#7c3aed", textAlign:"right" }}>{rent.toLocaleString()}만원</td>
                              <td style={{ padding:"10px 16px", fontSize:11, color:C.muted, textAlign:"right" }}>{rentLow.toLocaleString()} ~ {rentHigh.toLocaleString()}만원</td>
                              <td style={{ padding:"10px 16px", fontSize:12, color: dep ? C.amber : C.muted, textAlign:"right" }}>{dep ? `${dep.toLocaleString()}만원` : "-"}</td>
                              <td style={{ padding:"10px 16px", fontSize:12, color:C.navy, textAlign:"right" }}>{annual.toLocaleString()}만원</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* ④ 인근 유사 물건 비교 — 상세 */}
            {pResult.comparables?.length > 0 && (
              <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, overflow:"hidden", marginBottom:14 }}>
                <div style={{ padding:"12px 20px", background:C.faint, borderBottom:`1px solid ${C.border}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <p style={{ fontSize:12, fontWeight:800, color:C.navy }}>인근 유사 물건 비교</p>
                  <p style={{ fontSize:11, color:C.muted }}>{pResult.marketStats?.isEstimatedFromSales ? "국토부 매매 실거래 표본 · 월세는 수익률 역산값" : "국토부 실거래 표본"}</p>
                </div>
                {/* 테이블 헤더 */}
                <div style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr 1fr 1.5fr", gap:0, padding:"8px 20px", background:"#fafaf8", borderBottom:`1px solid ${C.border}` }}>
                  {["물건명·동", "면적", "층/건축년", "월세", "보증금", "평당/계약"].map(h=>(
                    <p key={h} style={{ fontSize:10, fontWeight:800, color:C.muted, letterSpacing:".5px" }}>{h}</p>
                  ))}
                </div>
                {pResult.comparables.map((comp, i) => {
                  const _py = comp.areaPy || comp.areaPyeong || (comp.areaSqm ? Math.round(comp.areaSqm/3.306*10)/10 : 0);
                  const rentPerPy = comp.rentPerPy || ((_py > 0 && comp.rent > 0) ? (comp.rent/_py).toFixed(1) : "-");
                  return (
                    <div key={i} style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr 1fr 1.5fr", gap:0, padding:"12px 20px", borderBottom: i < pResult.comparables.length-1 ? `1px solid ${C.border}` : "none", alignItems:"center" }}>
                      <div>
                        <p style={{ fontSize:12, fontWeight:700, color:C.navy }}>{comp.name || comp.type || "-"}</p>
                        <p style={{ fontSize:10, color:C.muted, marginTop:2 }}>{comp.dong}{comp.distance ? ` · ${comp.distance}` : ""}</p>
                        {comp.note && <p style={{ fontSize:10, color:C.muted }}>{comp.note}</p>}
                      </div>
                      <div>
                        <p style={{ fontSize:12, fontWeight:600, color:C.navy }}>{(comp.areaPy||comp.areaPyeong) ? `${comp.areaPy||comp.areaPyeong}평` : "-"}</p>
                        <p style={{ fontSize:10, color:C.muted }}>{(comp.areaSqm||comp.area) ? `${comp.areaSqm||comp.area}㎡` : ""}</p>
                      </div>
                      <div>
                        <p style={{ fontSize:12, color:C.navy }}>{comp.floor ? (String(comp.floor).includes("층") ? comp.floor : comp.floor+"층") : "-"}</p>
                        <p style={{ fontSize:10, color:C.muted }}>{comp.builtYear ? comp.builtYear+"년" : ""}</p>
                      </div>
                      <div>
                        <p style={{ fontSize:13, fontWeight:800, color:C.emerald }}>{comp.rent?.toLocaleString() || "-"}만원</p>
                        {comp.type && <p style={{ fontSize:9, fontWeight:700,
                          color: comp.type==="매매역산" ? C.amber : comp.type==="전세" ? "#3b5bdb" : C.emerald,
                          background: comp.type==="매매역산" ? "rgba(232,150,10,0.1)" : comp.type==="전세" ? "rgba(59,91,219,0.1)" : "rgba(15,165,115,0.1)",
                          padding:"1px 6px", borderRadius:10, display:"inline-block", marginTop:2
                        }}>{comp.type==="매매역산" ? "매매역산*" : comp.type}</p>}
                      </div>
                      <p style={{ fontSize:12, color:C.muted }}>{comp.deposit ? `${comp.deposit.toLocaleString()}만원` : "-"}</p>
                      <div>
                        <div style={{ background:`${C.indigo}10`, borderRadius:8, padding:"3px 8px", marginBottom:3 }}>
                          <p style={{ fontSize:11, fontWeight:800, color:C.indigo }}>{rentPerPy}만원/평</p>
                        </div>
                        <p style={{ fontSize:10, color:C.muted }}>{comp.contract || ""}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ④ 전략 & 팁 — AI 가 응답하지 않으면 실거래 계산만 보여준다 */}
            {!pResult.engine && (
              <p style={{ fontSize:13, color:C.muted, background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:"14px 18px", marginBottom:14 }}>AI 설명을 지금 불러오지 못해 실거래 계산 결과만 표시했습니다. 사용 횟수는 차감되지 않았습니다.</p>
            )}
            <div style={{ display: pResult.engine ? "grid" : "none", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:14 }}>
              <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:18 }}>
                <p style={{ fontSize:12, fontWeight:800, color:C.navy, marginBottom:10 }}>임대 전략 제안</p>
                <p style={{ fontSize:13, color:"#4a4a6a", lineHeight:1.85 }}>{pResult.strategy}</p>
              </div>
              <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:18 }}>
                <p style={{ fontSize:12, fontWeight:800, color:C.navy, marginBottom:10 }}>시장 정보</p>
                <div style={{ display:"flex", gap:16, marginBottom:10 }}>
                  <div>
                    <p style={{ fontSize:10, color:C.muted, marginBottom:3 }}>가격 추세 (AI 의견)</p>
                    <p style={{ fontSize:13, fontWeight:800, color:trendColor }}>{pResult.priceTrend}</p>
                  </div>
                  <div>
                    <p style={{ fontSize:10, color:C.muted, marginBottom:3 }}>공실 리스크 (AI 의견)</p>
                    <p style={{ fontSize:13, fontWeight:800, color:vacColor }}>{pResult.vacancyRisk}</p>
                  </div>
                </div>
                <p style={{ fontSize:12, color:"#4a4a6a", lineHeight:1.7, marginBottom:8 }}>{pResult.trendReason}</p>
                <div style={{ background:`${C.emerald}08`, border:`1px solid ${C.emerald}20`, borderRadius:10, padding:"8px 12px" }}>
                  <p style={{ fontSize:11, fontWeight:700, color:C.emerald, marginBottom:3 }}>협상 팁</p>
                  <p style={{ fontSize:12, color:"#4a4a6a" }}>{pResult.negotiationTip}</p>
                </div>
                <p style={{ fontSize:11, color:C.muted, marginTop:8 }}>{pResult.bestTiming}</p>
              </div>
            </div>

            {/* 데이터 한계 안내 */}
            {!pResult.hasRealData && (
              <div style={{ background:"rgba(239,68,68,0.06)", border:"1px solid rgba(239,68,68,0.25)", borderRadius:14, padding:"16px 20px", marginBottom:14 }}>
                <div style={{ display:"flex", gap:10, alignItems:"flex-start" }}>
                  <AlertTriangle size={20} color="#b91c1c" style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <p style={{ fontSize:13, fontWeight:800, color:"#b91c1c", marginBottom:6 }}>실거래가 데이터를 가져오지 못했습니다</p>
                    <p style={{ fontSize:12, color:"#7f1d1d", lineHeight:1.8, marginBottom:10 }}>
                      아래 수치는 AI가 일반 지식 기반으로 추정한 값입니다. 실제 시세와 크게 다를 수 있으므로 참고용으로만 활용하세요.
                    </p>
                    <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                      <span style={{ fontSize:11, color:"#b91c1c", background:"rgba(239,68,68,0.1)", padding:"3px 10px", borderRadius:20 }}>
                        주거·오피스텔 유형은 실거래 데이터가 제공됩니다
                      </span>
                      {(pResult.propertyType === "상가" || pResult.propertyType === "토지") && (
                        <span style={{ fontSize:11, color:"#b45309", background:"rgba(251,191,36,0.15)", padding:"3px 10px", borderRadius:20 }}>
                          {pResult.propertyType}는 전월세 실거래가 미공개 — 매매가 역산값
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
            {pResult.hasRealData && pResult.dataNote && (
              <div style={{ background:"rgba(59,91,219,0.04)", border:"1px solid rgba(59,91,219,0.15)", borderRadius:12, padding:"12px 16px", marginBottom:12, display:"flex", gap:10, alignItems:"flex-start" }}>
                <span style={{ fontSize:16, flexShrink:0 }}>ℹ️</span>
                <p style={{ fontSize:12, color:"#3b5bdb", lineHeight:1.7 }}>{pResult.dataNote}</p>
              </div>
            )}

            <div style={{ textAlign:"center", padding:"12px 0", borderTop:`1px solid ${C.border}` }}>
              <p style={{ fontSize:10, color:C.muted }}>
                {pResult.hasRealData
                  ? `국토교통부 실거래가 ${pResult.dataCount || pResult.rawStats?.count || ""}건 기반 · Ownly AI 분석 · ${pResult.analysisDate}`
                  : `AI 추정 분석 (실거래가 데이터 없음) · Ownly AI · ${pResult.analysisDate}`
                }
              </p>
              <p style={{ fontSize:9, color:C.muted, marginTop:2 }}>※ 본 분석은 참고용이며 실제 거래 시 공인중개사 및 감정평가사와 반드시 상담하시기 바랍니다</p>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

// useSearchParams 를 쓰므로 Suspense 로 감싼다 (premium/calculator 와 같은 방식)
export default function AIReportPage() {
  return <Suspense fallback={null}><AIReportContent /></Suspense>;
}
