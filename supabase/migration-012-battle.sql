-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 012: 「AI 성능 대결」 순위표 (battle_scores)
--
--   ▸ 무엇: STEP 4 까지 마친 방이 /control/battle 에서 자기 잎 모델·딸기 모델로 앱에 든 같은 시험지
--     (잎 10장·딸기 9장, public/battle)를 풀면, 서버(/api/battle)가 채점해 방마다 최고 점수 한 행을 둔다.
--     점수는 맞힘 10 · 판단보류 7 · 틀림 0. 여러 번 도전할 수 있고 더 높을 때만 바뀐다.
--       score     : 두 시험지 합계(잎 100 + 딸기 90 = 190 만점)
--       leaf_score: 잎 시험지 점수(잎 모델이 없으면 null)
--       ripe_score: 딸기 시험지 점수(딸기 모델이 없으면 null)
--       correct·held·wrong: 그 판의 맞힘·판단보류·틀림 장 수(두 시험지 합)
--       updated_at: 최고 점수를 낸 시각
--   ▸ 정답은 DB 에 없다(앱 서버 파일 app/api/battle/answers.ts). 이 표에는 점수만 있다.
--   ▸ anon 은 읽기도 쓰기도 못한다. 학생 화면·전자칠판은 /api/battle 을 거쳐 읽고, 그 라우트가
--     서비스 키(EDU_SUPABASE_SERVICE_KEY)로만 읽고 쓴다.
--   ▸ 순서: ① 앱 배포(/api/battle 이 있는 코드) ② 이 파일을 SQL Editor 에서 Run.
--     순서가 바뀌어도 망가지지 않는다: 표가 없으면 학생 화면은 점수만 보여 주고 순위에는
--     올리지 않으며, 전자칠판(/teacher/board?view=battle)은 「표가 아직 없어요」라고 말한다.
--   ▸ 여러 번 실행해도 안전(멱등)하다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.battle_scores (
  room       int primary key check (room between 1 and 15),
  score      int not null check (score >= 0),
  leaf_score int check (leaf_score >= 0),
  ripe_score int check (ripe_score >= 0),
  correct    int not null default 0,
  held       int not null default 0,
  wrong      int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.battle_scores enable row level security;
-- 정책을 두지 않는다: anon·authenticated 는 행이 하나도 보이지 않고, 서비스 키만 RLS 를 건너뛴다
revoke all on public.battle_scores from anon, authenticated;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 앱: 한 방에서 자리 코드를 넣고 /control/battle 「대결 시작」 → /teacher/board?view=battle 에
--      그 방 점수가 오른다 (서버 경유 → 서비스 키)
--   2) 브라우저 콘솔(anon)로 표가 안 읽히는지:
--        await fetch(URL+'/rest/v1/battle_scores?select=room',
--          {headers:{apikey:ANON, Authorization:'Bearer '+ANON}}).then(r=>r.status)
--      → 401 또는 403 이면 성공 (permission denied)
--   3) select room, score, leaf_score, ripe_score, updated_at from battle_scores order by score desc;
--
-- (수업 후 비우기) truncate battle_scores;
-- (되돌리기)      drop table if exists public.battle_scores;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
