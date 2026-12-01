"use client";
// 건물주(상가·꼬마빌딩·다가구 통건물) 전용 공개 랜딩 — 네이버 검색광고 "건물주" 키워드 착지 페이지.
// 문구에 쓴 기능은 모두 실제 화면에 있는 것만: 수금 현황(dashboard/payments) · 건물 관리·비교(dashboard/buildings) ·
// 엑셀 일괄 등록(BulkUploadModal) · 연체 단계 안내(UnpaidEscalation) · 내용증명(tools/certified) ·
// 환산보증금(tools/commercial) · 상가 계약서(tools/contract) · 세입자 포털(portal/[tenantId]).
import { useEffect } from "react";
import Link from "next/link";
import { Monitor, Link2, Ban, ArrowRight, ArrowUpRight, Check, Minus } from "lucide-react";
import SiteFooter from "../../components/SiteFooter";
import SocialSignupButtons from "../../components/SocialSignupButtons";
import { useSignedIn } from "../../components/SignupGate";
import { RevealObserver } from "../../components/Trendy";
import { PLANS, PAID_PLAN_ID, PLAN_COMPARE, fmtLimit } from "../../lib/constants";
import { trackTool } from "../../lib/track";

const TOOL = "building_owner";
const free = PLANS.free;
const plus = PLANS[PAID_PLAN_ID];
const NAVY = "#1a2744";

// ── 히어로 예시 표 (실제 데이터 아님) — 상태 표기는 수금 현황 화면과 같은 말을 쓴다
const UNITS = [
  { unit: "101호", kind: "1층 상가", who: "카페", rent: 280, got: 280, state: "paid", dday: 412 },
  { unit: "102호", kind: "1층 상가", who: "편의점", rent: 260, got: 260, state: "paid", dday: 198 },
  { unit: "201호", kind: "사무실", who: "세무사 사무소", rent: 150, got: 0, state: "late", late: 37, dday: 88 },
  { unit: "301호", kind: "원룸", who: "김○○", rent: 65, got: 65, state: "paid", dday: 47 },
  { unit: "302호", kind: "원룸", who: "", rent: 0, got: 0, state: "vacant" },
  { unit: "401호", kind: "투룸", who: "이○○", rent: 90, got: 50, state: "partial", dday: 233 },
];
const billed = UNITS.reduce((s, u) => s + u.rent, 0);
const collected = UNITS.reduce((s, u) => s + u.got, 0);
const rate = Math.round((collected / billed) * 100);

function StateChip({ u }) {
  if (u.state === "paid") return <span className="chip chip-success bo-chip">납부완료</span>;
  if (u.state === "late") return <span className="chip chip-danger bo-chip">연체 {u.late}일</span>;
  if (u.state === "partial") return <><span className="chip chip-warn bo-chip">부분납부</span><span style={{ display: "block", fontSize: 11, color: "var(--text-faint)", marginTop: 3 }}>잔액 {u.rent - u.got}만</span></>;
  return <span className="chip bo-chip">공실</span>;
}

// ── 건물별 비교 예시 (실제 데이터 아님) — 열 구성은 건물별 비교 화면과 같다
const BUILDINGS = [
  { name: "합정동 ○○빌딩", units: 6, vacant: 1, rent: billed, issues: ["미납 1", "만료 2"] },
  { name: "성수동 △△상가", units: 4, vacant: 0, rent: 1120, issues: [] },
];

// ── 연체 단계 — 수금 현황의 미납 대응 플랜(UnpaidEscalation)과 같은 구간
const STAGES = [
  { d: "0~3일", t: "유예", s: "알림톡으로 납부 안내" },
  { d: "4~7일", t: "1차 연락", s: "전화·문자, 연체료 조항 안내" },
  { d: "8~14일", t: "공식 경고", s: "서면 경고, 증빙 수집" },
  { d: "15~30일", t: "내용증명", s: "이행 최고 내용증명 발송" },
  { d: "31일~", t: "법적 절차", s: "해지 통보, 명도 준비" },
];

// ── 환산보증금 계산 예시 — 식과 서울 기준(9억 원)은 /tools/commercial 과 같다
const SEOUL_LIMIT = 90000;
const CALCS = [
  { dep: 5000, rent: 300 },
  { dep: 10000, rent: 900 },
].map((c) => { const v = c.dep + c.rent * 100; return { ...c, v, ok: v <= SEOUL_LIMIT }; });
const eok = (manwon) => { const e = Math.floor(manwon / 10000), r = manwon % 10000; return `${e ? `${e}억 ` : ""}${r ? `${r.toLocaleString()}만 ` : ""}원`.replace(" 원", "원"); };

const DIFFS = [
  { Icon: Monitor, t: "PC 큰 화면에서 봅니다", d: "설치 없이 브라우저로 여는 웹 서비스입니다. 건물별 비교는 표로 보고, 호실은 엑셀(.xlsx)·CSV 파일로 한 번에 등록합니다. 휴대폰에서도 같은 주소로 열립니다." },
  { Icon: Link2, t: "세입자는 앱을 깔지 않습니다", d: "호실마다 만들어지는 링크를 문자나 카카오톡으로 보내면 됩니다. 세입자는 로그인·설치 없이 이번 달 청구서, 납부 이력, 수리 요청, 납부확인서를 봅니다." },
  { Icon: Ban, t: "세입자에게 광고하거나 매물을 중개하지 않습니다", d: "세입자 화면에는 외부 광고도 매물 추천도 없습니다(맨 아래 온리 소개 한 줄이 전부입니다). 월세는 지금처럼 임대인 계좌로 직접 받고, 온리는 월세 결제를 대행하지 않습니다." },
];

const FAMILY = [
  { name: "채움", href: "https://chaeum.mclean21.com", d: "공실 상가, 어떤 가게로 채울까 — 업종 추천" },
  { name: "낙찰너머", href: "https://beyond.mclean21.com", d: "경매 상가, 낙찰받으면 얼마 벌리나 — 수익 분석" },
];

function Cta({ signedIn }) {
  if (signedIn) {
    return (
      <Link href="/dashboard/buildings" className="btn btn-lg" style={{ background: NAVY, color: "#fff" }}>
        내 건물 관리로 <ArrowRight size={16} />
      </Link>
    );
  }
  return <SocialSignupButtons tool={TOOL} next="/dashboard" />;
}

function Eyebrow({ children }) {
  return <p className="section-eyebrow" style={{ margin: "0 0 10px" }}>{children}</p>;
}

function TextLink({ href, children }) {
  return (
    <Link href={href} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13.5, fontWeight: 700, color: "var(--accent)", textDecoration: "none", marginTop: 14 }}>
      {children} <ArrowRight size={14} />
    </Link>
  );
}

export default function BuildingOwnerPage() {
  const signedIn = useSignedIn();
  useEffect(() => { trackTool(TOOL); }, []);

  return (
    <div style={{ minHeight: "100vh", background: "#fff", color: "var(--text)", fontFamily: "'Pretendard','DM Sans',sans-serif", display: "flex", flexDirection: "column" }}>
      <style>{`
        .bo-wrap { width: 100%; max-width: 1080px; margin: 0 auto; padding-left: 24px; padding-right: 24px; box-sizing: border-box; }
        .bo-hero { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr); gap: 56px; align-items: center; padding: 56px 0 72px; }
        .bo-section { padding-top: 72px; padding-bottom: 72px; }
        .bo-h2 { font-size: clamp(22px, 3vw, 30px); font-weight: 900; color: ${NAVY}; letter-spacing: -0.02em; line-height: 1.35; margin: 0; word-break: keep-all; }
        .bo-body { font-size: 14.5px; color: var(--text-muted); line-height: 1.8; margin: 12px 0 0; word-break: keep-all; }
        .bo-cap { font-size: 11.5px; color: var(--text-faint); margin: 0; }
        .bo-chip { padding: 3px 9px; font-size: 11.5px; }
        .bo-row { display: grid; grid-template-columns: minmax(0, 1.5fr) 64px minmax(0, 1fr) 52px; gap: 10px; align-items: center; padding: 11px 0; border-top: 1px solid var(--border2); font-size: 13px; }
        .bo-row.head { border-top: none; padding: 0 0 8px; font-size: 11px; font-weight: 700; color: var(--text-faint); }
        .bo-pain { display: grid; grid-template-columns: 56px minmax(0, 1fr) minmax(0, 1fr); gap: 32px; padding: 40px 0; align-items: start; }
        .bo-cmp { display: grid; grid-template-columns: minmax(0, 1.5fr) 76px 76px minmax(0, 1fr); gap: 10px; align-items: center; padding: 11px 0; border-top: 1px solid var(--border2); font-size: 13px; }
        .bo-cmp.head { border-top: none; padding: 0 0 8px; font-size: 11px; font-weight: 700; color: var(--text-faint); }
        .bo-stages { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0; }
        .bo-stage { border-top: 2px solid var(--border); padding: 10px 8px 0 0; }
        .bo-stage.on { border-top-color: ${NAVY}; }
        .bo-diffs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px; margin-top: 36px; }
        .bo-plan { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: center; padding: 12px 0; border-top: 1px solid var(--border2); font-size: 13.5px; }
        .bo-family { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 40px; margin-top: 28px; }
        .bo-price { font-size: 30px; white-space: nowrap; }
        .bo-m { display: none; }
        @media (max-width: 860px) {
          .bo-hero { grid-template-columns: 1fr; gap: 36px; padding: 32px 0 56px; }
          .bo-section { padding-top: 52px; padding-bottom: 52px; }
          .bo-pain { grid-template-columns: 1fr; gap: 16px; padding: 32px 0; }
          .bo-diffs { grid-template-columns: 1fr; gap: 28px; }
          .bo-family { grid-template-columns: 1fr; }
        }
        @media (max-width: 520px) {
          .bo-wrap { padding-left: 18px; padding-right: 18px; }
          .bo-row { grid-template-columns: minmax(0, 1fr) 52px 76px; }
          .bo-row > .bo-d { display: none; }
          .bo-cmp { grid-template-columns: minmax(0, 1fr) 64px minmax(0, 0.9fr); }
          .bo-cmp > .bo-d { display: none; }
          .bo-m { display: inline; }
          .bo-stages { grid-template-columns: 1fr; }
          .bo-stage { border-top: none; border-left: 2px solid var(--border); padding: 0 0 12px 12px; }
          .bo-stage.on { border-left-color: ${NAVY}; }
          .bo-plan { grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 0.8fr); font-size: 12.5px; gap: 8px; }
          .bo-price { font-size: 22px; }
        }
      `}</style>
      <RevealObserver />

      {/* 상단 바 */}
      <header className="bo-wrap" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 20, paddingBottom: 8 }}>
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
          <span style={{ width: 28, height: 28, borderRadius: 8, background: NAVY, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true"><polygon points="10,2 18,9 15,9 15,18 5,18 5,9 2,9" fill="white" /></svg>
          </span>
          <span style={{ fontSize: 17, fontWeight: 900, color: NAVY }}>온리</span>
        </Link>
        <nav style={{ display: "flex", gap: 18, fontSize: 13, fontWeight: 600 }}>
          <Link href="/pricing" style={{ color: "var(--text-muted)", textDecoration: "none" }}>요금제</Link>
          <Link href={signedIn ? "/dashboard" : "/login"} style={{ color: NAVY, textDecoration: "none" }}>{signedIn ? "대시보드" : "로그인"}</Link>
        </nav>
      </header>

      <main style={{ flex: 1 }}>
        {/* ① 히어로 */}
        <section className="bo-wrap">
          <div className="bo-hero">
            <div>
              <Eyebrow>상가 · 꼬마빌딩 · 다가구 건물주용</Eyebrow>
              <h1 style={{ fontSize: "clamp(30px, 4.6vw, 46px)", fontWeight: 900, color: NAVY, letterSpacing: "-0.03em", lineHeight: 1.22, margin: 0, wordBreak: "keep-all" }}>
                호실이 여러 개인 건물,<br />한 화면에서 봅니다.
              </h1>
              <p className="bo-body" style={{ fontSize: 15.5, maxWidth: 460, marginTop: 18 }}>
                1층 상가부터 위층 원룸까지, 호실마다 <b style={{ color: NAVY }}>이번 달 월세가 들어왔는지</b>와 <b style={{ color: NAVY }}>계약이 언제 끝나는지</b>를 건물 단위로 정리합니다. 호실이 많으면 엑셀 파일로 한 번에 올려 시작할 수 있습니다.
              </p>
              <div style={{ marginTop: 26, maxWidth: 440 }}>
                <Cta signedIn={signedIn} />
              </div>
              <p className="bo-cap" style={{ marginTop: 14, lineHeight: 1.7, fontSize: 12.5, color: "var(--text-muted)" }}>
                무료 플랜은 물건 {free.limits.properties}개·세입자 {free.limits.tenants}명까지 · 카드 등록 없음<br />
                호실이 더 많으면 플러스 월 {plus.price.toLocaleString()}원 (호실 수 제한 없음)
              </p>
              <p className="bo-cap" style={{ marginTop: 10 }}>※ 임대 물건 관리 서비스입니다. 부동산 매매·임대·중개는 하지 않습니다.</p>
            </div>

            {/* 예시 표 */}
            <div className="surface-card" style={{ padding: "22px 22px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <p style={{ fontSize: 14, fontWeight: 800, color: NAVY, margin: 0 }}>합정동 ○○빌딩 · 이번 달 수금</p>
                <span className="bo-cap">예시 화면 · 실제 데이터가 아닙니다</span>
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 22, flexWrap: "wrap", margin: "16px 0 18px" }}>
                <div>
                  <p className="bo-cap" style={{ marginBottom: 6 }}>받은 월세 / 청구</p>
                  <p style={{ margin: 0, color: NAVY }}>
                    <span className="display-num" style={{ fontSize: 40 }}>{collected}</span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-muted)" }}> / {billed}만원</span>
                  </p>
                </div>
                <div>
                  <p className="bo-cap" style={{ marginBottom: 6 }}>수금률</p>
                  <p style={{ margin: 0, color: NAVY }}><span className="display-num" style={{ fontSize: 40 }}>{rate}</span><span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-muted)" }}>%</span></p>
                </div>
                <div>
                  <p className="bo-cap" style={{ marginBottom: 6 }}>미수금</p>
                  <p style={{ margin: 0, color: "#e8445a" }}><span className="display-num" style={{ fontSize: 40 }}>{billed - collected}</span><span style={{ fontSize: 14, fontWeight: 700 }}>만원</span></p>
                </div>
              </div>
              <div className="bo-row head">
                <span>호실</span><span style={{ textAlign: "right" }}>월세</span><span>상태</span><span className="bo-d" style={{ textAlign: "right" }}>만료</span>
              </div>
              {UNITS.map((u) => (
                <div key={u.unit} className="bo-row">
                  <span style={{ minWidth: 0 }}>
                    <b style={{ color: NAVY, fontWeight: 800 }}>{u.unit}</b>
                    <span style={{ color: "var(--text-muted)" }}> · {u.kind}</span>
                    {u.who && <span style={{ display: "block", fontSize: 11.5, color: "var(--text-faint)", marginTop: 1 }}>{u.who}</span>}
                  </span>
                  <span className="num" style={{ textAlign: "right", fontWeight: 700, color: NAVY }}>{u.rent ? `${u.rent}만` : "—"}</span>
                  <span><StateChip u={u} /></span>
                  <span className="bo-d num" style={{ textAlign: "right", fontSize: 12, color: u.dday && u.dday <= 60 ? "#c9920a" : "var(--text-muted)", fontWeight: u.dday && u.dday <= 60 ? 800 : 500 }}>{u.dday ? `D-${u.dday}` : "—"}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ② 건물주가 겪는 일 3가지 */}
        <section className="hairline">
          <div className="bo-wrap bo-section reveal-on">
            <Eyebrow>건물을 가지면 생기는 일</Eyebrow>
            <h2 className="bo-h2">월세 받는 날마다 반복되는 세 가지</h2>

            <div style={{ marginTop: 20 }}>
              {/* 01 */}
              <div className="bo-pain hairline">
                <span className="display-num" style={{ fontSize: 34, color: "var(--text-faint)" }}>01</span>
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 800, color: NAVY, margin: 0, lineHeight: 1.45, wordBreak: "keep-all" }}>&ldquo;누가 안 냈는지 보려면 통장 내역을 한 줄씩 맞춰 봐야 합니다&rdquo;</h3>
                  <p className="bo-body">
                    수금 현황에서 호실마다 납부완료·부분납부·연체 일수가 바로 보입니다. 은행 입금 알림 문자를 붙여넣으면 금액과 날짜를 읽어 세입자를 찾아 줍니다.
                    건물이 여러 채라면 건물별 비교에서 건물마다 공실·월 수입·미납·만료 임박 건수를 한 표로 봅니다.
                  </p>
                </div>
                <div>
                  <p className="bo-cap" style={{ marginBottom: 12 }}>건물별 비교 · 예시</p>
                  <div className="bo-cmp head"><span>건물</span><span style={{ textAlign: "right" }}>호실</span><span className="bo-d" style={{ textAlign: "right" }}>월 수입</span><span style={{ textAlign: "right" }}>문제</span></div>
                  {BUILDINGS.map((b) => (
                    <div key={b.name} className="bo-cmp">
                      <span style={{ fontWeight: 700, color: NAVY, minWidth: 0 }}>{b.name}<span className="bo-m" style={{ fontWeight: 500, color: "var(--text-faint)", fontSize: 11.5 }}><br />월 {b.rent.toLocaleString()}만</span></span>
                      <span style={{ textAlign: "right" }} className="num">{b.units}{b.vacant > 0 && <span style={{ display: "block", fontSize: 11, color: "#e8445a", fontWeight: 700 }}>공실 {b.vacant}</span>}</span>
                      <span className="bo-d num" style={{ textAlign: "right", fontWeight: 700, color: NAVY }}>{b.rent.toLocaleString()}만</span>
                      <span style={{ textAlign: "right", fontSize: 12, fontWeight: 700, color: b.issues.length ? "#e8445a" : "#0fa573" }}>{b.issues.length ? b.issues.join(" · ") : "정상"}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 02 */}
              <div className="bo-pain hairline">
                <span className="display-num" style={{ fontSize: 34, color: "var(--text-faint)" }}>02</span>
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 800, color: NAVY, margin: 0, lineHeight: 1.45, wordBreak: "keep-all" }}>&ldquo;상가 월세가 석 달째 밀렸는데 무엇부터 해야 할지 모르겠습니다&rdquo;</h3>
                  <p className="bo-body">
                    상가는 밀린 월세가 3기(3개월분)에 이르면 계약을 해지할 수 있습니다. 주택의 2기와 기준이 다릅니다.
                    온리는 연체 일수에 따라 지금 할 일을 순서대로 안내하고, 미납 기간과 금액을 넣은 독촉 내용증명 초안을 만들어 줍니다.
                    작성과 미리보기는 무료이고, 워터마크 없는 정식 발급은 플러스에서 합니다.
                  </p>
                  <TextLink href="/tools/certified">내용증명 초안 써 보기</TextLink>
                </div>
                <div>
                  <p className="bo-cap" style={{ marginBottom: 12 }}>연체 일수별 안내 · 실제 화면의 5단계</p>
                  <div className="bo-stages">
                    {STAGES.map((s, i) => (
                      <div key={s.t} className={`bo-stage${i === 3 ? " on" : ""}`}>
                        <p className="num" style={{ fontSize: 11, color: "var(--text-faint)", margin: 0 }}>{s.d}</p>
                        <p style={{ fontSize: 13, fontWeight: 800, color: NAVY, margin: "3px 0 2px" }}>{s.t}</p>
                        <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: 0, lineHeight: 1.5, wordBreak: "keep-all" }}>{s.s}</p>
                      </div>
                    ))}
                  </div>
                  <p className="bo-cap" style={{ marginTop: 14, lineHeight: 1.6 }}>일반적인 절차 안내이며 법률 자문이 아닙니다. 해지·명도는 변호사·법무사와 상담해 주세요.</p>
                </div>
              </div>

              {/* 03 */}
              <div className="bo-pain hairline">
                <span className="display-num" style={{ fontSize: 34, color: "var(--text-faint)" }}>03</span>
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 800, color: NAVY, margin: 0, lineHeight: 1.45, wordBreak: "keep-all" }}>&ldquo;우리 상가가 임대료 5% 인상 상한에 걸리는지 헷갈립니다&rdquo;</h3>
                  <p className="bo-body">
                    기준은 환산보증금(보증금 + 월세 × 100)입니다. 지역 기준 이내면 상가건물임대차보호법이 전부 적용되고, 넘으면 5% 인상 상한·우선변제권 등이 빠집니다.
                    계산기는 로그인 없이 쓸 수 있고, 계약서 생성기에서 상가를 고르면 연체 해지 조항이 3기 기준으로 들어갑니다.
                  </p>
                  <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                    <TextLink href="/tools/commercial">환산보증금 계산기</TextLink>
                    <TextLink href="/tools/contract">상가 계약서 만들기</TextLink>
                  </div>
                </div>
                <div>
                  <p className="bo-cap" style={{ marginBottom: 4 }}>계산 예시 · 서울 기준 {eok(SEOUL_LIMIT)}</p>
                  {CALCS.map((c) => (
                    <div key={c.v} style={{ padding: "14px 0", borderBottom: "1px solid var(--border2)" }}>
                      <p className="num" style={{ fontSize: 12.5, color: "var(--text-muted)", margin: 0 }}>보증금 {c.dep.toLocaleString()}만 + 월세 {c.rent.toLocaleString()}만 × 100</p>
                      <p style={{ margin: "8px 0 0", display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
                        <span className="display-num" style={{ fontSize: 30, color: NAVY }}>{eok(c.v)}</span>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: c.ok ? "#0fa573" : "#c9920a" }}>{c.ok ? "기준 이내 — 전면 적용" : "기준 초과 — 일부 조항만 적용"}</span>
                      </p>
                    </div>
                  ))}
                  <p className="bo-cap" style={{ marginTop: 12, lineHeight: 1.6 }}>상가건물임대차보호법 시행령(현행) 기준 · 지역마다 기준 금액이 다릅니다.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ③ 주거 임대 앱과 다른 점 */}
        <section className="hairline" style={{ background: "var(--surface2)" }}>
          <div className="bo-wrap bo-section reveal-on">
            <Eyebrow>다른 점</Eyebrow>
            <h2 className="bo-h2">원룸 월세 앱과는 쓰임새가 다릅니다</h2>
            <div className="bo-diffs">
              {DIFFS.map(({ Icon, t, d }) => (
                <div key={t}>
                  <Icon size={22} strokeWidth={1.8} color={NAVY} />
                  <h3 style={{ fontSize: 16, fontWeight: 800, color: NAVY, margin: "14px 0 0", lineHeight: 1.45, wordBreak: "keep-all" }}>{t}</h3>
                  <p className="bo-body" style={{ fontSize: 13.5, marginTop: 8 }}>{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ④ 공실이 생겼을 때 */}
        <section className="hairline">
          <div className="bo-wrap bo-section reveal-on">
            <Eyebrow>공실이 생겼을 때</Eyebrow>
            <h2 className="bo-h2">비어 있는 호실은 숫자로 먼저 보입니다</h2>
            <p className="bo-body" style={{ maxWidth: 620 }}>
              공실 호실은 건물 화면의 공실률에 잡히고, 수금 현황에는 그 달의 예상 손실로 표시됩니다.
              채울 방법과 다음 건물을 찾는 일은 같은 회사((주)맥클린)가 만든 두 서비스가 맡습니다.
            </p>
            <div className="bo-family">
              {FAMILY.map((s) => (
                <a key={s.name} href={s.href} target="_blank" rel="noopener noreferrer"
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "18px 0", borderTop: `1px solid ${NAVY}`, textDecoration: "none" }}>
                  <span style={{ minWidth: 0 }}>
                    <b style={{ display: "block", fontSize: 17, fontWeight: 800, color: NAVY }}>{s.name}</b>
                    <span style={{ fontSize: 13, color: "var(--text-muted)", wordBreak: "keep-all" }}>{s.d}</span>
                  </span>
                  <ArrowUpRight size={18} color={NAVY} style={{ flexShrink: 0 }} />
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* ⑤ 요금 + 가입 */}
        <section className="hairline">
          <div className="bo-wrap bo-section reveal-on">
            <div style={{ maxWidth: 760 }}>
            <Eyebrow>Pricing</Eyebrow>
            <h2 className="bo-h2">호실이 늘어도 요금은 그대로입니다</h2>
            <p className="bo-body">
              무료로 시작하고, 세입자가 {free.limits.tenants}명을 넘거나 미납·만료 대응이 필요해지면 플러스로 올리시면 됩니다. 플러스는 호실 수와 상관없이 한 가지 가격입니다.
            </p>

            <div style={{ marginTop: 28 }}>
              <div className="bo-plan" style={{ borderTop: "none", alignItems: "end", paddingBottom: 16 }}>
                <span />
                {[free, plus].map((p) => (
                  <span key={p.id} style={{ textAlign: "right" }}>
                    <span style={{ display: "block", fontSize: 12.5, fontWeight: 800, color: p.id === plus.id ? "var(--accent)" : "var(--text-muted)", marginBottom: 6 }}>{p.name}</span>
                    <span className="display-num bo-price" style={{ color: NAVY }}>{p.price.toLocaleString()}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: NAVY, whiteSpace: "nowrap" }}>{p.price === 0 ? "원" : "원/월"}</span>
                  </span>
                ))}
              </div>
              {PLAN_COMPARE.slice(0, 5).map((r) => (
                <div key={r.key} className="bo-plan">
                  <span style={{ color: "var(--text)", wordBreak: "keep-all" }}>{r.label}</span>
                  {[free, plus].map((p) => {
                    const v = fmtLimit(p.limits[r.key], r.unit, r.zero);
                    return (
                      <span key={p.id} className="num" style={{ textAlign: "right", fontWeight: 700, color: v === false ? "var(--text-faint)" : NAVY }}>
                        {v === true ? <Check size={15} /> : v === false ? <Minus size={15} /> : v}
                      </span>
                    );
                  })}
                </div>
              ))}
              <p className="bo-cap" style={{ borderTop: "1px solid var(--border2)", paddingTop: 12, lineHeight: 1.7 }}>
                플러스는 월 구독 · VAT 포함 · 언제든 해지.{" "}
                <Link href="/pricing" style={{ color: "var(--text-muted)", textDecoration: "underline" }}>요금제 전체 비교</Link>
              </p>
            </div>

            <div style={{ marginTop: 40, maxWidth: 440 }}>
              <p style={{ fontSize: 17, fontWeight: 800, color: NAVY, margin: "0 0 14px", wordBreak: "keep-all" }}>호실 몇 개만 먼저 넣어 보세요.</p>
              <Cta signedIn={signedIn} />
              <p className="bo-cap" style={{ marginTop: 12 }}>무료 · 카드 등록 없음 · 가입하면 바로 대시보드에서 첫 물건을 등록할 수 있습니다.</p>
            </div>
            </div>
          </div>
        </section>
      </main>

      {/* ⑥ 푸터 */}
      <SiteFooter />
    </div>
  );
}
