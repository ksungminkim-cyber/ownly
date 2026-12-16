"use client";
import { useState, useEffect } from "react";
import { findLawdCodeFromAddr, findRegionFromAddr, LAWD_MAP } from "../lib/regions";
import { fmtManwon, renewalCapText } from "../lib/rent";
import { toast } from "./shared";

// 갱신 가이드 — 만료 120일 이내 세입자 대상, 벤치마크 기반 인상 제안
// 주택임대차보호법 §7 · 상가건물 임대차보호법 §11(환산보증금 기준 이내): 갱신 시 임대료 인상 5% 상한

const LEGAL_CAP = 0.05; // 5%
const CACHE_KEY = "ownly_renewal_cache";
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

function getCached(region, type) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw);
    const key = `${region}__${type}`;
    const e = all[key];
    if (!e || Date.now() - e.ts > CACHE_TTL) return null;
    return e.data;
  } catch { return null; }
}

function setCached(region, type, data) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[`${region}__${type}`] = { ts: Date.now(), data };
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {}
}

async function fetchMedianRent(lawdCd, type = "apt_rent") {
  const now = new Date();
  const months = [];
  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i - 1, 1);
    months.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  const rents = [];
  for (const ym of months) {
    try {
      const res = await fetch(`/api/market/molit?type=${type}&lawdCd=${lawdCd}&dealYm=${ym}&numOfRows=100`);
      if (!res.ok) continue;
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      items.forEach(r => {
        const m = Number(r.monthlyRent);
        if (m > 0) rents.push(m);
      });
    } catch {}
  }
  if (rents.length === 0) return null;
  rents.sort((a, b) => a - b);
  return { median: rents[Math.floor(rents.length / 2)], count: rents.length };
}

export default function RenewalGuide({ tenant, daysLeft }) {
  const [benchmark, setBenchmark] = useState(null);
  const [loading, setLoading] = useState(true);
  const isShop = (tenant.pType || tenant.p_type) === "상가";
  const capText = renewalCapText(tenant);
  const region = isShop ? null : findRegionFromAddr(tenant.addr); // 상가 월세는 실거래가가 공개되지 않는다 — 예전엔 오피스텔 시세와 비교해 주었다
  const lawdCd = region ? LAWD_MAP[region] : null;
  const isCommercial = (tenant.pType || tenant.p_type) === "상가" || (tenant.sub || tenant.sub_type) === "오피스텔";
  const molitType = isCommercial ? "offi_rent" : "apt_rent";
  const currentRent = Number(tenant.rent) || 0;

  useEffect(() => {
    if (!region || !lawdCd) { setLoading(false); return; }
    const cached = getCached(region, molitType);
    if (cached) { setBenchmark(cached); setLoading(false); return; }
    setLoading(true);
    fetchMedianRent(lawdCd, molitType)
      .then(d => {
        if (d) { setCached(region, molitType, d); setBenchmark(d); }
      })
      .finally(() => setLoading(false));
  }, [region, lawdCd, molitType]);

  if (currentRent === 0) return null;

  const maxLegalRent = Math.round(currentRent * (1 + LEGAL_CAP));
  const gap = benchmark ? benchmark.median - currentRent : 0;
  const gapPct = benchmark && benchmark.median > 0 ? Math.round((gap / benchmark.median) * 100) : 0;

  // 제안가: 법적 상한과 시장 중위값 중 작은 값 (단 현재보다 낮으면 유지 추천)
  let suggestedRent = currentRent;
  let recommendation = "currentHold";
  if (benchmark && benchmark.median > currentRent) {
    suggestedRent = Math.min(maxLegalRent, benchmark.median);
    recommendation = suggestedRent >= maxLegalRent ? "capMax" : "marketRate";
  } else if (benchmark && benchmark.median < currentRent * 0.9) {
    recommendation = "keepOrReduce";
  }
  const increase = suggestedRent - currentRent;
  const annualIncrease = increase * 12;

  return (
    <div style={{ background: "linear-gradient(135deg,rgba(91,79,207,0.04),rgba(26,39,68,0.04))", border: "1.5px solid rgba(91,79,207,0.2)", borderRadius: 12, padding: "14px 16px", marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <p style={{ fontSize: 12, fontWeight: 800, color: "#5b4fcf" }}>🎯 갱신 가이드 {daysLeft > 0 && `(D-${daysLeft})`}</p>
        <span style={{ fontSize: 10, color: "#8a8a9a" }}>{capText ? "법적 상한 +5%" : "5% 상한 적용 제외"}</span>
      </div>

      {loading ? (
        <p style={{ fontSize: 11, color: "#8a8a9a", textAlign: "center", padding: 8 }}>지역 시세 분석 중...</p>
      ) : !benchmark ? (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontSize: 12 }}>
            <span style={{ color: "#8a8a9a" }}>현재 월세</span>
            <b style={{ color: "#1a2744" }}>{currentRent.toLocaleString()}만원</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontSize: 12 }}>
            <span style={{ color: "#8a8a9a" }}>{capText ? "법적 최대 갱신가" : "5% 인상 시 (참고)"}</span>
            <b style={{ color: "#5b4fcf" }}>{maxLegalRent.toLocaleString()}만원 (+5%)</b>
          </div>
          <p style={{ fontSize: 10, color: "#a0a0b0", marginTop: 8, lineHeight: 1.6 }}>
            {isShop ? (capText || "환산보증금이 기준을 넘는 상가는 5% 상한이 적용되지 않습니다") : "지역 시세 데이터 부족 — 법적 상한 5% 인상만 참고 가능"}
          </p>
        </div>
      ) : (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 10 }}>
            <div style={{ padding: "8px 10px", background: "#fff", borderRadius: 8 }}>
              <p style={{ fontSize: 9, color: "#8a8a9a", fontWeight: 700, marginBottom: 2 }}>현재 월세</p>
              <p style={{ fontSize: 14, fontWeight: 800, color: "#1a2744" }}>{currentRent.toLocaleString()}만</p>
            </div>
            <div style={{ padding: "8px 10px", background: "rgba(91,79,207,0.06)", borderRadius: 8, border: "1px solid rgba(91,79,207,0.2)" }}>
              <p style={{ fontSize: 9, color: "#8a8a9a", fontWeight: 700, marginBottom: 2 }}>지역 중위값</p>
              <p style={{ fontSize: 14, fontWeight: 800, color: "#5b4fcf" }}>
                {benchmark.median.toLocaleString()}만
                <span style={{ fontSize: 9, fontWeight: 600, marginLeft: 4, color: gap > 0 ? "#0fa573" : "#e8445a" }}>
                  {gap > 0 ? "+" : ""}{gap}
                </span>
              </p>
            </div>
          </div>

          <div style={{ padding: "10px 12px", background: "#fff", border: "1.5px solid rgba(15,165,115,0.25)", borderRadius: 9, marginBottom: 8 }}>
            <p style={{ fontSize: 10, color: "#0fa573", fontWeight: 800, marginBottom: 4 }}>💡 제안 갱신가</p>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
              <span style={{ fontSize: 16, fontWeight: 900, color: "#0fa573" }}>{suggestedRent.toLocaleString()}만원</span>
              {increase > 0 && (
                <span style={{ fontSize: 10, color: "#0fa573", fontWeight: 700 }}>
                  +{increase.toLocaleString()}만 / 연 +{annualIncrease.toLocaleString()}만
                </span>
              )}
            </div>
            <p style={{ fontSize: 10, color: "#6a6a7a", lineHeight: 1.5 }}>
              {recommendation === "capMax" && `📈 시세가 +${gapPct}% 높지만 갱신 시 법적 5% 상한 적용`}
              {recommendation === "marketRate" && `📊 시세(${benchmark.median.toLocaleString()}만)에 맞춤 인상 가능`}
              {recommendation === "currentHold" && `✅ 시세와 유사해 현재가 유지 권장`}
              {recommendation === "keepOrReduce" && `⚠️ 시세보다 ${Math.abs(gapPct)}% 높음 — 유지 또는 조정 고려`}
            </p>
          </div>

          <p style={{ fontSize: 10, color: "#a0a0b0", lineHeight: 1.6, marginBottom: 10 }}>
            ※ {region} 최근 3개월 {isCommercial ? "오피스텔" : "아파트"} 월세 실거래 {benchmark.count}건 기준 ·
            재계약이 아닌 신규 계약은 상한 적용 없음
          </p>

          {/* 협상문 자동 생성 */}
          <button onClick={() => {
            const endDate = tenant.end_date || tenant.end || tenant.contract_end;
            const endStr = endDate ? new Date(endDate).toLocaleDateString("ko-KR") : "만료일";
            const depStr = tenant.dep ? `보증금 ${fmtManwon(tenant.dep)}원 · ` : "";
            const body = `[계약 갱신 관련 안내]\n${tenant.name || "임차인"}님께,\n\n안녕하세요, ${tenant.addr || "임대"} 임대인입니다.\n${endStr} 계약 만료를 앞두고 갱신 관련 말씀드리고자 연락드립니다.\n\n📊 지역 시세 참고 (최근 3개월 실거래)\n· 현재 월세: ${currentRent.toLocaleString()}만원\n· ${region} ${isCommercial ? "오피스텔" : "아파트"} 월세 중위값: ${benchmark.median.toLocaleString()}만원\n· 차이: ${gap >= 0 ? "+" : ""}${gap.toLocaleString()}만원 (${gap >= 0 ? "시세 대비 낮음" : "시세 대비 높음"})\n\n${capText ? `${capText}\n이에 따라 ` : ""}다음 계약은 ${depStr}월 ${suggestedRent.toLocaleString()}만원 (${increase > 0 ? "+" + increase.toLocaleString() + "만원 인상" : "현재가 유지"})으로 제안드립니다.\n\n검토하시고 편하신 시간에 연락 주시면 감사하겠습니다.\n감사합니다.`;
            try {
              navigator.clipboard.writeText(body).then(() => toast("📋 협상문이 복사됐습니다 — 카톡에 붙여넣으세요"));
            } catch {
              toast("클립보드 접근 실패 — 수동으로 복사해주세요", "error");
            }
          }}
          style={{ width: "100%", padding: "9px", borderRadius: 8, background: "#fff", border: "1px solid rgba(91,79,207,0.3)", color: "#5b4fcf", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
            📋 협상문 생성 · 복사하기
          </button>
        </div>
      )}
    </div>
  );
}
