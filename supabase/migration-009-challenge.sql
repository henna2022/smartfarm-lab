-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 009 — 캡스톤 ③ 「AI 공통 시험」 (class_challenge · challenge_results)
--
--   ▸ 무엇: 선생님이 사진 4~10장과 정답을 올리면(시험 1건), 모든 방이 STEP 2 에서 학습한
--     자기 모델로 같은 사진을 판정해 답안을 낸다. 점수는 맞힘 10 · 판단보류 7 · 틀림 0.
--     가장 최근 시험 하나만 열려 있고, 방마다 첫 답안만 인정한다(정답을 본 뒤 재응시 금지).
--   ▸ 정답은 학생에게 미리 보이면 안 된다 — anon 은 칸 단위로만 읽는다.
--       class_challenge   : id·mode·photos·created_at 만 (answers 는 못 읽음)
--       challenge_results : 점수·맞힘·보류·틀림 수만 (방별 판정 preds·marks 는 못 읽음.
--                           다른 방 판정과 맞고 틀림을 보면 정답을 거꾸로 알아낼 수 있다)
--     쓰기·채점·사진별 통계는 서버(/api/challenge)가 서비스 키로만 한다. 시험 내기는 PIN.
--   ▸ 순서: ① 앱 배포(/api/challenge 가 있는 코드) ② 이 파일을 SQL Editor 에서 Run.
--     순서가 바뀌어도 망가지지 않는다 — 표가 없으면 학생 화면은 「시험이 아직 없어요」,
--     /teacher 는 「표가 아직 없어요」라고 말한다. 여러 번 실행해도 안전(멱등)하다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.class_challenge (
  id         bigint generated always as identity primary key,
  mode       text   not null check (mode in ('leaf', 'ripeness')),
  photos     jsonb  not null,  -- 224×224 JPEG data URL 배열 (4~10장)
  answers    jsonb  not null,  -- 정답 클래스 키 배열 (healthy·diseased / unripe·half·ripe)
  created_at timestamptz not null default now()
);

create table if not exists public.challenge_results (
  challenge_id bigint not null references public.class_challenge (id) on delete cascade,
  room         int    not null check (room between 1 and 15),
  preds        jsonb  not null,  -- [{cls, hold}] 사진 순서대로
  marks        jsonb  not null,  -- ["ok"|"hold"|"wrong"]
  score        int    not null check (score between 0 and 100),
  correct      int    not null,
  held         int    not null,
  wrong        int    not null,
  created_at   timestamptz not null default now(),
  primary key (challenge_id, room)
);

alter table public.class_challenge   enable row level security;
alter table public.challenge_results enable row level security;

drop policy if exists "edu anon select class_challenge" on public.class_challenge;
create policy "edu anon select class_challenge"
  on public.class_challenge for select to anon using (true);
drop policy if exists "edu anon select challenge_results" on public.challenge_results;
create policy "edu anon select challenge_results"
  on public.challenge_results for select to anon using (true);

revoke all on public.class_challenge   from anon;
revoke all on public.challenge_results from anon;
grant select (id, mode, photos, created_at) on public.class_challenge to anon;
grant select (challenge_id, room, score, correct, held, wrong, created_at) on public.challenge_results to anon;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) /teacher 「AI 공통 시험」에서 사진 4장·정답·비밀번호로 시험 내기 → 학생 캡스톤 ③에
--      「시험 시작」이 켜지고, 답안을 내면 /teacher 표에 그 방 점수가 올라온다
--   2) 브라우저 콘솔(anon)로 정답이 안 읽히는지:
--        await fetch(URL+'/rest/v1/class_challenge?select=answers',
--          {headers:{apikey:ANON, Authorization:'Bearer '+ANON}}).then(r=>r.status)
--      → 401 또는 403 이면 성공 (permission denied for column)
--
-- (수업 후 비우기) truncate class_challenge cascade;   — /teacher 「서버 초기화」도 함께 지운다
-- (되돌리기)      drop table if exists public.challenge_results, public.class_challenge;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
