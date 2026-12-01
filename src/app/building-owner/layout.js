export const metadata = {
  title: "건물주 임대 관리 — 상가·꼬마빌딩·다가구 호실별 수금 한 화면",
  description: "호실이 여러 개인 건물의 월세 수금·미납·계약 만료를 건물 단위로 정리합니다. 상가 환산보증금 계산, 미납 독촉 내용증명 초안, 엑셀 일괄 등록. 세입자는 앱 설치 없이 링크로 확인합니다.",
  alternates: { canonical: "https://www.ownly.kr/building-owner" },
  openGraph: {
    title: "호실이 여러 개인 건물, 한 화면에서 — 온리",
    description: "상가·꼬마빌딩·다가구 건물주를 위한 호실별 수금·미납·계약 만료 관리",
    url: "https://www.ownly.kr/building-owner",
    type: "website",
  },
};

export default function Layout({ children }) { return children; }
