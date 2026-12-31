// src/app/dashboard/market/valuation/page.js
"use client";
import { useState, useCallback } from "react";
import { useApp } from "../../../../context/AppContext";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from "recharts";
import { Home } from "lucide-react";
import PlanGate from "../../../../components/PlanGate";
import { REGIONS, LAWD_MAP as REGION_CODES } from "../../../../lib/regions";
import { LEGAL_CONVERSION_RATE } from "../../../../lib/constants";

// 매물 가치 추정 (플러스 플랜)
// 국토부 실거래(최근 6개월)만 사용: 매매 평당가 · 매매가 대비 임대료로 계산한 지역 수익률 · 유사 면적 임대 시세.
// 2026-10 이전에는 구별 "R-ONE 임대수익률"·"KB 평당가"를 코드에 직접 적어 폴백으로 썼으나, R-ONE 은 구별 아파트 임대수익률을
// 공표하지 않아 출처를 댈 수 없는 수치였다 → 제거. 실거래 표본이 없으면 추정하지 않고 "데이터 부족"으로 표시한다.

// 지역 — src/lib/regions.js 의 REGIONS(구 단위)에, LAWD_MAP 에만 있는 시 단위 코드(성남시 등 — 조회 시 구별로 풀어 합산)를 더한 목록
const REGION_OPTIONS = [
  ...REGIONS.map(r => ({ name: r.name, code: r.code, sido: r.sido.slice(0, 2), sigungu: r.sigungu })),
  ...Object.entries(REGION_CODES).filter(([, code]) => !REGIONS.some(r => r.code === code))
    .map(([name, code]) => ({ name, code, sido: name.split(" ")[0], sigungu: name.split(" ").slice(1).join(" ") })),
];
const LAWD_MAP = Object.fromEntries(REGION_OPTIONS.map(r => [r.name, r.code]));

// 물건 주소 → 지역명. 시·도와 시군구가 모두 주소에 있어야 하고, 겹치면 더 구체적인(긴) 시군구를 고른다. 못 찾으면 null
function regionFromAddr(addr) {
  if (!addr || typeof addr !== "string") return null;
  const hit = REGION_OPTIONS.filter(r => addr.includes(r.sido) && addr.includes(r.sigungu)).sort((a, b) => b.sigungu.length - a.sigungu.length)[0];
  return hit ? hit.name : null;
}

// 보증금(만원) → 월세(만원) 환산. 지역 수익률(api/market/regional-stats 의 depositToMonthly)과 같은 식·같은 법정 전환율 —
// 수익률은 "월세 + 보증금 환산 월세" 기준이므로, 그 수익률로 역산하는 임대료도 같은 식으로 환산해야 기준이 맞는다
const depositToMonthly = (dep) => Math.round(dep * (LEGAL_CONVERSION_RATE / 100) / 12);
const fmtYm = (ym) => ym ? `${String(ym).slice(0, 4)}.${String(ym).slice(4)}` : "";

function getLastNMonths(n) {
  const months = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      ym: `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: `${d.getFullYear().toString().slice(2)}.${String(d.getMonth() + 1).padStart(2, "0")}`,
    });
  }
  return months;
}

export default function ValuationPage() {
  return <PlanGate feature="vacancyLoss" page="valuation"><ValuationContent /></PlanGate>;
}

function ValuationContent() {
  const { tenants } = useApp();
  // 아파트 실거래만 쓰므로 빠른 선택은 주거 물건만 (상가·토지 제외)
  const homes = tenants.filter(t => t.pType === "주거");
  const [selectedId, setSelectedId] = useState("");
  const [region, setRegion] = useState(() => regionFromAddr(homes[0]?.addr) || "서울 강남구");
  const [area, setArea] = useState("");
  const [currentRent, setCurrentRent] = useState("");
  const [deposit, setDeposit] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const pickHome = (t) => {
    setSelectedId(String(t.id)); setResult(null); setError("");
    setCurrentRent(t.rent ? String(t.rent) : "");
    setDeposit(t.dep ? String(t.dep) : "");
    if (t.area_pyeong > 0) setArea(String(Math.round(t.area_pyeong * 3.3058 * 10) / 10)); // 등록 면적(평) → ㎡
    const r = regionFromAddr(t.addr);
    if (r) setRegion(r);
  };

  const estimate = useCallback(async () => {
    setLoading(true);
    setError("");
    setResult(null);
    const months = getLastNMonths(6);
    const lawdCd = LAWD_MAP[region];
    let regionYield = null;          // 지역 임대수익률(%) — 실거래 매매가·임대료로 계산. 표본 없으면 null
    let pricePerPyeong = null;  // 3.3㎡당 매매 평균(만원) — 실거래. 표본 없으면 null
    let realtimeSampleSize = null;
    let statsFailed = false;    // 지역 통계 호출 자체가 실패(429·500·네트워크) — "표본 부족"과 구분한다
    let yieldPeriod = null;     // 평당가·수익률 계산에 쓰인 계약월 범위 { from, to } (YYYYMM)
    const FETCH_FAIL = "국토부 실거래를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";

    // MOLIT 실거래로 평당가·수익률 직접 산출 (폴백 수치 없음)
    try {
      const realtimeRes = await fetch("/api/market/regional-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lawdCd, propTypes: ["apt"] }),
      });
      if (realtimeRes.ok) {
        const realtime = await realtimeRes.json();
        const apt = realtime?.types?.apt;
        if (apt?.avgPricePerPyeong > 0) {
          pricePerPyeong = apt.avgPricePerPyeong;
          realtimeSampleSize = apt.sampleSize;
        }
        if (apt?.yieldRate > 0) regionYield = apt.yieldRate;
        yieldPeriod = realtime?.period || null;
      } else statsFailed = true;
    } catch (e) {
      statsFailed = true;
      console.warn("지역 실거래 통계 조회 실패:", e.message);
    }
    if (statsFailed) { setError(FETCH_FAIL); setLoading(false); return; }

    const myArea = parseFloat(area);
    const myPyeong = myArea / 3.3058;

    try {
      // 국토부 실거래 임대 데이터 (월세 시세 파악)
      let allRents = [];
      let failedCount = 0;  // 조회에 실패한 계약월 수 — "0건"으로 둔갑시키지 않고 따로 센다
      let capped = false;   // 신고 건수가 조회 한도(200건)를 넘은 달이 있음
      await Promise.all(months.map(async ({ ym }) => {
        try {
          const res = await fetch(`/api/market/molit?type=apt_rent&lawdCd=${lawdCd}&dealYm=${ym}&numOfRows=200`);
          const d = await res.json();
          if (!res.ok || d.error || d.molitError || !Array.isArray(d.items)) { failedCount++; return; }
          if (d.totalCount > d.items.length) capped = true;
          d.items
            .filter(i => parseInt(String(i.monthlyRent || "0").replace(/,/g, ""), 10) > 0)
            .forEach(i => {
              allRents.push({
                monthly: parseInt(String(i.monthlyRent || "0").replace(/,/g, ""), 10),
                area: parseFloat(i.excluUseAr || "0"),
                deposit: parseInt(String(i.deposit || "0").replace(/,/g, ""), 10) || 0,
                apt: i.aptNm || "",
                ym,
              });
            });
        } catch { failedCount++; }
      }));
      if (failedCount === months.length) { setError(FETCH_FAIL); setLoading(false); return; }

      // 유사 면적 임대 시세 (±25%)
      const similarRents = allRents.filter(r => r.area > 0 && Math.abs(r.area - myArea) / myArea < 0.25);
      const rentVals = similarRents.map(r => r.monthly).sort((a, b) => a - b);
      const medianRent = rentVals[Math.floor(rentVals.length / 2)] || 0;
      const avgRent    = rentVals.length > 0 ? Math.round(rentVals.reduce((s, v) => s + v, 0) / rentVals.length) : 0;
      const p25Rent    = rentVals[Math.floor(rentVals.length * 0.25)] || 0;
      const p75Rent    = rentVals[Math.floor(rentVals.length * 0.75)] || 0;

      // 지역 수익률은 "월세 + 보증금 환산 월세" 기준 → 역산에 넣는 임대료도 같은 식으로 환산
      const avgEffRent = similarRents.length > 0
        ? Math.round(similarRents.reduce((s, r) => s + r.monthly + depositToMonthly(r.deposit), 0) / similarRents.length)
        : 0;

      // ── 계산값 3개 ──────────────────────────
      // ②③은 ①의 매매 평당가에 임대료 수준(지역 평균 대비)을 곱한 것과 같아 서로 독립된 추정이 아니다 → 화면에도 그렇게 적는다
      // 1. 매매 실거래 평당가 × 평수
      const priceValue = pricePerPyeong ? Math.round(pricePerPyeong * myPyeong / 10000 * 10) / 10 : null; // 억

      // 2. 내 임대료(월세 + 보증금 환산) ÷ 지역 수익률
      //    내 월세·보증금을 입력했을 때만 계산 — 지역 시세로 대신 채우면 ③과 같은 값이 된다
      const myRentVal = parseFloat(currentRent || "0") || 0;
      const myDepVal = parseFloat(deposit || "0") || 0;
      const myDepMonthly = depositToMonthly(myDepVal);
      const myEffRent = myRentVal + myDepMonthly;
      const incomeValue = myEffRent > 0 && regionYield > 0
        ? Math.round((myEffRent * 10000 * 12) / (regionYield / 100) / 100000000 * 10) / 10
        : null;

      // 3. 유사 면적 임대 시세(월세 + 보증금 환산 평균) ÷ 지역 수익률
      const rentBasedValue = avgEffRent > 0 && regionYield > 0
        ? Math.round((avgEffRent * 10000 * 12) / (regionYield / 100) / 100000000 * 10) / 10
        : null;

      // 참고 범위 — 계산값 최저·최고에 ±8% (통계적 신뢰구간이 아님)
      const estimates = [priceValue, incomeValue, rentBasedValue].filter(v => v !== null && v > 0);
      if (estimates.length === 0) {
        setError("이 지역은 최근 6개월 실거래 표본이 부족해 추정할 수 없습니다.");
        setLoading(false);
        return;
      }
      const low  = Math.round(Math.min(...estimates) * 0.92 * 10) / 10;
      const mid  = Math.round(estimates.reduce((s, v) => s + v, 0) / estimates.length * 10) / 10;
      const high = Math.round(Math.max(...estimates) * 1.08 * 10) / 10;

      // 내 수익률 (보증금 환산 포함 — 지역 수익률과 같은 기준)
      const impliedYield = myEffRent > 0 && mid > 0
        ? (myEffRent * 10000 * 12 / (mid * 100000000) * 100).toFixed(2)
        : null;

      // 월별 임대 시세 추이 (해당 면적대)
      const monthlyRentTrend = months.map(({ ym, label }) => {
        const monthRents = allRents
          .filter(r => r.ym === ym && r.area > 0 && Math.abs(r.area - myArea) / myArea < 0.25)
          .map(r => r.monthly);
        const avg = monthRents.length > 0
          ? Math.round(monthRents.reduce((s, v) => s + v, 0) / monthRents.length)
          : null;
        return { label, avg, count: monthRents.length };
      }).filter(m => m.avg !== null);

      // 면적대별 임대 시세 분포
      const areaGroups = [
        { range: "~50㎡", min: 0, max: 50 },
        { range: "50~66㎡", min: 50, max: 66 },
        { range: "66~84㎡", min: 66, max: 84 },
        { range: "84~102㎡", min: 84, max: 102 },
        { range: "102㎡~", min: 102, max: 9999 },
      ].map(g => {
        const group = allRents.filter(r => r.area >= g.min && r.area < g.max);
        const avg = group.length > 0
          ? Math.round(group.reduce((s, r) => s + r.monthly, 0) / group.length)
          : 0;
        return { range: g.range, avg, count: group.length };
      }).filter(g => g.count > 0);

      setResult({
        priceValue, incomeValue, rentBasedValue,
        low, mid, high, impliedYield,
        regionYield, pricePerPyeong, realtimeSampleSize, methodCount: estimates.length,
        medianRent, avgRent, p25Rent, p75Rent,
        similarCount: similarRents.length, totalRents: allRents.length,
        monthlyRentTrend, areaGroups,
        myArea, myPyeong: Math.round(myPyeong * 10) / 10,
        myRentVal, myDepMonthly, myEffRent, avgEffRent, region,
        yieldPeriod, failedCount, capped,
        rentPeriod: `${fmtYm(months[0].ym)}~${fmtYm(months[months.length - 1].ym)}`,
      });
    } catch (e) {
      console.error(e);
      setError("추정 중 오류: " + (e?.message || "알 수 없는 오류"));
    }
    setLoading(false);
  }, [region, area, currentRent, deposit]);

  return (
    <div style={{ padding: "28px 28px 80px", maxWidth: 960, margin: "0 auto", fontFamily: "'Pretendard','DM Sans',sans-serif" }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>매물 가치 추정</h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
          아파트 실거래 기준 — 국토부 매매 평당가와 임대료 역산으로 참고 범위를 계산합니다
        </p>
      </div>

      {/* 입력 */}
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 20, marginBottom: 20 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 12, textTransform: "uppercase", letterSpacing: "1px" }}>물건 정보 입력</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 12 }}>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>지역</label>
            <select value={region} onChange={e => { setRegion(e.target.value); setResult(null); setError(""); }}
              style={{ width: "100%", padding: "9px 12px", borderRadius: 10, border: "1.5px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 13 }}>
              {Object.keys(LAWD_MAP).map(k => <option key={k}>{k}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>전용면적 (㎡)</label>
            <input type="number" value={area} onChange={e => setArea(e.target.value)} placeholder="예: 59.9"
              style={{ width: "100%", padding: "9px 12px", borderRadius: 10, border: "1.5px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 13, boxSizing: "border-box" }} />
          </div>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>현재 월세 (만원, 선택)</label>
            <input type="number" value={currentRent} onChange={e => setCurrentRent(e.target.value)} placeholder="예: 150"
              style={{ width: "100%", padding: "9px 12px", borderRadius: 10, border: "1.5px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 13, boxSizing: "border-box" }} />
          </div>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>보증금 (만원, 선택)</label>
            <input type="number" value={deposit} onChange={e => setDeposit(e.target.value)} placeholder="예: 5000"
              style={{ width: "100%", padding: "9px 12px", borderRadius: 10, border: "1.5px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 13, boxSizing: "border-box" }} />
          </div>
        </div>
        {/* 내 물건 빠른 선택 — 아파트 실거래 기준이라 주거 물건만 */}
        {homes.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <p style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600, marginBottom: 6 }}>내 주거 물건에서 바로 선택</p>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {homes.map(t => (
                <button key={t.id} onClick={() => pickHome(t)} className={`chip${selectedId === String(t.id) ? " is-active" : ""}`} style={{ cursor: "pointer" }}>
                  {t.name} ({t.rent || 0}만원/월)
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 6, lineHeight: 1.6 }}>월세·보증금·지역을 채우고, 등록된 면적(평)이 있으면 ㎡로 환산해 넣습니다. 전용면적과 다르면 고쳐 주세요.</p>
          </div>
        )}
        <p style={{ fontSize: 11, color: "var(--text-faint)", marginBottom: 12, lineHeight: 1.6 }}>아파트 실거래 기준입니다 — 빌라·오피스텔·상가는 실제와 차이가 클 수 있습니다. 보증금은 법정 전환율(연 {LEGAL_CONVERSION_RATE}%)로 월세로 환산해 지역 수익률과 같은 기준으로 계산합니다.</p>
        <button onClick={estimate} disabled={loading || !area}
          style={{ padding: "10px 24px", borderRadius: 10, background: loading || !area ? "#94a3b8" : "#1a2744", color: "#fff", fontWeight: 700, fontSize: 13, border: "none", cursor: loading || !area ? "not-allowed" : "pointer" }}>
          {loading ? "추정 중..." : "가치 추정"}
        </button>
      </div>

      {error && <div style={{ padding: "12px 16px", borderRadius: 10, background: "#fff1f2", border: "1px solid #fecdd3", color: "#e11d48", fontSize: 13, marginBottom: 16 }}>{error}</div>}

      {result && (<>
        {/* 데이터 출처 */}
        <div style={{ background: "rgba(26,39,68,0.04)", border: "1px solid rgba(26,39,68,0.12)", borderRadius: 12, padding: "12px 16px", marginBottom: 20, display: "flex", gap: 10 }}>
          <div>
            <p style={{ fontSize: 12, fontWeight: 700, color: "var(--text)", marginBottom: 2 }}>계산 방법 및 데이터 출처 (아파트 실거래 기준)</p>
            <p style={{ fontSize: 11, color: "var(--text-muted)", lineHeight: 1.7 }}>
              <strong>① 매매 평당가 × 면적:</strong> {result.pricePerPyeong
                ? <>국토부 아파트 매매 실거래 {result.yieldPeriod ? `계약월 ${fmtYm(result.yieldPeriod.from)}~${fmtYm(result.yieldPeriod.to)}` : "최근 6개월"} 평균 ({result.region} 3.3㎡당 {result.pricePerPyeong.toLocaleString()}만원, {result.realtimeSampleSize?.trade || 0}건)</>
                : <>매매 실거래 표본이 없어 계산하지 않았습니다</>}<br/>
              <strong>② 내 임대료 ÷ 지역 수익률:</strong> {!result.regionYield
                ? <>지역 수익률을 계산할 표본이 없어 계산하지 않았습니다</>
                : result.myEffRent > 0
                  ? <>(월세 {result.myRentVal.toLocaleString()}만원 + 보증금 환산 월세 {result.myDepMonthly.toLocaleString()}만원) × 12 ÷ 지역 임대수익률 {result.regionYield}% — 수익률은 같은 기간 매매 평당가 대비 임대료이며, 양쪽 모두 보증금을 법정 전환율 연 {LEGAL_CONVERSION_RATE}%로 월세 환산합니다</>
                  : <>월세(또는 보증금)를 입력하면 계산됩니다</>}<br/>
              <strong>③ 유사 면적 임대 시세 ÷ 지역 수익률:</strong> {result.similarCount > 0
                ? <>국토부 실거래 계약월 {result.rentPeriod} 유사 면적(±25%) 월세 계약 {result.similarCount}건의 평균(월세 + 보증금 환산 = 월 {result.avgEffRent.toLocaleString()}만원)을 같은 수익률로 역산</>
                : <>유사 면적 월세 계약 표본이 없어 계산하지 않았습니다</>}<br/>
              ②·③은 ①의 매매 평당가에 임대료 수준(지역 평균 대비)을 곱한 것과 같아, 세 값은 서로 독립된 추정이 아닙니다.<br/>
              <span style={{ color: "#e8960a", fontSize: 10 }}>참고용 추정치이며 실제 매매가는 단지·동·층·향·노후도에 따라 달라집니다. 감정평가는 공인된 감정평가법인 상담을 권장합니다.</span>
            </p>
          </div>
        </div>

        {/* 가치 범위 */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 24, marginBottom: 16 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>실거래 기반 참고 범위</p>
          <p style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 20 }}>
            {result.region} · {result.myArea}㎡ ({result.myPyeong}평) · 아파트 실거래 기준 · 계산값 {result.methodCount}개의 최저~최고에 ±8%를 더한 참고 범위입니다 (통계적 신뢰구간이 아닙니다)
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 20 }}>
            {[
              { label: "하단", value: result.low, sub: "최저 계산값 −8%", color: "#64748b" },
              { label: "계산값 평균", value: result.mid, sub: `계산값 ${result.methodCount}개의 단순 평균`, color: "#1a2744", highlight: true },
              { label: "상단", value: result.high, sub: "최고 계산값 +8%", color: "#64748b" },
            ].map((v, i) => (
              <div key={i} style={{
                textAlign: "center", padding: "20px 12px",
                background: v.highlight ? "var(--surface)" : "var(--surface2)",
                borderRadius: 14, border: `2px solid ${v.highlight ? "rgba(26,39,68,0.2)" : "var(--border)"}`,
              }}>
                <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600, marginBottom: 6 }}>{v.label}</div>
                <div style={{ fontSize: v.highlight ? 36 : 28, fontWeight: 900, color: v.color }}>{v.value}억</div>
                <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 4 }}>{v.sub}</div>
              </div>
            ))}
          </div>

          {/* 계산값별 — ②는 내 임대료를 입력했을 때만 */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 16 }}>
            {[
              { label: "① 매매 평당가 × 면적", value: result.priceValue, desc: result.pricePerPyeong ? `매매 실거래 ${result.pricePerPyeong.toLocaleString()}만/평 기준` : "매매 실거래 표본 없음" },
              { label: "② 내 임대료 ÷ 지역 수익률", value: result.incomeValue, empty: result.regionYield && !(result.myEffRent > 0) ? "월세를 입력하면 계산됩니다" : null, desc: result.regionYield ? `지역 실거래 수익률 ${result.regionYield}% 적용 · 보증금 환산 포함` : "수익률 표본 없음" },
              { label: "③ 유사 면적 시세 ÷ 지역 수익률", value: result.rentBasedValue, desc: result.similarCount > 0 ? `유사 면적 월세 계약 ${result.similarCount}건 평균 · 보증금 환산 포함` : "유사 면적 표본 없음" },
            ].map((m, i) => (
              <div key={i} style={{ padding: "12px 14px", background: "var(--surface2)", borderRadius: 10, border: "1px solid var(--border)" }}>
                <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600, marginBottom: 4 }}>{m.label}</div>
                <div style={{ fontSize: m.value ? 20 : 14, fontWeight: 800, color: m.value ? "var(--text)" : "var(--text-faint)" }}>
                  {m.value ? `${m.value}억` : (m.empty || "데이터 부족")}
                </div>
                <div style={{ fontSize: 10, color: "var(--text-faint)", marginTop: 2 }}>{m.desc}</div>
              </div>
            ))}
          </div>

          {result.impliedYield && (
            <div style={{ padding: "14px 16px", borderRadius: 12, background: "rgba(15,165,115,0.08)", border: "1px solid rgba(15,165,115,0.2)", display: "flex", alignItems: "center", gap: 12 }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0fa573" }}>임대 수익률 {result.impliedYield}% (보증금 환산 포함)</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                  월세 {result.myRentVal.toLocaleString()}만원 + 보증금 환산 월세 {result.myDepMonthly.toLocaleString()}만원 기준 · 계산값 평균 {result.mid}억 대비{result.regionYield ? ` · 지역 실거래 수익률 ${result.regionYield}%와 같은 기준` : ""}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 2단 차트 */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
          {/* 면적대별 월세 */}
          {result.areaGroups.length > 0 && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: "20px 16px 10px" }}>
              <p style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>면적대별 평균 월세</p>
              <p style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 14 }}>국토부 실거래 · {result.region} · 최근 6개월</p>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={result.areaGroups}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="range" tick={{ fontSize: 10, fill: "var(--text-muted)" }} />
                  <YAxis tick={{ fontSize: 10, fill: "var(--text-muted)" }} unit="만" />
                  <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)" }}
                    formatter={(v, n, p) => [`${v}만원 (${p.payload.count}건)`]} />
                  <Bar dataKey="avg" fill="#1a2744" radius={[5, 5, 0, 0]} opacity={0.85} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* 유사 면적 월세 추이 */}
          {result.monthlyRentTrend.length > 0 && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: "20px 16px 10px" }}>
              <p style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>유사 면적 월세 추이</p>
              <p style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 14 }}>
                {result.myArea}㎡ ±25% 면적 · 최근 6개월 월평균
              </p>
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={result.monthlyRentTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--text-muted)" }} />
                  <YAxis tick={{ fontSize: 10, fill: "var(--text-muted)" }} unit="만" domain={["auto","auto"]} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)" }}
                    formatter={(v) => [`${v}만원`, "평균 월세"]} />
                  <Line type="monotone" dataKey="avg" stroke="#1a2744" strokeWidth={2.5}
                    dot={{ fill: "#1a2744", r: 4, strokeWidth: 0 }} name="avg" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* 실거래 월세 요약 */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 20 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 14 }}>
            실거래 임대 시세 요약 ({result.region} · {result.myArea}㎡ 유사 면적)
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
            {[
              { label: "중앙값 (Median)", value: result.medianRent, desc: "실거래 월세 중앙값" },
              { label: "평균", value: result.avgRent, desc: "유사면적 평균 월세" },
              { label: "하위 25% (Q1)", value: result.p25Rent, desc: "저렴한 매물 기준" },
              { label: "상위 25% (Q3)", value: result.p75Rent, desc: "비싼 매물 기준" },
            ].map(s => ({ ...s, value: result.similarCount > 0 ? `${s.value}만원` : "표본 없음" })).map((s, i) => (
              <div key={i} style={{ padding: "14px 16px", background: "var(--surface2)", borderRadius: 12, border: "1px solid var(--border)" }}>
                <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600, marginBottom: 6 }}>{s.label}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: result.similarCount > 0 ? "var(--text)" : "var(--text-faint)" }}>{s.value}</div>
                <div style={{ fontSize: 10, color: "var(--text-faint)", marginTop: 2 }}>{s.desc}</div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 14, lineHeight: 1.7 }}>
            ※ 유사 면적 ({result.myArea}㎡ ±25%) 기준 월세 계약 {result.similarCount}건 / 전체 {result.totalRents}건 (계약월 {result.rentPeriod} · 전세 제외 · 보증금 별도 월세액).{result.capped ? " 신고가 200건을 넘는 달은 앞 200건만 반영했습니다." : ""}{result.failedCount > 0 ? ` ${result.failedCount}개월은 조회 실패로 제외했습니다.` : ""} 추정치는 참고용이며 법적 효력이 없습니다.
          </p>
        </div>
      </>)}

      {!result && !loading && !error && (
        <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-muted)" }}>
          <Home size={32} strokeWidth={1.5} color="var(--text-faint)" style={{ marginBottom: 12 }} />
          <p style={{ fontSize: 14, fontWeight: 600 }}>지역과 면적을 입력하면 참고 범위를 계산합니다</p>
          <p style={{ fontSize: 12, marginTop: 4 }}>국토부 아파트 실거래 기반 (참고용)</p>
        </div>
      )}
    </div>
  );
}
