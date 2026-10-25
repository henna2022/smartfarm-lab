-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 010 · 측정값 정리와 남은 1회성 명령 정리 (2026-10-20)
--
--   ▸ 배경 1 (용량): 2026-10-20 실측 보드 전송 간격은 약 3초다(esp32-07 중앙값).
--     15대를 밤낮으로 켜 두면 하루 약 76MB 가 쌓여 약 6일이면 무료 플랜 한도 500MB 에 닿는다.
--     그 순간 DB 가 읽기 전용이 되어 수업이 멈춘다. 지금까지는 지우는 작업이 없었다.
--   ▸ 배경 2 (펌프): 꺼진 보드에 남은 pump_on=true·probe_pin 은 보드가 켜지자마자, 측정값을
--     보내기도 전에 읽혀 4초(23번 탐구는 1초) 급수된다. firmware/src/main.cpp 의 loop 는
--     pollControl 을 postReading 보다 먼저 돌고, 보드 쿨다운은 RAM 에만 있어 재부팅하면 사라진다.
--     지금까지 되돌리는 주체는 보드 자신뿐이었다.
--   ▸ 배경 3 (시각 위조): anon 은 sensor_readings 에 created_at 까지 적어 넣을 수 있었다.
--     미래 시각 한 행이면 그 보드는 화면마다 「켜짐」으로 보이고, migration-007 간격 검사가
--     max(created_at) 를 믿어 진짜 측정값을 그 시각까지 조용히 버린다. 과거 시각 행은 간격
--     검사에 걸리지 않아 한 번에 수천 행씩 밀어 넣을 수 있다. 펌웨어는 device_id·temp·hum·soil
--     네 칸만, 요청마다 한 행씩 보내므로(schema.sql) 시각을 DB 가 정해도 달라지는 것이 없다.
--     (한 요청에 같은 보드 여러 행을 넣으면 모두 같은 시각이 되어 migration-007 이 첫 행만 남긴다.)
--
--   ▸ 하는 일
--     0) sensor_readings_stamp_now: INSERT 때 created_at 을 언제나 now() 로 덮는다.
--        이미 들어간 미래 시각 행(지금보다 뒤)은 이 파일을 실행할 때 지운다.
--     1) prune_sensor_readings(): 매일 03:30~06:30(KST) 한 시간마다 네 번, 한 번에 50만 행까지
--        · 3시간 넘은 측정값은 UTC 30분 경계마다 첫 30초 안의 행만 남긴다.
--          /teacher/care 흐름 그래프가 읽는 창 그대로다(app/teacher/care/care.ts sampleTimes·WINDOW_SEC 30).
--          3시간 경계는 30분 경계에 들어 있어 7일 보기도 그대로 나온다. 둘을 바꾸면 이 함수도 고친다.
--        · 8일 넘은 행은 지운다(가장 긴 소비자는 /teacher/care 7일 보기, 하루 여유).
--          남긴 창은 행이 몇 개뿐이어도 (device_id, created_at) 색인 잎 페이지를 하나씩 붙잡아, 보관 날수만큼 색인이 커진다.
--        · 보드마다 가장 최근 1행은 기간과 상관없이 남긴다(관리 화면 「꺼짐 n일 전」과 마지막 값).
--        · 한 문장으로 수백만 행을 지우면 SQL Editor 1분·postgres 역할 2분 상한에 걸려 통째로 취소(롤백)되고,
--          표는 날마다 커져 다음 날도 실패한다. 그래서 한 번에 50만 행까지만 지우고 새벽에 네 번 돈다.
--          평소에는 첫 회차가 다 지우고 나머지는 1초 안팎이다. 밀린 표도 며칠 밤에 나눠 정리된다.
--     2) expire_device_commands(): 매분. pump_on·probe_pin 이 명령 시각(cmd_at)부터 2분 넘게 그대로면 지운다.
--        살아 있는 보드는 5~16초(길어도 45초) 안에 가져가 스스로 되돌린다.
--        cmd_at 은 켜는 방향(pump_on false→true, probe_pin 새 값)일 때만 찍힌다. 다만 pump_on 이 남아 있는 동안의 탐구 핀
--        변경은 찍지 않는다. 찍으면 꺼진 보드에 남은 급수 명령의 2분이 탐구 핀을 바꿀 때마다 밀린다(/api/device 는 23번이
--        아닌 핀은 보드가 켜져 있는지 보지 않는다). 그때 탐구 핀은 급수 명령과 함께 만료된다. updated_at 은 LED·팬·LCD 명령과
--        공개 anon 키로 보낸 아무 PATCH(값은 guard 가 되돌려도 행 UPDATE 는 일어남)에도 새로 찍혀, 그것으로 재면
--        1분마다 PATCH 하나로 꺼진 보드의 명령을 끝없이 살려 둘 수 있다.
--        지울 때 cmd_at 도 비운다(stamp_cmd 는 끄는 방향이라 다시 찍지 않는다). 보드는 pump_on 만 되돌려 cmd_at 이 남으므로,
--        STEP 3 화면은 cmd_at 이 비었으면 물이 안 나온 것(자동 취소)으로 바로 안다(/api/reset 서비스 키 경로도 비운다).
--        이 파일을 실행하는 순간에도 한 번 돈다.
--     3) cron 실행 기록은 이틀치만 남긴다.
--   ▸ 바꾸지 않는 것: migration-007 의 측정 간격(1초), 보드·펌웨어, 수업 화면.
--   ▸ 지우기는 파일 크기를 줄이지 않는다. 지운 자리를 다음 날 다시 써서 더 커지지 않게 할 뿐이다.
--     이미 커진 표는 vacuum full 로만 줄어든다(아래 사용법 3번).
--     15대 상시 켜짐, 3초 간격 기준 정상 상태는 표만 약 180MB(대부분 색인)로, 무료 한도 500MB 안이다
--     (로컬 PostgreSQL 16 에서 날마다 넣고 지우기를 되풀이해 잰 값. 14일 보관이면 약 220MB 였다).
--     남는 위험: 공개 anon 키로 17대 모두 보드당 1초(migration-007 상한)씩 계속 넣으면 정리를 돌려도 500MB 언저리까지 간다.
--   ▸ 사용법
--     1) 수업이 없을 때, 보드 전원을 켜기 전에 SQL Editor 에 전체를 붙여 넣고 Run.
--        앱 배포 전에 Run 하고, 결과 줄의 「pg_cron 켜짐」이 true 인 것을 확인한 뒤에 앱을 배포한다. 앱(/api/device 꺼진 보드 확인)만
--        먼저 나가면 그 사이에는 anon 이 넣은 미래 시각 측정값 한 행으로 그 방의 물 주기·23번 탐구가 계속 BOARD_OFF 로 막히고,
--        매분 정리가 없으면 꺼진 보드에 보낸 급수 명령이 취소되지 않아 STEP 3 화면이 3분 30초쯤 뒤 「선생님께 알려 주세요」를 띄운다
--        (그때는 /teacher 초기화 패널의 「보드 상태」로 되돌린다).
--        여러 번 실행해도 안전하다.
--        마지막 결과 줄의 「pg_cron 켜짐」이 false 면 대시보드 Integrations → Cron
--        (또는 Database → Extensions)에서 pg_cron 을 켜고 다시 Run 한다.
--        0)~2)의 함수와 지금 남은 명령 지우기는 그와 상관없이 이미 적용된다.
--        Run 이 「cannot execute … in a read-only transaction」 오류로 실패하면(DB 가 이미 500MB 를 넘어 읽기 전용)
--        파일 맨 앞에 begin transaction read write; 맨 끝에 commit; 을 붙여 다시 Run 한다. 이때 마지막 결과가 commit 이라
--        결과 줄이 보이지 않으니, 아래 「결과」 select 를 따로 Run 해 확인한다. 그다음 파일 맨 아래 「한도를 넘어 읽기 전용이
--        됐을 때」 절의 감싼 정리와 vacuum full 로 크기를 줄인다(2)를 그대로 Run 하면 읽기 전용 오류가 난다).
--     2) 첫 정리(수업 밖): select public.prune_sensor_readings(); 를 50만보다 작은 수가 나올 때까지 여러 번 Run.
--        한 번에 50만 행까지라 그보다 작은 수가 나오면 밀린 행은 다 지운 것이다. 보드가 켜져 있거나 3시간 안에 켜져
--        있었으면 Run 할 때마다 그 사이 3시간 선을 넘은 몇십 행이 새로 지워져 0 은 나오지 않는다.
--     3) 그다음 select pg_size_pretty(pg_total_relation_size('public.sensor_readings')); 로 크기를 본다.
--        250MB 를 넘으면 vacuum full public.sensor_readings; 만 따로 Run 한다(표를 잠그므로 수업 밖,
--        남은 행이 10만 남짓이라 짧다). 결과 줄의 「DB 크기」는 정리 전 값이라 이 판단에 쓰지 않는다.
--     4) 예약 정리 실행 기록(아래 「검증」 2번)이 statement timeout 으로 failed 면 위 2번처럼 손으로 50만보다 작은 수가 나올 때까지 Run.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- 0) 측정 시각은 DB 가 정한다 (같은 시점 트리거는 이름순: stamp_now 가 throttle 보다 먼저 돈다)
create or replace function public.sensor_readings_stamp_now()
returns trigger
language plpgsql
as $$
begin
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists sensor_readings_stamp_now on public.sensor_readings;
create trigger sensor_readings_stamp_now
  before insert on public.sensor_readings
  for each row execute function public.sensor_readings_stamp_now();

-- 이미 들어간 미래 시각 행. 남아 있으면 그 보드의 진짜 측정값이 계속 버려진다.
-- 정상 행은 지금보다 뒤일 수 없다(위 트리거 전에도 기본값 now() 로 들어갔다). 여유를 두면 1~5분 앞선 위조 행만 살아남는다
delete from public.sensor_readings where created_at > now();

-- 1) 측정값 솎기·보관
create or replace function public.prune_sensor_readings()
returns integer
language sql
as $$
  with gone as (
    delete from public.sensor_readings
     where id in (
       select r.id
         from public.sensor_readings r
        where r.created_at < now() - interval '3 hours'
          and (r.created_at < now() - interval '8 days'
               or mod(extract(epoch from r.created_at)::numeric, 1800) >= 30)
          and r.created_at < (select max(s.created_at)
                                from public.sensor_readings s
                               where s.device_id = r.device_id)
        limit 500000)     -- 한 번에 이만큼만(위 1) 설명). 이보다 작은 수가 나올 때까지 여러 번 돌면 전부 지워진다
    returning 1
  )
  select count(*)::integer from gone;
$$;

-- 2) 남은 1회성 명령 지우기
-- 명령 시각. anon 에게는 이 칸 쓰기 권한이 없다(schema.sql 컬럼 grant). 트리거 이름순으로 devices_guard_anon
-- (migration-005)과 devices_set_updated_at 다음에 돌아, anon 이 켜려던 값은 이미 되돌려진 뒤다.
alter table public.devices add column if not exists cmd_at timestamptz;

create or replace function public.devices_stamp_cmd()
returns trigger
language plpgsql
as $$
begin
  if (new.pump_on and not old.pump_on)
     or (new.probe_pin is not null and new.probe_pin is distinct from old.probe_pin and not coalesce(old.pump_on, false)) then
    new.cmd_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists devices_stamp_cmd on public.devices;
create trigger devices_stamp_cmd
  before update on public.devices
  for each row execute function public.devices_stamp_cmd();

create or replace function public.expire_device_commands()
returns integer
language sql
as $$
  with done as (
    update public.devices
       set pump_on = false, probe_pin = null, cmd_at = null
     where (pump_on or probe_pin is not null)
       and coalesce(cmd_at, updated_at) < now() - interval '2 minutes'
    returning 1
  )
  select count(*)::integer from done;
$$;

-- PostgREST RPC 로 부를 수 없게 한다(예약 작업은 postgres 로 돈다)
revoke all on function public.prune_sensor_readings()  from public, anon, authenticated;
revoke all on function public.expire_device_commands() from public, anon, authenticated;

-- 이 파일 전부터 남아 있던 명령은 cmd_at 이 비어 updated_at 으로 잰다. 그대로 두면 anon 이 1분마다 아무 PATCH 만 보내도
-- (updated_at 이 새로 찍힘) 끝없이 살아남는다. 그래서 명령 시각을 굳히되, 2분보다 앞선 시각으로 굳혀 아래 정리가 바로 지우게 한다.
-- 이 파일은 보드를 모두 끈 뒤 Run 하므로 남은 명령은 모두 묵은 명령이다. updated_at 은 LED·팬·LCD 명령이나 값 없는 PATCH 에도
-- 새로 찍혀 며칠 묵은 급수 명령도 최근으로 보일 수 있다. 켜진 보드에 막 들어간 명령까지 지워질 수 있지만 물이 안 나가는 쪽이다.
-- (SQL Editor 는 한 Run 을 트랜잭션 하나로 돌려 now() 가 같으므로 정리 조건 「< now() - 2분」에 걸리게 3분 앞으로 둔다.
--  set_updated_at 트리거는 updated_at 만 바꾸고, stamp_cmd 는 pump_on·probe_pin 이 그대로라 덮어쓰지 않는다.) 다시 실행하면 비어 있는 행이 없어 그냥 지나간다
update public.devices set cmd_at = least(updated_at, now() - interval '3 minutes')
 where cmd_at is null and (pump_on or probe_pin is not null);

-- 지금 남아 있는 명령을 바로 한 번 지운다(처음 Run 이면 위에서 굳힌 명령이 모두 지워져 결과 줄 「남은 명령」이 0 이 된다)
select public.expire_device_commands();

-- 3) 예약 작업. 실패하면 이 블록만 취소되고 위 내용은 그대로 적용된다
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  grant usage on schema cron to postgres;
  grant all privileges on all tables in schema cron to postgres;
  -- 같은 이름이면 덮어쓴다(여러 번 실행해도 작업이 늘지 않는다). 시각은 UTC 기준
  perform cron.schedule('edu-expire-device-commands', '* * * * *',
                        'select public.expire_device_commands()');
  perform cron.schedule('edu-prune-sensor-readings', '30 18-21 * * *', -- 매일 03:30·04:30·05:30·06:30 KST
                        'select public.prune_sensor_readings()');
  perform cron.schedule('edu-prune-cron-log', '40 18 * * *',          -- 매일 03:40 KST
                        $c$delete from cron.job_run_details where end_time < now() - interval '2 days'$c$);
exception when others then
  raise warning 'pg_cron 예약을 걸지 못했습니다: %', sqlerrm;
end
$$;

-- 결과 (SQL Editor 는 마지막 결과만 보여 준다)
select
  exists (select 1 from pg_extension where extname = 'pg_cron')               as "pg_cron 켜짐",
  pg_size_pretty(pg_database_size(current_database()))                         as "DB 크기",
  (select count(*) from public.sensor_readings)                                as "측정값 행 수",
  (select count(*) from public.devices where pump_on or probe_pin is not null) as "남은 명령";

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증
--   1) 예약 작업 3개: select jobname, schedule, active from cron.job where jobname like 'edu-%';
--   2) 2분 뒤, 그리고 다음 날 작업마다 마지막 실행 기록(매분 도는 expire 기록에 묻히지 않게 작업마다 1행):
--        select distinct on (j.jobname) j.jobname, d.status, d.return_message, d.start_time
--          from cron.job_run_details d join cron.job j using (jobid)
--         order by j.jobname, d.start_time desc;
--      → 모두 succeeded 면 정상(위 세 줄만 복사해 Run).
--      edu-prune-sensor-readings 가 failed(statement timeout)면 사용법 2번처럼 손으로 50만보다 작은 수가 나올 때까지 Run.
--   3) 첫 정리(수업 밖에서): select public.prune_sensor_readings(); → 50만보다 작은 수가 나올 때까지 여러 번 Run
--   4) 크기: select pg_size_pretty(pg_total_relation_size('public.sensor_readings'));
--      250MB 를 넘으면 vacuum full public.sensor_readings; 만 따로 Run(사용법 3번)
--   5) /teacher/care 7일 보기: 꺼진 보드의 「꺼짐 n일 전」과 흐름 선이 그대로인지
--   6) 보드를 켠 뒤 측정값이 계속 쌓이는지(STEP 3 그래프가 평소대로 움직이면 정상).
--      시각 덮어쓰기 확인: insert into sensor_readings (device_id, temp, created_at)
--      values ('esp32-16', 20, '2099-01-01') returning created_at, created_at = now() as "정상";
--      → 「정상」이 true 면 된다(created_at 은 세션 시간대로 보인다. 0행이면 1초 간격 검사에 걸린 것이니 1초 뒤 다시)
--
-- (되돌리기) 구조만 되돌린다. 이미 지운 측정값·지운 명령·실행 기록은 돌아오지 않는다.
--   앱을 migration-010 전 판으로 먼저 되돌린 뒤 Run 한다. 앱만 남으면 사용법 1)의 BOARD_OFF·3분 30초 안내가 다시 생긴다
--   (앱은 cmd_at 없는 DB 로 내려가 오류는 나지 않는다).
--   예약을 먼저 지운 뒤 함수를 지운다. pg_cron 이 켜진 적 없으면 첫 문장은 건너뛴다.
--   pg_cron 확장 자체는 다른 예약이 쓸 수 있으니 지우지 않는다.
-- select cron.unschedule(jobname) from cron.job
--  where jobname in ('edu-expire-device-commands','edu-prune-sensor-readings','edu-prune-cron-log');
-- drop function if exists public.expire_device_commands();
-- drop function if exists public.prune_sensor_readings();
-- drop trigger if exists devices_stamp_cmd on public.devices;
-- drop function if exists public.devices_stamp_cmd();
-- alter table public.devices drop column if exists cmd_at;
-- drop trigger if exists sensor_readings_stamp_now on public.sensor_readings;
-- drop function if exists public.sensor_readings_stamp_now();
--
-- (한도를 넘어 읽기 전용이 됐을 때) 각 덩어리를 따로 한 번씩 Run 한다. SQL Editor 는 붙여 넣은 여러 문장을 트랜잭션
-- 하나로 돌리고 그 트랜잭션은 시작부터 읽기 전용이라, 「set session characteristics …」 다음 줄은 같은 Run 안에서 막힌다.
--   전부 지울 때(파일 크기가 바로 줄어드는 확실한 방법):
--     begin transaction read write; truncate public.sensor_readings; commit;
--   일부만 지울 때(이 파일을 적용한 뒤에만 된다. 아직이면 위 사용법 1)의 감싼 Run 으로 먼저 적용): 아래 한 줄을 「지운 행」이 50만보다
--   작은 수가 될 때까지 되풀이한 뒤(commit 뒤 select 라 지운 행 수가 마지막 결과로 보인다)
--     begin transaction read write; select set_config('edu.pruned', public.prune_sensor_readings()::text, false); commit; select current_setting('edu.pruned') as "지운 행";
--   vacuum full public.sensor_readings; 만 따로 Run(표를 잠그므로 수업 밖에서).
--   크기가 한도 아래로 내려가면 Supabase 가 읽기 전용을 자동으로 푼다.
--   set default_transaction_read_only = 'off'; 는 그 Run(연결) 안에서만 효과가 있어, 따로 Run 해도 읽기 전용은 풀리지 않는다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
