"use client";
// 수금 확인 — 납부일 다음 날 메일(크론 /api/notify)의 "받았어요 / 아직이에요" 링크가 여는 화면. 로그인 없이 서명 토큰만으로 동작한다.
// 링크를 여는 것만으로는 아무것도 기록하지 않는다(메일 보안 스캐너가 링크를 미리 열기 때문) — 이 화면의 버튼을 눌러야 /api/pay-check 로 POST 한다.
// 검색 노출 금지(robots noindex meta — React 19 가 <head> 로 올린다).
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Clock3, CircleAlert } from "lucide-react";

const won = (n) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}만원`;
const mmdd = (iso) => { const [, m, d] = String(iso || "").split("-").map(Number); return m && d ? `${m}월 ${d}일` : ""; };

const ERR = {
  expired: { title: "링크 사용 기간이 지났습니다", body: "메일의 버튼은 받으신 날부터 14일 동안 쓸 수 있습니다. 수금 현황에서 직접 기록해 주세요." },
  invalid: { title: "링크가 올바르지 않습니다", body: "주소가 중간에 잘렸거나 바뀐 것 같습니다. 메일의 버튼을 다시 눌러 주세요. 계속 열리지 않으면 수금 현황에서 직접 기록하실 수 있습니다." },
  not_found: { title: "물건을 찾을 수 없습니다", body: "메일을 받으신 뒤 이 물건이 삭제되었거나 월세가 없는 계약으로 바뀐 것 같습니다. 수금 현황에서 확인해 주세요." },
  network: { title: "내용을 불러오지 못했습니다", body: "네트워크 상태를 확인하신 뒤 이 페이지를 새로 고쳐 주세요." },
};

const h1 = { fontSize: 20, fontWeight: 800, color: "var(--text)", margin: "10px 0 0", lineHeight: 1.4, letterSpacing: "-0.02em" };
const para = { fontSize: 14, color: "var(--text-muted)", margin: "10px 0 0", lineHeight: 1.75 };
const note = { fontSize: 12, color: "var(--text-faint)", margin: "14px 0 0", lineHeight: 1.7 };
const actions = { display: "flex", flexDirection: "column", gap: 8, marginTop: 20 };

function Head({ icon: Icon, color, children }) {
  return (
    <>
      <Icon size={28} color={color} strokeWidth={1.8} aria-hidden />
      <h1 style={h1}>{children}</h1>
    </>
  );
}

function PayCheck() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const preferred = params.get("a") === "unpaid" ? "unpaid" : "paid"; // 메일에서 누른 쪽을 위에 둔다
  const [view, setView] = useState(null);       // GET 결과 — { name, address, what: "월세"|"관리비", rent, year, month, recorded } | { error }
  const [outcome, setOutcome] = useState(null); // POST 결과 — { result: "paid"|"unpaid"|"already", paidDate }
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState("");

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/pay-check?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (!cancelled) setView(res.ok ? body : { error: ERR[body.error] ? body.error : "network" });
      } catch {
        if (!cancelled) setView({ error: "network" });
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  const submit = async (action) => {
    if (busy) return;
    setBusy(action);
    setFailed("");
    try {
      const res = await fetch("/api/pay-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setOutcome({ result: body.result, paidDate: body.paidDate, recorded: body.recorded });
      else if (ERR[body.error] && body.error !== "network") setView({ error: body.error });
      else setFailed("처리하지 못했습니다. 잠시 후 다시 눌러 주세요.");
    } catch {
      setFailed("네트워크 오류로 처리하지 못했습니다. 잠시 후 다시 눌러 주세요.");
    }
    setBusy("");
  };

  const err = !token ? ERR.invalid : view?.error ? ERR[view.error] : null;
  const already = outcome?.result === "already" || (!outcome && view?.recorded);
  const recordedAs = (outcome?.recorded || view?.recorded) === "partial" ? "부분납부로" : "완납으로";
  const who = view && !view.error ? `${view.name}${view.address ? ` · ${view.address}` : ""}` : "";

  const btn = (action, label) => (
    <button key={action} type="button" className={`btn btn-lg ${action === preferred ? "btn-fill" : "btn-ghost"}`} disabled={Boolean(busy)} onClick={() => submit(action)}>
      {busy === action ? "처리하는 중…" : label}
    </button>
  );
  const choices = [btn("paid", "받았어요 — 수금 기록하기"), btn("unpaid", "아직 안 들어왔어요")];

  return (
    <main style={{ minHeight: "100vh", background: "var(--bg)", padding: "40px 16px 60px" }}>
      <meta name="robots" content="noindex, nofollow" />
      <div style={{ maxWidth: 440, margin: "0 auto" }}>
        <p style={{ fontSize: 15, fontWeight: 800, color: "var(--text)", margin: "0 0 14px", letterSpacing: "-0.02em" }}>
          온리 <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-faint)" }}>수금 확인</span>
        </p>
        <div className="surface-card" style={{ padding: "26px 24px" }}>
          {err ? (
            <>
              <Head icon={CircleAlert} color="var(--text-muted)">{err.title}</Head>
              <p style={para}>{err.body}</p>
              <div style={actions}><Link className="btn btn-ghost btn-lg" href="/dashboard/payments">수금 현황 열기</Link></div>
              <p style={note}>수금 현황은 로그인이 필요합니다.</p>
            </>
          ) : !view ? (
            <p style={{ ...para, margin: 0 }}>확인하는 중…</p>
          ) : already ? (
            <>
              <Head icon={CheckCircle2} color="var(--text-muted)">이미 기록된 회차입니다</Head>
              <p style={para}>{who}<br />{view.month}월 {view.what}는 이미 {recordedAs} 기록되어 있어 새로 기록하지 않았습니다.</p>
              <div style={actions}><Link className="btn btn-ghost btn-lg" href="/dashboard/payments">수금 현황에서 보기</Link></div>
              <p style={note}>수금 현황은 로그인이 필요합니다.</p>
            </>
          ) : outcome?.result === "paid" ? (
            <>
              <Head icon={CheckCircle2} color="var(--accent)">기록했습니다</Head>
              <p style={para}>{who}<br />{view.month}월 {view.what} <b className="num" style={{ color: "var(--text)" }}>{won(view.rent)}</b>을 오늘({mmdd(outcome.paidDate)}) 완납으로 기록했습니다.</p>
              <div style={actions}><Link className="btn btn-fill btn-lg" href="/dashboard/payments">대시보드에서 보기</Link></div>
              <p style={note}>금액이 다르거나 잘못 누르셨다면 수금 현황에서 고치거나 취소하실 수 있습니다. (로그인 필요)</p>
            </>
          ) : outcome?.result === "unpaid" ? (
            <>
              <Head icon={Clock3} color="var(--text-muted)">기록하지 않았습니다</Head>
              <p style={para}>{who}<br />{view.month}월 {view.what} <b className="num" style={{ color: "var(--text)" }}>{won(view.rent)}</b>은 미납 상태로 둡니다. 세입자에게 알리시려면 아래에서 이어서 하실 수 있습니다.</p>
              <div style={actions}>
                <Link className="btn btn-fill btn-lg" href="/dashboard/premium/kakao-alert">독촉 알림톡 보내기 (플러스)</Link>
                <Link className="btn btn-ghost btn-lg" href="/dashboard/certified">내용증명 작성</Link>
              </div>
              <p style={note}>
                두 기능 모두 로그인이 필요합니다. 입금을 확인하셨다면{" "}
                <button type="button" onClick={() => setOutcome(null)} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "var(--accent)", fontWeight: 700, cursor: "pointer" }}>여기서 바로 기록</button>
                하실 수 있습니다.
              </p>
            </>
          ) : (
            <>
              <p className="section-eyebrow" style={{ margin: 0 }}>{view.year}년 {view.month}월분</p>
              <h1 style={{ ...h1, marginTop: 6 }}>{view.month}월 {view.what}, 받으셨나요?</h1>
              <div style={{ margin: "18px 0 0", padding: "14px 0", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
                <p style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", margin: 0 }}>{view.name}</p>
                {view.address && <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "3px 0 0", lineHeight: 1.6 }}>{view.address}</p>}
                <p className="display-num" style={{ fontSize: 30, color: "var(--text)", margin: "12px 0 0" }}>{won(view.rent)}</p>
              </div>
              <div style={actions}>{preferred === "paid" ? choices : choices.slice().reverse()}</div>
              {failed && <p role="alert" style={{ ...note, color: "#e8445a" }}>{failed}</p>}
              <p style={note}>&ldquo;받았어요&rdquo;를 누르면 오늘 날짜로 {won(view.rent)} 완납이 기록됩니다. 일부만 받으셨거나 금액이 다르면 수금 현황에서 직접 입력해 주세요.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default function PayCheckPage() {
  return (
    <Suspense fallback={null}>
      <PayCheck />
    </Suspense>
  );
}
