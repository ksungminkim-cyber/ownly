# 퍼널 이벤트 계측 — 조회 가이드

가입 후 유저가 실제로 뭘 하는지(재로그인·물건등록·결제진입)를 측정합니다.

## 셋업 (1회)

`supabase/migrations/20260709_events_tracking.sql`을 Supabase **SQL Editor**에서 실행하세요.
실행 전까지 track() 호출은 조용히 무시되므로 앱 동작에는 영향 없습니다.

## 기록되는 이벤트 (src/lib/track.js)

| 이벤트 | 시점 | props |
|---|---|---|
| `login` | 이메일 로그인 성공 / 소셜·인증 콜백 완료 | `method`: password·callback |
| `dashboard_view` | 대시보드 진입 (유저당 하루 1회) | `tenants`: 보유 물건 수 |
| `property_added` | 물건 등록 성공 (샘플 제외, 모든 경로) | `pType` |
| `sample_seeded` | 샘플 데이터 체험 시작 | |
| `sample_removed` | 샘플 데이터 삭제 (체험 완료 신호) | |
| `checkout_view` | 결제 페이지 진입 | `plan` |
| `pay_click` | 결제하기 버튼 클릭 | `plan`, `cycle` |
| `signup_source` | 가입 후 첫 대시보드 진입 (유저당 1회) — 첫 방문 시 저장한 유입 경로 | `utm_source/medium/campaign/content`, `ref`, `landing`, `referrer` |
| `tool_view` | 무료 도구 조회 (**익명 가능**, 브라우저당 도구별 하루 1회) | `tool`: certified·diagnose·yield, `anon_id` |
| `tool_cta_click` | 무료 도구에서 가입 CTA 클릭 (**익명 가능**) | `tool`, `anon_id` |
| `tool_action` | 무료 도구 내 핵심 행동 (**익명 가능**) — 진단: analysis_requested / analysis_completed | `tool`, `action`, 행동별 부가 필드 |
| `certified_issued` | 내용증명 정식 저장(발급) | `reason`, `viaCredit` |
| `portal_link_copied` | 세입자 포털 링크 복사 | `from`: tenants·checklist |
| `sms_parse_used` | 입금 문자 파싱으로 납부 처리 | `matched` |
| `pwa_guide_open` | 홈 화면 추가 안내 열기 | `from`: dashboard_banner·checklist |
| `pwa_install_prompt` | 브라우저 네이티브 설치 프롬프트 호출 | `from`: dashboard_banner·settings·checklist·drawer |
| `pwa_installed` | 브라우저 appinstalled 이벤트 (실제 설치 완료) | — |
| `pwa_home_added_manual` | iOS 등 수동 안내 후 "추가했어요" 표시 | — |
| `upsell_click` | 플러스 구독 CTA 클릭 (대시보드 바 · 내용증명 한도 소진 모달) | `from`: dashboard_bar·certified |
| `auto_alimtalk_on` | 세입자 자동 알림톡을 "한 번에 켜기"로 켬 (플러스 전용 유도 배너) | `from`: dashboard·checkout |
| `tool_ad_landing` | 광고 클릭으로 들어온 방문 (**익명 가능**, 브라우저·광고 플랫폼당 하루 1회) — 익명 insert 정책이 `tool_` 접두사만 받아서 이 이름. 관리자 퍼널 탭 "광고 클릭" 표가 읽는다 | `ad`: google·naver·meta·kakao, `kw`(검색어), `bid_kw`(입찰 키워드), `rank`, `landing` |
| `onboard_check_result` | 첫 화면 주소 확인 결과 (2026-11-13) — 지역 인식 실패·시세 없음이 등록 포기로 이어지는지 확인 | `ok`, `market`, `source`: kakao·kakao-trim·kakao-place·fallback |
| `onboard_save_mode` | 첫 화면에서 물건 저장 성공 (2026-12-01) — 월세를 선택 입력으로 바꾼 뒤 주소만 저장하는 비율 확인. `addr_only` 물건은 rent 0·dep 0 으로 저장되고 대시보드 "월세 입력" 안내 줄(RentPrompt)이 뜬다. `property_added` 와 함께 기록됨 | `mode`: addr_only(주소만)·full(월세 또는 전세 보증금까지) |
| `onboard_prefill` | 계약서 생성기에서 작성한 계약을 대시보드 첫 화면이 이어받음 | `from`: contract |
| `tool_action` (추가 action) | `started`: 계약서 작성 시작 · `print`: 인쇄 · `to_property`: 계약을 물건으로 등록 클릭 · `gate_social`: 잠금 카드에서 카카오·구글 원탭 가입 | `tool`, `action`, `provider` |
| `checklist_done` | 시작 체크리스트 3/3 완료 | |
| `pay_check_click` | 수금 확인 메일(납부일 다음 날)의 링크로 들어와 `/pay-check` 화면에서 버튼을 누름 — **로그인 없이** 서버(`/api/pay-check`)가 service role 로 임대인 `user_id` 와 함께 기록. 링크를 열기만 한 것은 기록하지 않음. 발송 수는 `notification_logs`(type `pay_check`, 세입자당 1행)와 비교 | `action`: paid(완납 기록)·unpaid(기록 안 함), `tenant_id`·`year`·`month`(회차). unpaid 는 크론이 읽어 자동 미납 알림톡을 앞당기는 근거로도 쓴다 |

**유입 경로 캡처**: `src/components/AttributionCapture.js`(루트 레이아웃)가 첫 방문 URL의 `utm_*`·착지 경로를 localStorage(`ownly_attr`)에 1회 저장하고, 가입 후 첫 대시보드 진입에서 `signup_source`로 전송합니다. **광고 링크에는 반드시 utm_source·utm_campaign을 붙이세요** (예: `https://www.ownly.kr/tools/certified?utm_source=naver&utm_medium=cpc&utm_campaign=certified_sep`). 2026-11-13부터 광고 플랫폼이 자동으로 붙이는 값(구글 `gclid`, 네이버 검색광고 `n_media`·`n_query`·`NaPm`, 메타 `fbclid`)을 감지해 `ad`(google·naver·meta·kakao)·`ad_kw`(검색어)로 함께 기록하므로, utm 을 안 붙인 광고도 관리자 유저 시트의 "유입" 열에 "네이버 광고 · 검색어"로 구분됩니다.

**관리자 화면**: `/dashboard/admin` → 📈 퍼널 탭에서 주간 활성·유입경로별 활성화율·도구별 전환·이벤트 총계를 바로 봅니다 (RPC `get_admin_funnel`, `20260908_growth_loop.sql` 실행 필요).

## 핵심 퍼널 쿼리 (SQL Editor에서 실행)

### 1. 가입 → 활성화 퍼널 (유저별 현황)
```sql
select
  u.email,
  u.created_at::date as 가입일,
  max(e.created_at)::date as 마지막_활동일,
  count(*) filter (where e.event = 'dashboard_view') as 방문일수,
  count(*) filter (where e.event = 'property_added') as 물건등록,
  count(*) filter (where e.event = 'sample_seeded') as 샘플체험,
  count(*) filter (where e.event = 'checkout_view') as 결제페이지,
  count(*) filter (where e.event = 'pay_click') as 결제클릭
from auth.users u
left join public.events e on e.user_id = u.id
group by u.id, u.email, u.created_at
order by u.created_at desc;
```

### 2. 주간 활성 유저 (재방문 추이)
```sql
select date_trunc('week', created_at)::date as 주,
       count(distinct user_id) as 활성유저
from public.events
where event = 'dashboard_view'
group by 1 order by 1 desc;
```

### 3. 이벤트별 총계 (최근 30일)
```sql
select event, count(*) as 횟수, count(distinct user_id) as 유저수
from public.events
where created_at > now() - interval '30 days'
group by event order by 횟수 desc;
```

### 4. 가입만 하고 이벤트가 전혀 없는 유저 (윈백 대상)
```sql
select u.email, u.created_at::date as 가입일
from auth.users u
left join public.events e on e.user_id = u.id
where e.id is null
order by u.created_at desc;
```

## 해석 기준

- **방문일수 0** → 인증 메일/온보딩 문제 (가입 완료 자체가 안 됨)
- **방문 있음 + 물건등록 0 + 샘플체험 0** → 첫 화면에서 가치를 못 느낌 (온보딩 개선 필요)
- **샘플체험 있음 + 물건등록 0** → 체험은 했지만 본인 데이터 입력 장벽 (퀵등록 개선 필요)
- **물건등록 있음 + checkout 0** → 무료 플랜으로 충분하거나 유료 가치 인지 부족 (페이월/기능 재배치)
