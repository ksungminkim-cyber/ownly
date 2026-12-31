// 최근 부동산 대책 큐레이션 데이터 + 내 매물 매칭 로직
//
// ⚠️ 정부 "정책 API"는 존재하지 않으므로 보도자료·언론 보도를 수동 구조화한 데이터입니다.
//    새 대책 발표 시 이 파일을 갱신하고 POLICY_REVIEW_DATE 를 반드시 올려주세요.
// ⚠️ 세대 전체 주택 수·실거주 이력·임대사업자 등록 여부 등 온리가 알 수 없는 조건은
//    단정하지 않고 certainty: "check"(확인 필요)로 표시합니다. — 진실성 원칙(CLAUDE.md 7절)

export const POLICY_REVIEW_DATE = "2026-12-16"; // 최종 검토일 (표시용)

// ── 규제지역 (조정대상지역·투기과열지구·토지거래허가구역 동일 범위) ──
// 10·15 대책(2025-10-15): 서울 25개 자치구 전역 + 경기 12곳
// 6·30 추가 지정(2026-06-30): 화성 동탄, 용인 기흥, 구리 → 경기 15곳
const REGULATED_GYEONGGI = [
  "과천", "광명", "분당구", "수정구", "중원구", "영통구", "장안구", "팔달구",
  "동안구", "수지구", "기흥구", "의왕", "하남", "동탄", "구리",
];

export function isRegulatedAddr(addr = "") {
  if (!addr) return false;
  if (addr.includes("서울")) return true;
  return REGULATED_GYEONGGI.some(k => addr.includes(k));
}

// 수도권(서울·경기·인천) 추정 — 주소 표기가 다양해 보수적으로 판정
export function isMetroAddr(addr = "") {
  if (!addr) return false;
  if (/서울|경기|인천/.test(addr)) return true;
  return isRegulatedAddr(addr);
}

const isApt = (t) => (t.sub || "").includes("아파트") || (t.addr || "").includes("아파트");
const isHousing = (t) => t.pType === "주거" || !t.pType;
const isShop = (t) => t.pType === "상가";
const isJeonse = (t) => (t.rent || 0) === 0 && (t.dep || 0) > 0;

// ── 정책 데이터 ──────────────────────────────────────────────────
// certainty: "possible" = 지역·유형만으로 해당 가능성 높음 / "check" = 본인 조건 확인 필요
export const POLICIES = [
  {
    id: "p-commercial",
    title: "상가 임대차 — 관리비 공개 의무와 갱신 규칙",
    announcedAt: "2026-05-12",
    tag: "상가",
    source: { name: "상가건물 임대차보호법 개정 해설 (법률신문)", url: "https://www.lawtimes.co.kr/news/articleView.html?idxno=218717" },
    summary: "2026-05-12부터 상가 임차인이 요청하면 임대인은 관리비를 항목별로 나눠 알려줘야 합니다. 상가는 주택과 달리 갱신요구권이 10년이고, 월세가 3기분 밀려야 해지할 수 있습니다.",
    items: [
      {
        id: "shop-fee",
        headline: "상가 관리비 내역 제공 의무",
        plain: "임차인이 요청하면 관리비를 청소비·경비비·전기료·수도료·승강기유지비 등 14개 항목으로 나눠 금액을 알려줘야 합니다. 월 관리비가 10만원 미만이면 어떤 항목이 들어 있는지만 알려주면 됩니다.",
        impact: "관리비를 한 금액으로 받고 계신다면 항목별 금액을 정리해 두세요. 온리 수금 현황의 관리비 '항목 입력'에 적어 두시면 요청을 받았을 때 바로 답하실 수 있습니다.",
        effectiveFrom: "2026-05-12 이후 체결·갱신한 계약",
        certainty: "check",
        checkNote: "환산보증금(보증금 + 월세×100)이 지역 기준(서울 9억원)을 넘는 상가는 이 의무의 적용 대상으로 보지 않습니다.",
        match: (ts) => ts.filter(t => isShop(t) && Number(t.maintenance) > 0),
      },
      {
        id: "shop-renewal",
        headline: "만료일이 지난 상가 계약 — 자동 갱신 1년, 인상은 5%까지",
        plain: "만료 6개월 전부터 1개월 전 사이에 갱신 거절이나 조건 변경을 알리지 않으면 같은 조건으로 1년 갱신된 것으로 봅니다. 임차인은 이 기간에도 언제든 해지를 통보할 수 있고 3개월 뒤 효력이 생깁니다. 환산보증금이 지역 기준 이내면 인상은 5%까지입니다.",
        impact: "만료일이 지났는데 계약서를 다시 쓰지 않으셨다면 갱신된 상태일 수 있습니다. 지금 적용되는 만료일을 확인해 온리에 고쳐 두시면 다음 만료 전에 알려드립니다.",
        effectiveFrom: "시행 중",
        certainty: "check",
        checkNote: "환산보증금이 지역 기준을 넘는 상가는 자동 갱신과 5% 상한 규정이 다르게 적용됩니다.",
        match: (ts) => ts.filter(t => isShop(t) && t.end_date && new Date(t.end_date) < new Date()),
      },
      {
        id: "shop-vat",
        headline: "2026년 2기 부가세 신고 — 2027년 1월 25일까지",
        plain: "상가 월세와 관리비는 부가가치세 과세 대상입니다. 7~12월분을 1월 25일까지 확정신고합니다. 간이과세자는 1년분을 같은 날까지 신고합니다.",
        impact: "부가세를 월세와 따로 받는 계약은 물건 정보에서 '부가세 별도'로 설정해 두시면 청구액과 미납액이 부가세를 더한 금액으로 계산됩니다.",
        effectiveFrom: "신고기한 2027-01-25",
        certainty: "check",
        checkNote: "일반·간이·면세 등 사업자 유형에 따라 신고 의무가 다릅니다.",
        match: (ts) => ts.filter(t => isShop(t) && Number(t.rent) > 0),
      },
    ],
  },
  {
    id: "p0803-tax",
    title: "부동산 세제개편 — 2026-12-02 국회 통과",
    announcedAt: "2026-12-02",
    tag: "세제",
    source: { name: "세법 개정안 국회 본회의 통과 보도 (국세신문)", url: "https://www.intn.co.kr/news/articleView.html?idxno=3000709" },
    summary: "8·3 세제개편안이 일부 수정되어 12월 2일 국회 본회의를 통과했습니다. 종부세는 실거주 1주택 공제만 12억에서 14억으로 늘고 비거주 1주택은 12억 그대로입니다. 조정대상지역 다주택자의 양도세 중과는 2027~2028년에 한시적으로 낮아집니다. 세부 시행령은 아직 확정되지 않은 부분이 있습니다.",
    items: [
      {
        id: "jongbuse",
        headline: "종부세 공제 — 실거주 1주택 14억, 비거주 1주택은 12억 유지",
        plain: "2027년부터 1세대 1주택자가 그 집에 살면 공제가 14억원으로 늘고, 살지 않으면 12억원이 유지됩니다. 정부안에 있던 '비거주 9억원 축소'는 빠졌습니다. 다주택자의 공제는 9억원에서 '4억원 + 5억원 × 거주 주택 비중'으로 바뀌어, 본인이 사는 집이 없으면 4억원만 공제됩니다 (공시가 합계 9억원 이하는 지금처럼 종부세 없음).",
        impact: "세 놓은 집 한 채만 가지고 계신다면 공제는 지금과 같습니다. 여러 채라면 2027년 종부세가 늘어날 수 있습니다.",
        effectiveFrom: "2027년",
        certainty: "check",
        checkNote: "세대 전체 주택 수와 거주 여부가 기준이라 온리에 등록된 물건만으로는 판단할 수 없습니다.",
        match: (ts) => ts.filter(isHousing),
      },
      {
        id: "fair-value",
        headline: "종부세 공정시장가액비율 하한 60% → 70% · 세율 인상",
        plain: "공시가격에서 공제를 뺀 금액에 곱하는 비율의 법정 하한이 70%로 올랐습니다. 실제 비율은 시행령으로 정해지며(2026년 말 현재 미개정), 2028년 이후 일부 다주택자에게 80%를 적용하는 정부 계획은 아직 확정되지 않았습니다. 세율도 바뀝니다 — 2027년부터 과세표준 6~12억 구간이 1.0%에서 1.3%로, 2주택 이하의 12억 초과 구간이 1.5~3.5%로 오르고, 2028년부터는 주택 수 구분 없이 지금의 3주택 이상 세율(12억 초과 2~5%)이 모두에게 적용됩니다.",
        impact: "같은 공시가격이라도 2027년 종부세가 올해보다 늘어날 수 있습니다.",
        effectiveFrom: "2027년부터 단계 적용",
        certainty: "check",
        checkNote: "공시가격 합계가 공제액을 넘는 경우에만 해당합니다.",
        match: (ts) => {
          const housing = ts.filter(isHousing);
          return housing.length >= 2 ? housing : [];
        },
      },
      {
        id: "capital-gains",
        headline: "조정대상지역 다주택 양도세 중과 — 2027~2028년 한시 완화",
        plain: "2주택자에게 더해지는 세율이 현행 20%p에서 2027년 양도분 5%p, 2028년 양도분 10%p로 낮아졌다가 2029년에 원래대로 돌아옵니다. 3주택 이상도 같은 기간 낮아집니다. 장기보유특별공제는 거주 기간 중심으로 바뀝니다.",
        impact: "규제지역 주택을 파실 계획이 있다면 양도 연도에 따라 세금 차이가 큽니다. 계약 전에 연도별로 계산해 보세요.",
        effectiveFrom: "2027년 양도분부터",
        certainty: "check",
        checkNote: "세대 기준 주택 수와 취득 시점 확인이 필요합니다.",
        match: (ts) => {
          const housing = ts.filter(isHousing);
          return housing.length >= 2 ? housing.filter(t => isRegulatedAddr(t.addr)) : [];
        },
      },
      {
        id: "rental-biz",
        headline: "등록임대 아파트 — 중과 제외는 2027년 말 양도까지",
        plain: "조정대상지역의 매입임대 아파트는 원칙적으로 2027-12-31까지 양도해야 양도세 중과에서 빠집니다. 의무임대가 2027년 이후에 끝나면 등록이 말소된 날부터 1년까지입니다.",
        impact: "등록임대사업자라면 의무임대 종료일과 매각 시점을 함께 확인하세요. 2027년 4월경부터는 임대차계약을 신고할 때 관리비도 함께 신고하게 될 예정입니다.",
        effectiveFrom: "양도 기한 2027-12-31",
        certainty: "check",
        checkNote: "임대사업자 등록 여부는 온리가 알 수 없습니다. 등록하셨다면 반드시 확인하세요.",
        match: (ts) => ts.filter(t => isHousing(t) && isRegulatedAddr(t.addr) && isApt(t)),
      },
      {
        id: "sangsaeng",
        headline: "상생임대주택 특례 — 2026년 12월 31일까지 계약·임대 시작",
        plain: "임대료를 5% 이내로 올린 상생임대차계약의 양도세 특례는 2026-12-31까지 계약하고 임대를 시작한 경우에만 받을 수 있습니다. 양도는 임대가 끝난 뒤 1년 이내이면서 2029-12-31 이전이어야 합니다.",
        impact: "특례를 계획하고 계신다면 올해 안에 계약과 임대 개시를 마쳐야 합니다.",
        effectiveFrom: "계약·임대 개시 2026-12-31까지",
        certainty: "check",
        checkNote: "직전 계약이 있고 5% 이내로 올리는 등 요건을 모두 갖춰야 합니다.",
        match: (ts) => ts.filter(isHousing),
      },
      {
        id: "deemed-two-homes",
        headline: "기준시가 12억 초과 2주택 — 전세보증금도 과세",
        plain: "기준시가 12억원을 넘는 주택만 두 채 가지고 있고 보증금 합계가 12억원을 넘으면 2026년 귀속분부터 간주임대료가 과세됩니다. 그 밖의 2주택자는 지금처럼 보증금에 과세되지 않습니다.",
        impact: "해당한다면 2027년 5월 종합소득세 신고에 보증금 이자 상당액을 포함해야 합니다.",
        effectiveFrom: "2026년 귀속 (2027년 5월 신고)",
        certainty: "check",
        checkNote: "주택별 기준시가와 부부 합산 주택 수 확인이 필요합니다.",
        match: (ts) => {
          const deposits = ts.filter(t => isHousing(t) && Number(t.dep) > 0);
          return deposits.reduce((s, t) => s + Number(t.dep), 0) > 120000 ? deposits : [];
        },
      },
      {
        id: "land",
        headline: "비사업용토지 — 장특공제 배제, 중과 10%p → 20%p",
        plain: "2028-01-01 이후 양도하는 개인 비사업용토지는 장기보유특별공제를 받지 못하고, 기본세율에 더하는 세율이 10%p에서 20%p로 오릅니다.",
        impact: "토지를 팔 계획이라면 2027년 말 이전과 이후의 세금 차이가 큽니다.",
        effectiveFrom: "2028-01-01 이후 양도분",
        certainty: "check",
        checkNote: "비사업용토지 해당 여부는 이용 현황과 기간에 따라 달라집니다. 통과 법안의 공포문으로 최종 확인하세요.",
        match: (ts) => ts.filter(t => t.pType === "토지"),
      },
    ],
  },
  {
    id: "p1015-regulation",
    title: "규제지역·토지거래허가구역",
    announcedAt: "2025-10-15",
    tag: "규제지역",
    source: { name: "토지거래허가구역 지정 기간 보도 (법률TV)", url: "https://www.lawtv.kr/news/articleView.html?idxno=61718" },
    summary: "서울 25개 자치구 전역과 경기 15곳(과천·광명·성남 분당/수정/중원·수원 영통/장안/팔달·안양 동안·용인 수지/기흥·의왕·하남·화성 동탄·구리)이 조정대상지역·투기과열지구·토지거래허가구역입니다. 서울과 경기 12곳의 허가구역 지정은 2026-12-31까지이며, 연장 여부는 아직 발표되지 않았습니다. 동탄·기흥·구리는 2027-12-31까지입니다.",
    items: [
      {
        id: "tohuh",
        headline: "토지거래허가구역 — 세 낀 아파트 매도 시 실거주 유예",
        plain: "허가구역 아파트(아파트가 포함된 단지의 연립·다세대 포함)는 매수자가 허가를 받고 직접 살아야 합니다. 다만 세입자가 있는 집을 무주택자에게 파는 경우에는 남은 임대차 기간 동안, 갱신계약이 있으면 1회 최장 2년까지 매수자의 입주를 미룰 수 있습니다.",
        impact: "세입자가 있는 상태로도 매각할 길이 있습니다. 유예를 받으려면 2027-12-31까지 허가를 신청해야 합니다.",
        effectiveFrom: "시행 중 (지정 기간 2026-12-31 만료 예정, 연장 검토 중)",
        certainty: "check",
        checkNote: "매수자가 2026-05-12부터 계속 무주택이어야 하는 등 요건이 있습니다. 신청 전에 구청에 확인하세요.",
        match: (ts) => ts.filter(t => isHousing(t) && isApt(t) && isRegulatedAddr(t.addr)),
      },
      {
        id: "adjusted-area",
        headline: "조정대상지역 — 다주택 양도세 중과와 대출의 기준",
        plain: "조정대상지역 여부는 다주택 양도세 중과와 대출 한도 등 다른 규제의 기준이 됩니다.",
        impact: "이 지역 주택을 사고파실 때는 세대 주택 수와 양도 시점을 먼저 확인하세요.",
        effectiveFrom: "시행 중",
        certainty: "possible",
        match: (ts) => ts.filter(t => isHousing(t) && isRegulatedAddr(t.addr)),
      },
    ],
  },
  {
    id: "p0813-finance",
    title: "8·13 부동산 금융 종합대책",
    announcedAt: "2026-08-13",
    tag: "대출·금융",
    source: { name: "금융 종합대책 설명 (대한민국 정책브리핑)", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148970085" },
    summary: "2027년 1월부터 1주택자가 받는 전세대출의 보증이 줄어듭니다. 무주택 세입자의 보증비율은 그대로입니다. 청년 실수요와 비아파트에는 금융 지원을 늘립니다.",
    items: [
      {
        id: "jeonse-guarantee",
        headline: "비거주 1주택자 전세대출 보증 제한 (2027년 1월~)",
        plain: "부부합산 기준으로 수도권·규제지역 아파트를 보유하면서 그 집을 임대 중이고 부부 모두 실거주 이력이 없으면, 2027-01-01부터 본인의 전세대출 보증 신규·만기연장이 원칙적으로 제한됩니다. 부모나 자녀에게 임대한 경우는 제외됩니다.",
        impact: "보유 아파트를 세 주고 본인은 전세로 살고 계신다면 대출 만기 전에 은행에 확인하세요. 승계한 임대차가 끝날 때까지 등 예외가 있습니다.",
        effectiveFrom: "2027-01-01",
        certainty: "check",
        checkNote: "본인·배우자의 거주 형태와 실거주 이력이 기준이라 온리가 알 수 없습니다.",
        match: (ts) => ts.filter(t => isHousing(t) && isApt(t) && isMetroAddr(t.addr)),
      },
      {
        id: "guarantee-ratio",
        headline: "집을 가진 세입자의 전세대출 보증비율 10%p 축소",
        plain: "1주택자가 받는 전세대출의 보증비율이 수도권·규제지역은 80%에서 70%로, 그 외 지역은 90%에서 80%로 낮아집니다. 무주택 세입자는 지금과 같습니다.",
        impact: "전세 세입자가 자기 집을 따로 가진 경우라면 재계약 때 대출 조건이 달라질 수 있습니다.",
        effectiveFrom: "2027-01-01",
        certainty: "check",
        checkNote: "세입자의 주택 보유 여부에 따라 다릅니다.",
        match: (ts) => ts.filter(t => isHousing(t) && isJeonse(t)),
      },
      {
        id: "non-apt",
        headline: "청년미래보금자리론 — 4억 이하 비아파트 매수 지원",
        plain: "만 39세 이하 생애최초 구입자가 4억원·85㎡ 이하 비아파트를 살 때 쓰는 대출이 2027년 1월(잠정)부터 2년간 나옵니다.",
        impact: "빌라·오피스텔을 파실 계획이라면 청년 실수요자를 매수 대상으로 넣어 볼 만합니다.",
        effectiveFrom: "2027년 1월 (잠정)",
        certainty: "possible",
        match: (ts) => ts.filter(t => isHousing(t) && !isApt(t)),
      },
    ],
  },
  {
    id: "p2027-public-price",
    title: "2027년 공시가격안",
    announcedAt: "2026-12-15",
    tag: "세제",
    source: { name: "표준지·표준주택 공시가격안 보도 (이투데이)", url: "https://www.etoday.co.kr/news/view/2660905" },
    summary: "2027년 표준지 공시지가는 평균 3.64%(서울 5.37%, 상업용 4.20%), 표준 단독주택은 2.83% 오르는 안이 공개됐습니다. 의견 제출은 2027-01-04까지, 확정 공시는 1월 22일입니다. 아파트 등 공동주택은 4월 말에 공시됩니다.",
    items: [
      {
        id: "public-price-2027",
        headline: "2027년 보유세 기준 상승 — 상업용 토지 평균 4.2%",
        plain: "공시가격은 재산세와 종부세의 출발점입니다. 상가는 토지 공시지가가 오르면 토지분 재산세가 함께 오릅니다.",
        impact: "공시지가가 시세보다 높다고 보시면 2027-01-04까지 부동산공시가격알리미에서 의견을 낼 수 있습니다.",
        effectiveFrom: "의견 제출 2027-01-04까지",
        certainty: "check",
        checkNote: "내 토지의 개별공시지가는 4월 말에 확정됩니다.",
        match: (ts) => ts.filter(t => isShop(t) || t.pType === "토지" || (isHousing(t) && (t.sub || "").includes("단독"))),
      },
    ],
  },
  {
    id: "p0813-supply",
    title: "8·13 주택공급 대책",
    announcedAt: "2026-08-13",
    tag: "공급",
    source: { name: "공급대책 요약 보도", url: "http://www.areyou.co.kr/news/articleView.html?idxno=94860" },
    summary: "그린벨트 해제 물량을 포함해 수도권에 23만 가구+α를 추가 공급하고, 공공택지 조기 착공·재건축/재개발 활성화·기부채납 완화로 2030년까지 수도권 135만 호 착공 목표의 실행력을 높이는 대책입니다.",
    items: [
      {
        id: "supply-metro",
        headline: "수도권 주택 공급 확대 — 중장기 임대료·매매가 하방 요인",
        plain: "공급 확대는 수년에 걸쳐 효과가 나타나는 중장기 변수입니다. 단기 시세보다는 3~5년 뒤 인근 입주 물량이 내 매물의 임대료 협상력에 영향을 줄 수 있습니다.",
        impact: "수도권 매물 보유자는 인근 공공택지·정비사업 진행 상황을 계약 갱신 전략에 참고할 만합니다.",
        effectiveFrom: "중장기 (2030년 목표)",
        certainty: "possible",
        match: (ts) => ts.filter(t => isHousing(t) && isMetroAddr(t.addr)),
      },
    ],
  },
];

// ── 매칭 엔진 ────────────────────────────────────────────────────
// tenants(등록 매물 배열) → 해당 가능성이 있는 정책 항목 목록
// 반환: [{ policyId, policyTitle, policyTag, item, properties: [...매칭 매물] }]
export function matchPolicies(tenants = []) {
  if (!tenants.length) return [];
  const results = [];
  for (const policy of POLICIES) {
    for (const item of policy.items) {
      let matched = [];
      try { matched = item.match(tenants) || []; } catch { matched = []; }
      if (matched.length > 0) {
        results.push({
          policyId: policy.id,
          policyTitle: policy.title,
          policyTag: policy.tag,
          item,
          properties: matched,
        });
      }
    }
  }
  // 정렬은 안정적이라 같은 등급 안에서는 POLICIES 순서(상가 → 세제 → …)를 따른다. 확실한 것(possible) 우선, 그다음 확인 필요(check)
  return results.sort((a, b) => (a.item.certainty === "possible" ? 0 : 1) - (b.item.certainty === "possible" ? 0 : 1));
}
