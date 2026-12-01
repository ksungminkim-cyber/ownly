# 리텐션 주간 다이제스트 크론

가입 후 재방문이 없는 문제(활성화 0)를 해결하기 위한 **서버 발신 재방문 트리거**입니다.
유저 데이터에 조치할 일(미납·계약 만료 임박)이 있을 때만 주 1회 이메일을 보내 대시보드로 다시 데려옵니다.

## 엔드포인트

`GET /api/notify` — 전체 유저 순회 후 각자에게 1통씩 발송

- **수금 확인 메일(납부일 다음 날, 2026-12)**: 어제가 납부일이었고 그 회차 납부 기록이 없는 세입자를 임대인 1명당 1통에 모아 "받았어요 / 아직이에요" 링크로 묻는다 (`src/lib/payCheck.js`, 링크는 `/pay-check?token=…` — 14일 유효한 서명 토큰, 로그인 불필요, 화면에서 버튼을 눌러야 기록). 회차당 1회(`notification_logs` type `pay_check`, 세입자당 1행), 보낸 세입자는 3일간 미납 알림에서 제외. `?dryRun=1` 이면 `summary.payCheckPreview` 에 대상만. 검증: `node scripts/test-pay-check.mjs`
- **세입자 자동 미납 알림톡 순서(2026-12)**: 임대인이 확인하기 전에 세입자에게 독촉이 먼저 가지 않도록, 납부일 뒤 3일(`AUTO_UNPAID_HOLD_DAYS`)은 보내지 않고 4일째부터 보낸다. 임대인이 수금 확인 메일에서 "아직이에요"를 누른 회차(`events` `pay_check_click`, action unpaid)는 다음 크론에서 바로 보낸다. 검증: `node scripts/test-unpaid.mjs`
- **월세를 나중에 넣은 물건**: `tenants.rent_set_at`(월세 0 → 양수로 바뀔 때 DB 트리거가 기록, `supabase/migrations/20261201_tenant_rent_set_at.sql`)과 `created_at` 중 늦은 시각 이후의 회차만 미납·수금 확인·자동 알림톡 대상 (`src/lib/unpaid.js` `trackedSince`)
- **미납 우선**: 이번 달 미납 세입자가 있으면 미납 알림, 없으면 만료 임박(≤90일) 알림
- **임대인 본인 문자(옵트인)**: 설정에서 "미납 발생 시 내 휴대폰으로 문자"를 켠 유저(`newsletter_subscribers.sms_unpaid`)는 미납 이메일 발송 시 프로필 전화번호로 Solapi 일반 문자 1통을 추가로 받음. 알림톡 승인 템플릿이 세입자용뿐이라 SMS/LMS 사용. `notification_logs`(type unpaid, channel sms) 기록
- **월간 자산 리포트(매월 1일)**: 지역 실거래 중위 월세와 함께 **내 주거 물건 평균 월세 대비 %** 를 표시 (문제가 없어도 돌아올 이유를 주는 긍정 트리거)
- **빈 메일 금지**: 조치할 게 없으면 발송하지 않음 (스팸 방지)
- **중복 방지**: `newsletter_subscribers.last_sent_at` 이 5일 이내면 skip → 하루 여러 번 돌아도 안전
- **opt-out 존중**: `newsletter_subscribers.weekly_digest = false` 인 유저는 제외
- 발송 후 `notification_logs`(type: unpaid|expiring, channel: email) 기록

응답 예: `{ "success": true, "summary": { "processed": 16, "sent": 3, "skippedRecent": 2, "skippedNothing": 11, "skippedOptOut": 0, "errors": 0 } }`

## 인증

`CRON_SECRET`(권장) 또는 `CRON_TOKEN` / `BILLING_RENEWAL_TOKEN` 값과 일치해야 실행됩니다. **시크릿이 설정된 배포에서는 user-agent 폴백을 인정하지 않습니다** (UA 는 위조 가능 — 2026-09-10 감사). 세 방식 지원:
- `Authorization: Bearer <토큰>` — **Vercel Cron 이 자동 주입** (CRON_SECRET 사용 시)
- `x-cron-token: <토큰>` 헤더
- `?token=<토큰>` 쿼리 (수동 테스트용)

토큰 불일치·미설정 시 401.

## 스케줄

`vercel.json` 에 등록됨 — **매일** 00:00 UTC(= 한국 09:00). 미납 알림은 매일, 만료 다이제스트는 월요일, 월간 리포트는 1일에만 발송:
```json
{ "path": "/api/notify", "schedule": "0 0 * * *" }
```
Supabase pg_cron 의 `daily-notify`(같은 시각 중복 실행)와 구 Toss `billing_renewal` 은 `20260910_security_hardening.sql` 로 제거 대상입니다.

응답 summary 키: `processed · payCheckSent · unpaidSent · smsSent · digestSent · monthlySent · skippedOptOut · skippedRecent · skippedNothing · errors`. 샘플 데이터(`[샘플]`)는 모든 알림에서 제외되고, Resend 가 오류를 돌려주면 "발송됨"으로 기록하지 않습니다.

### 필수 설정 (Vercel 환경변수)
`CRON_SECRET` 을 Vercel 프로젝트 환경변수에 추가하세요. Vercel Cron 이 이 값을 Bearer 토큰으로 자동 전송합니다.
외부 스케줄러를 쓸 경우: `curl -H "x-cron-token: $CRON_SECRET" https://www.ownly.kr/api/notify`

## 수동 실행/테스트
```
curl "https://www.ownly.kr/api/notify?token=<CRON_SECRET>"
```

## 관련
- 발송 로직: `src/app/api/notify/route.js` (sendUnpaidNotice / sendExpiringNotice)
- 효과 측정: 발송 후 `dashboard_view` 이벤트 증가로 재방문 확인 ([analytics-events.md](analytics-events.md))
