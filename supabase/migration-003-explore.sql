-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 003 — 탐구 활동 확장 (LCD 이름 · GPIO 탐구) + 리더보드
--
--   ▸ 실행 시점: 2026-07 학생 탐구 활동 2종 추가 —
--     ① LCD 내 이름 표시(devices.lcd_name)
--     ② GPIO 탐구 모드(devices.probe_pin)
--     + 웹 리더보드용 room_scores 테이블 신설.
--   ▸ 대상: schema.sql(+migration-002)로 이미 만들어 둔 "기존" 교육용 프로젝트.
--     (새로 만드는 프로젝트는 최신 schema.sql 만 실행하면 됨 — 이 파일 불필요)
--   ▸ 사용법: Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--     여러 번 실행해도 안전(멱등)하다.
--   ▸ 규약(펌웨어 확정, firmware/src/main.cpp):
--     lcd_name  — 앱이 텍스트를 넣으면 보드가 1602 LCD 1행에 표시
--                 (ASCII 16자 제한은 보드가 정제). null/빈 값이면 기본 타이틀.
--     probe_pin — 앱이 핀 번호를 넣으면 보드가 화이트리스트 핀만 잠깐 펄스 주고
--                 스스로 null 로 되돌린다(pump_on 과 같은 1회성 규약).
--                 목록 밖 핀은 보드가 무시하고 null 리셋만 한다.
--   ▸ 마이그레이션 전 호환: 새 컬럼이 없으면 펌웨어가 select 폴백으로
--     기존 컬럼만 읽으며 동작한다 (pump_on 폴백 패턴과 동일).
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ 1) 탐구 활동 컬럼 추가 ━━━
alter table public.devices add column if not exists lcd_name  text;
alter table public.devices add column if not exists probe_pin smallint;

-- ━━━ 2) anon 의 devices UPDATE 컬럼 grant 에 lcd_name·probe_pin 추가 ━━━
-- schema.sql 5절과 같은 방식: revoke 후 허용 컬럼만 명시적으로 다시 grant.
-- (id·updated_at 은 여전히 앱이 못 바꾼다 — 컬럼 단위 제한 유지)
revoke update on public.devices from anon;
grant  update (led_on, fan_on, pump_on, lcd_name, probe_pin)
  on public.devices to anon;

-- ━━━ 3) 리더보드 테이블 (웹 기능용 — 보드는 사용하지 않음) ━━━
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
