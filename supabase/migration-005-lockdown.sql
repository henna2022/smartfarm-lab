-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 005 — anon 쓰기 잠금 (개발자도구로 남의 방 보드 조작 차단)
--
--   ▸ 무엇을 막나: anon 키는 웹 번들과 펌웨어 바이너리에 들어 있어 사실상 공개다.
--     지금까지는 그 키로 개발자도구에서 아무 방 보드의 LED·환기팬·펌프·LCD·GPIO 를
--     직접 PATCH 할 수 있었다. 이 마이그레이션 뒤에는 **보드가 스스로 하는 리셋만**
--     anon 으로 가능하고, 켜는 쪽 조작은 전부 서버(/api/device)를 거쳐야 한다.
--
--   ▸ 무엇을 못 막나: 인증이 없으므로 "요청한 브라우저가 정말 그 방인지"는 서버도
--     알 수 없다. 학생이 우리 API 에 다른 방 번호를 넣어 보내는 것은 여전히 가능하다
--     (다만 값·핀이 검증되고 요청 수가 제한된다). 방 사칭까지 막으려면 학생별 인증이
--     필요하며, 그건 이 수업의 범위 밖이다.
--
--   ▸ 방식: 정책(policy)이 아니라 BEFORE UPDATE 트리거로 값을 되돌린다.
--     RLS 의 with check 로 하면 PostgREST 의 부분 PATCH 특성 때문에
--     "급수 중에 probe_pin 을 리셋" 같은 동시 상황에서 펌웨어의 자가 리셋이
--     실패해 플래그가 영영 안 풀리는 사고가 난다. 트리거는 오류를 던지지 않고
--     허용되지 않은 변경만 조용히 무시하므로 그런 교착이 생기지 않는다.
--
--   ▸ 적용 순서 (반드시 이 순서)
--       1. EDU_SUPABASE_SERVICE_KEY 를 .env.local 과 Vercel 에 넣는다
--          (Supabase 대시보드 → Project Settings → API → service_role 키.
--           NEXT_PUBLIC_ 접두사를 붙이면 안 된다 — 서버 전용)
--       2. 앱을 배포한다 (쓰기가 /api/device 를 거치는 코드)
--       3. 이 파일을 SQL Editor 에서 Run
--       4. 아래 "검증" 절차로 확인
--     2번을 건너뛰고 3번을 먼저 하면 앱의 제어 버튼이 조용히 먹통이 된다.
--
--   ▸ 되돌리기: 파일 맨 아래 롤백 한 줄. 즉시 원래대로 돌아간다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ anon 은 "끄는 방향"만 쓸 수 있다 ━━━
-- 펌웨어가 anon 으로 하는 쓰기는 두 가지뿐이다 (firmware/src/main.cpp):
--   급수를 마치고  {"pump_on": false}
--   핀 펄스를 마치고 {"probe_pin": null}
-- 그 두 가지는 그대로 통과시키고, 나머지 변경은 값을 되돌려 무시한다.
-- service_role(서버 경유 쓰기)은 이 트리거를 타지 않는다.
create or replace function public.devices_guard_anon()
returns trigger
language plpgsql
as $$
declare
  role_name text := '';
begin
  -- 호출자 역할 판별. 어떤 이유로든 읽지 못하면 '' 로 두고 **그냥 통과시킨다**(fail-open).
  -- 여기서 오류를 던지면 보드의 자가 리셋까지 막혀 수업이 통째로 멈춘다 —
  -- 잠금이 안 걸리는 것보다 나쁜 결과다.
  begin
    role_name := coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role',
      ''
    );
  exception
    when others then role_name := '';
  end;

  if role_name <> 'anon' then
    return new; -- service_role · 대시보드 · psql · 판별 실패 시 그대로
  end if;

  -- 토글·표시 값은 anon 이 바꿀 수 없다 (앱은 /api/device 를 거친다)
  new.led_on   := old.led_on;
  new.fan_on   := old.fan_on;
  new.lcd_name := old.lcd_name;

  -- 1회성 플래그는 "끄는 방향"만 허용 (보드의 자가 리셋)
  if new.pump_on and not old.pump_on then
    new.pump_on := old.pump_on;
  end if;
  if new.probe_pin is not null and new.probe_pin is distinct from old.probe_pin then
    new.probe_pin := old.probe_pin;
  end if;

  return new;
end;
$$;

-- updated_at 갱신 트리거보다 먼저 돌도록 이름을 앞에 둔다
-- (같은 시점 트리거는 이름 오름차순 실행 — 'devices_guard_anon' < 'devices_set_updated_at')
drop trigger if exists devices_guard_anon on public.devices;
create trigger devices_guard_anon
  before update on public.devices
  for each row execute function public.devices_guard_anon();

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후, 교사 테스트 보드 esp32-00 으로)
--   1) 앱: STEP 3 에서 LED 켜기 → 실물 LED 가 켜지고 화면 배지가 바뀐다
--      (서버 경유 → 서비스 키 → 트리거 통과)
--   2) 브라우저 콘솔에서 anon 직접 PATCH 가 무시되는지:
--        await fetch(URL+'/rest/v1/devices?id=eq.esp32-00', {method:'PATCH',
--          headers:{apikey:ANON, Authorization:'Bearer '+ANON,
--                   'Content-Type':'application/json', Prefer:'return=representation'},
--          body:'{"led_on":true}'}).then(r=>r.json())
--      → 응답은 200 이지만 led_on 이 false 그대로면 성공.
--   3) 보드: 물 주기 → 4초 뒤 pump_on 이 스스로 false 로 돌아오는지
--      (자가 리셋이 여전히 되는지 — 여기가 막히면 즉시 롤백)
--
-- (롤백) drop trigger if exists devices_guard_anon on public.devices;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
