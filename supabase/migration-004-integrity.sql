-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 004 — 데이터 무결성·값 안전장치 (권한 구조는 그대로)
--
--   ▸ 배경: anon 키는 웹 번들과 펌웨어 바이너리에 모두 들어 있어 사실상 공개다.
--     인증이 없는 구조라 "누가 어느 방인지"는 DB가 알 수 없다 — 방 격리는
--     이 마이그레이션의 목표가 아니다(그건 migration-005 + 서버 경유 쓰기).
--     여기서는 **누가 쓰든 값 자체가 안전하도록** 제약을 건다.
--   ▸ 정책(policy)·권한(grant)은 건드리지 않는다 → 펌웨어 동작에 영향 없음.
--     펌웨어가 하는 쓰기(sensor_readings INSERT, 자기 행 pump_on=false /
--     probe_pin=null PATCH)는 모두 아래 제약을 자연히 통과한다.
--   ▸ 사용법: Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--     여러 번 실행해도 안전(멱등)하다.
--   ▸ 되돌리기: 파일 맨 아래 롤백 스니펫 참고.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ 1) devices — 값 화이트리스트 ━━━
-- probe_pin: 펌웨어가 이미 화이트리스트 밖 핀을 무시하지만, DB 단에서도 막아
-- 임의 GPIO 번호가 행에 들어오는 것 자체를 없앤다 (앱·펌웨어와 같은 목록).
alter table public.devices drop constraint if exists devices_probe_pin_whitelist;
alter table public.devices add constraint devices_probe_pin_whitelist
  check (probe_pin is null or probe_pin in (18, 19, 23, 26, 27));

-- lcd_name: 1602 LCD 1행(영문·숫자 16자)에 표시할 수 있는 값만.
-- 제약을 걸기 전에 규격 밖 값이 남아 있으면 null 로 정리한다(멱등).
update public.devices
   set lcd_name = null
 where lcd_name is not null
   and lcd_name !~ '^[A-Za-z0-9 ]{1,16}$';

alter table public.devices drop constraint if exists devices_lcd_name_format;
alter table public.devices add constraint devices_lcd_name_format
  check (lcd_name is null or lcd_name ~ '^[A-Za-z0-9 ]{1,16}$');

-- ━━━ 2) sensor_readings — 실재하는 보드의 그럴듯한 값만 ━━━
-- device_id 외래키: 시드된 보드(esp32-00 ~ esp32-16) 외의 이름으로는 행을 못 넣는다.
--   not valid — 이미 쌓인 과거 행은 검사하지 않고, 앞으로 들어오는 행만 막는다
--   (수업 데이터를 지우지 않기 위해. 과거 행까지 검사하려면 맨 아래 VALIDATE 참고)
alter table public.sensor_readings drop constraint if exists sensor_readings_device_fk;
alter table public.sensor_readings add constraint sensor_readings_device_fk
  foreign key (device_id) references public.devices (id)
  on update cascade on delete restrict
  not valid;

-- 측정값 범위 — 센서가 낼 수 없는 값(장난 데이터)이 그래프를 망가뜨리지 않게.
-- 전부 null 허용 (펌웨어가 센서 읽기에 실패하면 null 로 보낸다)
alter table public.sensor_readings drop constraint if exists sensor_readings_plausible;
alter table public.sensor_readings add constraint sensor_readings_plausible
  check (
        (temp is null or temp between -50 and 100)
    and (hum  is null or hum  between 0 and 100)
    and (soil is null or soil between 0 and 100)
  );

-- ━━━ 3) room_scores — 범위 제약 + "최고 기록만 올라간다" ━━━
alter table public.room_scores drop constraint if exists room_scores_val_acc_range;
alter table public.room_scores add constraint room_scores_val_acc_range
  check (val_acc is null or val_acc between 0 and 1);

alter table public.room_scores drop constraint if exists room_scores_samples_range;
alter table public.room_scores add constraint room_scores_samples_range
  check (samples is null or samples >= 0);

-- 낮은 점수로 덮어쓰려는 시도는 조용히 무시하고 기존 기록을 지킨다.
--   ▸ 남의 방 기록을 0으로 만드는 장난을 막는다.
--   ▸ 동시에, 앱의 "읽고 비교한 뒤 쓰기"에 있던 경합(두 탭이 동시에 upsert 하면
--     늦게 도착한 낮은 점수가 최고 기록을 덮어쓰던 문제)도 DB 단에서 사라진다.
--   ▸ 오류를 던지지 않고 값만 되돌린다 — 앱은 그대로 성공 응답을 받고,
--     representation 으로 돌아온 값을 보고 실제 갱신 여부를 판단한다.
create or replace function public.room_scores_keep_best()
returns trigger
language plpgsql
as $$
begin
  if old.val_acc is not null
     and (new.val_acc is null or new.val_acc <= old.val_acc) then
    new.val_acc    := old.val_acc;
    new.samples    := old.samples;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

drop trigger if exists room_scores_keep_best on public.room_scores;
create trigger room_scores_keep_best
  before update on public.room_scores
  for each row execute function public.room_scores_keep_best();

-- ━━━ 4) 삭제 권한 재확인 (실수로 열려 있지 않은지) ━━━
revoke delete on public.sensor_readings from anon;
revoke delete on public.devices         from anon;
revoke delete on public.room_scores     from anon;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- (선택) 과거 행까지 외래키를 검사하고 싶을 때 — 위반 행이 있으면 오류가 난다
-- alter table public.sensor_readings validate constraint sensor_readings_device_fk;
--
-- (롤백) 이 마이그레이션을 통째로 되돌리려면:
-- drop trigger if exists room_scores_keep_best on public.room_scores;
-- drop function if exists public.room_scores_keep_best();
-- alter table public.room_scores     drop constraint if exists room_scores_val_acc_range;
-- alter table public.room_scores     drop constraint if exists room_scores_samples_range;
-- alter table public.sensor_readings drop constraint if exists sensor_readings_plausible;
-- alter table public.sensor_readings drop constraint if exists sensor_readings_device_fk;
-- alter table public.devices         drop constraint if exists devices_lcd_name_format;
-- alter table public.devices         drop constraint if exists devices_probe_pin_whitelist;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
