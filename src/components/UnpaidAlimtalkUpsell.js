"use client";
import { useRouter } from "next/navigation";
import { Modal } from "./shared";
import { PLANS, PAID_PLAN_ID } from "../lib/constants";
import { track } from "../lib/track";
import { checkoutHref } from "../lib/afterCheckout";

// 무료 유저가 미납 세입자에게 알림톡을 보내려는 순간의 플러스 안내.
// 이름 없는 잠금 화면 → 요금제 → 결제(3단계) 대신, 이 세입자 이야기로 바로 결제 화면에 가고
// 결제가 끝나면 이 세입자 알림톡 미리보기로 돌아온다 (lib/afterCheckout).
// 실제 알림톡 템플릿(lib/alimtalk unpaid)에 들어가는 항목만 적는다: 이름·주소·미납 금액·안내일.
export default function UnpaidAlimtalkUpsell({ tenant, amount, lateDays, onClose }) {
  const router = useRouter();
  if (!tenant) return null;
  const plus = PLANS[PAID_PLAN_ID];
  const hasPhone = Boolean(String(tenant.phone || "").replace(/\D/g, ""));
  const go = () => {
    track("upsell_click", { from: "unpaid_kakao", late_days: lateDays || 0 });
    router.push(checkoutHref(PAID_PLAN_ID, { next: `/dashboard/premium/kakao-alert?tid=${encodeURIComponent(tenant.id)}`, from: "unpaid_kakao" }));
  };
  return (
    <Modal open={true} onClose={onClose} width={440}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <p className="section-eyebrow">미납 알림톡</p>
          <h3 style={{ fontSize: 18, fontWeight: 800, color: "var(--text)", margin: "4px 0 0", lineHeight: 1.4 }}>{tenant.name}님에게 미납 안내를 카카오톡으로 보낼까요?</h3>
          {lateDays > 0 && <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "6px 0 0" }}>납부일이 {lateDays}일 지났고 {Number(amount || 0).toLocaleString()}만원이 아직 확인되지 않았어요.</p>}
        </div>

        <div className="surface-card" style={{ padding: "12px 14px", background: "var(--surface2)" }}>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--text)", lineHeight: 1.8 }}>
            <li>세입자 이름·주소·미납 금액이 담긴 알림톡을 온리가 대신 보냅니다</li>
            <li>전화하기 껄끄러운 독촉을 정중한 공식 안내로</li>
            <li>보낸 기록은 온리에 남습니다</li>
          </ul>
        </div>

        {!hasPhone && (
          <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0, lineHeight: 1.6 }}>
            {tenant.name}님 전화번호가 아직 없어요. 결제 후 물건 관리에서 전화번호를 넣으면 바로 보낼 수 있어요.
          </p>
        )}

        <div>
          <button onClick={go} className="btn btn-accent" style={{ width: "100%", justifyContent: "center" }}>
            플러스로 지금 보내기 · 월 {plus.price.toLocaleString()}원
          </button>
          <p style={{ fontSize: 11.5, color: "var(--text-faint)", textAlign: "center", margin: "8px 0 0", lineHeight: 1.6 }}>
            카카오페이 · 언제든 해지 · 결제 후 바로 {tenant.name}님 발송 화면으로 이어져요<br />
            플러스: 알림톡 월 {plus.limits.kakaoMonthly}건 · 납부일·미납 자동 알림톡 · 내용증명 정식 발급 무제한
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          <button onClick={() => { onClose(); router.push("/dashboard/certified"); }} className="btn btn-ghost btn-sm">내용증명 초안 무료로 쓰기</button>
          <button onClick={onClose} className="btn btn-ghost btn-sm">닫기</button>
        </div>
      </div>
    </Modal>
  );
}
