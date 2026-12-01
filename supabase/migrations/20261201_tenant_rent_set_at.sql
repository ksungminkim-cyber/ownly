-- 세입자(물건)에 "월세 입력 시각" 컬럼 추가
-- 배경: 첫 화면에서 주소만 저장한 물건(rent 0)에 납부일이 지난 뒤 월세를 넣으면, 그 회차가 곧바로 "미납"으로 잡혀
--       대시보드 배지·미납 메일·자동 알림톡이 거짓 경고를 보냈다. 월세가 0 → 양수로 바뀐 시각을 남겨,
--       그 이후 회차부터만 수금을 추적한다 (src/lib/unpaid.js trackedSince — created_at 과 rent_set_at 중 늦은 쪽).
-- 값은 앱이 아니라 트리거가 기록한다 — 대시보드·물건 수정 화면 등 어느 경로로 월세를 넣어도 같은 규칙이 적용되고,
-- 이 마이그레이션을 실행하기 전에도 앱은 그대로 동작한다(컬럼이 없으면 created_at 만 본다).
-- 기존 행은 null 로 둔다 (등록 때 월세를 함께 넣었으므로 created_at 기준이 맞다).

alter table public.tenants
  add column if not exists rent_set_at timestamptz;

create or replace function public.tenants_mark_rent_set()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.rent, 0) > 0 and coalesce(old.rent, 0) <= 0 then
    new.rent_set_at := now();
  end if;
  return new;
end;
$$;

create or replace trigger tenants_mark_rent_set
  before update on public.tenants
  for each row execute function public.tenants_mark_rent_set();
