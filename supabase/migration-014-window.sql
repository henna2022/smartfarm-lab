-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 014 · 창문 서보 (2026-11-08)
--
--   ▸ 하는 일: 자체 키트의 창문(MG90S 서보, 신호 GPIO 26)을 여닫는 명령 칸 하나를 더한다.
--       devices.window_open boolean  창문 열기 명령 (기본 false = 닫힘). led_on·fan_on 과 같은 토글이다.
--     보드는 제어 폴링(3초)에서 이 칸을 읽어 서보를 열기·닫기 각도로 돌린다(firmware/src/main.cpp setWindow).
--     자동화(auto_on) 중에는 이 칸을 보지 않고 환기팬과 함께 연다(습도 > hum_th 면 열고, hum_th − 3 이하로 내려가면 닫는다).
--   ▸ 쓰기는 서버(/api/device, 서비스 키)만. 값 검사는 lib/devicePatch validatePatch(true/false 만).
--     anon 은 컬럼 권한이 없고(schema.sql 은 다섯 칸만 준다), 권한이 넓어져도 아래 트리거가 값을 되돌린다
--     (migration-011 devices_guard_auto 와 같은 방식).
--   ▸ 측정값(sensor_readings)에는 칸을 더하지 않는다. 자동화 중 창문은 환기팬과 같이 움직이므로 화면은 fan_on 으로 보여 준다.
--   ▸ 순서: 이 파일 Run → 앱 배포 → 펌웨어 굽기. 순서가 바뀌어도 멈추지 않는다.
--       · 새 펌웨어(WINDOW_PIN 이 있는 키트)가 먼저 나가면 window_open select 가 400 이라 한 단계 아래 칸으로 내려가 돈다.
--       · 서보가 없는 키트(WINDOW_PIN 없음)는 이 칸을 읽지 않는다.
--   ▸ 여러 번 실행해도 안전하다(멱등). 칸 추가는 기본값이 상수라 표를 다시 쓰지 않는다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.devices add column if not exists window_open boolean not null default false;

-- anon 은 창문 칸을 쓰지 못한다(없는 권한을 거두는 것은 아무 일도 하지 않는다)
revoke update (window_open) on public.devices from anon;

-- 트리거: 누가 권한을 넓혀도 anon 이 보낸 값은 조용히 되돌린다. 역할 판별은 migration-005·011 과 같다
create or replace function public.devices_guard_window()
returns trigger
language plpgsql
as $$
declare
  role_name text := '';
begin
  begin
    role_name := coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role',
      ''
    );
  exception
    when others then role_name := '';
  end;

  if role_name = 'anon' then
    new.window_open := old.window_open;
  end if;
  return new;
end;
$$;

drop trigger if exists devices_guard_window on public.devices;
create trigger devices_guard_window
  before update on public.devices
  for each row execute function public.devices_guard_window();

-- 결과 (SQL Editor 는 마지막 결과만 보여 준다)
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'window_open') as "devices 새 칸(1)",
  (select count(*) from public.devices where window_open)                                    as "창문 열린 보드";

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 결과 줄이 1 · 0 이면 된 것이다.
--   2) 창문 키트를 켠 뒤 Table Editor 에서 그 보드의 window_open 을 true 로 바꾸면 몇 초 안에 창문이 열린다.
--
-- (되돌리기) 앱을 이 파일 전 판으로 먼저 되돌린 뒤 Run. 펌웨어는 그대로 두어도 된다(칸이 없으면 한 단계 아래로 내려간다).
-- drop trigger if exists devices_guard_window on public.devices;
-- drop function if exists public.devices_guard_window();
-- alter table public.devices drop column if exists window_open;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
