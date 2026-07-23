-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 002 — 액추에이터 확장 (환기팬·워터펌프) + 교사 테스트 보드
--
--   ▸ 실행 시점: 2026-07 실물 전환(real-lab) — 보드에 환기팬과 워터펌프가
--     추가되면서 앱이 fan_on 토글·pump_on 1회 급수를 제어하게 됐다.
--   ▸ 대상: schema.sql 로 이미 만들어 둔 "기존" 교육용 프로젝트.
--     (새로 만드는 프로젝트는 최신 schema.sql 만 실행하면 됨 — 이 파일 불필요)
--   ▸ 사용법: Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--     여러 번 실행해도 안전(멱등)하다.
--   ▸ 펌프 규약(펌웨어 확정): 앱이 pump_on 을 true 로 바꾸면 보드가 4초 급수한 뒤
--     스스로 false 로 되돌린다(1회 급수). fan_on 은 단순 켜기/끄기 토글.
--     (펌웨어: hexa-smart-farm/src/main.cpp)
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ 1) 워터펌프 컬럼 추가 ━━━
-- (fan_on 은 schema.sql 초판부터 있었지만, 혹시 빠진 프로젝트도 함께 보강)
alter table public.devices add column if not exists fan_on  boolean not null default false;
alter table public.devices add column if not exists pump_on boolean not null default false;

-- ━━━ 2) anon 의 devices UPDATE 컬럼 grant 에 pump_on 추가 ━━━
-- schema.sql 5절과 같은 방식: revoke 후 허용 컬럼만 명시적으로 다시 grant.
-- (id·updated_at 은 여전히 앱이 못 바꾼다 — 컬럼 단위 제한 유지)
revoke update on public.devices from anon;
grant  update (led_on, fan_on, pump_on) on public.devices to anon;

-- ━━━ 3) 교사 테스트 보드 시드 ━━━
-- 수업 전 교탁에서 액추에이터 규약(LED·팬·펌프 4초 급수)을 검증하는 전용 보드.
-- 학생용 esp32-01~16(방 번호)과 겹치지 않도록 00 번을 쓴다.
insert into public.devices (id) values ('esp32-00') on conflict (id) do nothing;
