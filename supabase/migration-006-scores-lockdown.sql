-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 마이그레이션 006 — 리더보드 anon 쓰기 잠금 (개발자도구로 점수 조작 차단)
--
--   ▸ 무엇을 막나: anon 키는 웹 번들에 들어 있어 사실상 공개다. 지금까지는 그
--     키로 개발자도구에서 room_scores 를 직접 upsert 할 수 있었다 — 학습을 한
--     번도 하지 않고 내 방을 100% 로 올리거나, 반 전체 방을 100% 로 채워
--     리더보드를 통째로 무의미하게 만드는 것이 한 줄이면 됐다.
--     migration-004 의 keep-best 트리거는 "낮추는 갱신"만 막아서 이 방향을
--     전혀 막지 못한다 (올리는 쪽은 언제나 통과한다).
--     이 마이그레이션 뒤에는 점수 쓰기가 전부 서버(/api/score)를 거쳐야 한다.
--
--   ▸ 무엇을 못 막나: 인증이 없으므로 "요청한 브라우저가 정말 그 방인지"는
--     서버도 알 수 없다. 학생이 우리 API 에 다른 방 번호를 넣어 보내는 것은
--     여전히 가능하다 (다만 값이 검증되고 요청 수가 제한된다).
--     방 사칭까지 막으려면 학생별 인증이 필요하며, 그건 이 수업의 범위 밖이다.
--     migration-005 가 devices 에 대해 남긴 한계와 정확히 같다.
--
--   ▸ 읽기는 그대로 열어 둔다 — /teacher 리더보드가 브라우저에서 직접 select
--     한다. 막을 이유도 없고, 막으면 교사 화면이 죽는다.
--
--   ▸ devices(005)와 달리 트리거가 아니라 권한 회수로 끝낸다. 펌웨어는
--     room_scores 를 쓰지 않으므로(웹 전용 테이블), 자가 리셋이 막혀 교착이
--     생길 여지가 없다.
--
--   ▸ 적용 순서 (반드시 이 순서)
--       1. EDU_SUPABASE_SERVICE_KEY 를 .env.local 과 Vercel 에 넣는다
--          (005 를 이미 적용했다면 들어가 있다)
--       2. 앱을 배포한다 (점수 쓰기가 /api/score 를 거치는 코드)
--       3. 이 파일을 SQL Editor 에서 Run
--       4. 아래 "검증" 절차로 확인
--     2번을 건너뛰고 3번을 먼저 하면 학생 화면의 "새 기록" 표시가 조용히
--     사라진다 (오류창은 안 뜬다 — 리더보드 실패는 수업을 멈추지 않는 쪽으로
--     설계돼 있다). 서비스 키가 없는 배포에서 3번만 실행해도 같은 결과다.
--
--   ▸ 되돌리기: 파일 맨 아래 롤백 스니펫. 즉시 원래대로 돌아간다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- ━━━ 1) anon 쓰기 정책 제거 (select 정책만 남긴다) ━━━
drop policy if exists "edu anon insert room_scores" on public.room_scores;
drop policy if exists "edu anon update room_scores" on public.room_scores;

-- select 는 그대로 유지 — 없으면 다시 만든다 (멱등)
drop policy if exists "edu anon select room_scores" on public.room_scores;
create policy "edu anon select room_scores"
  on public.room_scores for select
  to anon
  using (true);

-- ━━━ 2) 테이블 권한도 회수 (RLS 와 별개 층) ━━━
-- 정책만 지우고 grant 를 남겨 두면, 정책이 실수로 다시 열릴 때 곧바로 쓰기가 된다.
revoke insert, update, delete on public.room_scores from anon;
grant  select on public.room_scores to anon;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 검증 (적용 직후)
--   1) 앱: 한 방에서 STEP 2 홀드아웃 평가를 끝까지 → "새 기록" 표시가 뜨고
--      /teacher 리더보드에 그 방 점수가 올라온다 (서버 경유 → 서비스 키)
--   2) /teacher: 리더보드 표가 그대로 보인다 (anon select 유지 확인)
--   3) 브라우저 콘솔에서 anon 직접 쓰기가 막히는지:
--        await fetch(URL+'/rest/v1/room_scores', {method:'POST',
--          headers:{apikey:ANON, Authorization:'Bearer '+ANON,
--                   'Content-Type':'application/json',
--                   Prefer:'resolution=merge-duplicates,return=representation'},
--          body:'[{"room":1,"val_acc":1}]'}).then(r=>r.status)
--      → 401 또는 403 이면 성공. 200/201 이면 잠기지 않은 것이다.
--   1)이 실패하면 서비스 키가 배포에 없다는 뜻이다 — 롤백하고 키부터 넣는다.
--
-- (롤백)
-- create policy "edu anon insert room_scores"
--   on public.room_scores for insert to anon with check (true);
-- create policy "edu anon update room_scores"
--   on public.room_scores for update to anon using (true) with check (true);
-- grant insert, update on public.room_scores to anon;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
