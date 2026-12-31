"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import PlanGate from "../../../../components/PlanGate";
import { useApp } from "../../../../context/AppContext";
import { LEGAL_CONVERSION_RATE, BOK_BASE_RATE, BOK_BASE_RATE_AS_OF } from "../../../../lib/constants";
import { renewalCapText } from "../../../../lib/rent";
import { todayKST } from "../../../../lib/kstDate";
import { ExternalLink, AlertTriangle, Info, CheckCircle2, ClipboardList, RefreshCw, Clock, Home, XCircle, Percent, Calculator, MapPin, Landmark, Scale, ArrowLeftRight, Ruler, CalendarDays, Gavel, Mail, DoorOpen, Wrench } from "lucide-react";

const C = {
  navy:"#1a2744", emerald:"#0fa573", rose:"#e8445a",
  amber:"#e8960a", border:"#e8e6e0", muted:"#8a8a9a",
  faint:"#f8f7f4", surface:"#ffffff", accent:"#4f46e5",
};

// 상가 전환율 상한 = min(연 12%, 기준금리 × 4.5배) — 상가건물 임대차보호법 제12조 · 시행령 제5조
const SHOP_CONVERSION_RATE = Math.min(12, BOK_BASE_RATE * 4.5);
const legalRateOf = (kind) => (kind === "상가" ? SHOP_CONVERSION_RATE : LEGAL_CONVERSION_RATE);

// ── 법정 상한 계산 — 입력은 만원, 결과는 원. 반올림하면 상한을 넘으므로 원 단위에서 버린다 ──
const toWon = (man) => Math.round((Number(man) || 0) * 10000);
function fmtWon(won) {
  const man = Math.floor(won / 10000), rest = won % 10000;
  if (!man) return `${rest.toLocaleString()}원`;
  return rest ? `${man.toLocaleString()}만 ${rest.toLocaleString()}원` : `${man.toLocaleString()}만원`;
}
function calcConversion(deposit, monthly, rate) {
  // 전세 → 월세: 월세(원) = 전세금 × 전환율 / 12
  if (deposit && rate) return Math.floor(toWon(deposit) * Math.round(rate * 1000) / 1200000);
  return 0;
}
// 5% 증액 한도 = 20분의 1 (주택임대차보호법 제7조 ② · 상가건물 임대차보호법 시행령 제4조). 인상 가능액(원)
function calcMaxIncrease(currentRent) {
  return Math.floor(toWon(currentRent) / 20);
}

// ── 계약갱신 통지 기간 — 주택: 만료 6개월 전 ~ 2개월 전 / 상가: 만료 6개월 전 ~ 1개월 전 ──
function minusMonths(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 - n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}
const dayDiff = (from, to) => Math.round((new Date(to + "T00:00:00Z") - new Date(from + "T00:00:00Z")) / 86400000);
function noticeWindow(t, today) {
  const end = String(t.end_date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const shop = t.pType === "상가";
  const from = minusMonths(end, 6), to = minusMonths(end, shop ? 1 : 2);
  const status = today > end ? "expired" : today > to ? "passed" : today >= from ? "open" : "before";
  return { end, from, to, shop, status };
}

// ── 섹션 데이터 ───────────────────────────────────────
const SECTIONS = [
  {
    id: "renewal",
    icon: RefreshCw,
    title: "계약갱신청구권",
    law: "주택임대차보호법 제6조의3",
    badge: "핵심 권리",
    badgeColor: C.accent,
    summary: "임차인이 1회에 한해 계약 갱신을 청구할 수 있는 권리. 임대인은 정당한 사유 없이 거절 불가.",
    questions: [
      { id: "r1", q: "임차인이 계약갱신을 요청했나요?", risk: "scope" },
      { id: "r2", q: "임차인이 이미 갱신청구권을 1회 사용했나요?", risk: "low" },
      { id: "r3", q: "임대인 본인 또는 직계존비속 실거주 예정인가요?", risk: "medium" },
      { id: "r4", q: "임차인이 2기 이상 차임을 연체한 적 있나요?", risk: "low" },
    ],
    guides: [
      { icon: Clock, title: "갱신 요청 기한", content: "계약 종료 6개월 전 ~ 2개월 전 사이에 요청 가능. 이 기간 외 요청은 효력 없음." },
      { icon: Home, title: "실거주 거절 요건", content: "임대인·직계존비속 실거주 목적으로만 거절 가능. 거절 후 2년 내 제3자 임대 시 손해배상 의무 발생." },
      { icon: XCircle, title: "거절 가능 사유", content: "2기 차임 연체 / 임차인 동의 없는 전대 / 고의 파손 / 재건축 필요 / 임대인 실거주 등 법정 사유 해당 시." },
      { icon: AlertTriangle, title: "임대인 주의사항", content: "정당한 사유 없는 갱신 거절 시 임차인은 손해배상 청구 가능. 거절 의사는 서면(내용증명)으로 통보 권장." },
    ],
  },
  {
    id: "cap",
    icon: Percent,
    title: "전월세 상한제",
    law: "주택임대차보호법 제7조",
    badge: "5% 상한",
    badgeColor: C.emerald,
    summary: "계약 갱신 시 임대료(보증금·월세) 인상폭을 직전 임대료의 5% 이내로 제한.",
    questions: [
      { id: "c1", q: "기존 계약을 갱신하는 경우인가요? (신규 계약 아님)", risk: "scope" },
      { id: "c2", q: "임대료 인상을 5% 초과해서 요구했나요?", risk: "high" },
      { id: "c3", q: "지자체 조례로 더 낮은 상한이 적용되는 지역인가요?", risk: "medium" },
    ],
    guides: [
      { icon: Calculator, title: "5% 계산 기준", content: "월세는 월세 기준, 전세는 전세금 기준으로 각각 5% 적용. 보증금과 월세를 함께 변경 시 전환율 환산 후 합산." },
      { icon: MapPin, title: "적용 대상", content: "주택임대차보호법의 5% 상한은 주거용 주택 임대차에 적용. 상가는 상가건물 임대차보호법 제11조·시행령 제4조에 따라 환산보증금(보증금 + 월세 × 100)이 지역별 기준 이내인 임대차에 5% 한도가 적용됨. 지역별 기준(시행령 제2조, 2019.4. 개정): 서울 9억원 · 과밀억제권역·부산 6억 9천만원 · 광역시·세종·파주·화성·안산·용인·김포·광주 5억 4천만원 · 그 밖의 지역 3억 7천만원. 신규 계약은 상한 없음 — 갱신 계약에만 적용." },
      { icon: Landmark, title: "지자체 조례", content: "시·도는 조례로 5% 범위 안에서 증액 상한을 달리 정할 수 있음 (주택임대차보호법 제7조 ② 단서). 물건 소재지 시·도 조례 확인 필요." },
      { icon: Scale, title: "초과 인상 시 효력", content: "5% 초과 합의도 초과분은 무효. 임차인은 초과분 반환 청구 가능. 임대인은 법적 책임 발생." },
    ],
    calculator: "cap",
  },
  {
    id: "convert",
    icon: ArrowLeftRight,
    title: "전월세 전환율",
    law: "주택임대차보호법 제7조의2 · 상가건물 임대차보호법 제12조",
    badge: "법정 전환율",
    badgeColor: C.amber,
    summary: `전세를 월세로 전환 시 법정 전환율 상한(현재 주택 연 ${LEGAL_CONVERSION_RATE}% · 상가 연 ${SHOP_CONVERSION_RATE}%) 이내로만 산정 가능.`,
    questions: [
      { id: "v1", q: "전세를 월세로 전환하거나 보증금을 조정하려 하나요?", risk: "scope" },
      { id: "v2", q: `법정 전환율 상한(주택 연 ${LEGAL_CONVERSION_RATE}% · 상가 연 ${SHOP_CONVERSION_RATE}%)을 초과한 월세를 요구했나요?`, risk: "high" },
    ],
    guides: [
      { icon: Ruler, title: "전환율 계산식", content: `월세 = (전환 전세금) × 전환율 ÷ 12. 예(주택): 전세 1억 → 월세 = 1억 × ${LEGAL_CONVERSION_RATE}% ÷ 12 = 최대 ${fmtWon(calcConversion(10000, 0, LEGAL_CONVERSION_RATE))}` },
      { icon: CalendarDays, title: "현재 법정 전환율", content: `주택 연 ${LEGAL_CONVERSION_RATE}% — 연 10%와 "기준금리 + 2%p" 중 낮은 값(주택임대차보호법 제7조의2 · 시행령 제9조). 상가 연 ${SHOP_CONVERSION_RATE}% — 연 12%와 "기준금리 × 4.5배" 중 낮은 값(상가건물 임대차보호법 제12조 · 시행령 제5조). 한국은행 기준금리 ${BOK_BASE_RATE}%(${BOK_BASE_RATE_AS_OF} 기준)이며 기준금리가 바뀌면 달라집니다.` },
      { icon: RefreshCw, title: "월세 → 전세 전환", content: "보증금 전환도 동일 비율 적용. 임차인 동의 없이 임대인이 일방 전환 불가." },
      { icon: AlertTriangle, title: "초과 전환 시 제재", content: "법정 전환율 초과 월세 약정도 초과분 무효. 임차인은 초과 납부액 반환 청구 가능." },
    ],
    calculator: "convert",
  },
  {
    id: "dispute",
    icon: Gavel,
    title: "분쟁 대응 가이드",
    law: "주택임대차분쟁조정위원회",
    badge: "대응 매뉴얼",
    badgeColor: C.rose,
    summary: "임대료 미납, 원상복구, 계약 해지 등 주요 분쟁 유형별 임대인 대응 절차.",
    questions: [
      { id: "d1", q: "임차인이 2개월 이상 차임을 미납했나요?", risk: "high" },
      { id: "d2", q: "임차인이 무단으로 제3자에게 전대했나요?", risk: "high" },
      { id: "d3", q: "계약 종료 후에도 퇴거를 거부하고 있나요?", risk: "high" },
      { id: "d4", q: "원상복구 의무 이행을 거부하고 있나요?", risk: "medium" },
    ],
    guides: [
      { icon: Mail, title: "차임 연체 대응", content: "① 내용증명 발송 (연체 사실 통지) → ② 주택은 2기(상가는 3기) 연체 시 계약 해지 통보 → ③ 명도소송 또는 지급명령 신청." },
      { icon: DoorOpen, title: "명도(퇴거) 절차", content: "계약 해지 통보 → 임차인 미이행 시 임대차분쟁조정위원회 조정 신청 또는 법원 명도소송. 임의 퇴거 강제는 불법." },
      { icon: Wrench, title: "원상복구 분쟁", content: "입주 전 사진·영상 증거 확보가 핵심. 통상 마모는 임대인 부담, 임차인 과실 파손만 청구 가능. 분쟁조정위 활용." },
      { icon: Landmark, title: "빠른 분쟁 해결", content: "주택임대차분쟁조정위원회 조정 신청 가능 (수수료 소액, 소송 전 단계). 60일 이내 조정 완료. 법원 소송보다 빠르고 저렴." },
    ],
  },
];

// 권장 조치 — 위험도(level)는 문제가 드러난 답변에서만 나온다. 상황 확인 질문(risk: "scope")은 조건으로만 쓰고 위험으로 세지 않는다
const REC_SECTION = {
  renewal: { id: "renewal", title: "계약갱신청구권" },
  cap:     { id: "cap",     title: "전월세 상한제" },
  convert: { id: "convert", title: "전월세 전환율" },
  dispute: { id: "dispute", title: "분쟁 대응" },
};
function buildRecommendations(answers) {
  const SEC = REC_SECTION;
  const recommendations = [];
  if (answers.r1 === "yes" && answers.r2 !== "yes" && answers.r3 !== "yes" && answers.r4 !== "yes") {
    recommendations.push({ section: SEC.renewal, level: "info", title: "갱신 거절 사유 검토 필요", desc: "임차인이 갱신 청구했고 정당한 거절 사유가 명확하지 않습니다. 거절 시 손해배상 청구 가능. 변호사 상담 권장." });
  }
  if (answers.r3 === "yes") {
    recommendations.push({ section: SEC.renewal, level: "medium", title: "실거주 거절 통보 시 주의", desc: "내용증명으로 서면 통보. 거절 후 2년 내 제3자에게 임대 시 손해배상 의무 발생합니다." });
  }
  if (answers.c2 === "yes" && answers.c1 !== "no") {
    recommendations.push({ section: SEC.cap, level: "high", title: "5% 초과 인상 — 무효 위험", desc: "갱신 계약에서 5% 초과 인상은 초과분 무효. 임차인이 반환 청구 가능. 5% 이내로 조정하세요." });
  }
  if (answers.c3 === "yes") {
    recommendations.push({ section: SEC.cap, level: "medium", title: "조례 상한 확인", desc: "시·도 조례가 5%보다 낮은 상한을 정했다면 그 상한이 적용됩니다 (주택임대차보호법 제7조 ② 단서). 인상 전에 물건 소재지 조례를 확인하세요." });
  }
  if (answers.v2 === "yes" && answers.v1 !== "no") {
    recommendations.push({ section: SEC.convert, level: "high", title: "전환율 초과 — 법정 한도 위반", desc: "법정 전환율 상한(주택 연 " + LEGAL_CONVERSION_RATE + "% · 상가 연 " + SHOP_CONVERSION_RATE + "%) 초과는 무효. 임차인이 초과분 반환 청구 가능합니다." });
  }
  if (answers.d1 === "yes") {
    recommendations.push({ section: SEC.dispute, level: "high", title: "차임 연체 — 내용증명 권장", desc: "주택은 2기(상가는 3기) 차임 연체 시 계약 해지 가능. 내용증명으로 명확히 통보하세요." });
  }
  if (answers.d2 === "yes") {
    recommendations.push({ section: SEC.dispute, level: "high", title: "무단 전대 — 즉시 대응", desc: "동의 없는 전대는 계약 해지 사유. 내용증명 후 명도 절차 진행 가능." });
  }
  if (answers.d3 === "yes") {
    recommendations.push({ section: SEC.dispute, level: "high", title: "퇴거 거부 — 명도소송", desc: "임의 강제 퇴거는 불법. 분쟁조정위 또는 법원 명도소송으로 진행." });
  }
  if (answers.d4 === "yes") {
    recommendations.push({ section: SEC.dispute, level: "medium", title: "원상복구 분쟁", desc: "입주 전후 사진·영상 증거 확보. 통상 마모는 임대인 부담, 임차인 과실만 청구 가능." });
  }
  if (recommendations.length === 0) {
    recommendations.push({ section: null, level: "ok", title: "현재 특별한 법적 위험 없음", desc: "답변 기준으로 즉각 대응이 필요한 사안은 없습니다. 정기적으로 다시 점검하세요." });
  }
  return recommendations;
}
const REC_ICON = {
  high:   <AlertTriangle size={16} color={C.rose} />,
  medium: <AlertTriangle size={16} color={C.amber} />,
  info:   <Info size={16} color={C.navy} />,
  ok:     <CheckCircle2 size={16} color={C.emerald} />,
};

export default function LeaseCheckPage() { return <PlanGate feature="leaseCheck"><LeaseCheckContent /></PlanGate>; }
function LeaseCheckContent() {
  const router = useRouter();
  const { tenants } = useApp();
  const [answers, setAnswers] = useState({});
  // 내 계약으로 확인 — 선택한 물건의 유형·만료일로 통지 기간과 적용 법을 맞춘다
  const [kind, setKind] = useState("주택"); // 주택 | 상가
  const [selectedId, setSelectedId] = useState("");
  const [today] = useState(() => todayKST());
  const [openSections, setOpenSections] = useState({ renewal: true, cap: false, convert: false, dispute: false });
  const [diagnosisExpanded, setDiagnosisExpanded] = useState(true);

  // 화면 폭 추적 — 1400+ 데스크탑에선 메인 콘텐츠 좌측 정렬 + 진단 결과 우측 floating
  // 그 미만에선 sticky top (모바일 대응)
  const [isWide, setIsWide] = useState(false);
  useEffect(() => {
    const check = () => setIsWide(typeof window !== "undefined" && window.innerWidth >= 1400);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // 계산기 상태
  const [capCurrent, setCapCurrent] = useState("");
  const [convertDeposit, setConvertDeposit] = useState("");
  const [convertRate, setConvertRate] = useState(String(LEGAL_CONVERSION_RATE));

  const toggle = (id) => setOpenSections(s => ({ ...s, [id]: !s[id] }));
  const setAnswer = (qid, val) => setAnswers(a => ({ ...a, [qid]: val }));

  const changeKind = (k) => { setKind(k); setConvertRate(String(legalRateOf(k))); };
  const selectTenant = (id) => {
    setSelectedId(id);
    const t = tenants.find(x => String(x.id) === id);
    if (!t) return;
    changeKind(t.pType === "상가" ? "상가" : "주택");
    if (Number(t.rent) > 0) setCapCurrent(String(t.rent));
  };
  const selected = tenants.find(x => String(x.id) === selectedId) || null;
  const win = selected && selected.pType !== "토지" ? noticeWindow(selected, today) : null;
  const legalRate = legalRateOf(kind);

  const riskColor = { high: C.rose, medium: C.amber, low: C.emerald, scope: C.muted };
  const riskLabel = { high: "고위험", medium: "주의", low: "안전", scope: "상황 확인" };

  // 위험도는 권장 조치에서만 나온다 — 조치 없이 위험 판정만 뜨는 일이 없다
  const recommendations = buildRecommendations(answers);
  const highRisks = recommendations.filter(r => r.level === "high");
  const medRisks = recommendations.filter(r => r.level === "medium");

  // 섹션별 위험도 계산
  const sectionRisk = (section) => {
    const levels = recommendations.filter(r => r.section?.id === section.id).map(r => r.level);
    if (levels.includes("high")) return "high";
    if (levels.includes("medium")) return "medium";
    return null;
  };

  return (
    <div className="page-in page-padding" style={{
      maxWidth: 800,
      fontFamily: "'Pretendard','DM Sans',sans-serif",
      // 데스크탑(1400+): 메인을 왼쪽 정렬해서 panel을 옆에 붙임
      ...(isWide ? { marginLeft: 0, marginRight: "auto" } : {}),
    }}>

      {/* 헤더 */}
      <div style={{ marginBottom: 28 }}>
        <button onClick={() => router.back()} style={{ fontSize: 12, color: C.muted, background: "none", border: "none", cursor: "pointer", marginBottom: 14, padding: 0, fontWeight: 600 }}>
          ← 대시보드로
        </button>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <p style={{ fontSize: 10, color: C.muted, fontWeight: 800, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 4 }}>LEGAL GUIDE</p>
            <h1 style={{ fontSize: 26, fontWeight: 900, color: C.navy, letterSpacing: "-.5px", marginBottom: 6 }}>임대차 3법 가이드</h1>
            <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
              계약갱신청구권 · 전월세상한제 · 전환율 · 분쟁 대응<br/>
              <span style={{ color: C.emerald, fontWeight: 700 }}>✓ 플러스 포함</span> — 임대인이 꼭 알아야 할 법적 권리와 의무
            </p>
          </div>
          <div style={{ background: "rgba(79,70,229,0.08)", border: "1px solid rgba(79,70,229,0.2)", borderRadius: 12, padding: "10px 16px", fontSize: 12, color: C.accent, fontWeight: 700, flexShrink: 0 }}>
            진단 후 대응 가이드 확인
          </div>
        </div>
      </div>

      {/* 알림 배너 */}
      <div style={{ background: "rgba(232,150,10,0.07)", border: "1px solid rgba(232,150,10,0.2)", borderRadius: 12, padding: "12px 16px", marginBottom: 24, fontSize: 12, color: "#9a6500" }}>
        이 가이드는 참고용이며, 구체적 법적 판단은 반드시 변호사·법무사에게 문의하세요.
      </div>

      {/* 내 계약으로 확인 — 등록한 물건의 만료일로 갱신 통지 기간을 날짜로 보여 준다 */}
      <div className="card-flat" style={{ padding: "16px 20px", marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <p style={{ fontSize: 13, fontWeight: 800, color: C.navy }}>내 계약으로 확인 <span style={{ fontSize: 11, fontWeight: 600, color: C.muted }}>선택 사항</span></p>
          <div style={{ display: "flex", gap: 6 }}>
            {["주택", "상가"].map(k => (
              <button key={k} type="button" onClick={() => changeKind(k)} className={`chip ${kind === k ? "is-active" : ""}`} style={{ padding: "5px 12px", fontSize: 12 }}>{k}</button>
            ))}
          </div>
        </div>
        {tenants.length > 0 ? (
          <select value={selectedId} onChange={e => selectTenant(e.target.value)}
            style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.faint, fontSize: 13, fontWeight: 600, color: C.navy, cursor: "pointer" }}>
            <option value="">등록한 물건에서 선택</option>
            {tenants.map(t => <option key={t.id} value={t.id}>{(t.addr || "").slice(0, 24)} · {t.name || "공실"} · {t.pType}</option>)}
          </select>
        ) : (
          <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>등록한 물건이 없습니다. 물건을 등록하시면 만료일 기준 통지 기간을 날짜로 확인하실 수 있습니다. 아래 체크리스트는 그대로 이용하실 수 있습니다.</p>
        )}
        {selected && selected.pType === "토지" && (
          <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.7, marginTop: 12 }}>토지 임대차에는 주택·상가 임대차보호법의 갱신 통지 기간과 5% 한도가 적용되지 않습니다 (민법 적용).</p>
        )}
        {selected && selected.pType !== "토지" && !win && (
          <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.7, marginTop: 12 }}>이 물건에는 계약 만료일이 등록되어 있지 않습니다. 물건 정보에 만료일을 입력하시면 통지 기간을 계산해 드립니다.</p>
        )}
        {win && (
          <div style={{ marginTop: 12, padding: "14px 16px", background: C.faint, border: `1px solid ${C.border}`, borderRadius: 12 }}>
            <p style={{ fontSize: 11, color: C.muted, marginBottom: 4 }}>계약갱신 통지 기간 ({win.shop ? "상가 · 만료 6개월 전 ~ 1개월 전" : "주택 · 만료 6개월 전 ~ 2개월 전"})</p>
            <p className="num" style={{ fontSize: 18, fontWeight: 900, color: C.navy }}>{win.from} ~ {win.to}</p>
            <p style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>계약 만료일 {win.end} · 오늘 {today}</p>
            <p style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.6, marginTop: 10, color: win.status === "open" ? C.emerald : win.status === "before" ? C.navy : C.amber }}>
              {win.status === "before" && `아직 통지 기간 전입니다 — ${dayDiff(today, win.from)}일 뒤(${win.from})부터 시작됩니다.`}
              {win.status === "open" && `지금이 통지 기간입니다 — ${win.to}까지 ${dayDiff(today, win.to)}일 남았습니다.`}
              {win.status === "passed" && `통지 기간이 지났습니다 — 기간 안에 갱신 거절이나 조건 변경을 통지하지 않으셨다면 같은 조건으로 ${win.shop ? "1년" : "2년"} 갱신된 것으로 봅니다.`}
              {win.status === "expired" && "등록된 만료일이 지났습니다 — 묵시적으로 갱신된 상태일 수 있으니, 지금 적용되는 만료일을 확인해 물건 정보에 고쳐 주세요."}
            </p>
            <p style={{ fontSize: 11, color: C.muted, lineHeight: 1.7, marginTop: 8 }}>
              임대인의 갱신 거절·조건 변경 통지와 임차인의 갱신 요구 모두 이 기간에 상대방에게 도달해야 합니다 ({win.shop ? "상가건물 임대차보호법 제10조 ①·④" : "주택임대차보호법 제6조 ①·제6조의3 ①"}). 기간 계산 방식에 따라 하루 차이가 날 수 있으니 마감일보다 며칠 여유를 두세요. 참고용 계산입니다.
            </p>
            <p style={{ fontSize: 11, color: C.muted, lineHeight: 1.7, marginTop: 4 }}>
              {renewalCapText(selected) || "이 계약은 환산보증금이 가장 높은 지역 기준도 넘는 상가로 보여 5% 인상 한도가 적용되지 않습니다 (상가건물 임대차보호법 제2조)."}
            </p>
          </div>
        )}
        {kind === "상가" && (
          <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.8, marginTop: 12 }}>
            <strong style={{ color: C.navy }}>상가 기준 안내</strong> — 아래 가이드 본문은 주택임대차보호법을 중심으로 적혀 있습니다. 상가는 상가건물 임대차보호법이 적용되어 다음이 다릅니다. 계약갱신요구권은 최초 임대차 기간을 포함해 10년까지 (제10조 ②) · 갱신 요구·거절 통지는 만료 6개월 전 ~ 1개월 전 (제10조 ①·④) · 5% 증액 한도는 환산보증금(보증금 + 월세 × 100)이 지역별 기준 이내인 임대차에만 적용 (제2조·제11조, 시행령 제4조) · 전환율 상한은 연 12%와 기준금리 × 4.5배 중 낮은 값 (제12조, 시행령 제5조) · 차임 3기 연체 시 해지 가능 (제10조의8).
          </p>
        )}
      </div>

      {/* 종합 진단 결과 (체크리스트 답변 시 표시) */}
      {(() => {
        const allQs = SECTIONS.flatMap(s => s.questions.map(q => ({ ...q, sectionId: s.id, sectionTitle: s.title, sectionIcon: s.icon })));
        const totalQs = allQs.length;
        const answeredQs = allQs.filter(q => answers[q.id]);
        if (answeredQs.length === 0) return null;

        const overallRisk = highRisks.length > 0 ? "high" : medRisks.length > 0 ? "medium" : "low";
        const overallLabel = overallRisk === "high" ? "고위험 — 즉시 대응 필요" : overallRisk === "medium" ? "주의 — 신중한 검토 권장" : "안전 — 일반 운영 가능";
        const overallColor = riskColor[overallRisk];

        // 섹션별 그룹핑
        const grouped = {};
        recommendations.forEach(r => {
          const key = r.section?.id || "_none";
          if (!grouped[key]) grouped[key] = { title: r.section?.title || "", items: [] };
          grouped[key].items.push(r);
        });

        return (
          // ✅ 데스크탑(1400+): 메인 콘텐츠 우측 옆에 자연스럽게 위치
          //    좁은 화면: sticky top
          <div style={isWide ? {
            position: "fixed",
            // 사이드바(--sidebar-w) + 메인 maxWidth(800) + 갭(24) = panel 시작점
            // 메인 콘텐츠가 marginLeft: 0이면 panel이 정확히 옆에 붙음
            left: "calc(var(--sidebar-w, 230px) + 824px)",
            top: 100,
            width: 360,
            maxHeight: "calc(100vh - 130px)",
            overflowY: "auto",
            zIndex: 50,
            background: `linear-gradient(135deg, ${overallColor}15, ${overallColor}08), #fff`,
            border: `1.5px solid ${overallColor}50`,
            borderRadius: 16,
            padding: diagnosisExpanded ? "20px 22px" : "12px 18px",
            boxShadow: "0 12px 32px rgba(26,39,68,0.15), 0 4px 12px rgba(26,39,68,0.08)",
            transition: "padding .2s",
          } : {
            position: "sticky",
            top: 12,
            zIndex: 50,
            background: `linear-gradient(135deg, ${overallColor}15, ${overallColor}08), #fff`,
            border: `1.5px solid ${overallColor}50`,
            borderRadius: 16,
            padding: diagnosisExpanded ? "20px 22px" : "12px 18px",
            marginBottom: 20,
            boxShadow: "0 4px 16px rgba(26,39,68,0.08)",
            transition: "padding .2s",
          }}>
            {/* 컴팩트 헤더 (항상 노출) — 클릭 시 펼침/접힘 */}
            <div onClick={() => setDiagnosisExpanded(v => !v)}
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
                <ClipboardList size={18} strokeWidth={1.8} style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <p style={{ fontSize: diagnosisExpanded ? 18 : 15, fontWeight: 900, color: overallColor, lineHeight: 1.2 }}>{overallLabel}</p>
                  <p style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                    {answeredQs.length}/{totalQs} 문항 답변
                    {highRisks.length > 0 && <span style={{ color: C.rose, fontWeight: 700, marginLeft: 8 }}>고위험 {highRisks.length}건</span>}
                    {medRisks.length > 0 && <span style={{ color: C.amber, fontWeight: 700, marginLeft: 6 }}>주의 {medRisks.length}건</span>}
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                <span style={{ fontSize: 11, color: C.muted, fontWeight: 700 }}>{diagnosisExpanded ? "접기" : "상세 보기"}</span>
                <span style={{ fontSize: 14, color: C.muted, transition: "transform .2s", transform: diagnosisExpanded ? "rotate(180deg)" : "rotate(0deg)", display: "inline-block" }}>▼</span>
              </div>
            </div>

            {/* 펼친 상세 영역 */}
            {diagnosisExpanded && (
              <>
                {/* 권장 조치 — 섹션별 그룹 */}
                <div style={{ background: "#fff", borderRadius: 12, padding: "14px 16px", margin: "16px 0 12px" }}>
                  <p style={{ fontSize: 12, fontWeight: 800, color: C.navy, marginBottom: 12 }}>권장 조치 ({recommendations.length}건)</p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    {Object.entries(grouped).map(([key, group]) => (
                      <div key={key}>
                        {group.title && (
                          <p style={{ fontSize: 11, fontWeight: 800, color: C.accent, background: `${C.accent}10`, padding: "4px 10px", borderRadius: 6, display: "inline-block", marginBottom: 8 }}>
                            {group.title}
                          </p>
                        )}
                        <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingLeft: group.title ? 6 : 0, borderLeft: group.title ? `2px solid ${C.accent}30` : "none" }}>
                          {group.items.map((r, i) => (
                            <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0 8px 8px" }}>
                              <span style={{ flexShrink: 0, display: "inline-flex", marginTop: 2 }}>{REC_ICON[r.level]}</span>
                              <div>
                                <p style={{ fontSize: 13, fontWeight: 700, color: C.navy, marginBottom: 3 }}>{r.title}</p>
                                <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>{r.desc}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 다음 단계 */}
                {(highRisks.length > 0 || medRisks.length > 0) && (
                  <div style={{ display: "flex", flexDirection: isWide ? "column" : "row", gap: 8, flexWrap: "wrap" }}>
                    <button onClick={() => router.push("/dashboard/certified")}
                      style={{ padding: "11px 18px", background: C.navy, color: "#fff", border: "none", borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer", textAlign: "center" }}>
                      내용증명 작성
                    </button>
                    <a href="https://www.hldcc.or.kr" target="_blank" rel="noopener noreferrer"
                      style={{ padding: "11px 18px", background: "rgba(15,165,115,0.1)", color: C.emerald, border: `1px solid ${C.emerald}40`, borderRadius: 10, fontSize: 13, fontWeight: 700, textDecoration: "none", textAlign: "center" }}>
                      분쟁조정위 신청
                    </a>
                    <a href="https://www.klac.or.kr" target="_blank" rel="noopener noreferrer"
                      style={{ padding: "11px 18px", background: "rgba(79,70,229,0.08)", color: C.accent, border: `1px solid ${C.accent}40`, borderRadius: 10, fontSize: 13, fontWeight: 700, textDecoration: "none", textAlign: "center" }}>
                      무료 법률 상담 (132)
                    </a>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* 섹션들 */}
      {SECTIONS.map((section) => {
        const open = openSections[section.id];
        const risk = sectionRisk(section);
        const answeredCount = section.questions.filter(q => answers[q.id]).length;

        return (
          <div key={section.id} className="card" style={{ marginBottom: 14, overflow: "hidden" }}>

            {/* 섹션 헤더 */}
            <div onClick={() => toggle(section.id)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 20px", cursor: "pointer", background: open ? "rgba(26,39,68,0.02)" : C.surface }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 42, height: 42, borderRadius: 12, background: `${section.badgeColor}15`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>
                  <section.icon size={18} strokeWidth={1.8} />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: C.navy }}>{section.title}</span>
                    <span style={{ fontSize: 10, fontWeight: 700, color: section.badgeColor, background: `${section.badgeColor}15`, padding: "2px 8px", borderRadius: 20 }}>{section.badge}</span>
                    {risk && <span style={{ fontSize: 10, fontWeight: 700, color: riskColor[risk], background: `${riskColor[risk]}15`, padding: "2px 8px", borderRadius: 20 }}>⚠ {riskLabel[risk]}</span>}
                  </div>
                  <p style={{ fontSize: 11, color: C.muted }}>{section.law} · {answeredCount}/{section.questions.length} 문항 확인</p>
                </div>
              </div>
              <span style={{ fontSize: 18, color: C.muted, transition: "transform .2s", transform: open ? "rotate(90deg)" : "rotate(0deg)", display: "inline-block" }}>›</span>
            </div>

            {open && (
              <div style={{ borderTop: `1px solid ${C.border}` }}>

                {/* 요약 */}
                <div style={{ padding: "14px 20px", background: `${section.badgeColor}08`, borderBottom: `1px solid ${C.border}` }}>
                  <p style={{ fontSize: 13, color: C.navy, lineHeight: 1.7 }}>{section.summary}</p>
                </div>

                {/* 진단 질문 */}
                <div style={{ padding: "16px 20px", borderBottom: `1px solid ${C.border}` }}>
                  <p style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 12 }}>진단 체크리스트</p>
                  {section.questions.map((q, i) => {
                    const ans = answers[q.id];
                    const isYes = ans === "yes";
                    const showRisk = isYes && q.risk !== "low" && q.risk !== "scope";
                    const yesColor = q.risk === "scope" ? C.navy : C.rose; // 상황 확인 질문의 "예"는 경고색으로 칠하지 않는다
                    return (
                      <div key={q.id} style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, padding: "12px 0", borderBottom: i < section.questions.length - 1 ? `1px solid ${C.border}` : "none" }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                            <span style={{ fontSize: 11, fontWeight: 800, color: riskColor[q.risk], background: `${riskColor[q.risk]}15`, padding: "1px 6px", borderRadius: 10 }}>{riskLabel[q.risk]}</span>
                          </div>
                          <p style={{ fontSize: 13, color: C.navy, fontWeight: 500, lineHeight: 1.5 }}>{i + 1}. {q.q}</p>
                          {showRisk && <p style={{ fontSize: 11, color: riskColor[q.risk], marginTop: 4, fontWeight: 600 }}>⚠ 아래 가이드를 꼭 확인하세요</p>}
                        </div>
                        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                          {[{ v: "yes", l: "예" }, { v: "no", l: "아니오" }].map(({ v, l }) => (
                            <button key={v} onClick={() => setAnswer(q.id, v)}
                              style={{ padding: "6px 16px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer", border: `1.5px solid ${ans === v ? (v === "yes" ? yesColor : C.emerald) : C.border}`, background: ans === v ? (v === "yes" ? `${yesColor}14` : "rgba(15,165,115,0.08)") : "transparent", color: ans === v ? (v === "yes" ? yesColor : C.emerald) : C.muted }}>
                              {l}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 계산기 (해당 섹션만) */}
                {section.calculator === "cap" && (
                  <div style={{ padding: "16px 20px", background: "rgba(15,165,115,0.04)", borderBottom: `1px solid ${C.border}` }}>
                    <p style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 12 }}>5% 상한 계산기 ({kind})</p>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                      <div>
                        <p style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>현재 월세 (만원)</p>
                        <input type="number" value={capCurrent} onChange={e => setCapCurrent(e.target.value)} placeholder="예: 100" style={{ width: "100%", padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 10, fontSize: 13, color: C.navy, background: C.faint }} />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                        {capCurrent > 0 ? (
                          <div style={{ background: "rgba(15,165,115,0.1)", borderRadius: 10, padding: "10px 14px" }}>
                            <p style={{ fontSize: 11, color: C.muted, marginBottom: 2 }}>최대 인상 가능액 (5%)</p>
                            <p style={{ fontSize: 20, fontWeight: 900, color: C.emerald }}>+{fmtWon(calcMaxIncrease(capCurrent))}</p>
                            <p style={{ fontSize: 11, color: C.muted }}>인상 후 월세 최대 <strong style={{ color: C.navy }}>{fmtWon(toWon(capCurrent) + calcMaxIncrease(capCurrent))}</strong></p>
                          </div>
                        ) : (
                          <div style={{ background: C.faint, borderRadius: 10, padding: "10px 14px", textAlign: "center" }}>
                            <p style={{ fontSize: 12, color: C.muted }}>월세 입력 시 계산</p>
                          </div>
                        )}
                      </div>
                    </div>
                    <p style={{ fontSize: 11, color: C.muted, lineHeight: 1.7, marginTop: 10 }}>
                      5%를 넘지 않도록 원 단위에서 버림했습니다. {kind === "상가"
                        ? "상가는 환산보증금(보증금 + 월세 × 100)이 지역별 기준 이내인 임대차에만 5% 한도가 적용됩니다 (상가건물 임대차보호법 제2조·제11조, 시행령 제4조)."
                        : "근거: 주택임대차보호법 제7조 ② (증액은 약정한 차임·보증금의 20분의 1 이내)."}
                    </p>
                  </div>
                )}

                {section.calculator === "convert" && (
                  <div style={{ padding: "16px 20px", background: "rgba(232,150,10,0.04)", borderBottom: `1px solid ${C.border}` }}>
                    <p style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 12 }}>전월세 전환 계산기 ({kind})</p>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                      <div>
                        <p style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>전환 전세금 (만원)</p>
                        <input type="number" value={convertDeposit} onChange={e => setConvertDeposit(e.target.value)} placeholder="예: 10000" style={{ width: "100%", padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 10, fontSize: 13, color: C.navy, background: C.faint }} />
                      </div>
                      <div>
                        <p style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>전환율 (%)</p>
                        <input type="number" value={convertRate} onChange={e => setConvertRate(e.target.value)} placeholder={String(legalRate)} style={{ width: "100%", padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 10, fontSize: 13, color: C.navy, background: C.faint }} />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                        {convertDeposit > 0 ? (
                          <div style={{ background: "rgba(232,150,10,0.1)", borderRadius: 10, padding: "10px 14px" }}>
                            <p style={{ fontSize: 11, color: C.muted, marginBottom: 2 }}>월세 상당액</p>
                            <p style={{ fontSize: 20, fontWeight: 900, color: C.amber }}>{fmtWon(calcConversion(Number(convertDeposit), 0, Number(convertRate)))}/월</p>
                            <p style={{ fontSize: 11, color: Number(convertRate) > legalRate ? C.rose : C.muted, fontWeight: Number(convertRate) > legalRate ? 700 : 400 }}>{Number(convertRate) > legalRate ? `법정 상한 연 ${legalRate}% 초과 — 초과분은 무효` : `법정 상한 연 ${legalRate}% 이내`}</p>
                          </div>
                        ) : (
                          <div style={{ background: C.faint, borderRadius: 10, padding: "10px 14px", textAlign: "center" }}>
                            <p style={{ fontSize: 12, color: C.muted }}>금액 입력 시 계산</p>
                          </div>
                        )}
                      </div>
                    </div>
                    <p style={{ fontSize: 11, color: C.muted, lineHeight: 1.7, marginTop: 10 }}>
                      {kind === "상가"
                        ? `상가 전환율 상한 = 연 12%와 "기준금리 ${BOK_BASE_RATE}% × 4.5배 = ${BOK_BASE_RATE * 4.5}%" 중 낮은 값 = 연 ${SHOP_CONVERSION_RATE}% (상가건물 임대차보호법 제12조 · 시행령 제5조)`
                        : `주택 전환율 상한 = 연 10%와 "기준금리 ${BOK_BASE_RATE}% + 2%p" 중 낮은 값 = 연 ${LEGAL_CONVERSION_RATE}% (주택임대차보호법 제7조의2 · 시행령 제9조)`}
                      {" "}· 한국은행 기준금리 {BOK_BASE_RATE_AS_OF} 기준. 원 단위에서 버림했습니다.
                    </p>
                  </div>
                )}

                {/* 대응 가이드 */}
                <div style={{ padding: "16px 20px" }}>
                  <p style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 12 }}>실전 대응 가이드</p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 10 }}>
                    {section.guides.map((g, i) => (
                      <div key={i} style={{ background: C.faint, borderRadius: 12, padding: "14px 16px", border: `1px solid ${C.border}` }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
                          <g.icon size={16} strokeWidth={1.8} style={{ flexShrink: 0 }} />
                          <span style={{ fontSize: 13, fontWeight: 700, color: C.navy }}>{g.title}</span>
                        </div>
                        <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.7 }}>{g.content}</p>
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            )}
          </div>
        );
      })}

      {/* 관련 기관 */}
      <div className="card" style={{ padding: "20px", marginBottom: 16 }}>
        <p style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 14 }}>관련 기관 및 상담</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 10 }}>
          {[
            { name: "주택임대차분쟁조정위원회", desc: "분쟁 조정 (수수료 소액) · 60일 처리", url: "https://www.hldcc.or.kr" },
            { name: "대한법률구조공단", desc: "무료 법률 상담 · 132", url: "https://www.klac.or.kr" },
            { name: "국토교통부 임대차 신고", desc: "전월세 신고 의무 (보증금 6,000만원 초과 또는 월세 30만원 초과)", url: "https://rtms.molit.go.kr" },
            { name: "전월세 신고제", desc: "계약일로부터 30일 이내 신고", url: "https://rtms.molit.go.kr" },
          ].map((item, i) => (
            <a key={i} href={item.url} target="_blank" rel="noopener noreferrer" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 14px", background: C.faint, borderRadius: 12, border: `1px solid ${C.border}`, textDecoration: "none" }}>
              <ExternalLink size={16} color={C.muted} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <p style={{ fontSize: 13, fontWeight: 700, color: C.navy, marginBottom: 2 }}>{item.name}</p>
                <p style={{ fontSize: 11, color: C.muted }}>{item.desc}</p>
              </div>
            </a>
          ))}
        </div>
      </div>

      {/* 내용증명 바로가기 */}
      <div style={{ background: C.navy, borderRadius: 16, padding: "20px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }} onClick={() => router.push("/dashboard/certified")}>
        <div>
          <p style={{ fontSize: 14, fontWeight: 800, color: "#fff", marginBottom: 4 }}>내용증명 바로 작성하기</p>
          <p style={{ fontSize: 12, color: "rgba(255,255,255,0.6)" }}>분쟁 발생 시 법적 효력 있는 내용증명을 즉시 발송하세요</p>
        </div>
        <span style={{ fontSize: 22, color: "rgba(255,255,255,0.7)" }}>→</span>
      </div>
    </div>
  );
}
