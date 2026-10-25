-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 008 — 캡스톤 「자동 스마트팜 대결」 순위표 (room_farm_scores)
--
--   ▸ 무엇: 방(1~15)마다 캡스톤 가상 농장 대결 두 판의 마지막 점수를 한 행씩 둔다.
--       disease_score — 병해 대결(가상 7일): 지킨 포기 − 헛걸음 − 전기·가뭄 (0~100)
--       growth_score  — 생육 대결(가상 30일): 가상 순수익(원). 손해면 음수
--     /teacher 의 「자동 스마트팜 대결」 표가 이 표를 읽는다. 보드(펌웨어)는 쓰지 않는다.
--   ▸ 쓰기는 처음부터 서버(/api/farm-score)만 한다 — room_scores 가 migration-006 으로
--     뒤늦게 잠근 것(개발자도구 직접 upsert 차단)을 여기서는 처음부터 잠근 채로 만든다.
--     서버는 점수를 받지 않고 규칙으로 다시 계산해 서비스 키(EDU_SUPABASE_SERVICE_KEY)로 쓴다.
--   ▸ token_hash: 2026-10-18부터 쓰지 않는다(빈 칸으로 둠). 방 확인은 자리 코드 서명 토큰(lib/roomCode.ts)으로 바뀌었다.
--   ▸ 2026-10-17 고침: token_hash·mode 칸·칸 단위 권한 추가. 앞 판을 이미 실행했어도 이 파일을 다시 Run 하면 된다.
--   ▸ 순서: ① 앱 배포(/api/farm-score 가 있는 코드) ② 이 파일을 SQL Editor 에서 Run.
--     순서가 바뀌어도 망가지지 않는다 — 표가 없으면 학생 화면은 점수만 보여 주고
--     조용히 넘어가고, /teacher 는 「표가 아직 없어요」라고 말한다.
--   ▸ 여러 번 실행해도 안전(멱등)하다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.room_farm_scores (
  room          int primary key check (room between 1 and 15),
  disease_score int check (disease_score between 0 and 100),
  growth_score  int check (growth_score between -1000000 and 1000000),
  mode          text check (mode in ('disease', 'ripe')),  -- 모델 모드(잎·익음). 모드가 다르면 순위를 따로 매긴다
  token_hash    text,
  updated_at    timestamptz not null default now()
);
alter table public.room_farm_scores add column if not exists token_hash text;
alter table public.room_farm_scores add column if not exists mode text check (mode in ('disease', 'ripe'));

alter table public.room_farm_scores enable row level security;

drop policy if exists "edu anon select room_farm_scores" on public.room_farm_scores;
create policy "edu anon select room_farm_scores"
  on public.room_farm_scores for select
  to anon
  using (true);

revoke all on public.room_farm_scores from anon;
grant select (room, disease_score, growth_score, mode, updated_at) on public.room_farm_scores to anon;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 앱: 캡스톤에서 병해 대결을 한 번 돌린다 → /teacher 「자동 스마트팜 대결」 표에
--      그 방 점수가 올라온다 (서버 경유 → 서비스 키)
--   2) select room, disease_score, growth_score, updated_at from room_farm_scores order by room;
--
-- (수업 후 비우기) truncate room_farm_scores;   — /teacher 「서버 초기화」도 함께 지운다
-- (되돌리기)      drop table if exists public.room_farm_scores;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
