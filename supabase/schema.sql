-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 닥터그린 교육용 Supabase 스키마 (실물 스마트팜 수업 전용, 일회성 프로젝트)
--
--   ▸ Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run 하면 끝.
--   ▸ 학생용 간이 스마트팜(ESP32) 보드 16대가 anon 키로 직접 POST/GET 한다.
--     (펌웨어: hexa-smart-farm/src/main.cpp — 2초마다 sensor_readings INSERT,
--      devices.led_on·fan_on·pump_on 폴링해서 LED·환기팬·워터펌프 반영)
--   ▸ 이 파일은 "새 프로젝트용 완전판"이다 — migration-002(액추에이터 확장)까지
--     반영돼 있어, 새로 만드는 프로젝트는 이 파일 하나만 실행하면 된다.
--   ▸ 교육 전용 일회성 프로젝트라서 정책을 단순·명시적으로 열어 둔다.
--     실서비스라면 이렇게 열면 안 된다!
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ 1) 센서 측정값 테이블 ━━━
-- ESP32가 2초마다 한 행씩 INSERT (device_id, temp, hum, soil만 보냄)
create table if not exists public.sensor_readings (
  id         bigint generated always as identity primary key,
  device_id  text not null,
  temp       numeric,                              -- 온도(°C), 소수 1자리로 들어옴
  hum        numeric,                              -- 습도(%)
  soil       int,                                  -- 토양수분(%) 0~100
  created_at timestamptz not null default now()
);

-- 앱이 "이 보드의 최근 60개"를 계속 물어보므로 (device_id, created_at desc) 인덱스
create index if not exists sensor_readings_device_created_idx
  on public.sensor_readings (device_id, created_at desc);

-- ━━━ 2) 보드 제어 테이블 ━━━
-- 앱이 led_on/fan_on/pump_on을 바꾸면 → ESP32가 폴링으로 읽어 실물에 반영한다
create table if not exists public.devices (
  id         text primary key,                     -- 'esp32-00'(교사) + 'esp32-01' ~ 'esp32-16'
  led_on     boolean not null default false,       -- LED 켜기/끄기 토글
  fan_on     boolean not null default false,       -- 환기팬 켜기/끄기 토글
  -- 워터펌프 1회 급수: 앱이 true로 바꾸면 보드가 4초 급수 후 스스로 false로 되돌린다
  pump_on    boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 기존 프로젝트에서 이 파일을 다시 실행해도 새 컬럼이 보강되도록 (멱등)
alter table public.devices add column if not exists pump_on boolean not null default false;

-- updated_at 자동 갱신 트리거 (anon에게 updated_at 쓰기 권한을 주지 않아도 갱신됨)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists devices_set_updated_at on public.devices;
create trigger devices_set_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

-- ━━━ 3) 보드 시드 — 교사 테스트 1대 + 학생 16대 (방 번호 N ↔ esp32-NN, 15명 + 예비 1대) ━━━
-- esp32-00: 수업 전 교탁에서 LED·팬·펌프(4초 급수) 규약을 검증하는 교사 전용 보드
insert into public.devices (id) values ('esp32-00') on conflict (id) do nothing;

insert into public.devices (id) values
  ('esp32-01'), ('esp32-02'), ('esp32-03'), ('esp32-04'),
  ('esp32-05'), ('esp32-06'), ('esp32-07'), ('esp32-08'),
  ('esp32-09'), ('esp32-10'), ('esp32-11'), ('esp32-12'),
  ('esp32-13'), ('esp32-14'), ('esp32-15'), ('esp32-16')
on conflict (id) do nothing;

-- ━━━ 4) RLS (Row Level Security) ━━━
-- anon 키 하나로 반 전체가 쓰는 구조. 허용 범위를 명시적으로 적는다:
--   sensor_readings : anon INSERT(보드) + SELECT(앱)   — UPDATE/DELETE 불가
--   devices         : anon SELECT(보드·앱) + UPDATE(앱) — INSERT/DELETE 불가
alter table public.sensor_readings enable row level security;
alter table public.devices         enable row level security;

drop policy if exists "edu anon insert readings" on public.sensor_readings;
create policy "edu anon insert readings"
  on public.sensor_readings for insert
  to anon
  with check (true);

drop policy if exists "edu anon select readings" on public.sensor_readings;
create policy "edu anon select readings"
  on public.sensor_readings for select
  to anon
  using (true);

drop policy if exists "edu anon select devices" on public.devices;
create policy "edu anon select devices"
  on public.devices for select
  to anon
  using (true);

drop policy if exists "edu anon update devices" on public.devices;
create policy "edu anon update devices"
  on public.devices for update
  to anon
  using (true)
  with check (true);

-- ━━━ 5) 테이블 권한(grant) — RLS와 별개로 컬럼 단위 제한 ━━━
-- devices는 led_on·fan_on·pump_on 세 컬럼만 UPDATE 허용 (id·updated_at은 앱이 못 바꾼다)
revoke insert, update, delete on public.sensor_readings from anon;
grant  select, insert         on public.sensor_readings to   anon;
grant  usage on all sequences in schema public          to   anon;  -- identity id 채번용

revoke insert, update, delete on public.devices from anon;
grant  select                 on public.devices to   anon;
grant  update (led_on, fan_on, pump_on) on public.devices to anon;

-- ━━━ 6) 수업 후 초기화 ━━━
-- 다음 수업 전에 측정값만 싹 비우고 싶으면 아래 한 줄의 주석을 풀어 실행:
-- truncate sensor_readings;
-- 액추에이터 상태까지 초기화하려면:
-- update public.devices set led_on = false, fan_on = false, pump_on = false;
