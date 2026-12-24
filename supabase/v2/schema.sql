-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 스마트팜 실습실 신버전 스키마 v2 (FRD 부록 4, R3 기관 분리)
--
--   ▸ 새 Supabase 프로젝트의 SQL Editor 에 이 파일 전체를 붙여넣고 Run. 여러 번 실행해도 된다.
--     구버전 교육용 DB(DoctorGreenEdu)에는 실행하지 않는다 — 표 모양이 다르다.
--   ▸ 쓰는 쪽은 셋이다.
--       키트(anon 공개 키)   : 측정값 INSERT, 자기 행 읽기, 펌프·탐구 명령 스스로 끄기
--       선생님(authenticated) : 자기 기관 행 읽기만. 쓰기는 모두 서버 API 를 거친다
--       서버(service_role)    : 전부. 방 토큰·로그인·값 검사는 서버가 한다
--   ▸ 구버전에서 그대로 가져온 규칙: 측정값 시각은 서버 시각, 1초 안 중복 버림, 공개 키는 끄기만,
--     명령 시각(cmd_at), 2분 지난 명령 정리, 측정값 솎기, 최고 점수만 덮어쓰기.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ 1) 기관·사람 ━━━
create table if not exists public.institutions (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[a-z0-9]{3,12}$'),
  name         text not null check (char_length(name) between 1 and 60),
  crop_id      text not null default 'strawberry',
  room_count   int  not null default 25 check (room_count between 1 and 40),
  tune_minutes int  not null default 5  check (tune_minutes between 3 and 15),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- 2026-11 R4: 사전·사후 문항 회차. 「실습 데이터 초기화」 때 1 늘려 같은 날 두 반이 같은 방 번호를 써도 섞이지 않게
alter table public.institutions add column if not exists assess_run int not null default 1 check (assess_run >= 1);
-- 2026-11 수업 판: 선생님이 「수업 현황」에서 고른다. 2 = 2시간판(STEP 2 실험 단계는 강사 시연), 3 = 기본, 4 = 4시간판(심화 단계)
alter table public.institutions add column if not exists class_hours int not null default 3 check (class_hours in (2, 3, 4));

create table if not exists public.operators (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.memberships (
  user_id        uuid not null references auth.users (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  role           text not null check (role in ('admin', 'teacher')),
  created_at     timestamptz not null default now(),
  primary key (user_id, institution_id)
);

create table if not exists public.invitations (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  email          text not null check (email = lower(email) and email like '%_@_%'),
  role           text not null check (role in ('admin', 'teacher')),
  token_hash     text not null unique,
  expires_at     timestamptz not null default now() + interval '7 days',
  accepted_at    timestamptz,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);
-- 기관·이메일마다 기다리는 초대는 하나(다시 초대하면 서버가 옛 초대를 지우고 새로 만든다, FR-R3-04)
create unique index if not exists invitations_pending_idx on public.invitations (institution_id, email) where accepted_at is null;

-- RLS 정책 안에서 memberships 를 다시 읽으면 정책이 자기 자신을 부른다 → security definer 로 한 번에 묻는다
create or replace function public.is_operator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.operators where user_id = auth.uid());
$$;

create or replace function public.is_member(inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where user_id = auth.uid() and institution_id = inst);
$$;

create or replace function public.is_admin_of(inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where user_id = auth.uid() and institution_id = inst and role = 'admin');
$$;

-- 기관 코드는 키트 이름(<기관코드>-NN)과 학생 입장 주소에 박히므로 만든 뒤에는 바꾸지 않는다
create or replace function public.institutions_guard() returns trigger
language plpgsql as $$
begin
  if new.code is distinct from old.code then
    raise exception 'institution code is immutable' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists institutions_guard on public.institutions;
create trigger institutions_guard before update on public.institutions
  for each row execute function public.institutions_guard();

-- 마지막 담당자는 내보낼 수 없다(AD_01, R3 예외 처리). 기관 행을 잠가 두 담당자를 동시에 내보내는 요청도 하나만 통과.
--   기관·계정 삭제로 따라 지워질 때(cascade, 트리거 깊이 2)는 막지 않는다
create or replace function public.memberships_guard() returns trigger
language plpgsql as $$
begin
  if pg_trigger_depth() > 1 or old.role <> 'admin' or (tg_op = 'UPDATE' and new.role = 'admin') then
    return coalesce(new, old);
  end if;
  perform 1 from public.institutions where id = old.institution_id for update;
  if not exists (select 1 from public.memberships
                  where institution_id = old.institution_id and role = 'admin' and user_id <> old.user_id) then
    raise exception 'last admin' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists memberships_guard on public.memberships;
create trigger memberships_guard before delete or update of role on public.memberships
  for each row execute function public.memberships_guard();

-- A-01 선생님 목록(서버 전용). 이메일은 auth.users 에만 있어 PostgREST 로는 못 읽는다
create or replace function public.institution_members(inst uuid)
returns table (user_id uuid, email text, role text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, m.role, m.created_at
    from public.memberships m join auth.users u on u.id = m.user_id
   where m.institution_id = inst order by m.created_at;
$$;

-- 초대 수락(서버 전용). 토큰 해시·만료·이메일이 맞는 기다리는 초대를 한 번만 쓰고 소속을 만든다. 맞는 초대가 없으면 null
create or replace function public.accept_invitation(p_token_hash text, p_user uuid, p_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv public.invitations;
begin
  update public.invitations set accepted_at = now()
   where token_hash = p_token_hash and accepted_at is null and expires_at > now() and email = lower(p_email)
  returning * into inv;
  if inv.id is null then
    return null;
  end if;
  insert into public.memberships (user_id, institution_id, role) values (p_user, inv.institution_id, inv.role)
    on conflict (user_id, institution_id) do nothing;
  return inv.institution_id;
end $$;

-- 방 번호가 그 기관의 방 수 안인가(0 = 시연 방). 서버도 검사하지만 DB 가 마지막으로 막는다(FR-R2-03)
create or replace function public.room_in_range(inst uuid, r int, allow_demo boolean) returns boolean
language sql stable as $$
  select (allow_demo and r = 0) or exists (select 1 from public.institutions where id = inst and r between 1 and room_count);
$$;

-- ━━━ 2) 키트 ━━━
create table if not exists public.devices (
  id             text primary key check (id ~ '^[a-z0-9]{3,12}-[0-9]{2}$'),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int check (room between 0 and 40),           -- null = 예비 키트(아직 방 없음)
  led_on         boolean  not null default false,
  fan_on         boolean  not null default false,
  pump_on        boolean  not null default false,
  lcd_name       text check (lcd_name is null or lcd_name ~ '^[A-Za-z0-9 ]{1,16}$'),
  probe_pin      smallint check (probe_pin is null or probe_pin in (18, 19, 23, 26, 27)),
  cmd_at         timestamptz,
  pump_at        timestamptz,                                 -- 펌프가 돈 명령(물 주기·23번 탐구) 시각. 55초 쿨다운 기준
  auto_on        boolean  not null default false,
  light_th       smallint not null default 40 check (light_th between 0 and 100),
  hum_th         smallint not null default 70 check (hum_th   between 0 and 100),
  soil_th        smallint not null default 40 check (soil_th  between 0 and 100),
  window_open    boolean  not null default false,              -- 창문 서보(자체 키트 GPIO 26) 열기 명령. 자동화 중엔 키트가 팬과 함께 정한다
  pump_run_ms    int not null default 4000 check (pump_run_ms between 1000 and 20000),
  soil_dry_raw   int not null default 2530 check (soil_dry_raw between 0 and 4095),
  soil_wet_raw   int not null default 950  check (soil_wet_raw between 0 and 4095),
  updated_at     timestamptz not null default now(),
  unique (institution_id, room)
);
create index if not exists devices_institution_idx on public.devices (institution_id);
-- 2026-11-08 창문: 그 전에 만든 DB 는 위 create table 이 건너뛰므로 다시 Run 하면 여기서 칸이 생긴다
alter table public.devices add column if not exists window_open boolean not null default false;

-- 한 함수에서 차례대로: ① 이름·방 검사 ② 공개 키는 끄기만 ③ 명령 시각 ④ updated_at
--   (트리거를 여럿 두면 이름 순서로 돌아 읽기 어렵다 — 구버전 migration-005·010·011 을 하나로 합침)
create or replace function public.devices_guard() returns trigger
language plpgsql as $$
declare
  inst_code text;
begin
  if tg_op = 'UPDATE' and current_user = 'anon' then
    -- 키트는 자기 명령을 스스로 끄는 것만(펌프 true→false, 탐구 핀 → null). 나머지 칸은 되돌린다.
    --   이름·기관·방이 그대로라 아래 검사는 필요 없다(anon 은 기관 표를 읽지도 못한다)
    new.id := old.id; new.institution_id := old.institution_id; new.room := old.room;
    new.led_on := old.led_on; new.fan_on := old.fan_on; new.lcd_name := old.lcd_name; new.window_open := old.window_open;
    new.auto_on := old.auto_on; new.light_th := old.light_th; new.hum_th := old.hum_th; new.soil_th := old.soil_th;
    new.pump_run_ms := old.pump_run_ms; new.soil_dry_raw := old.soil_dry_raw; new.soil_wet_raw := old.soil_wet_raw;
    new.cmd_at := old.cmd_at; new.pump_at := old.pump_at;
    if new.pump_on and not old.pump_on then new.pump_on := old.pump_on; end if;
    if new.probe_pin is not null then new.probe_pin := old.probe_pin; end if;
    new.updated_at := now();
    return new;
  end if;

  select code into inst_code from public.institutions where id = new.institution_id;
  if new.id not like inst_code || '-%' then
    raise exception 'device id must start with institution code' using errcode = 'P0001';
  end if;
  if new.room is not null and not public.room_in_range(new.institution_id, new.room, true) then
    raise exception 'room out of range' using errcode = 'P0001';
  end if;

  -- 펌프 명령이 남아 있는 동안 탐구 명령이 시각을 새로 찍으면 묵은 급수 명령이 정리되지 않는다(구버전 migration-010 조건)
  if tg_op = 'UPDATE' and ((new.pump_on and not old.pump_on)
     or (new.probe_pin is not null and new.probe_pin is distinct from old.probe_pin and not old.pump_on)) then
    new.cmd_at := now();
  end if;
  -- 키트는 23번 탐구 펄스도 급수로 센다(firmware). 그래서 쿨다운도 둘을 함께 본다
  if tg_op = 'UPDATE' and ((new.pump_on and not old.pump_on) or (new.probe_pin = 23 and old.probe_pin is distinct from 23)) then
    new.pump_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists devices_guard on public.devices;
create trigger devices_guard before insert or update on public.devices
  for each row execute function public.devices_guard();

-- 키트 인증(P1, PRD 9장): 키트마다 비밀 키. 원문은 발급할 때 한 번만 보여 주고 여기는 SHA-256 해시만 둔다.
--   표를 따로 둔 이유: devices 는 키트(anon)·선생님이 읽으므로 해시 칸이 함께 보이면 안 된다. 이 표는 서버만 읽는다.
--   키가 있는 키트는 v2 키트 API(/api/v2/kit/*)로만 말한다. 공개 키(anon)로는 그 키트 행을 읽지도, 측정값을 넣지도,
--   명령을 끄지도 못한다(아래 kit_* 정책). 키가 없는 키트는 첫 납품 방식(공개 키) 그대로 — 펌웨어를 바꾸는 동안 둘이 함께 돈다
create table if not exists public.kit_keys (
  device_id  text primary key references public.devices (id) on update cascade on delete cascade,
  key_hash   text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create or replace function public.kit_has_key(kit text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.kit_keys where device_id = kit);
$$;

-- 새 키트는 잠긴 채로 생긴다(2026-12-24 보안 점검). 키트 행이 생기는 같은 트랜잭션에서 잠금용 행(0 이 64개)을 넣는다.
--   SHA-256 결과가 이 값이 되는 키는 만들 수 없어 그 키트로는 누구도 인증하지 못하고, 키 행이 있으니 공개 키 경로에서도 빠진다.
--   쓰려면 O-02 에서 키를 발급한다(잠금용 행이 진짜 해시로 바뀐다). 공개 키 방식 펌웨어로 잠시 쓸 때만 그 키트의 잠금용 행을 지운다
create or replace function public.devices_lock_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.kit_keys (device_id, key_hash) values (new.id, repeat('0', 64)) on conflict do nothing;
  return null;
end $$;

drop trigger if exists devices_lock_new on public.devices;
create trigger devices_lock_new after insert on public.devices
  for each row execute function public.devices_lock_new();

-- ━━━ 3) 측정값 ━━━
create table if not exists public.sensor_readings (
  id             bigint generated always as identity primary key,
  device_id      text not null references public.devices (id) on update cascade on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  temp           numeric  check (temp is null or temp between -50 and 100),
  hum            numeric  check (hum  is null or hum  between 0 and 100),
  soil           int      check (soil is null or soil between 0 and 100),
  light          smallint check (light is null or light between 0 and 100),
  led_on         boolean,
  fan_on         boolean,
  pump_ran       boolean,
  created_at     timestamptz not null default now()
);
create index if not exists sensor_readings_device_created_idx on public.sensor_readings (device_id, created_at desc);
create index if not exists sensor_readings_inst_created_idx on public.sensor_readings (institution_id, created_at desc);

-- 키트는 기관을 보내지 않는다. 기관은 devices 에서 채우고, 시각은 서버 시각, 1초 안 중복은 버린다
create or replace function public.sensor_readings_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inst uuid;
  last_at timestamptz;
begin
  select institution_id into inst from public.devices where id = new.device_id;
  if inst is null then
    raise exception 'unknown device' using errcode = 'P0001';
  end if;
  new.institution_id := inst;
  new.created_at := now();
  select max(created_at) into last_at from public.sensor_readings where device_id = new.device_id;
  if last_at is not null and now() - last_at < interval '1 second' then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists sensor_readings_stamp on public.sensor_readings;
create trigger sensor_readings_stamp before insert on public.sensor_readings
  for each row execute function public.sensor_readings_stamp();

-- T-04·T-05 현황·흐름 조회(서버 RPC 전용). 기관 밖 측정값은 집계에 섞이지 않는다
create or replace function public.latest_readings(p_institution uuid)
returns table (device_id text, temp numeric, hum numeric, soil int, light smallint, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (r.device_id) r.device_id, r.temp, r.hum, r.soil, r.light, r.created_at
    from public.sensor_readings r
   where r.institution_id = p_institution
   order by r.device_id, r.created_at desc;
$$;

create or replace function public.reading_series(p_institution uuid, p_since timestamptz, p_bucket_seconds int)
returns table (device_id text, bucket timestamptz, soil numeric, temp numeric, hum numeric, pump_ran boolean)
language sql stable security definer set search_path = public as $$
  select r.device_id,
         to_timestamp(floor(extract(epoch from r.created_at) / p_bucket_seconds) * p_bucket_seconds) as bucket,
         avg(r.soil), avg(r.temp), avg(r.hum), bool_or(r.pump_ran)
    from public.sensor_readings r
   where r.institution_id = p_institution and r.created_at >= p_since
   group by r.device_id, bucket
   order by r.device_id, bucket;
$$;

-- ━━━ 4) 점수 ━━━
create table if not exists public.room_scores (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int  not null check (room between 1 and 40),
  val_acc        real check (val_acc is null or val_acc between 0 and 1),
  samples        int  check (samples is null or samples >= 0),
  updated_at     timestamptz not null default now(),
  primary key (institution_id, room)
);

create table if not exists public.battle_scores (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int not null check (room between 1 and 40),
  score          int not null check (score >= 0),
  leaf_score     int check (leaf_score >= 0),
  ripe_score     int check (ripe_score >= 0),
  correct        int not null default 0,
  held           int not null default 0,
  wrong          int not null default 0,
  updated_at     timestamptz not null default now(),
  primary key (institution_id, room)
);

-- 더 높을 때만 바꾼다. 같거나 낮으면 행 전체를 그대로 둔다(구버전 migration-004 와 같음).
--   표마다 칸 이름이 달라 함수를 둘로 나눈다(plpgsql 은 없는 칸을 읽으면 실행 중에 오류가 난다)
create or replace function public.room_scores_guard() returns trigger
language plpgsql as $$
begin
  if not public.room_in_range(new.institution_id, new.room, false) then
    raise exception 'room out of range' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.val_acc is not null and (new.val_acc is null or new.val_acc <= old.val_acc) then
    return old;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.battle_scores_guard() returns trigger
language plpgsql as $$
begin
  if not public.room_in_range(new.institution_id, new.room, false) then
    raise exception 'room out of range' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.score <= old.score then
    return old;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists room_scores_guard on public.room_scores;
create trigger room_scores_guard before insert or update on public.room_scores
  for each row execute function public.room_scores_guard();
drop trigger if exists battle_scores_guard on public.battle_scores;
create trigger battle_scores_guard before insert or update on public.battle_scores
  for each row execute function public.battle_scores_guard();

-- 학생 진행(K-02·T-04). KST 수업 날짜마다 한 줄, 같은 화면의 보고는 머문 시작 시각을 유지한다
create table if not exists public.room_progress (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int not null check (room between 1 and 40),
  session_date   date not null,
  weather        boolean not null default false,
  ai             boolean not null default false,
  sensor         boolean not null default false,
  auto           boolean not null default false,
  at             text not null check (at in ('hub','weather','ai','sensor','auto','battle','tune','quiz')),
  at_since       timestamptz not null default now(),
  trial          text check (trial is null or trial in ('internet','kit','choice')),
  updated_at     timestamptz not null default now(),
  primary key (institution_id, room, session_date)
);

create or replace function public.room_progress_guard() returns trigger
language plpgsql as $$
begin
  if not public.room_in_range(new.institution_id, new.room, false) then
    raise exception 'room out of range' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    if new.at is distinct from old.at then
      new.at_since := now();
    else
      new.at_since := old.at_since;
    end if;
  end if;
  -- 「선생님 부르기」(2026-12 수업 흐름): 부른 STEP 이 바뀔 때만 부른 시각을 새로 적는다
  if new.help_step is null then
    new.help_at := null;
  elsif tg_op = 'INSERT' or new.help_step is distinct from old.help_step then
    new.help_at := now();
  else
    new.help_at := old.help_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists room_progress_guard on public.room_progress;
create trigger room_progress_guard before insert or update on public.room_progress
  for each row execute function public.room_progress_guard();

-- ━━━ 5) 지표(R4) — 학생 이름·기기 정보는 저장하지 않는다 ━━━
--   사전·사후 문항: 고른 보기 번호(0~3, 4 = 모르겠어요)와 서버가 채점한 맞힌 수만. 회차(run)마다 방·날짜·단계 첫 응답만 남는다
create table if not exists public.assessments (
  id             bigint generated always as identity primary key,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int  not null check (room between 1 and 40),
  session_date   date not null,
  phase          text not null check (phase in ('pre', 'post')),
  answers        jsonb not null,
  correct        int not null check (correct >= 0),
  total          int not null check (total > 0 and correct <= total),
  created_at     timestamptz not null default now()
);
-- 2026-11 R4 구현: 그 전에 만든 DB 는 위 create table 이 건너뛰므로 여기서 칸·고유 키를 바꾼다(다시 Run 해도 됨)
alter table public.assessments add column if not exists run int not null default 1 check (run >= 1);
alter table public.assessments add column if not exists item_set text not null default 'r4-v1' check (item_set ~ '^[a-z0-9-]{1,20}$');
alter table public.assessments drop constraint if exists assessments_institution_id_room_session_date_phase_key;
create unique index if not exists assessments_once_idx on public.assessments (institution_id, room, session_date, run, phase);
alter table public.assessments drop constraint if exists assessments_answers_len;
alter table public.assessments add constraint assessments_answers_len
  check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) = total);

-- ━━━ 5-2) 학습 성장(2026-12, docs/design/learning-growth): 수업 단위(회차)·자리별 과정 기록 — 숫자만, 학생이 친 글자는 없다 ━━━
-- 진행 보고도 회차마다 한 줄. 같은 날 다음 반의 완료율이 앞 반과 섞이지 않게(그 전 DB 는 여기서 칸·기본 키를 바꾼다, 다시 Run 해도 됨)
-- 그 전 진행 줄은 어느 회차인지 알 수 없어 0(회차 모름)으로 두고 회차별 판정·보고에 섞지 않는다. 새 줄은 서버가 회차를 넣는다
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'room_progress' and column_name = 'run') then
    alter table public.room_progress add column run int not null default 0 check (run >= 0);
    alter table public.room_progress alter column run set default 1;
  end if;
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
                  where i.indrelid = 'public.room_progress'::regclass and i.indisprimary and a.attname = 'run') then
    alter table public.room_progress drop constraint room_progress_pkey;
    alter table public.room_progress add primary key (institution_id, room, session_date, run);
  end if;
end $$;

-- 「도움 받기」 힌트를 다 보고도 막힌 자리의 「선생님 부르기」(설계안 14-2 E2). 통과하면 화면이 지운다
alter table public.room_progress add column if not exists help_step text check (help_step is null or help_step in ('weather', 'ai', 'sensor', 'auto'));
alter table public.room_progress add column if not exists help_at timestamptz;

-- 수업 단위(회차): 시작 때의 수업 판을 남겨 나중에 판을 바꿔도 지난 회차 완료율이 그대로. 학급은 학년·반 숫자만(자유 입력 없음)
create table if not exists public.class_runs (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  run            int  not null check (run >= 1),
  session_date   date not null default (now() at time zone 'Asia/Seoul')::date,
  class_hours    int  not null default 3 check (class_hours in (2, 3, 4)),
  grade          smallint check (grade between 1 and 3),
  class_no       smallint check (class_no between 1 and 20),
  started_at     timestamptz not null default now(),
  primary key (institution_id, run)
);

-- 자리·날짜·회차·STEP 마다 한 줄. 시도·막힘·힌트·머문 시간은 학생 PC 가 보낸 참고값, 키트 명령·응답과 완료 시각은 서버·DB 가 센다
create table if not exists public.room_process (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int  not null check (room between 1 and 40),
  session_date   date not null,
  run            int  not null check (run >= 1),
  step           text not null check (step in ('weather', 'ai', 'sensor', 'auto', 'battle', 'quiz')),
  tries          int  not null default 0 check (tries between 0 and 500),
  fails          jsonb not null default '{}' check (jsonb_typeof(fails) = 'object'),
  hints          int  not null default 0 check (hints between 0 and 200),
  active_sec     int  not null default 0 check (active_sec between 0 and 10800),
  kit_sent       int  not null default 0 check (kit_sent between 0 and 500),
  kit_ok         int  not null default 0 check (kit_ok >= 0),
  done_at        timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (institution_id, room, session_date, run, step),
  check (kit_ok <= kit_sent)
);

-- 힌트를 본 뒤 처음 통과한 횟수(설계안 14-3 「도움 뒤 해결」)
alter table public.room_process add column if not exists hint_ok int not null default 0 check (hint_ok between 0 and 200);

-- 챕터 끝 복습 문항(설계안 14-4): 자리·날짜·회차·STEP 마다 첫 응답만. 서버가 채점, 고른 보기 번호(0~3)와 맞힌 수만
create table if not exists public.room_reviews (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int  not null check (room between 1 and 40),
  session_date   date not null,
  run            int  not null check (run >= 1),
  step           text not null check (step in ('weather', 'ai', 'sensor', 'auto')),
  item_set       text not null check (item_set ~ '^[a-z0-9-]{1,20}$'),
  answers        jsonb not null check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) between 1 and 5),
  correct        int  not null check (correct >= 0),
  total          int  not null check (total between 1 and 5 and correct <= total),
  created_at     timestamptz not null default now(),
  primary key (institution_id, room, session_date, run, step)
);

-- 묶음 번호: 응답이 끊겨 같은 묶음을 다시 보내도 한 번만 더한다. 이틀 지나면 지운다
create table if not exists public.process_batches (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  room           int  not null check (room between 1 and 40),
  batch          text not null check (batch ~ '^[A-Za-z0-9_-]{8,40}$'),
  at             timestamptz not null default now(),
  primary key (institution_id, room, batch)
);

create table if not exists public.prep_logs (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  log_date       date not null default (now() at time zone 'Asia/Seoul')::date,
  minutes        int  not null check (minutes between 0 and 600),
  note           text check (note is null or char_length(note) <= 500),
  updated_at     timestamptz not null default now(),
  primary key (institution_id, user_id, log_date)
);
-- 2026-11 R4: 준비시간 항목별 분(교안 읽기·연수·키트·리허설·기타). minutes 는 항목 합(서버가 맞춘다)
alter table public.prep_logs add column if not exists parts jsonb check (parts is null or jsonb_typeof(parts) = 'object');

create table if not exists public.support_logs (
  id             bigint generated always as identity primary key,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  date           date not null,
  minutes        int  not null check (minutes between 0 and 1440),
  kind           text not null check (kind in ('remote', 'visit', 'kit_swap', 'training', 'other')),
  note           text check (note is null or char_length(note) <= 1000),
  cost_krw       int  not null default 0 check (cost_krw >= 0),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);

create table if not exists public.renewal_surveys (
  id             bigint generated always as identity primary key,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  role           text not null check (role in ('admin', 'teacher')),
  intent         int  not null check (intent between 1 and 4),
  reason         text check (reason is null or char_length(reason) <= 1000),
  created_at     timestamptz not null default now()
);

-- ━━━ 6) 공용 요청 제한(NFR-04) — 서버가 여러 대여도 같은 값을 본다 ━━━
create table if not exists public.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  count        int not null default 0,
  primary key (key, window_start)
);

-- 고정 창. 이번 요청까지 센 수가 p_max 를 넘었는가. 세기와 판정이 한 문장이라 동시에 온 요청도 빠짐없이 센다
create or replace function public.rate_limit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  ws timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n int;
begin
  insert into public.rate_limits as r (key, window_start, count) values (p_key, ws, 1)
    on conflict (key, window_start) do update set count = r.count + 1
    returning r.count into n;
  return n > p_max;
end $$;

-- ━━━ 7) 정리 작업(pg_cron) ━━━
create or replace function public.expire_device_commands() returns integer
language sql as $$
  with done as (
    update public.devices set pump_on = false, probe_pin = null, cmd_at = null
     where (pump_on or probe_pin is not null) and coalesce(cmd_at, updated_at) < now() - interval '2 minutes'
    returning 1
  )
  select count(*)::integer from done;
$$;

-- 3시간 넘은 값은 30분 경계의 첫 30초만, 8일 넘으면 지운다. 키트마다 마지막 1행은 남긴다
create or replace function public.prune_sensor_readings() returns integer
language sql as $$
  with gone as (
    delete from public.sensor_readings where id in (
      select r.id from public.sensor_readings r
       where r.created_at < now() - interval '3 hours'
         and (r.created_at < now() - interval '8 days'
              or (mod(extract(epoch from r.created_at)::numeric, 1800) >= 30 and not coalesce(r.pump_ran, false)))  -- 물 준 기록은 8일 남긴다(T-05 7일 흐름)
         and r.created_at < (select max(s.created_at) from public.sensor_readings s where s.device_id = r.device_id)
       limit 500000)
    returning 1
  )
  select count(*)::integer from gone;
$$;

-- 키트를 방에 붙이거나 예비로 뺀다(예비 키트 교체, R5). 한 트랜잭션이라 중간에 실패해도 방이 비지 않는다.
--   방에서 빠지는 키트(옮겨지는 키트의 옛 방 자리, 새 방에 있던 키트)는 자동화·명령을 모두 끈다. 예비로 남은 키트가
--   자동 급수를 계속하거나, 옛 방 학생 명령이 남지 않게
create or replace function public.assign_kit(p_kit text, p_room int) returns void
language plpgsql security definer set search_path = public as $$
declare
  inst uuid;
begin
  select institution_id into inst from public.devices where id = p_kit for update;
  if inst is null then
    raise exception 'unknown kit' using errcode = 'P0002';
  end if;
  update public.devices
     set room = null, auto_on = false, pump_on = false, probe_pin = null, led_on = false, fan_on = false, window_open = false, cmd_at = null
   where institution_id = inst and room = p_room and id <> p_kit;
  update public.devices
     set room = p_room, auto_on = false, pump_on = false, probe_pin = null, led_on = false, fan_on = false, window_open = false, cmd_at = null
   where id = p_kit;
end $$;

-- 「실습 데이터 초기화」가 부른다. 사전·사후 응답은 지우지 않고 다음 반을 위해 회차만 넘긴다
create or replace function public.bump_assess_run(p_institution uuid) returns int
language sql security definer set search_path = public as $$
  with b as (update public.institutions set assess_run = assess_run + 1 where id = p_institution returning id, assess_run, class_hours),
       c as (insert into public.class_runs (institution_id, run, class_hours) select id, assess_run, class_hours from b
             on conflict (institution_id, run) do nothing)
  select assess_run from b;
$$;

-- 학생 PC 묶음 더하기(진행 보고에 실려 온다). 같은 묶음 번호는 한 번만, 값은 0 이상으로 자르고 누적 상한을 넘지 않게,
--   머문 시간은 이 자리 직전 묶음 뒤 실제로 지난 초(처음이면 5분)를 넘지 못한다. 완료 시각은 처음 한 번만 적는다. 서버 전용
create or replace function public.add_room_process(p_institution uuid, p_room int, p_day date, p_run int,
                                                   p_batch text, p_steps jsonb, p_done text[]) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  prev timestamptz;
  budget int := 0;
  k text;
  v jsonb;
  sec int;
  added boolean := true;
begin
  if p_batch is not null then
    select max(at) into prev from public.process_batches where institution_id = p_institution and room = p_room;
    insert into public.process_batches (institution_id, room, batch) values (p_institution, p_room, p_batch) on conflict do nothing;
    added := found;
    budget := least(coalesce(extract(epoch from now() - prev)::int, 300), 900); -- 실제 지난 시간만(묶음마다 덤을 주면 쪼개 보내 늘릴 수 있다)
  end if;
  if added and p_steps is not null then
    for k, v in select * from jsonb_each(p_steps) loop
      continue when k not in ('weather', 'ai', 'sensor', 'auto', 'battle', 'quiz') or jsonb_typeof(v) <> 'object';
      sec := least(greatest(coalesce((v ->> 'sec')::int, 0), 0), budget);
      budget := budget - sec;
      insert into public.room_process (institution_id, room, session_date, run, step) values (p_institution, p_room, p_day, p_run, k)
        on conflict do nothing;
      update public.room_process r set
        tries      = least(r.tries + greatest(coalesce((v ->> 'tries')::int, 0), 0), 500),
        hints      = least(r.hints + greatest(coalesce((v ->> 'hints')::int, 0), 0), 200),
        hint_ok    = least(r.hint_ok + greatest(coalesce((v ->> 'hint_ok')::int, 0), 0), 200),
        active_sec = least(r.active_sec + sec, 10800),
        fails      = coalesce((select jsonb_object_agg(f.key, least(f.n, 500)) from (
                       select x.key, sum(x.n)::int n from (
                         select e.key, (e.value #>> '{}')::int n from jsonb_each(r.fails) e
                         union all
                         select e.key, greatest((e.value #>> '{}')::int, 0) from jsonb_each(coalesce(v -> 'fails', '{}')) e
                          where e.key ~ '^[a-z0-9_]{1,24}$' and jsonb_typeof(e.value) = 'number'
                       ) x group by x.key order by x.key limit 40) f), '{}'),
        updated_at = now()
      where r.institution_id = p_institution and r.room = p_room and r.session_date = p_day and r.run = p_run and r.step = k;
    end loop;
  end if;
  if p_done is not null then
    insert into public.room_process (institution_id, room, session_date, run, step, done_at)
      select p_institution, p_room, p_day, p_run, d, now() from unnest(p_done) d
       where d in ('weather', 'ai', 'sensor', 'auto', 'battle', 'quiz')
      on conflict (institution_id, room, session_date, run, step) do update set done_at = coalesce(room_process.done_at, excluded.done_at);
  end if;
  return added;
end $$;

-- 키트 명령·확인 응답 세기(키트가 공개 키로 직접 끄든 /api/v2/kit 로 끄든 같다). 펌프·탐구 명령만 확인 응답이 있다.
--   명령: cmd_at 이 바뀌며 펌프나 탐구 핀이 켜짐 → kit_sent. 응답: cmd_at 은 그대로 두고 2분 안에 꺼짐 → kit_ok.
--   2분 시한 정리(expire_device_commands)는 cmd_at 을 비우므로 응답으로 세지 않는다. 세다가 실패해도 키트 명령은 막지 않는다
create or replace function public.devices_process() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sent boolean;
  ok boolean;
  r int;
  st text;
  d date := (now() at time zone 'Asia/Seoul')::date;
begin
  if new.room is null or new.room < 1 then return null; end if;
  sent := new.cmd_at is distinct from old.cmd_at and new.cmd_at is not null and (new.pump_on or new.probe_pin is not null);
  ok := new.cmd_at is not null and new.cmd_at = old.cmd_at and now() - new.cmd_at <= interval '2 minutes'
        and ((old.pump_on and not new.pump_on) or (old.probe_pin is not null and new.probe_pin is null))
        and not new.pump_on and new.probe_pin is null;
  if not (sent or ok) then return null; end if;
  begin
    select assess_run into r from public.institutions where id = new.institution_id;
    if ok then
      -- 응답은 답을 아직 못 받은 명령이 있는 STEP 에 센다(명령 뒤 학생이 STEP 4 로 넘어가도 STEP 3 명령의 응답으로)
      select x.step into st from public.room_process x
       where x.institution_id = new.institution_id and x.room = new.room and x.session_date = d and x.run = r and x.kit_ok < x.kit_sent
       order by x.updated_at desc limit 1;
    end if;
    if st is null then
      select case when p.at = 'auto' then 'auto' else 'sensor' end into st from public.room_progress p
       where p.institution_id = new.institution_id and p.room = new.room and p.session_date = d and p.run = r;
    end if;
    insert into public.room_process (institution_id, room, session_date, run, step, kit_sent, kit_ok)
      values (new.institution_id, new.room, d, r, coalesce(st, 'sensor'), case when sent then 1 else 0 end, 0)
      on conflict (institution_id, room, session_date, run, step) do update
        set kit_sent = least(room_process.kit_sent + case when sent then 1 else 0 end, 500),
            kit_ok = least(room_process.kit_ok + case when ok then 1 else 0 end, least(room_process.kit_sent + case when sent then 1 else 0 end, 500)),
            updated_at = now();
  exception when others then
    raise warning 'devices_process: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists devices_process on public.devices;
create trigger devices_process after update on public.devices
  for each row execute function public.devices_process();

-- 학생 사전·사후 응답 보관: 수집한 학년도(3월~이듬해 2월)가 끝나고 1년. 예: 2027학년도 응답은 2029-03-01 에 지운다
create or replace function public.prune_assessments(p_today date default (now() at time zone 'Asia/Seoul')::date) returns integer
language sql as $$
  with gone as (
    delete from public.assessments
     where session_date < make_date(extract(year from p_today - interval '2 months')::int - 1, 3, 1)
    returning 1
  ), proc as (
    -- 과정 기록·회차별 진행·학급 정보도 같은 기한(2026-12 학습 성장). 반환값은 지운 응답 수만 센다
    delete from public.room_process where session_date < make_date(extract(year from p_today - interval '2 months')::int - 1, 3, 1)
  ), rev as (
    delete from public.room_reviews where session_date < make_date(extract(year from p_today - interval '2 months')::int - 1, 3, 1)
  ), prog as (
    delete from public.room_progress where session_date < make_date(extract(year from p_today - interval '2 months')::int - 1, 3, 1)
  ), runs as (
    delete from public.class_runs where session_date < make_date(extract(year from p_today - interval '2 months')::int - 1, 3, 1)
  ), batches as (
    delete from public.process_batches where at < p_today - 2
  )
  select count(*)::integer from gone;
$$;

create or replace function public.prune_rate_limits() returns integer
language sql as $$
  with gone as (delete from public.rate_limits where window_start < now() - interval '1 day' returning 1)
  select count(*)::integer from gone;
$$;

do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('sfl-expire-device-commands', '* * * * *', 'select public.expire_device_commands()');
  perform cron.schedule('sfl-prune-sensor-readings', '30 18-21 * * *', 'select public.prune_sensor_readings()');  -- 03:30~06:30 KST
  perform cron.schedule('sfl-prune-rate-limits', '50 18 * * *', 'select public.prune_rate_limits()');
  perform cron.schedule('sfl-prune-assessments', '10 19 * * *', 'select public.prune_assessments()');  -- 04:10 KST
  perform cron.schedule('sfl-prune-cron-log', '40 18 * * *',
                        $c$delete from cron.job_run_details where end_time < now() - interval '2 days'$c$);
exception when others then
  raise warning 'pg_cron 예약을 걸지 못했습니다: %', sqlerrm;
end $$;

-- ━━━ 8) 권한: 먼저 모두 닫고 필요한 것만 연다 ━━━
--   Supabase 는 public 표를 anon·authenticated 에게 기본으로 열어 두므로 revoke 가 먼저다.
do $$
declare t text;
begin
  foreach t in array array['institutions','operators','memberships','invitations','devices','kit_keys','sensor_readings',
                           'room_scores','battle_scores','room_progress','assessments','prep_logs','support_logs','renewal_surveys','rate_limits',
                           'class_runs','room_process','process_batches','room_reviews']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

drop function if exists public.rate_limit(text, int, int, boolean);
revoke all on function public.rate_limit(text, int, int) from public, anon, authenticated;
revoke all on function public.expire_device_commands() from public, anon, authenticated;
revoke all on function public.prune_sensor_readings() from public, anon, authenticated;
revoke all on function public.prune_rate_limits() from public, anon, authenticated;
revoke all on function public.assign_kit(text, int) from public, anon, authenticated;
revoke all on function public.bump_assess_run(uuid) from public, anon, authenticated;
revoke all on function public.prune_assessments(date) from public, anon, authenticated;
grant execute on function public.bump_assess_run(uuid) to service_role;
revoke all on function public.add_room_process(uuid, int, date, int, text, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.add_room_process(uuid, int, date, int, text, jsonb, text[]) to service_role;
revoke all on function public.devices_process() from public, anon, authenticated;
revoke all on function public.devices_lock_new() from public, anon, authenticated;
revoke all on function public.institution_members(uuid) from public, anon, authenticated;
revoke all on function public.accept_invitation(text, uuid, text) from public, anon, authenticated;
revoke all on function public.latest_readings(uuid) from public, anon, authenticated;
revoke all on function public.reading_series(uuid, timestamptz, int) from public, anon, authenticated;
grant execute on function public.latest_readings(uuid), public.reading_series(uuid, timestamptz, int) to service_role;

-- 키트(anon): 측정값 INSERT, devices 읽기, 명령 끄기. 키가 없는 키트만(키트 인증 P1). 키 없는 키트끼리는 서로의
--   명령 상태가 보이는 것이 알려진 한계로 남는다(부록 4-3) — 키를 발급하면 그 키트는 공개 키 목록에서 빠진다
grant insert (device_id, temp, hum, soil, light, led_on, fan_on, pump_ran) on public.sensor_readings to anon;
grant select on public.devices to anon;
grant update (pump_on, probe_pin) on public.devices to anon;

-- 선생님(authenticated): 자기 기관 읽기만. 쓰기는 전부 서버 API(서비스 키)가 한다.
--   사전·사후 문항 응답(assessments)은 읽기도 열지 않는다(2026-11-21). 원본을 직접 읽으면 서버 요약의 「5쌍 미만은 숨김」을
--   건너뛰어 방 번호별 답을 볼 수 있다. 준비 메모·설문 직접 쓰기도 닫는다. 서버의 횟수 제한·「minutes = parts 합」 규칙을 건너뛰는 길이었다.
--   앞의 「모두 닫기」가 옛 권한을 거두므로 예전 DB 도 이 파일을 다시 Run 하면 닫힌다
grant select on public.institutions, public.memberships, public.operators, public.devices, public.sensor_readings,
                public.room_scores, public.battle_scores, public.room_progress, public.prep_logs, public.renewal_surveys
  to authenticated;
-- 사전·사후 응답 원본·과정 기록은 선생님도 직접 못 읽는다(2026-12-16 본인 결정 D2). 서버 API 가 자리별 카드·집계로만 보여 준다
grant select on public.support_logs to authenticated;

drop policy if exists kit_insert on public.sensor_readings;
create policy kit_insert on public.sensor_readings for insert to anon with check (not public.kit_has_key(device_id));
drop policy if exists kit_select on public.devices;
create policy kit_select on public.devices for select to anon using (not public.kit_has_key(id));
drop policy if exists kit_update on public.devices;
create policy kit_update on public.devices for update to anon using (not public.kit_has_key(id)) with check (true);

drop policy if exists member_select on public.institutions;
create policy member_select on public.institutions for select to authenticated using (public.is_member(id) or public.is_operator());
drop policy if exists self_select on public.operators;
create policy self_select on public.operators for select to authenticated using (user_id = auth.uid());
drop policy if exists member_select on public.memberships;
create policy member_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_admin_of(institution_id) or public.is_operator());

do $$
declare t text;
begin
  foreach t in array array['devices','sensor_readings','room_scores','battle_scores','room_progress']
  loop
    execute format('drop policy if exists member_select on public.%I', t);
    execute format('create policy member_select on public.%I for select to authenticated using (public.is_member(institution_id) or public.is_operator())', t);
  end loop;
end $$;

drop policy if exists member_select on public.assessments; -- 2026-11-21 전에 만든 DB 에 남은 읽기 정책

-- 준비 메모·학기 말 설문은 본인과 운영자만 읽는다(2026-11-11). 같은 기관 동료의 메모·갱신 의향은 보이지 않는다.
--   그 전에 만든 DB 에는 기관 전체 읽기(member_select)가 남아 있어 먼저 지운다. 서버 API 는 서비스 키로 본인 행만 읽는다
do $$
declare t text;
begin
  foreach t in array array['prep_logs','renewal_surveys']
  loop
    execute format('drop policy if exists member_select on public.%I', t);
    execute format('drop policy if exists self_select on public.%I', t);
    execute format('create policy self_select on public.%I for select to authenticated using ((user_id = auth.uid() and public.is_member(institution_id)) or public.is_operator())', t);
  end loop;
end $$;

-- 2026-11-21 전에 만든 DB 에 남은 직접 쓰기 정책을 지운다(쓰기는 서버만)
drop policy if exists self_insert on public.prep_logs;
drop policy if exists self_update on public.prep_logs;
drop policy if exists self_insert on public.renewal_surveys;
drop policy if exists operator_select on public.support_logs;
create policy operator_select on public.support_logs for select to authenticated using (public.is_operator());
