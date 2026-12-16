"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import SiteFooter from "../../components/SiteFooter";
import { PREFILL_ADDR_KEY } from "../../lib/constants";
import { trackTool, trackToolAction, trackToolCta } from "../../lib/track";
import { REGIONS } from "../../lib/regions";
import SignupGate from "../../components/SignupGate";

// 가입 후 대시보드 온보딩이 이 주소를 그대로 이어받아 첫 물건 등록을 1클릭으로 줄인다
const SIGNUP_HREF = `/login?mode=signup&next=${encodeURIComponent("/dashboard")}`;

// 공개 공실/수익 진단 페이지
// 주소 + 월세(옵션) 입력 → MOLIT + AI 분석 → 등급(A/B/C/D) + 공유 가능한 OG 이미지 URL

const TYPES = [
  { v: "주거", icon: "🏠" },
  { v: "상가", icon: "🏪" },
  { v: "오피스텔", icon: "🏢" },
  { v: "토지", icon: "🌳" },
];

export default function DiagnoseClient() {
  const [addr, setAddr] = useState("");
  const [pType, setPType] = useState("주거");
  const [myRent, setMyRent] = useState("");
  const [areaPy, setAreaPy] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [report, setReport] = useState(null);

  useEffect(() => {
    trackTool("diagnose");
    // 공유 링크·시세 페이지(/diagnose?addr=...)로 들어오면 주소를 미리 채운다
    try {
      const q = new URLSearchParams(window.location.search);
      const a = q.get("addr");
      if (a) Promise.resolve().then(() => {
        const o = { addr: a.slice(0, 80), pType: TYPES.some((t) => t.v === (q.get("t") || q.get("pType"))) ? (q.get("t") || q.get("pType")) : "주거" /* 공유 링크는 pType= 으로 만든다 */, myRent: (q.get("rent") || "").replace(/\D/g, ""), areaPy: (q.get("area") || "").replace(/\D/g, "") };
        setAddr(o.addr); setPType(o.pType); setMyRent(o.myRent); setAreaPy(o.areaPy);
        if (q.get("auto") === "1") submit(o); // 가입 후 돌아오면 같은 조건으로 다시 진단해 전체 결과를 바로 보여준다
      });
    } catch {}
  }, []);
  const onSignupCta = () => {
    try { if (addr.trim()) localStorage.setItem(PREFILL_ADDR_KEY, addr.trim()); } catch {}
    trackToolCta("diagnose");
  };

  // o: 가입 후 복귀 시 URL 로 복원한 입력 (state 반영 전이라 직접 받는다). 버튼 클릭 이벤트 객체가 와도 무시된다
  const submit = async (o = {}) => {
    const A = typeof o.addr === "string" ? o.addr : addr, PT = o.pType || pType;
    const R = typeof o.myRent === "string" ? o.myRent : myRent, AR = typeof o.areaPy === "string" ? o.areaPy : areaPy;
    if (!A.trim()) { setErr("주소를 입력해주세요"); return; }
    if ((PT === "상가" || PT === "토지") && !(Number(AR) > 0)) { setErr(`${PT}는 면적(평)을 입력해야 계산할 수 있습니다`); return; }
    trackToolAction("diagnose", "analysis_requested", { property_type: PT, has_rent: !!R, has_area: !!AR });
    setErr(""); setLoading(true); setReport(null);
    try {
      // lawdCd 추출
      let lawdCd = null;
      try {
        const geoRes = await fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: A.trim() }),
        });
        const geoData = await geoRes.json();
        if (geoData.sigunguCode) lawdCd = geoData.sigunguCode;
      } catch {}

      const res = await fetch("/api/ai-pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: A.trim(), propertyType: PT, lawdCd, myRent: R, areaPyeong: AR }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || "분석 서버가 잠시 응답하지 않습니다. 잠시 후 다시 시도해주세요.");

      // 등급 산정 로직 (MOLIT 실데이터 존재 + 시장 포지션 기반)
      const score = calcScore(data);
      const grade = scoreToGrade(score);
      setReport({ ...data, score, grade });
      trackToolAction("diagnose", "analysis_completed", { has_real_data: !!data.hasRealData, grade });
    } catch (e) {
      setErr(e.message || "분석 중 오류가 발생했습니다");
    }
    setLoading(false);
  };

  const shareUrl = report
    ? `https://www.ownly.kr/diagnose?addr=${encodeURIComponent(addr)}&grade=${report.grade}&score=${report.score}&pType=${encodeURIComponent(pType)}`
    : "";
  const ogImageUrl = report
    ? `https://www.ownly.kr/api/og/diagnose?addr=${encodeURIComponent(addr)}&grade=${report.grade}&score=${report.score}&pType=${encodeURIComponent(pType)}`
    : "";

  const share = () => {
    if (!report) return;
    const title = `${addr} ${report.grade}등급 입지 진단`;
    if (navigator.share) {
      navigator.share({ title, url: shareUrl }).catch(() => {});
    } else {
      navigator.clipboard.writeText(shareUrl).then(() => alert("링크가 복사되었습니다")).catch(() => {});
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f5f4f0", fontFamily: "'Pretendard','DM Sans',sans-serif" }}>
      <header style={{ background: "#fff", borderBottom: "1px solid #ebe9e3", padding: "14px 24px" }}>
        <div style={{ maxWidth: 760, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
            <span style={{ fontSize: 16, fontWeight: 900, color: "#1a2744" }}>온리</span>
            <span style={{ fontSize: 11, color: "#8a8a9a" }}>| 무료 진단</span>
          </Link>
          <Link href={SIGNUP_HREF} onClick={onSignupCta} style={{ padding: "7px 14px", background: "#1a2744", color: "#fff", borderRadius: 8, fontSize: 12, fontWeight: 700, textDecoration: "none" }}>무료 시작 →</Link>
        </div>
      </header>

      <div style={{ maxWidth: 760, margin: "0 auto", padding: "32px 24px 56px" }}>
        <section style={{ marginBottom: 22 }}>
          <p style={{ fontSize: 11, fontWeight: 800, color: "#5b4fcf", letterSpacing: "1.5px", marginBottom: 6 }}>FREE DIAGNOSIS</p>
          <h1 style={{ fontSize: 26, fontWeight: 900, color: "#1a2744", lineHeight: 1.3 }}>내 물건 등급 즉시 진단</h1>
          <p style={{ fontSize: 13, color: "#6a6a7a", marginTop: 6, lineHeight: 1.7 }}>
            주소만 넣으면 국토부 실거래 + AI 분석으로 <b>입지 등급(A~D)</b>과 점수를 즉시 확인합니다. 적정 월세 범위·시장 포지션·공실 리스크는 무료 가입 후 볼 수 있어요.
            카카오톡 공유로 친구와 비교해보세요.
          </p>
        </section>

        {/* 입력 폼 */}
        <section style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "22px 24px", marginBottom: 16 }}>
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#6a6a7a", marginBottom: 6 }}>유형</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {TYPES.map(t => (
                <button key={t.v} onClick={() => setPType(t.v)}
                  style={{ padding: "8px 14px", borderRadius: 9, border: `2px solid ${pType === t.v ? "#5b4fcf" : "#ebe9e3"}`, background: pType === t.v ? "rgba(91,79,207,0.08)" : "transparent", color: pType === t.v ? "#5b4fcf" : "#8a8a9a", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                  {t.icon} {t.v}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#6a6a7a", marginBottom: 6 }}>주소 *</label>
            <input value={addr} onChange={e => setAddr(e.target.value)} placeholder="예: 서울 마포구 합정동 123"
              style={{ width: "100%", padding: "12px 14px", fontSize: 14, color: "#1a2744", background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 9, outline: "none", boxSizing: "border-box" }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#6a6a7a", marginBottom: 6 }}>현재 월세 (만원) <span style={{ color: "#8a8a9a", fontWeight: 500 }}>선택</span></label>
              <input type="number" value={myRent} onChange={e => setMyRent(e.target.value)} placeholder="120"
                style={{ width: "100%", padding: "11px 13px", fontSize: 14, color: "#1a2744", background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 9, outline: "none", boxSizing: "border-box" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#6a6a7a", marginBottom: 6 }}>전용면적 (평) <span style={{ color: "#8a8a9a", fontWeight: 500 }}>{pType === "상가" || pType === "토지" ? "필수" : "선택"}</span></label>
              <input type="number" value={areaPy} onChange={e => setAreaPy(e.target.value)} placeholder="20"
                style={{ width: "100%", padding: "11px 13px", fontSize: 14, color: "#1a2744", background: "#f8f7f4", border: "1px solid #ebe9e3", borderRadius: 9, outline: "none", boxSizing: "border-box" }} />
            </div>
          </div>
          <button onClick={() => submit()} disabled={loading}
            style={{ width: "100%", padding: "13px", borderRadius: 10, background: loading ? "#8a8a9a" : "linear-gradient(135deg,#1a2744,#5b4fcf)", color: "#fff", fontSize: 14, fontWeight: 800, border: "none", cursor: loading ? "not-allowed" : "pointer" }}>
            {loading ? "⏳ 실거래 + AI 분석 중..." : "🎯 지금 진단받기"}
          </button>
          {err && <p style={{ marginTop: 10, fontSize: 12, color: "#e8445a", fontWeight: 600 }}>{err}</p>}
        </section>

        {/* 결과 */}
        {report && (
          <>
            {/* 메인 등급 카드 */}
            <section style={{ background: "linear-gradient(135deg,#1a2744,#2d4270,#5b4fcf)", color: "#fff", borderRadius: 18, padding: "28px 28px", marginBottom: 14 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.7)", letterSpacing: "1.5px", marginBottom: 8 }}>📍 {addr}</p>
              <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 16 }}>
                <GradeCircle grade={report.grade} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 13, color: "rgba(255,255,255,0.7)", fontWeight: 600, marginBottom: 4 }}>종합 점수</p>
                  <p style={{ fontSize: 40, fontWeight: 900, lineHeight: 1 }}>{report.score}<span style={{ fontSize: 18, color: "rgba(255,255,255,0.5)" }}>/100</span></p>
                  <p style={{ fontSize: 13, marginTop: 6, color: "rgba(255,255,255,0.85)" }}>
                    {gradeLabel(report.grade)}
                  </p>
                </div>
              </div>
              {report.dataNote && (
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.7)", padding: "9px 13px", background: "rgba(255,255,255,0.08)", borderRadius: 8 }}>
                  {report.dataNote}
                </div>
              )}
              <p style={{ fontSize: 11, color: "rgba(255,255,255,0.72)", lineHeight: 1.65, margin: "12px 0 0" }}>
                이 점수는 최근 실거래 비교·입력 정보·시장 신호를 조합한 참고 지표이며, 감정가·투자 수익 또는 공실을 보장하지 않습니다.
              </p>
            </section>

            {/* 세부 지표·적정 월세 범위 — 비로그인은 등급·점수까지만, 전체는 무료 가입 후 (2026-09-29) */}
            <SignupGate tool="diagnose" title="적정 월세 범위·공실 위험 전체 보기"
              items={["이 지역 적정 월세 범위와 평균 보증금", "시장 포지션(저평가·적정·고평가)", "공실 리스크와 가격 추세"]}
              next={`/diagnose?addr=${encodeURIComponent(addr)}&t=${encodeURIComponent(pType)}&rent=${myRent}&area=${areaPy}&auto=1`}
              onSignup={() => { try { if (addr.trim()) localStorage.setItem(PREFILL_ADDR_KEY, addr.trim()); } catch {} }}>
              <>
              {/* 세부 지표 */}
              <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 14 }}>
                <InfoCard label="시장 포지션" value={report.marketPosition || report.positionNote || "비교 보류"} color={report.marketPosition ? positionColor(report.marketPosition) : "#8a8a9a"} />
                <InfoCard label="공실 리스크 (AI 의견)" value={report.vacancyRisk || "의견 없음"} color={riskColor(report.vacancyRisk)} />
                <InfoCard label="가격 추세 (AI 의견)" value={report.priceTrend || "의견 없음"} color="#5b4fcf" />
              </section>

              {report.rentRange && (
                <section style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 12, padding: "18px 22px", marginBottom: 14 }}>
                  <h3 style={{ fontSize: 13, fontWeight: 800, color: "#1a2744", marginBottom: 10 }}>💰 적정 월세 범위</h3>
                  <p style={{ fontSize: 22, fontWeight: 900, color: "#1a2744" }}>
                    {report.rentRange.min}~{report.rentRange.max}<span style={{ fontSize: 14, color: "#8a8a9a", fontWeight: 600, marginLeft: 4 }}>만원/월</span>
                  </p>
                  {report.avgRent && <p style={{ fontSize: 12, color: "#8a8a9a", marginTop: 4 }}>중간값 {report.avgRent}만원{report.avgDeposit ? ` · 보증금 ${report.avgDeposit.toLocaleString()}만원` : ""}</p>}
                </section>
              )}

              <section style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 12, padding: "16px 18px", marginBottom: 14 }}>
                <p style={{ fontSize: 12.5, fontWeight: 800, color: "#1a2744", marginBottom: 6 }}>이 결과를 읽는 방법</p>
                <p style={{ fontSize: 12, color: "#6a6a7a", lineHeight: 1.7, margin: 0 }}>
                  적정 임대료 범위는 동일 지역·유형의 공개 실거래로 계산한 참고값이며, 상가·토지는 매매가에서 역산합니다. 보증금, 면적, 층·관리 상태, 계약 조건에 따라 달라질 수 있으므로 실제 계약 전에는 개별 거래 조건을 확인해 주세요.
                </p>
              </section>

              </>
            </SignupGate>

            {/* 공유 */}
            <section style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 14, padding: "20px 24px", marginBottom: 14 }}>
              <p style={{ fontSize: 13, fontWeight: 800, color: "#1a2744", marginBottom: 10 }}>📤 친구와 비교해보세요</p>
              <p style={{ fontSize: 12, color: "#6a6a7a", marginBottom: 12, lineHeight: 1.6 }}>공유 링크엔 {report.grade}등급 진단 카드가 카카오톡·SNS에 큰 이미지로 노출됩니다.</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button onClick={share} style={{ padding: "10px 18px", borderRadius: 10, background: "#fee500", color: "#3c1e1e", fontSize: 13, fontWeight: 800, border: "none", cursor: "pointer" }}>💬 카톡·링크 공유</button>
                <a href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(`${addr} ${report.grade}등급 입지 진단 결과`)}`} target="_blank" rel="noopener noreferrer"
                  style={{ padding: "10px 18px", borderRadius: 10, background: "#000", color: "#fff", fontSize: 13, fontWeight: 700, textDecoration: "none" }}>𝕏 X 공유</a>
                <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`} target="_blank" rel="noopener noreferrer"
                  style={{ padding: "10px 18px", borderRadius: 10, background: "#1877f2", color: "#fff", fontSize: 13, fontWeight: 700, textDecoration: "none" }}>페이스북</a>
              </div>
            </section>

            {/* CTA */}
            <section style={{ background: "linear-gradient(135deg,#0fa573,#5b4fcf)", color: "#fff", borderRadius: 14, padding: "24px 26px" }}>
              <p style={{ fontSize: 17, fontWeight: 900, marginBottom: 8 }}>이 물건, 계속 관리하고 싶다면</p>
              <p style={{ fontSize: 13, opacity: 0.9, marginBottom: 16, lineHeight: 1.7 }}>무료 가입하면 적정 월세·공실 리스크까지 전체 진단을 보고, 물건 3개까지 수금·계약·만료 알림을 자동으로 관리할 수 있어요. 세금 시뮬레이터·카카오 알림톡은 플러스 플랜에서.</p>
              <Link href={SIGNUP_HREF} onClick={onSignupCta} style={{ display: "inline-block", padding: "11px 24px", background: "#fff", color: "#1a2744", borderRadius: 10, fontSize: 13, fontWeight: 800, textDecoration: "none" }}>
                무료로 시작하기 →
              </Link>
            </section>

            {/* 관련 도구 */}
            <section style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Link href="/sise" style={{ padding: "14px 16px", background: "#fff", border: "1px solid #ebe9e3", borderRadius: 10, textDecoration: "none", color: "#1a2744" }}>
                <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, marginBottom: 3 }}>🗺️ 이 지역 전체 시세</p>
                <p style={{ fontSize: 13, fontWeight: 700, color: "#5b4fcf" }}>전국 {REGIONS.length}개 지역 실거래 →</p>
              </Link>
              <Link href="/tools/yield" style={{ padding: "14px 16px", background: "#fff", border: "1px solid #ebe9e3", borderRadius: 10, textDecoration: "none", color: "#1a2744" }}>
                <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, marginBottom: 3 }}>📊 수익률 계산</p>
                <p style={{ fontSize: 13, fontWeight: 700, color: "#e8960a" }}>10년 시뮬레이션 →</p>
              </Link>
            </section>
          </>
        )}
      </div>

      <SiteFooter />
    </div>
  );
}

function calcScore(data) {
  let score = 70; // 기본
  // 실거래 데이터 유무
  if (data.hasRealData) score += 5;
  // 시장 포지션 (-2~2 → -10~+10)
  if (typeof data.marketPositionScore === "number") score += data.marketPositionScore * 5;
  // 공실 리스크
  if (data.vacancyRisk === "낮음") score += 8;
  else if (data.vacancyRisk === "높음") score -= 10;
  // 가격 추세
  if (data.priceTrend === "상승") score += 5;
  else if (data.priceTrend === "하락") score -= 5;
  return Math.max(20, Math.min(100, Math.round(score)));
}
function scoreToGrade(s) {
  if (s >= 85) return "A";
  if (s >= 70) return "B";
  if (s >= 55) return "C";
  return "D";
}
function gradeLabel(g) {
  return { A: "최우수 입지 — 현재 전략 유지", B: "우수 입지 — 소폭 조정 권장", C: "보통 입지 — 전략 재검토 필요", D: "주의 입지 — 적극적 조정 필요" }[g] || "";
}
function GradeCircle({ grade }) {
  const colors = { A: "#10b981", B: "#3b82f6", C: "#f59e0b", D: "#ef4444" };
  return (
    <div style={{ width: 84, height: 84, borderRadius: "50%", background: "rgba(255,255,255,0.12)", border: `3px solid ${colors[grade] || "#fff"}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ fontSize: 44, fontWeight: 900, color: colors[grade] || "#fff" }}>{grade}</span>
    </div>
  );
}
function InfoCard({ label, value, color }) {
  return (
    <div style={{ background: "#fff", border: "1px solid #ebe9e3", borderRadius: 11, padding: "14px 16px" }}>
      <p style={{ fontSize: 11, color: "#8a8a9a", fontWeight: 700, marginBottom: 4 }}>{label}</p>
      <p style={{ fontSize: 16, fontWeight: 900, color }}>{value}</p>
    </div>
  );
}
function positionColor(p) {
  return { 저평가: "#0fa573", 적정: "#5b4fcf", 고평가: "#e8445a" }[p] || "#5b4fcf";
}
function riskColor(r) {
  return { 낮음: "#0fa573", 보통: "#e8960a", 높음: "#e8445a" }[r] || "#8a8a9a";
}
