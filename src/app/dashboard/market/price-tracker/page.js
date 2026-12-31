// src/app/dashboard/market/price-tracker/page.js
"use client";
import { useState, useCallback, useEffect, useMemo } from "react";
import Link from "next/link";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import { LAWD_MAP as REGION_MAP, findRegionFromAddr } from "../../../../lib/regions";
import { useApp } from "../../../../context/AppContext";
import PlanGate from "../../../../components/PlanGate";

// 시세 트래커 — Plus 플랜 전용 (사이드바에서도 plan="plus"로 게이팅)
// 국토부 실거래 API(/api/market/molit) 기반 12개월 추이 + 내 평균 임대료 비교

const LAWD_MAP = REGION_MAP;

const TYPE_MAP = {
  "아파트 전월세": "apt_rent",
  "아파트 매매": "apt_trade",
  "빌라/다세대 전월세": "villa_rent",
  "오피스텔 전월세": "offi_rent",
};

function getLastNMonths(n) {
  const months = [];
  const now = new Date();
  // 진행 중인 당월은 신고가 덜 들어와 마지막 점이 급락한 것처럼 보이므로 제외하고 직전 n개월을 본다 (임대 수요 추이와 같은 기준)
  for (let i = n; i >= 1; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = `${d.getFullYear().toString().slice(2)}.${String(d.getMonth() + 1).padStart(2, "0")}`;
    months.push({ ym, label });
  }
  return months;
}

export default function PriceTrackerPage() {
  return <PlanGate feature="mapSearch" page="priceTracker"><PriceTrackerContent /></PlanGate>; // "reports" 는 무료 플랜도 true 라 잠금이 걸리지 않았음 — 요금제의 "주변 매물 조회 · 시세 추이" 항목과 같은 키
}

function PriceTrackerContent() {
  const { tenants = [] } = useApp();

  // 사용자 물건 주소에서 지역을 자동 추출
  const myRegion = useMemo(() => {
    for (const t of tenants) {
      const r = findRegionFromAddr(t.addr || t.address || "");
      if (r && LAWD_MAP[r]) return r;
    }
    return null;
  }, [tenants]);

  // 사용자 평균 월세 (주거 세입자 기준)
  const myMonthlyAvg = useMemo(() => {
    const target = tenants.filter(t => (t.pType || t.p_type) === "주거" && t.status !== "공실" && Number(t.rent) > 0);
    if (target.length === 0) return null;
    return Math.round(target.reduce((s, t) => s + Number(t.rent), 0) / target.length);
  }, [tenants]);

  const defaultRegion = myRegion || Object.keys(LAWD_MAP)[0] || "서울 강남구";
  // 물건 목록은 비동기로 늦게 도착하므로, 직접 고르기 전에는 감지된 지역을 그대로 따른다
  const [regionSel, setRegion] = useState(null);
  const region = regionSel || defaultRegion;
  const [tradeType, setTradeType] = useState("아파트 전월세");
  const [loading, setLoading] = useState(false);
  const [chartData, setChartData] = useState([]);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    const months = getLastNMonths(12);
    const lawdCd = LAWD_MAP[region];
    const type = TYPE_MAP[tradeType];
    const results = [];
    const failed = [];
    setStats(null);

    try {
      await Promise.all(
        months.map(async ({ ym, label }) => {
          const res = await fetch(`/api/market/molit?type=${type}&lawdCd=${lawdCd}&dealYm=${ym}&numOfRows=200`);
          const data = await res.json();
          if (data.molitError || data.error) failed.push(data.molitError || data.error);

          if (data.items?.length > 0) {
            if (type === "apt_trade") {
              // 매매
              const prices = data.items.map(i => parseInt((i.dealAmount || "0").replace(/,/g, "")) / 10000);
              const avg = prices.reduce((s, v) => s + v, 0) / prices.length;
              results.push({ label, 매매평균: Math.round(avg * 10) / 10, count: data.totalCount || data.items.length, sample: data.items.length }); // 평균은 조회된 표본(최대 200건/구), 건수는 국토부 전체 건수

            } else if (type.includes("rent")) {
              // ✅ 전월세 공통 로직 - apt_rent, villa_rent, offi_rent 모두 동일하게 처리
              const jeonse = data.items.filter(i => parseInt((i.monthlyRent || "0").replace(/,/g, "")) === 0);
              const wolse  = data.items.filter(i => parseInt((i.monthlyRent || "0").replace(/,/g, "")) > 0);

              const jeonseAvg = jeonse.length > 0
                ? jeonse.reduce((s, i) => s + parseInt((i.deposit || "0").replace(/,/g, "")), 0) / jeonse.length / 10000
                : null;
              const wolseAvg = wolse.length > 0
                ? wolse.reduce((s, i) => s + parseInt((i.monthlyRent || "0").replace(/,/g, "")), 0) / wolse.length
                : null;

              results.push({
                label,
                ...(jeonseAvg !== null && { 전세평균: Math.round(jeonseAvg * 10) / 10 }),
                ...(wolseAvg  !== null && { 월세평균: Math.round(wolseAvg) }),
                count: data.totalCount || data.items.length,
                sample: data.items.length,
                jeonseCount: jeonse.length,
                wolseCount: wolse.length,
              });
            }
          } else {
            results.push({ label, count: 0 });
          }
        })
      );

      results.sort((a, b) => a.label.localeCompare(b.label));
      setChartData(results);

      // 통계 계산
      const validData = results.filter(r => r.count > 0);
      if (failed.length > 0) setError(`국토부 실거래 조회 오류 (${failed.length}/${months.length}개월): ${failed[0]}`);
      else if (validData.length === 0) setError("이 지역·유형은 최근 12개월 실거래 신고 내역이 없습니다.");
      if (validData.length >= 2) {
        const isRent = type.includes("rent");
        const isTrade = type === "apt_trade";
        const key = isTrade ? "매매평균" : "전세평균";
        const last = validData[validData.length - 1], before = validData[validData.length - 2], first = validData[0];
        const latest = last?.[key];
        const prev   = before?.[key];
        const oldest = first?.[key];
        const change1m  = latest && prev   ? ((latest - prev)   / prev   * 100).toFixed(1) : null;
        const change12m = latest && oldest ? ((latest - oldest) / oldest * 100).toFixed(1) : null;
        const totalTx = validData.reduce((s, r) => s + r.count, 0);
        const latestWolse = isRent ? validData[validData.length - 1]?.월세평균 : null;
        // 화면에 "무엇을 어느 달끼리 비교했는지"를 적기 위해 기준 월·표본 수를 함께 넘긴다
        setStats({ latest, latestWolse, change1m, change12m, totalTx, key, isRent, isTrade, lastLabel: last.label, prevLabel: before.label, firstLabel: first.label, lastSample: isTrade ? last.sample : last.jeonseCount, lastWolseSample: last.wolseCount, capped: validData.some(r => r.sample < r.count) });
      }
    } catch (e) {
      setError("데이터 조회 실패: " + e.message);
    }
    setLoading(false);
  }, [region, tradeType]);

  const type = TYPE_MAP[tradeType];
  const isRentType = type.includes("rent");
  const isTradeType = type === "apt_trade";

  // 내 물건 지역이 감지되면 첫 진입 시 자동 조회
  useEffect(() => {
    if (myRegion && chartData.length === 0 && !loading) {
      fetchData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myRegion]);

  return (
    <div style={{ padding: "28px 28px 80px", maxWidth: 920, margin: "0 auto", fontFamily: "'Pretendard','DM Sans',sans-serif" }}>
      <div style={{ marginBottom: 18 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>지역 시세 추이</h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>국토부 실거래가 기반 · 최근 12개월 추이 (당월 제외) · 거래 유형별 (전월세/매매)</p>
        <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6, lineHeight: 1.6 }}>
          내 물건 지역의 12개월 흐름을 거래 유형별로 보고, 내 월세 평균과 나란히 비교합니다. 목록에 없는 지역은 <Link href="/sise" style={{ color: "var(--accent)", fontWeight: 700, textDecoration: "underline" }}>전국 시세</Link>에서 최근 3개월 요약을 볼 수 있습니다.
        </p>
      </div>
      {myRegion && (
        <div style={{ background: "rgba(15,165,115,0.06)", border: "1px solid rgba(15,165,115,0.25)", borderRadius: 10, padding: "10px 14px", marginBottom: 20, fontSize: 12, color: "#0fa573", lineHeight: 1.6 }}>
          내 물건이 있는 <b>{myRegion}</b> 지역을 자동 선택했습니다.
          {myMonthlyAvg && <> 내 월세 평균 <b>{myMonthlyAvg.toLocaleString()}만원</b>은 차트의 점선으로 표시됩니다.</>}
        </div>
      )}

      {/* 필터 */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 }}>
        <select value={region} onChange={e => setRegion(e.target.value)} style={{ padding: "9px 14px", borderRadius: 10, border: "1.5px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          {Object.keys(LAWD_MAP).map(k => <option key={k}>{k}</option>)}
        </select>
        <select value={tradeType} onChange={e => setTradeType(e.target.value)} style={{ padding: "9px 14px", borderRadius: 10, border: "1.5px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          {Object.keys(TYPE_MAP).map(k => <option key={k}>{k}</option>)}
        </select>
        <button onClick={fetchData} disabled={loading} style={{ padding: "9px 22px", borderRadius: 10, background: loading ? "#94a3b8" : "#1a2744", color: "#fff", fontWeight: 700, fontSize: 13, border: "none", cursor: loading ? "not-allowed" : "pointer" }}>
          {loading ? "조회 중..." : "조회"}
        </button>
      </div>

      {error && <div style={{ padding: "12px 16px", borderRadius: 10, background: "#fff1f2", border: "1px solid #fecdd3", color: "#e11d48", fontSize: 13, marginBottom: 16 }}>{error}</div>}

      {/* 통계 카드 */}
      {stats && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginBottom: 24 }}>
          {[
            {
              label: `최근 전세평균`,
              value: stats.latest ? `${stats.latest}억` : "-",
              sub: `${stats.lastLabel} · 전세 표본 ${stats.lastSample}건`,
              show: !stats.isTrade,
            },
            {
              label: `최근 월세평균`,
              value: stats.latestWolse ? `${stats.latestWolse}만원` : "-",
              sub: `${stats.lastLabel} · 월세 표본 ${stats.lastWolseSample}건`,
              show: stats.isRent,
            },
            {
              label: `최근 매매평균`,
              value: stats.latest ? `${stats.latest}억` : "-",
              sub: `${stats.lastLabel} · 표본 ${stats.lastSample}건`,
              show: stats.isTrade,
            },
            { label: `${stats.isTrade ? "매매" : "전세"} 평균 · 직전 달 대비`, sub: `${stats.prevLabel} → ${stats.lastLabel}`, value: stats.change1m ? `${stats.change1m > 0 ? "+" : ""}${stats.change1m}%` : "-", color: stats.change1m > 0 ? "#e11d48" : "#0fa573", show: true },
            { label: `${stats.isTrade ? "매매" : "전세"} 평균 · 기간 변동`, sub: `${stats.firstLabel} → ${stats.lastLabel}`, value: stats.change12m ? `${stats.change12m > 0 ? "+" : ""}${stats.change12m}%` : "-", color: stats.change12m > 0 ? "#e11d48" : "#0fa573", show: true },
            { label: "총 거래 건수", value: `${stats.totalTx.toLocaleString()}건`, sub: "최근 12개월 (당월 제외) · 국토부 신고 건수", show: true },
          ].filter(c => c.show).map((c, i) => (
            <div key={i} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "16px 18px" }}>
              <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600, marginBottom: 6 }}>{c.label}</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: c.color || "var(--text)" }}>{c.value}</div>
              {c.sub && <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 2 }}>{c.sub}</div>}
            </div>
          ))}
        </div>
      )}

      {/* 차트 */}
      {chartData.length > 0 && (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: "20px 16px 10px" }}>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--text-muted)" }} />
              <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "var(--text-muted)" }} unit="억" />
              {isRentType && <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: "#0fa573" }} unit="만" />}
              <Tooltip
                formatter={(v, n) => [
                  n === "월세평균" ? `${v}만원` : `${v}억`,
                  n
                ]}
                labelStyle={{ fontWeight: 700 }}
                contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)" }}
              />
              {isTradeType && <Line yAxisId="left" type="monotone" dataKey="매매평균" stroke="#1a2744" strokeWidth={2.5} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />}
              {isRentType  && <Line yAxisId="left" type="monotone" dataKey="전세평균" stroke="#1a2744" strokeWidth={2.5} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />}
              {isRentType  && <Line yAxisId="right" type="monotone" dataKey="월세평균" stroke="#0fa573" strokeWidth={2}   dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls />}
              {isRentType && myMonthlyAvg && (
                <ReferenceLine yAxisId="right" ifOverflow="extendDomain" y={myMonthlyAvg} stroke="#e8445a" strokeDasharray="6 4" strokeWidth={1.5} label={{ value: `내 월세 평균 ${myMonthlyAvg}만원`, position: "insideTopRight", fill: "#e8445a", fontSize: 11, fontWeight: 700 }} />
              )}
            </LineChart>
          </ResponsiveContainer>
          <p style={{ fontSize: 11, color: "var(--text-faint)", textAlign: "center", marginTop: 8 }}>
            출처: 국토교통부 실거래가 공개시스템 · {isRentType ? "왼쪽 축: 전세 보증금 평균(억원) · 오른쪽 축: 월세 평균(만원)" : "단위: 억원"}
          </p>
          <p style={{ fontSize: 11, color: "var(--text-faint)", textAlign: "center", marginTop: 4, lineHeight: 1.6 }}>
            기준 월 {chartData[0].label}~{chartData[chartData.length - 1].label} (당월 제외) · 평균은 월별 조회 표본(구별 최대 200건)의 단순 평균이며 면적·층은 반영하지 않았습니다{stats?.capped ? " · 거래가 200건을 넘는 달은 일부만 반영됩니다" : ""} · 거래 건수는 국토부 신고 건수입니다.
          </p>
        </div>
      )}

      {!loading && chartData.length === 0 && (
        <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-muted)" }}>
          <p style={{ fontSize: 14, fontWeight: 600 }}>지역과 유형을 선택 후 조회하세요</p>
          <p style={{ fontSize: 12, marginTop: 4 }}>국토부 실거래가 기준 · 최근 1개월 후 반영</p>
        </div>
      )}
    </div>
  );
}
