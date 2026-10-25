-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 스마트팜 실습실 교육용 Supabase 스키마 (실물 스마트팜 수업 전용, 일회성 프로젝트)
--
--   ▸ Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run 하면 끝.
--   ▸ 학생용 간이 스마트팜(ESP32) 보드 16대가 anon 키로 직접 POST/GET 한다.
--     (펌웨어: firmware/src/main.cpp — 2초마다 sensor_readings INSERT,
--      devices.led_on·fan_on·pump_on·lcd_name·probe_pin 폴링해서
--      LED·환기팬·워터펌프·LCD 이름 표시·GPIO 탐구 반영)
--   ▸ 이 파일은 "새 프로젝트용 완전판"이다 — migration-002(액추에이터 확장)와
--     migration-003(탐구 활동 확장 + 리더보드)까지 반영돼 있어,
--     새로 만드는 프로젝트는 이 파일 하나만 실행하면 된다.
--     여러 번 실행해도 안전(멱등)하다.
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
  -- LCD 이름 표시: 앱이 넣으면 보드가 1602 LCD 1행에 표시 (ASCII 16자 정제는 보드가).
  -- null/빈 값이면 기본 타이틀로 복귀.
  lcd_name   text,
  -- GPIO 탐구 모드: 앱이 핀 번호를 넣으면 보드가 화이트리스트 핀만 잠깐 펄스 주고
  -- 스스로 null로 되돌린다(pump_on과 같은 1회성 규약). 목록 밖 핀은 무시+리셋만.
  probe_pin  smallint,
  updated_at timestamptz not null default now()
);

-- 기존 프로젝트에서 이 파일을 다시 실행해도 새 컬럼이 보강되도록 (멱등)
alter table public.devices add column if not exists pump_on   boolean not null default false;
alter table public.devices add column if not exists lcd_name  text;
alter table public.devices add column if not exists probe_pin smallint;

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
-- devices는 led_on·fan_on·pump_on·lcd_name·probe_pin 다섯 컬럼만 UPDATE 허용
-- (id·updated_at은 앱이 못 바꾼다)
revoke insert, update, delete on public.sensor_readings from anon;
grant  select, insert         on public.sensor_readings to   anon;
grant  usage on all sequences in schema public          to   anon;  -- identity id 채번용

revoke insert, update, delete on public.devices from anon;
grant  select                 on public.devices to   anon;
grant  update (led_on, fan_on, pump_on, lcd_name, probe_pin) on public.devices to anon;

-- ━━━ 6) 리더보드 테이블 (웹 기능용 — 보드는 사용하지 않음) ━━━
-- 방(1~15)별 모델 검증 정확도 리더보드. 방당 한 행, 앱이 upsert 한다.
create table if not exists public.room_scores (
  room       int primary key check (room between 1 and 15),
  val_acc    real,                                  -- 검증 정확도 (0~1)
  samples    int,                                   -- 학습에 쓴 샘플 수
  updated_at timestamptz default now()
);

-- RLS: devices 와 같은 "일회성 수업 anon 신뢰 모델" — anon 키 하나로 반 전체가
-- 읽고 쓴다(select/insert/update, delete 불가). 실서비스라면 이렇게 열면 안 된다!
alter table public.room_scores enable row level security;

drop policy if exists "edu anon select room_scores" on public.room_scores;
create policy "edu anon select room_scores"
  on public.room_scores for select
  to anon
  using (true);

drop policy if exists "edu anon insert room_scores" on public.room_scores;
create policy "edu anon insert room_scores"
  on public.room_scores for insert
  to anon
  with check (true);

drop policy if exists "edu anon update room_scores" on public.room_scores;
create policy "edu anon update room_scores"
  on public.room_scores for update
  to anon
  using (true)
  with check (true);

revoke insert, update, delete on public.room_scores from anon;
grant  select, insert, update on public.room_scores to   anon;

-- ━━━ 6-2) 캡스톤 「자동 스마트팜 대결」 순위표 (migration-008 과 같다) ━━━
-- 방당 한 행, 쓰기는 서버(/api/farm-score)가 규칙으로 다시 계산해 서비스 키로만 한다.
-- token_hash 는 2026-10-18부터 쓰지 않는다(방 확인은 자리 코드 서명 토큰, lib/roomCode.ts).
create table if not exists public.room_farm_scores (
  room          int primary key check (room between 1 and 15),
  disease_score int check (disease_score between 0 and 100),
  growth_score  int check (growth_score between -1000000 and 1000000),
  mode          text check (mode in ('disease', 'ripe')),
  token_hash    text,
  updated_at    timestamptz not null default now()
);
alter table public.room_farm_scores add column if not exists token_hash text;
alter table public.room_farm_scores add column if not exists mode text check (mode in ('disease', 'ripe'));
alter table public.room_farm_scores enable row level security;
drop policy if exists "edu anon select room_farm_scores" on public.room_farm_scores;
create policy "edu anon select room_farm_scores"
  on public.room_farm_scores for select
  to anon
  using (true);
revoke all on public.room_farm_scores from anon;
grant select (room, disease_score, growth_score, mode, updated_at) on public.room_farm_scores to anon;

-- ━━━ 6-3) 캡스톤 ③ 「AI 공통 시험」 (migration-009 과 같다) ━━━
-- 정답(answers)·답안 표(challenge_results)는 anon 이 못 읽는다. 쓰기·채점·마감 뒤 공개는 서버(/api/challenge)만.
create table if not exists public.class_challenge (
  id         bigint generated always as identity primary key,
  mode       text   not null check (mode in ('leaf', 'ripeness')),
  photos     jsonb  not null,
  answers    jsonb  not null,
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
alter table public.class_challenge add column if not exists closed_at timestamptz;
create table if not exists public.challenge_results (
  challenge_id bigint not null references public.class_challenge (id) on delete cascade,
  room         int    not null check (room between 1 and 15),
  preds        jsonb  not null,
  marks        jsonb  not null,
  score        int    not null check (score between 0 and 100),
  correct      int    not null,
  held         int    not null,
  wrong        int    not null,
  token_hash   text,
  created_at   timestamptz not null default now(),
  primary key (challenge_id, room)
);
alter table public.challenge_results add column if not exists token_hash text;

-- 마감과 제출을 한 번에 — 마감된 시험에는 답안이 들어가지 않게 DB 가 막는다.
--   서버가 「열렸나」를 본 뒤 따로 넣으면, 그 사이 선생님이 마감해 공개된 순위가 바뀔 수 있었다.
--   시험 행을 FOR SHARE 로 잡아 마감(UPDATE)과 차례를 정한다.
create or replace function public.challenge_results_open() returns trigger
language plpgsql as $$
begin
  perform 1 from public.class_challenge
    where id = new.challenge_id and closed_at is null
    for share;
  if not found then
    raise exception 'challenge closed' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists challenge_results_open on public.challenge_results;
create trigger challenge_results_open before insert on public.challenge_results
  for each row execute function public.challenge_results_open();
alter table public.class_challenge   enable row level security;
alter table public.challenge_results enable row level security;
drop policy if exists "edu anon select class_challenge" on public.class_challenge;
create policy "edu anon select class_challenge"
  on public.class_challenge for select to anon using (true);
drop policy if exists "edu anon select challenge_results" on public.challenge_results;
revoke all on public.class_challenge   from anon;
revoke all on public.challenge_results from anon;
grant select (id, mode, photos, created_at, closed_at) on public.class_challenge to anon;

-- ━━━ 7) 수업 후 초기화 ━━━
-- 다음 수업 전에 측정값만 싹 비우고 싶으면 아래 한 줄의 주석을 풀어 실행:
-- truncate sensor_readings;
-- 액추에이터 상태까지 초기화하려면:
-- update public.devices set led_on = false, fan_on = false, pump_on = false,
--   lcd_name = null, probe_pin = null;
-- 리더보드까지 비우려면:
-- truncate room_scores;
