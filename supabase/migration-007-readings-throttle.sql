-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 007 — 측정값 밀어넣기 제한 (그래프 도배·DB 소진 차단)
--
--   ▸ 배경: sensor_readings 의 anon INSERT 는 열려 있어야 한다. 보드가 anon 키로
--     직접 INSERT 하는 구조라(firmware/src/main.cpp), 여기를 잠그면 수업이 멈춘다.
--     migration-005·006 이 devices·room_scores 를 서버 경유로 옮긴 것과 달리,
--     이 테이블은 쓰는 주체가 브라우저가 아니라 보드라서 같은 수를 못 쓴다.
--
--   ▸ 그래서 남아 있던 것: anon 키(웹 번들·펌웨어 바이너리에 들어 있어 사실상
--     공개)로 아무 보드 이름이나 골라 측정값을 무제한으로 밀어넣을 수 있었다.
--     migration-004 의 FK·범위 제약이 "말이 되는 값"까지는 강제하지만 **횟수**는
--     막지 못한다. 한 줄짜리 반복문으로 남의 방 그래프를 도배하거나, 무료 플랜
--     용량을 태워 수업 전체를 멈추게 할 수 있다.
--
--   ▸ 이 마이그레이션이 하는 일: 보드 한 대당 최소 간격을 강제한다. 간격보다
--     빨리 들어온 행은 **오류 없이 조용히 버린다**(RETURN NULL).
--       · 오류를 던지지 않는 이유: 펌웨어는 `Prefer: return=minimal` 로 POST 하고
--         `code == 201` 만 확인한다(firmware/src/main.cpp). BEFORE 트리거가 NULL 을
--         돌려줘도 문(statement)은 성공이라 PostgREST 는 그대로 201 을 준다 —
--         보드는 평소와 똑같이 [OK] 를 찍고 넘어간다. 설령 다른 코드가 오더라도
--         펌웨어는 로그 한 줄만 남기고 다음 주기로 넘어가므로(재시도 루프 없음)
--         어느 쪽이든 수업이 멈추지 않는다.
--       · 측정값은 2초 간격 표본이라 한 개쯤 빠져도 그래프에 영향이 없다.
--
--   ▸ 간격을 1초로 잡은 근거: 2026-07-26 esp32-01 실측 전송 간격은 중앙값 8.3초 ·
--     평균 10.3초 · 최대 45.3초다(설정값 SEND_INTERVAL_MS 2000 은 도달 불가능한
--     하한 — 루프가 전부 블로킹이고 TLS 핸드셰이크가 매 요청 새로 일어난다).
--     1초는 가장 빠른 실측치보다도 한참 아래라 정상 전송이 걸릴 일이 없고,
--     그러면서 초당 수백 행을 밀어넣는 도배는 끊는다.
--     보드가 나중에 논블로킹으로 개선돼 2초 주기를 실제로 달성해도 안전하다.
--
--   ▸ 못 막는 것: 여전히 "남의 방 이름으로 그럴듯한 값 한 개"는 넣을 수 있다.
--     인증이 없으면 보내는 쪽이 누구인지 DB 가 알 수 없다 — 005·006 이 남긴
--     한계와 같다. 이 마이그레이션이 없애는 건 사칭이 아니라 **물량**이다.
--
--   ▸ 사용법: Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--     여러 번 실행해도 안전(멱등)하다. 앱·펌웨어 변경이 필요 없다 —
--     005·006 과 달리 배포 순서를 지킬 것이 없다.
--   ▸ 되돌리기: 파일 맨 아래 롤백 두 줄.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- 보드별 최근 INSERT 시각을 빠르게 찾기 위한 인덱스.
-- (device_id, created_at desc) 인덱스가 schema.sql 에 이미 있어 그대로 쓴다 —
-- 아래 트리거의 max(created_at) 조회가 그 인덱스를 탄다.

create or replace function public.sensor_readings_throttle()
returns trigger
language plpgsql
as $$
declare
  last_at timestamptz;
  min_gap constant interval := interval '1 second';
begin
  select max(created_at) into last_at
    from public.sensor_readings
   where device_id = new.device_id;

  -- 간격보다 빨리 들어왔으면 조용히 버린다 (오류를 던지지 않는다)
  if last_at is not null and (now() - last_at) < min_gap then
    return null;
  end if;

  return new;
end;
$$;

drop trigger if exists sensor_readings_throttle on public.sensor_readings;
create trigger sensor_readings_throttle
  before insert on public.sensor_readings
  for each row execute function public.sensor_readings_throttle();

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 보드: 살아 있는 보드의 측정값이 계속 쌓이는지 — STEP 3 그래프가 평소대로
--      갱신되면 정상 (실측 간격 8초대라 1초 문턱에 걸리지 않는다).
--        select device_id, count(*), max(created_at)
--          from sensor_readings group by device_id order by 3 desc;
--   2) 도배가 막히는지 — 같은 보드로 연달아 두 번 넣어 본다:
--        insert into sensor_readings (device_id, temp) values ('esp32-01', 21);
--        insert into sensor_readings (device_id, temp) values ('esp32-01', 22);
--      → 두 번째는 오류 없이 0 rows 로 끝나고 표에도 안 들어간다.
--   1)이 실패하면(보드 값이 안 쌓이면) 즉시 롤백한다.
--
-- (롤백)
-- drop trigger if exists sensor_readings_throttle on public.sensor_readings;
-- drop function if exists public.sensor_readings_throttle();
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
