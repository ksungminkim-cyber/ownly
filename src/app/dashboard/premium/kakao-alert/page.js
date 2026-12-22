"use client";
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import PlanGate from "../../../../components/PlanGate";
import { useApp } from "../../../../context/AppContext";
import { daysLeft } from "../../../../lib/constants";
import { getUnpaidTenantIds, effectivePayDay, dueCycle } from "../../../../lib/unpaid";
import { rentDue, feeOnly, cycleDue, cyclePaid } from "../../../../lib/rent";

const C = {
  navy:"#1a2744", amber:"#e8960a", rose:"#e8445a", emerald:"#0fa573",
  surface:"var(--surface)", border:"var(--border)", muted:"var(--text-muted)", faint:"var(--surface2)"
};
const KAKAO = "#FEE500";

const TAB_ITEMS = [
  { key: "unpaid",   label: "미납 알림",       icon: "⚠️" },
  { key: "upcoming", label: "납부일 예정 알림", icon: "🔔" },
  { key: "expiring", label: "계약 만료 알림",   icon: "📅" },
];

function isOwnerMgt(t) {
  if (t.pType === "상가") return true;
  if (t.pType === "주거") return !["아파트","오피스텔"].includes(t.sub);
  return false;
}

// ✅ 카카오 알림톡 템플릿과 완전히 동일한 미리보기
function getPreviewMsg(t, tabKey) {
  const today = new Date();
  const todayStr = today.toLocaleDateString("ko-KR");
  const name    = t.name || "임차인";
  const addr    = t.addr || "해당 물건";
  const amount  = t.dueAmount ?? rentDue(t);
  const rent    = amount.toLocaleString();
  const mgt     = (t.maintenance || 0).toLocaleString();
  const total   = (amount + (t.maintenance || 0)).toLocaleString();
  const payDay  = effectivePayDay(t.pay_day, today.getFullYear(), today.getMonth() + 1); // 말일(99)은 그달 마지막 날
  // 납부일까지 남은 일수 — 이번 달 납부일이 지났으면 다음 달 납부일 기준 (/api/kakao/send 와 동일)
  const payDueRaw = payDay - today.getDate();
  const payDLeft  = payDueRaw >= 0 ? payDueRaw : payDueRaw + new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const dl      = daysLeft(t.end_date || t.end || "");
  const endDate = t.end_date || t.end || "미정";
  const hasMgt  = isOwnerMgt(t) && (t.maintenance || 0) > 0;

  // upcoming_with_mgt — 월세·관리비 납부 예정 안내
  if (tabKey === "upcoming" && hasMgt) {
    return {
      highlight: `${total}만원 납부 예정`,
      body:
`[온리 납부 안내]

${name}님, 안녕하세요.
온리(Ownly) 임대관리 서비스입니다.

월세 및 관리비 납부일이 ${payDLeft}일 남았습니다.
미리 준비해 두시면 감사하겠습니다.

📋 납부 정보
──────────────────
- 임대 주소: ${addr}
- 월세: ${rent}만원
- 관리비: ${mgt}만원
- 합계: ${total}만원
- 납부 예정일: 매월 ${payDay}일

※ 본 메시지는 임대인 요청으로
  온리(Ownly) 서비스를 통해 발송되었습니다.`
    };
  }

  // upcoming — 월세 납부 예정 안내
  if (tabKey === "upcoming") {
    return {
      highlight: `납부 예정일 D-${payDLeft}`,
      body:
`[온리 납부 안내]

${name}님, 안녕하세요.
온리(Ownly) 임대관리 서비스입니다.

월세 납부일이 ${payDLeft}일 남았습니다.
미리 준비해 두시면 감사하겠습니다.

📋 납부 정보
──────────────────
- 임대 주소: ${addr}
- 납부 금액: ${rent}만원
- 납부 예정일: 매월 ${payDay}일

※ 본 메시지는 임대인 요청으로
  온리(Ownly) 서비스를 통해 발송되었습니다.`
    };
  }

  // unpaid_with_mgt — 월세·관리비 미납 안내
  if (tabKey === "unpaid" && hasMgt) {
    return {
      highlight: `${total}만원 미납`,
      body:
`[온리 수금 알림]

${name}님, 안녕하세요.
온리(Ownly) 임대관리 서비스입니다.

이번 달 월세 및 관리비가 미납 상태입니다.

📋 납부 안내
──────────────────
- 임대 주소: ${addr}
- 월세: ${rent}만원
- 관리비: ${mgt}만원
- 합계: ${total}만원
- 납부 요청일: ${todayStr}까지

납부 완료 후 별도 연락이 없으면
임대인에게 직접 확인 부탁드립니다.

※ 본 메시지는 임대인 요청으로
  온리(Ownly) 서비스를 통해 발송되었습니다.`
    };
  }

  // unpaid — 미납 알림
  if (tabKey === "unpaid") {
    return {
      highlight: `${rent}만원 미납`,
      body:
`${name}님, 안녕하세요.
온리(Ownly) 임대관리 서비스입니다.

이번 달 월세가 미납 상태입니다.
빠른 처리를 부탁드립니다.

📋 납부 안내
──────────────────
- 임대 주소: ${addr}
- 미납 금액: ${rent}만원
- 납부 요청일: ${todayStr}

납부 완료 후 별도 연락이 없으면
임대인에게 직접 확인 부탁드립니다.

※ 본 메시지는 임대인 요청으로
  온리(Ownly) 서비스를 통해 발송되었습니다.`
    };
  }

  // expiring — 임대차 계약 만료 안내
  return {
    highlight: `계약 만료 D-${dl}`,
    body:
`[온리 계약 만료 안내]

${name}님, 안녕하세요.
온리(Ownly) 임대관리 서비스입니다.

임대차 계약 만료일이 ${dl}일 남았습니다.

📋 계약 정보
──────────────────
- 임대 주소: ${addr}
- 계약 만료일: ${endDate}
- 잔여일: ${dl}일

⚠️ 계약 갱신을 원하실 경우
만료일 1개월 전까지 임대인에게
연락 주시기 바랍니다.

※ 본 메시지는 임대인 요청으로
  온리(Ownly) 서비스를 통해 발송되었습니다.`
  };
}

// ✅ 전용 PreviewModal — body portal로 직접 렌더링, 잘림 없음
function PreviewModal({ open, onClose, tenant, tab, onSend, isSent, isSending }) {
  // SSR-safe portal mount 가드 — lazy initializer 사용으로 effect 내 동기 setState 회피
  const [mounted] = useState(() => typeof window !== "undefined");
  if (!open || !mounted || !tenant) return null;

  const preview = getPreviewMsg(tenant, tab);

  return createPortal(
    <div onClick={onClose} style={{
      position: "fixed", inset: 0, zIndex: 10000,
      background: "rgba(26,39,68,0.45)", backdropFilter: "blur(8px)",
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: "20px", boxSizing: "border-box",
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: "100%", maxWidth: 440,
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 22,
        boxShadow: "0 40px 100px rgba(26,39,68,0.2)",
        display: "flex", flexDirection: "column",
        maxHeight: "calc(100vh - 40px)",
        overflow: "hidden",
      }}>
        {/* 헤더 */}
        <div style={{ padding: "20px 22px 14px", flexShrink: 0, borderBottom: "1px solid var(--border)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <p style={{ fontSize: 10, fontWeight: 700, color: C.muted, letterSpacing: "1px", marginBottom: 3 }}>알림톡 미리보기</p>
              <p style={{ fontSize: 15, fontWeight: 800, color: "var(--text)" }}>{tenant.name}</p>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: `linear-gradient(135deg,${KAKAO},#e6ce00)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>💬</div>
          </div>
        </div>

        {/* ✅ 카카오 말풍선 스타일 미리보기 */}
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 22px", WebkitOverflowScrolling: "touch" }}>
          {/* 강조 핵심문구 */}
          <div style={{ background: KAKAO, borderRadius: "12px 12px 0 0", padding: "10px 14px", marginBottom: 0 }}>
            <p style={{ fontSize: 10, color: "rgba(0,0,0,0.5)", marginBottom: 2 }}>알림톡 도착</p>
            <p style={{ fontSize: 14, fontWeight: 900, color: "#1a1a1a" }}>{preview.highlight}</p>
          </div>
          {/* 본문 */}
          <div style={{ background: "#f8f7f4", borderRadius: "0 0 12px 12px", padding: "14px", border: "1px solid #ebe9e3", borderTop: "none" }}>
            <pre style={{
              fontSize: 12, color: "var(--text)", lineHeight: 1.8,
              whiteSpace: "pre-wrap", fontFamily: "inherit",
              wordBreak: "break-word", margin: 0,
            }}>
              {preview.body}
            </pre>
            {/* 온리 바로가기 버튼 */}
            <div style={{ marginTop: 14, padding: "10px", borderRadius: 8, background: "#fff", border: "1px solid #ebe9e3", textAlign: "center", cursor: "pointer" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#1a2744" }}>온리 바로가기</span>
            </div>
          </div>
        </div>

        {/* 버튼 */}
        <div style={{ padding: "14px 22px 20px", flexShrink: 0, borderTop: "1px solid var(--border)" }}>
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={onClose} style={{ flex: 1, padding: "12px", borderRadius: 11, background: "transparent", border: "1px solid var(--border)", color: C.muted, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>닫기</button>
            <button onClick={onSend} disabled={isSent || isSending || !tenant.phone}
              style={{ flex: 2, padding: "12px", borderRadius: 11, border: "none", fontWeight: 800, fontSize: 13, cursor: isSent || !tenant.phone ? "not-allowed" : "pointer", background: isSent ? C.emerald : KAKAO, color: isSent ? "#fff" : "#1a1a1a" }}>
              {isSent ? "✅ 발송 완료" : isSending ? "발송 중..." : "💬 이대로 발송하기"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function KakaoAlertPage() { return <PlanGate feature="kakaoAlert"><KakaoAlertContent /></PlanGate>; }
function KakaoAlertContent() {
  const router = useRouter();
  const { tenants, payments, user } = useApp();
  const [tab, setTab] = useState("unpaid");
  const [sent, setSent] = useState({});
  const [sending, setSending] = useState({});
  const [error, setError] = useState({});
  const [previewModal, setPreviewModal] = useState(null);
  // ?tid= 로 들어오면(수금 화면·미납 메일·결제 완료 후) 그 세입자 미납 알림톡 미리보기를 바로 연다 — PlanGate 뒤라 클라이언트에서만 마운트됨
  const [focusTid, setFocusTid] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tid")));
  const [selected, setSelected] = useState(new Set()); // 일괄 발송 대상
  const [bulkSending, setBulkSending] = useState(false);
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const now   = new Date();
  const year  = now.getFullYear();
  const month = now.getMonth() + 1;
  const today = now.getDate();

  const payOf = (t, c) => payments.find(x => (x.tid || x.tenant_id) === t.id && x.month === c.month && (x.year || c.year) === c.year);
  // 이미 받은 관리비는 안내 금액에서 뺀다 — 크론 자동 발송(lib/alimtalk)과 같은 금액
  const billed = (t, p) => p?.maintenance_paid ? { ...t, maintenance: 0 } : t;

  // 미납은 대시보드·크론과 같은 판정(lib/unpaid) — 납부일이 지났고 완납 기록이 없는 세입자만. 납부일 전·공실·전세(월세 0)는 제외
  const unpaidIds = getUnpaidTenantIds(tenants, payments, now);
  const occupied  = tenants.filter(t => t.status !== "공실" && t.status !== "퇴거");
  // 부분납부면 잔액만 안내한다 — 크론 자동 발송과 같은 금액
  const unpaid    = occupied.filter(t => unpaidIds.has(t.id)).map(t => {
    const c = dueCycle(t, now);
    const p = c && payOf(t, c);
    return p?.status === "partial" ? { ...billed(t, p), dueAmount: Math.max(0, rentDue(t) - (Number(p.amt) || 0)) } : billed(t, p);
  });
  const upcoming  = occupied.filter(t => {
    if (!(cycleDue(t) > 0) || cyclePaid(t, payOf(t, { year, month })) || unpaidIds.has(t.id)) return false;
    const d = effectivePayDay(t.pay_day, year, month) - today; // 말일(99)·짧은 달 반영
    return d >= 0 && d <= 3;
  }).map(t => billed(t, payOf(t, { year, month })));
  // daysLeft 는 만료일 없음·이미 만료를 모두 0 으로 돌려주므로, 만료일이 있고 아직 지나지 않은 계약만 직접 계산
  const expiring  = occupied.filter(t => {
    const end = t.end_date || t.end;
    if (!end) return false;
    const d = Math.ceil((new Date(end) - now) / 86400000);
    return d >= 0 && d <= 60;
  });

  const counts = { unpaid: unpaid.length, upcoming: upcoming.length, expiring: expiring.length };
  const focusTenant = focusTid && !previewModal ? unpaid.find(t => t.id === focusTid) : null;
  const preview = previewModal || (focusTenant ? { tenant: focusTenant, tab: "unpaid" } : null);
  const closePreview = () => { setPreviewModal(null); setFocusTid(null); };
  const getList = () => tab === "unpaid" ? unpaid : tab === "upcoming" ? upcoming : expiring;

  const send = async (t, tabKey) => {
    const key = (tabKey || tab) + "_" + t.id;
    if (!t.phone) { setError(e => ({ ...e, [key]: "전화번호가 없습니다. 물건 관리에서 입력해주세요." })); return; }
    setSending(s => ({ ...s, [key]: true }));
    setError(e => ({ ...e, [key]: null }));
    try {
      const dl = daysLeft(t.end_date || t.end || "");
      const { supabase } = await import("../../../../lib/supabase");
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const res = await fetch("/api/kakao/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify({ tab: tabKey || tab, tenant: { ...t, daysLeft: dl, daysUntilPay: effectivePayDay(t.pay_day, year, month) - today }, userId: user?.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) { setError(e => ({ ...e, [key]: data.error || "발송 실패" })); }
      else { setSent(s => ({ ...s, [key]: true })); setPreviewModal(null); setFocusTid(null); }
    } catch (err) { setError(e => ({ ...e, [key]: err.message })); }
    setSending(s => ({ ...s, [key]: false }));
  };

  const list = getList();

  // 탭 전환 시 선택 초기화
  useEffect(() => { setSelected(new Set()); }, [tab]);

  // 발송 이력 페치 (최근 20건)
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      setLogsLoading(true);
      try {
        const { supabase } = await import("../../../../lib/supabase");
        const { data } = await supabase
          .from("notification_logs")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(20);
        if (!cancelled) setLogs(data || []);
      } catch { /* RLS 또는 테이블 미존재 시 조용히 무시 */ }
      finally { if (!cancelled) setLogsLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [user?.id, sent]);

  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleSelectAll = () => {
    const eligible = list.filter(t => t.phone && !sent[`${tab}_${t.id}`]);
    if (selected.size === eligible.length) setSelected(new Set());
    else setSelected(new Set(eligible.map(t => t.id)));
  };
  const bulkSend = async () => {
    const targets = list.filter(t => selected.has(t.id) && t.phone && !sent[`${tab}_${t.id}`]);
    if (targets.length === 0) return;
    setBulkSending(true);
    for (const t of targets) {
      await send(t, tab);
    }
    setSelected(new Set());
    setBulkSending(false);
  };

  const eligibleCount = list.filter(t => t.phone && !sent[`${tab}_${t.id}`]).length;
  const selectedCount = list.filter(t => selected.has(t.id)).length;

  return (
    <div className="page-in page-padding" style={{ maxWidth: 720, fontFamily: "'Pretendard','DM Sans',sans-serif" }}>
      <button onClick={() => router.back()} style={{ background: "none", border: "none", color: C.muted, fontSize: 13, fontWeight: 600, cursor: "pointer", marginBottom: 14, padding: 0 }}>
        ← 대시보드로
      </button>

      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 24 }}>
        <div style={{ width: 48, height: 48, borderRadius: 14, background: `linear-gradient(135deg,${KAKAO},#e6ce00)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24 }}>💬</div>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
            <h1 style={{ fontSize: 22, fontWeight: 900, color: "var(--text)", letterSpacing: "-.4px" }}>카카오 알림 발송</h1>
            <span style={{ fontSize: 10, fontWeight: 800, color: C.amber, background: "rgba(232,150,10,0.12)", padding: "3px 8px", borderRadius: 6 }}>플러스</span>
          </div>
          <p style={{ fontSize: 13, color: C.muted }}>미납·납부예정·계약만료 세입자에게 카카오 알림톡을 발송합니다</p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 20, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
        {TAB_ITEMS.map(tb => (
          <button key={tb.key} onClick={() => setTab(tb.key)}
            style={{ padding: "8px 16px", borderRadius: 20, fontSize: 13, fontWeight: 700, cursor: "pointer", minHeight: 36, whiteSpace: "nowrap", flexShrink: 0, border: `1px solid ${tab === tb.key ? C.navy : "var(--border)"}`, background: tab === tb.key ? C.navy : "transparent", color: tab === tb.key ? "#fff" : C.muted, display: "flex", alignItems: "center", gap: 6 }}>
            <span>{tb.icon}</span><span>{tb.label}</span>
            {counts[tb.key] > 0 && (
              <span style={{ fontSize: 10, fontWeight: 800, background: tab === tb.key ? "rgba(255,255,255,0.2)" : C.rose + "20", color: tab === tb.key ? "#fff" : C.rose, padding: "1px 6px", borderRadius: 20 }}>{counts[tb.key]}</span>
            )}
          </button>
        ))}
      </div>

      <div style={{ background: C.surface, border: "1px solid var(--border)", borderRadius: 20, padding: 20, marginBottom: 20, boxShadow: "0 2px 12px rgba(26,39,68,0.06)" }}>
        {/* 일괄 발송 헤더 */}
        {list.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 0 14px", borderBottom: "1px solid var(--border)", marginBottom: 14, gap: 10, flexWrap: "wrap" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", userSelect: "none" }}>
              <input type="checkbox" className="custom-check" checked={eligibleCount > 0 && selectedCount === eligibleCount} onChange={toggleSelectAll} aria-label="전체 선택" />
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text)" }}>전체 선택</span>
              <span style={{ fontSize: 11, color: C.muted }}>({selectedCount} / {eligibleCount}명)</span>
            </label>
            <button onClick={bulkSend} disabled={selectedCount === 0 || bulkSending}
              className="btn"
              style={{ background: selectedCount === 0 ? "#e5e7eb" : KAKAO, color: selectedCount === 0 ? "#9ca3af" : "#1a1a1a", cursor: selectedCount === 0 || bulkSending ? "not-allowed" : "pointer" }}>
              {bulkSending ? "발송 중..." : `💬 선택 ${selectedCount}명에게 일괄 발송`}
            </button>
          </div>
        )}
        {list.length === 0 ? (
          <div style={{ textAlign: "center", padding: "32px 0" }}>
            <p style={{ fontSize: 36, marginBottom: 12 }}>{tab === "unpaid" ? "🎉" : "✅"}</p>
            <p style={{ fontSize: 15, fontWeight: 800, color: "var(--text)", marginBottom: 6 }}>
              {tab === "unpaid" ? "미납 건이 없어요!" : tab === "upcoming" ? "납부일 D-3 이내 세입자 없음" : "만료 임박 계약 없음"}
            </p>
            <p style={{ fontSize: 13, color: C.muted }}>
              {tab === "unpaid" ? "납부일이 지났는데 월세 기록이 없는 세입자가 없습니다" : tab === "upcoming" ? "납부일 D-3 이내인 미납 세입자가 없습니다" : "60일 이내 만료 예정인 계약이 없습니다"}
            </p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {list.map(t => {
              const key          = tab + "_" + t.id;
              const isSent       = sent[key];
              const isSending    = sending[key];
              const errMsg       = error[key];
              const dl           = daysLeft(t.end_date || t.end || "");
              const hasMgt       = isOwnerMgt(t) && (t.maintenance || 0) > 0;
              const dispAmt      = (t.dueAmount ?? rentDue(t)) + (hasMgt ? (t.maintenance || 0) : 0);
              const payDay       = effectivePayDay(t.pay_day, year, month);
              const daysUntilPay = payDay - today;

              return (
                <div key={t.id} style={{ border: `1px solid ${isSent ? C.emerald + "40" : "var(--border)"}`, borderRadius: 16, padding: 18, background: isSent ? "rgba(15,165,115,0.04)" : C.faint }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12, gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0, flex: 1 }}>
                      {t.phone && !isSent && (
                        <input
                          type="checkbox"
                          className="custom-check"
                          checked={selected.has(t.id)}
                          onChange={() => toggleSelect(t.id)}
                          aria-label={`${t.name} 선택`}
                          style={{ marginTop: 4, flexShrink: 0 }}
                        />
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3, flexWrap: "wrap" }}>
                        <p style={{ fontSize: 15, fontWeight: 800, color: "var(--text)" }}>{t.name}</p>
                        {hasMgt && <span style={{ fontSize: 10, fontWeight: 700, color: "#5b4fcf", background: "rgba(91,79,207,0.1)", padding: "2px 6px", borderRadius: 5 }}>{feeOnly(t) ? "관리비만" : "관리비포함"}</span>}
                        {!t.phone && <span style={{ fontSize: 10, fontWeight: 700, color: C.rose, background: "rgba(232,68,90,0.1)", padding: "2px 6px", borderRadius: 5 }}>번호없음</span>}
                        {tab === "upcoming" && <span style={{ fontSize: 10, fontWeight: 700, color: C.navy, background: "rgba(26,39,68,0.08)", padding: "2px 6px", borderRadius: 5 }}>납부일 {payDay}일</span>}
                      </div>
                      <p style={{ fontSize: 12, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.sub} · {t.addr}</p>
                      {t.phone && <p style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{t.phone}</p>}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <p style={{ fontSize: 17, fontWeight: 900, color: tab === "expiring" ? C.amber : tab === "upcoming" ? C.navy : C.rose }}>
                        {tab === "expiring" ? `D-${dl}` : tab === "upcoming" ? (daysUntilPay === 0 ? "D-day" : `D-${daysUntilPay}`) : `${dispAmt.toLocaleString()}만원`}
                      </p>
                      <p style={{ fontSize: 11, color: C.muted }}>{tab === "expiring" ? (t.end_date || t.end || "") : tab === "upcoming" ? "납부예정" : "미납"}</p>
                    </div>
                  </div>

                  {errMsg && (
                    <div style={{ marginBottom: 10, padding: "8px 12px", background: "rgba(232,68,90,0.08)", border: "1px solid rgba(232,68,90,0.2)", borderRadius: 8 }}>
                      <p style={{ fontSize: 12, color: C.rose, fontWeight: 600 }}>⚠️ {errMsg}</p>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 10 }}>
                    <button onClick={() => setPreviewModal({ tenant: t, tab })}
                      style={{ flex: 1, padding: "10px 0", borderRadius: 10, background: C.surface, border: "1px solid var(--border)", color: "var(--text)", fontSize: 13, fontWeight: 700, cursor: "pointer", minHeight: 40 }}>
                      미리보기
                    </button>
                    <button onClick={() => send(t)} disabled={isSent || isSending || !t.phone}
                      style={{ flex: 2, padding: "10px 0", borderRadius: 10, minHeight: 40, background: isSent ? C.emerald : isSending ? "#94a3b8" : !t.phone ? "#e5e7eb" : KAKAO, color: isSent || isSending ? "#fff" : !t.phone ? "#9ca3af" : "#1a1a1a", border: "none", fontSize: 13, fontWeight: 800, cursor: isSent || !t.phone ? "not-allowed" : "pointer" }}>
                      {isSent ? "✅ 발송 완료" : isSending ? "발송 중..." : !t.phone ? "전화번호 없음" : "💬 카카오 알림 발송"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ background: "rgba(254,229,0,0.08)", border: `1px solid ${KAKAO}40`, borderRadius: 14, padding: "14px 18px", marginBottom: 20 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: "#b8a000", marginBottom: 4 }}>💡 솔라피 알림톡 연동</p>
        <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.7 }}>
          알림톡 발송 실패 시 SMS로 대체 발송됩니다. 납부일 설정은 물건 관리 → 수정에서 할 수 있습니다.
        </p>
      </div>

      {/* 최근 발송 이력 — notification_logs */}
      <div className="surface-card" style={{ padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <p className="section-eyebrow">RECENT</p>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--text)", margin: "4px 0 0" }}>최근 발송 이력</p>
          </div>
          <span style={{ fontSize: 11, color: C.muted }}>{logsLoading ? "불러오는 중…" : `${logs.length}건`}</span>
        </div>
        {logs.length === 0 && !logsLoading && (
          <p style={{ fontSize: 12, color: C.muted, padding: "16px 0", textAlign: "center" }}>아직 발송 이력이 없습니다.</p>
        )}
        {logs.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {logs.map(log => {
              const status = log.status || (log.success ? "sent" : "pending");
              const badgeChip = status === "sent" || status === "success" ? "chip chip-success"
                              : status === "failed" || status === "error" ? "chip chip-danger"
                              : "chip";
              const typeLabel = log.type === "expiry" ? "📅 계약 만료" : log.type === "unpaid" ? "⚠️ 미납·납부 예정" : (log.type || "알림");
              const when = log.created_at ? new Date(log.created_at).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
              return (
                <div key={log.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 10, background: "var(--surface2)", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flex: 1, minWidth: 0 }}>
                    <span className={badgeChip} style={{ fontSize: 10 }}>{status}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{typeLabel}</span>
                    {log.tenant_name && <span style={{ fontSize: 12, color: C.muted }}>· {log.tenant_name}</span>}
                  </div>
                  <span style={{ fontSize: 11, color: C.muted, whiteSpace: "nowrap" }}>{when}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PreviewModal
        open={!!preview}
        onClose={closePreview}
        tenant={preview?.tenant}
        tab={preview?.tab}
        onSend={() => send(preview.tenant, preview.tab)}
        isSent={!!(preview && sent[preview.tab + "_" + preview.tenant?.id])}
        isSending={!!(preview && sending[preview.tab + "_" + preview.tenant?.id])}
      />
    </div>
  );
}
