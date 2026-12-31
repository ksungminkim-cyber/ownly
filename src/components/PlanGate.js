"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Calculator, MessageCircle, DoorOpen, MapPin, TrendingUp, Activity, Landmark, BarChart3, Globe, Scale, ArrowLeftRight, Sparkles, Check, FileText } from "lucide-react";
import { useApp } from "../context/AppContext";
import { PLANS, PAID_PLAN_ID } from "../lib/constants";
import { track } from "../lib/track";
import { checkoutHref } from "../lib/afterCheckout";
import { isSampleTenant } from "../lib/sampleData";
import { getUnpaidTenantIds } from "../lib/unpaid";

// 잠금 화면에 적는 내용은 각 화면이 실제로 하는 일만 적는다 (화면을 바꾸면 여기도 고친다).
// mine(ctx) 는 이 사용자의 등록 데이터로 만든 한 줄 — 해당 화면이 그 데이터를 실제로 쓰는 경우에만 둔다.
const GATES = {
  tax: {
    icon: Calculator, title: "세금 시뮬레이터",
    lead: "등록한 물건의 임대수입으로 올해 낼 세금을 미리 계산해 봅니다.",
    points: ["종합소득세 — 임대수입 자동 합산, 세율 구간과 지방소득세까지", "주택 분리과세와 종합과세 중 어느 쪽이 유리한지 비교", "상가 부가가치세, 재산세·종합부동산세 추정"],
    mine: ({ n, monthly }) => n > 0 && monthly > 0 ? `등록하신 물건 ${n}개의 연 임대수입 ${(monthly * 12).toLocaleString()}만원이 자동으로 들어갑니다.` : null,
  },
  kakaoAlert: {
    icon: MessageCircle, title: "카카오 알림톡 발송",
    lead: "미납·납부 예정·계약 만료 세입자에게 온리가 카카오 알림톡으로 대신 안내합니다.",
    points: ["세입자 이름·주소·금액이 들어간 미납 안내", "납부일 전날과 미납 시 자동 발송 설정", `월 ${PLANS[PAID_PLAN_ID].limits.kakaoMonthly}건, 알림톡이 실패하면 문자로 대신 발송`],
    mine: ({ n, unpaid }) => unpaid > 0 ? `지금 미납으로 표시된 세입자가 ${unpaid}명 있습니다.` : n > 0 ? `등록하신 세입자 ${n}명에게 바로 보낼 수 있습니다.` : null,
  },
  vacancy: {
    icon: DoorOpen, title: "공실 관리",
    lead: "비어 있는 호실의 손실을 계산하고, 다시 채울 때까지 할 일을 단계별로 챙깁니다.",
    points: ["공실 시작일 기준 누적 손실 추정", "단계별 액션 플랜과 진행 기록", "네이버·직방·다방에 붙여넣을 매물 소개 문구"],
  },
  mapSearch: {
    icon: MapPin, title: "주변 실거래 조회",
    lead: "국토부 실거래로 내 물건 주변의 임대 시세를 조회합니다.",
    points: ["내 물건을 고르면 지역·유형 자동 설정", "내 물건 월세와 지역 평균 비교", "유형별 실거래 내역"],
    mine: ({ n }) => n > 0 ? `등록하신 물건 ${n}개를 골라 바로 비교할 수 있습니다.` : null,
  },
  priceTracker: {
    icon: TrendingUp, title: "지역 시세 추이",
    lead: "국토부 실거래가로 지역 시세의 12개월 흐름을 봅니다.",
    points: ["12개월 장기 추이", "전월세·매매 거래 유형별 흐름", "최근 3개월 종합 통계"],
  },
  vacancyRisk: {
    icon: Activity, title: "임대 수요 추이",
    lead: "국토부 전월세 실거래 신고 건수로 지역 임대 수요가 늘고 있는지 봅니다.",
    points: ["최근 12개월 임대 거래량", "최근 3개월과 이전 3개월 비교", "공실률이 아니라 실제 신고된 거래량 기준"],
  },
  valuation: {
    icon: Landmark, title: "물건 가치 추정",
    lead: "국토부 실거래를 바탕으로 내 물건의 시가를 추정합니다 (참고용).",
    points: ["매매 평당가 기준 추정", "임대료로 역산하는 수익환원법", "임대 시세와 교차 확인"],
  },
  export: {
    icon: FileText, title: "PDF 리포트 내보내기",
    lead: "한 해 임대 수입과 지출을 정리한 보고서를 PDF 로 내려받거나 인쇄합니다.",
    points: ["연간 수익 보고서 (월별 수금 · 물건별 합계)", "세무사 전달용 연간 리포트 (수입 · 필요경비)", "임대인 정보 자동 기입"],
    mine: ({ n }) => n > 0 ? `등록하신 물건 ${n}개의 올해 기록이 그대로 보고서에 들어갑니다. 엑셀 내보내기는 무료로 쓸 수 있습니다.` : null,
  },
  calculator: {
    icon: Calculator, title: "임대 계산기",
    lead: "수익률, 갱신 때 올릴 수 있는 월세, 보증금 전환, 공실 손실을 한 화면에서 계산합니다.",
    points: ["갱신 증액 한도 (5% 상한, 원 단위)", "보증금과 월세 전환 (법정 전환율 기준)", "공실 한 달이 연 수익률에 주는 영향"],
  },
  roi: {
    icon: BarChart3, title: "수익률 벤치마크",
    lead: "국토부 실거래 기반 지역 수익률과 내 물건 수익률을 비교합니다.",
    points: ["지역 수익률과 비교", "대출이자를 반영한 순수익률"],
  },
  globalReports: {
    icon: Globe, title: "글로벌 부동산 리포트",
    lead: "JLL·CBRE·Cushman & Wakefield·Savills·Knight Frank 의 공식 리포트를 한곳에서 찾아갑니다.",
    points: ["기관별 공식 리포트 페이지 바로가기"],
  },
  leaseCheck: {
    icon: Scale, title: "임대차 3법 가이드",
    lead: "계약갱신청구권·전월세상한제·전환율을 확인하고 분쟁 대응 순서를 봅니다.",
    points: ["계약갱신청구권과 전월세상한제 진단", "전월세 전환율 계산", "진단 결과에 따른 대응 가이드"],
  },
  profitAnalysis: {
    icon: ArrowLeftRight, title: "매각 vs 보유 분석",
    lead: "지금 파는 경우와 계속 임대하는 경우를 숫자로 비교합니다.",
    points: ["양도소득세 추정 (기본세율 기준 간이 계산)", "3·5·10년 뒤 기준으로 매각 대금 운용과 임대 수익 비교", "등록한 물건을 고르면 연 임대수입 자동 입력"],
  },
};
const FALLBACK = { icon: Sparkles, title: "플러스 기능", lead: "이 화면은 플러스 플랜에서 열립니다.", points: PLANS[PAID_PLAN_ID].features.slice(0, 3).map((f) => f.t) };

// 사용법: <PlanGate feature="tax"> ... </PlanGate>
// 한 기능 키를 여러 화면이 같이 쓰면 page 로 안내 내용을 고른다: <PlanGate feature="mapSearch" page="priceTracker">
export default function PlanGate({ feature, page, children }) {
  const { canUse, planLoading, tenants, payments } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const key = page || feature;
  const locked = !planLoading && !canUse(feature);
  useEffect(() => { if (locked) track("paywall_view", { from: key }); }, [locked, key]); // 잠금 화면을 실제로 본 횟수 — 결제 화면 진입(checkout_view)과 비교

  if (planLoading) return null;
  if (!locked) return children;

  const g = GATES[key] || FALLBACK;
  const Icon = g.icon;
  const plus = PLANS[PAID_PLAN_ID];
  const own = (tenants || []).filter((t) => !isSampleTenant(t));
  const mine = g.mine?.({ n: own.length, monthly: own.reduce((s, t) => s + (Number(t.rent) || 0), 0), unpaid: getUnpaidTenantIds(own, payments || []).length });
  const go = () => {
    track("upsell_click", { from: `gate_${key}` });
    // 결제가 끝나면 이 화면으로 돌아온다 (lib/afterCheckout)
    router.push(checkoutHref(PAID_PLAN_ID, { next: pathname, from: `gate_${key}` }));
  };

  return (
    <div className="page-in" style={{ maxWidth: 600, margin: "0 auto", padding: "56px 20px 72px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 38, height: 38, borderRadius: "var(--radius-sm)", background: "var(--accent-light)", color: "var(--accent)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon size={19} strokeWidth={1.8} /></span>
        <p className="section-eyebrow" style={{ margin: 0 }}>플러스 기능</p>
      </div>
      <h1 style={{ fontSize: 26, fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em", margin: "16px 0 8px", lineHeight: 1.3 }}>{g.title}</h1>
      <p style={{ fontSize: 15, color: "var(--text-muted)", lineHeight: 1.7, margin: 0 }}>{g.lead}</p>

      <ul style={{ listStyle: "none", padding: 0, margin: "22px 0 0" }}>
        {g.points.map((p) => (
          <li key={p} className="hairline" style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 0", fontSize: 14, color: "var(--text)", lineHeight: 1.6 }}>
            <Check size={16} strokeWidth={2.2} style={{ color: "var(--accent)", flexShrink: 0, marginTop: 3 }} />
            <span>{p}</span>
          </li>
        ))}
      </ul>

      {mine && <p className="hairline" style={{ margin: 0, padding: "14px 0 0", fontSize: 13.5, fontWeight: 600, color: "var(--text)", lineHeight: 1.6 }}>{mine}</p>}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 26 }}>
        <button type="button" className="btn btn-fill btn-lg" onClick={go}>월 {plus.price.toLocaleString()}원으로 시작하기</button>
        <button type="button" className="btn btn-ghost btn-lg" onClick={() => router.push("/dashboard/pricing")}>요금제 비교</button>
      </div>
      <p style={{ fontSize: 12, color: "var(--text-faint)", margin: "12px 0 0", lineHeight: 1.6 }}>카카오페이 정기결제 · 언제든 해지 · 결제가 끝나면 이 화면으로 이어집니다</p>
    </div>
  );
}
