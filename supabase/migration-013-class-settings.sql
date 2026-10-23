-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 013: 수업 설정 (class_settings) · 「내 AI 성능 검토하기」 제한 시간
--
--   ▸ 무엇: 선생님이 /teacher 「AI 성능 대결」 칸에서 −·+ 로 고른 검토 제한 시간(1분 단위 3~15분)을 한 행에 둔다.
--     학생 화면 /control/battle/tune 이 /api/tune-limit 로 읽어, 그 PC가 검토 화면에 처음 들어온 때부터 잰다.
--       id          : 늘 1 (행 하나만 둔다)
--       tune_minutes: 3~15 (기본 5)
--       updated_at  : 마지막으로 바꾼 시각
--   ▸ anon 은 읽기도 쓰기도 못한다. 읽기·쓰기는 /api/tune-limit 가 서비스 키(EDU_SUPABASE_SERVICE_KEY)로만 하고,
--     쓰기는 선생님 비밀번호(EDU_RESET_PIN, 「실습 데이터 초기화」와 같은 값)를 서버가 확인한 뒤에만 한다.
--   ▸ 순서: ① 앱 배포(/api/tune-limit 가 있는 코드) ② 이 파일을 SQL Editor 에서 Run.
--     순서가 바뀌어도 망가지지 않는다: 표가 없으면 학생 화면은 5분으로 돌고, /teacher 는 「표가 아직 없어요」라고 말한다.
--   ▸ 여러 번 실행해도 안전(멱등)하다. 다시 실행해도 고른 값은 그대로다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.class_settings (
  id           int primary key default 1 check (id = 1),
  tune_minutes int not null default 5 check (tune_minutes between 3 and 15),
  updated_at   timestamptz not null default now()
);

insert into public.class_settings (id) values (1) on conflict (id) do nothing;

-- 예전 판(5 또는 10만 받던 check)을 이미 실행했어도 3~15로 맞춘다
alter table public.class_settings drop constraint if exists class_settings_tune_minutes_check;
alter table public.class_settings add constraint class_settings_tune_minutes_check check (tune_minutes between 3 and 15);

alter table public.class_settings enable row level security;
-- 정책을 두지 않는다: anon·authenticated 는 행이 하나도 보이지 않고, 서비스 키만 RLS 를 건너뛴다
revoke all on public.class_settings from anon, authenticated;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 앱: /teacher 「AI 성능 대결」 칸에서 + 를 다섯 번 눌러 10분으로 하고 비밀번호를 넣어 저장 → 「10분으로 저장했어요」.
--      학생 PC에서 /control/battle/tune 을 처음 열면 남은 시간이 10:00 부터 줄어든다.
--   2) 브라우저 콘솔(anon)로 표가 안 읽히는지:
--        await fetch(URL+'/rest/v1/class_settings?select=id',
--          {headers:{apikey:ANON, Authorization:'Bearer '+ANON}}).then(r=>r.status)
--      → 401 또는 403 이면 성공 (permission denied)
--   3) select id, tune_minutes, updated_at from class_settings;
--
-- (기본값으로)   update class_settings set tune_minutes = 5 where id = 1;
-- (되돌리기)     drop table if exists public.class_settings;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
