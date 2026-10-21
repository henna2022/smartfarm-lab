-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 011 · STEP 4 미니 캡스톤 자동화 (2026-10-21)
--
--   ▸ 하는 일: 학생은 기준값만 화면(/control/auto)에서 바꾸고, 판단은 보드가 직접 한다
--     (firmware/src/main.cpp autoStep). 보드는 제어 폴링(3초)에서 아래 devices 새 칸을 읽고,
--     측정할 때마다 「밝기 < light_th 면 LED」·「습도 > hum_th 면 환기팬」·「흙 수분 < soil_th 면 펌프 4초」를 정한다.
--     보드가 실제로 한 일은 측정값 행에 실어 보낸다(sensor_readings 새 칸). 화면은 그것을 읽어 보여 준다.
--   ▸ devices 새 칸
--       auto_on  boolean  자동화 스위치 (기본 꺼짐 = 지금처럼 led_on·fan_on·pump_on 수동)
--       light_th smallint 0~100 밝기 %, 이보다 어두우면 LED 켬 (기본 40)
--       hum_th   smallint 0~100 습도 %, 이보다 습하면 환기팬 (기본 70)
--       soil_th  smallint 0~100 흙 수분 %, 이보다 마르면 펌프 (기본 40)
--     쓰기는 서버(/api/device, 서비스 키)만. anon 은 컬럼 권한이 없고(schema.sql 은 다섯 칸만 준다),
--     권한이 넓어져도 아래 devices_guard_auto 가 값을 되돌린다(migration-005 devices_guard_anon 과 같은 방식).
--     범위는 아래 check 제약과 /api/device 가 둘 다 본다.
--   ▸ sensor_readings 새 칸 (보드가 anon 으로 함께 INSERT. 예전 펌웨어는 안 보내 null)
--       light    smallint 0~100 밝기 %, 조도센서가 없으면 null
--       led_on   boolean  측정 때 LED 가 실제로 켜져 있었나
--       fan_on   boolean  측정 때 환기팬이 실제로 돌고 있었나
--       pump_ran boolean  직전 측정값 뒤로 펌프가 돌았나 (자동·물 주기·23번 탐구 모두)
--     devices.led_on·fan_on 은 「명령」이라 자동화 중에는 실제 상태와 다를 수 있다. 보드가 그 칸을 직접 고치려면
--     migration-005 가드를 풀어야 해서, 실제 상태는 측정값에 싣는다.
--   ▸ 순서: 이 파일 Run → 앱 배포 → 펌웨어 굽기. 순서가 바뀌어도 멈추지 않는다.
--       · 새 펌웨어가 먼저 나가면 새 칸 POST 가 400 이라 보드가 예전 네 칸으로 다시 보내고, 1분쯤마다 새 칸을 다시 시도한다.
--         제어 폴링도 새 칸 select 가 400 이면 예전 칸으로 내려가 수동으로 돈다.
--       · 앱이 먼저 나가면 STEP 4 화면은 「준비 중」을 보이고, 자동화 저장은 상류 400(UPSTREAM_ERROR)으로 실패한다.
--   ▸ 수업 밖, 보드 전원을 켜기 전에 SQL Editor 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다(멱등).
--     칸 추가는 기본값이 상수라 표를 다시 쓰지 않고, 측정값 범위 제약은 not valid 라 쌓인 행을 훑지 않는다
--     (새 칸이라 쌓인 행은 모두 null 이다).
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- 1) devices: 자동화 스위치와 기준값
alter table public.devices add column if not exists auto_on  boolean  not null default false;
alter table public.devices add column if not exists light_th smallint not null default 40;
alter table public.devices add column if not exists hum_th   smallint not null default 70;
alter table public.devices add column if not exists soil_th  smallint not null default 40;

alter table public.devices drop constraint if exists devices_auto_th_range;
alter table public.devices add constraint devices_auto_th_range
  check (light_th between 0 and 100 and hum_th between 0 and 100 and soil_th between 0 and 100);

-- 2) sensor_readings: 밝기와 보드가 실제로 한 일
alter table public.sensor_readings add column if not exists light    smallint;
alter table public.sensor_readings add column if not exists led_on   boolean;
alter table public.sensor_readings add column if not exists fan_on   boolean;
alter table public.sensor_readings add column if not exists pump_ran boolean;

alter table public.sensor_readings drop constraint if exists sensor_readings_light_range;
alter table public.sensor_readings add constraint sensor_readings_light_range
  check (light is null or light between 0 and 100) not valid;

-- 3) anon 은 자동화 칸을 쓰지 못한다
-- 컬럼 권한: schema.sql 이 anon 에게 준 UPDATE 는 led_on·fan_on·pump_on·lcd_name·probe_pin 다섯 칸뿐이라 새 칸은 원래 막혀 있다.
-- 여기서 한 번 더 분명히 거둔다(없는 권한을 거두는 것은 아무 일도 하지 않는다).
revoke update (auto_on, light_th, hum_th, soil_th) on public.devices from anon;

-- 트리거: 누가 권한을 넓혀도 anon 이 보낸 값은 조용히 되돌린다. 역할 판별은 migration-005 와 같다
-- (읽지 못하면 그냥 통과, 보드 자가 리셋을 막지 않기 위해). 트리거 이름순으로 devices_guard_anon 다음,
-- devices_set_updated_at·devices_stamp_cmd 앞에 돈다.
create or replace function public.devices_guard_auto()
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
    new.auto_on  := old.auto_on;
    new.light_th := old.light_th;
    new.hum_th   := old.hum_th;
    new.soil_th  := old.soil_th;
  end if;
  return new;
end;
$$;

drop trigger if exists devices_guard_auto on public.devices;
create trigger devices_guard_auto
  before update on public.devices
  for each row execute function public.devices_guard_auto();

-- 결과 (SQL Editor 는 마지막 결과만 보여 준다)
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'devices'
      and column_name in ('auto_on', 'light_th', 'hum_th', 'soil_th'))           as "devices 새 칸(4)",
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'sensor_readings'
      and column_name in ('light', 'led_on', 'fan_on', 'pump_ran'))              as "측정값 새 칸(4)",
  (select count(*) from public.devices where auto_on)                          as "자동화 켜진 보드";

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 결과 줄이 4 · 4 · 0 이면 칸이 다 생긴 것이다.
--   2) 보드를 켠 뒤 측정값에 새 칸이 들어오는지(새 펌웨어를 구운 보드만):
--        select device_id, light, led_on, fan_on, pump_ran, created_at
--          from sensor_readings order by created_at desc limit 10;
--      조도센서 핀을 아직 정하지 않았으면 light 는 null 이 정상이다.
--   3) STEP 4 화면(/control/auto)에서 「자동화」를 켜고 저장 → 몇 초 안에 devices.auto_on 이 true 가 되는지.
--   4) 수업이 끝나면 자동화를 끈다(켜 두면 보드가 흙이 마를 때마다 스스로 물을 준다):
--        update public.devices set auto_on = false;
--
-- (되돌리기) 앱을 이 파일 전 판으로 먼저 되돌린 뒤 Run. 펌웨어는 그대로 두어도 된다(새 칸이 없으면 예전 칸으로 내려간다).
-- drop trigger if exists devices_guard_auto on public.devices;
-- drop function if exists public.devices_guard_auto();
-- alter table public.devices drop constraint if exists devices_auto_th_range;
-- alter table public.devices drop column if exists auto_on, drop column if exists light_th,
--   drop column if exists hum_th, drop column if exists soil_th;
-- alter table public.sensor_readings drop constraint if exists sensor_readings_light_range;
-- alter table public.sensor_readings drop column if exists light, drop column if exists led_on,
--   drop column if exists fan_on, drop column if exists pump_ran;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
