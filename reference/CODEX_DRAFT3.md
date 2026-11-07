# 3차 시안(11/7 최종) 입히기 지시문

> 2026-11-07 본인: 「최종 디자인 시안이 나왔으니 그대로 적용해 줘. test 화면도 이걸로.」 본인 규칙: 피그마 시안이 있으면 작은 디테일까지 똑같이, 임의로 바꾸는 것 없이.
> 정본: `reference/figma-draft3-1107/` (README.md 먼저 읽기). 그림 `sfl3-*.png`, 수치 `sfl3-nodes.json`, 자산 `assets/`.
> 브랜치 `feat/figma-draft3`(feat/r1-screens 위). 1차 시안 지시문 `reference/CODEX_REDESIGN.md`의 「지킬 것」도 그대로 유효하다(아래와 다르면 아래가 이긴다).

## 회차

실행할 때 「N회차만 해」라고 받는다. 회차마다 고칠 파일이 정해져 있고, 그 밖은 건드리지 않는다.

### 1회차: 바탕 + 셸 + 공용 모양 + 대시보드
파일: `app/globals.css`, `app/layout.tsx`, `app/control/shared.tsx`, `app/control/teacherCheck.tsx`, `app/control/stepWizard.tsx`, `app/control/stationShell.tsx`, `app/control/page.tsx`, `app/control/displayMaps.ts`(필요하면), 새 파일 `app/control/icons.tsx`, `e2e/*`(문구가 바뀐 곳의 기대값만)

1. **토큰**: README 컬러 시스템을 `@theme`에 시안 이름 그대로 넣는다(예: `--color-primary-normal`, `--color-primary-strong`, `--color-primary-deep`, `--color-sub-normal`, `--color-sub-muted`, `--color-sub-hero`, `--color-fill-normal`, `--color-label-title`·`-strong`·`-menu`·`-subtitle`·`-caption`·`-on-dark`·`-on-primary`, `--color-icon-*`, `--color-disabled-fill`·`-label`·`-line`, `--color-bg-page`, `--color-surface`, `--color-dark-bg`·`-bg-elevated`·`-bg-inset`·`-label`·`-label-assistive`·`-accent`·`-accent-light`). 8% 회색(Fill/Normal, Disabled/Fill)은 시안처럼 반투명 `rgb(112 115 124 / 0.08)`로 둔다.
   그다음 1차 시안 토큰과 옛 별칭(`label-*`, `bg-alt`, `inverse-*`, `primary`, `primary-readable`, `blue-95`, `lime-80`, `lime-95`, `g1`~`g5`, `txt*`, `bg-*`, `brd`, `blue`, `line`, `code-muted`)을 새 토큰으로 다시 잇는다. 그래서 2·3회차 전에도 모든 화면이 틸 팔레트로 바뀌어야 한다. 연두(#AEF779 계열)와 파랑(#0066FF 계열)은 화면에 남지 않게 한다.
   예외(바꾸지 않음): 오류·경고 `red`·`orange`·`warning-bg`·`error-*`, 범주색 `cat-*`, 코드 오류 표시, 수업 안내와 짝인 노란 변수 이름 `code-value`.
2. **글꼴**: `app/fonts/JetBrainsMono-400.woff2`·`-500.woff2`(Claude가 넣어 둠)를 `localFont`로 `--font-mono`에 연결. 코드 칸·학습 로그·파일 탭은 JetBrains Mono 13/150%(파일 이름 12 Medium). IoT farm.sql도 JetBrains Mono로 한다(빈칸 줄 맞춤). `viewport.themeColor`는 Primary/Deep.
3. **아이콘**: `reference/figma-draft3-1107/assets/icons/*.svg`를 `icons.tsx`의 React 컴포넌트로 옮긴다. 박힌 색은 `currentColor`로 바꾸고 크기는 원본(16·20·22·24) 그대로. 시안에 있는 자리는 lucide 대신 이 아이콘을 쓴다. 시안에 없는 상태(예: 대시보드 STEP 1~3 미도달 마크, IoT 01~04 미도달 마크)만 지금 lucide 아이콘을 같은 크기·색 규칙으로 쓴다.
4. **셸(`LabShell`, `.lab-*` CSS)**, 1024px 이상:
   - 사이드바: 펼침 243폭, 접힘 81폭(`sfl3-sidebar-set.png`, JSON `sidebar-set`의 type=Default·type=close). 접기 단추(leftSide 아이콘, 접힘에서는 좌우 뒤집힌 모양)로 오가고 폭 전환은 **260ms**. 접힌 상태는 `safeGet/safeSet`(lib/sim)으로 이 PC에 기억.
   - 위: 로고 단추 「스마트팜 실습실」(Primary/Deep 면, 흰 원 + 글자) → `/control`.
   - 메뉴(위): ① 방·보드 「15번방 · 보드 ESP32-15」 꼴(desktop 아이콘, 활성 면 Sub/Normal, 글자 Primary/Deep) → `/control` ② 「선생님 확인 받기」(squareCheck) = 지금 `TeacherCheckButton` 동작 그대로 ③ 「마무리 퀴즈 도전하기」(medal) → `/control/quiz`.
   - 메뉴(아래, 구분선 위): 「데이터 초기화」(reset) = 지금 대시보드의 「이 방 초기화」 동작·확인창 그대로 / 「선생님 모드 전환」(tune) = 지금 앱에서 선생님 화면으로 가는 주소(신버전 모드면 `/t`, 아니면 `/teacher`) / 「언어 전환」(wholeWord) = `LangToggle` 동작.
   - 지금 사이드바의 「학습 홈」「‹ 뒤로」는 시안에 없으니 뺀다.
   - 머리: 흰 띠 + 아래 선, 높이 95(여백 20). 왼쪽 페이지 제목 24 Bold Label/Title + 부제 「오늘도 한 단계 성장해봐요 뉴뉴님!」 12 Medium Label/Subtitle(영어는 자연스러운 한 줄). 오른쪽 `public/lab/makenew-wordmark.svg`(122×45 그대로).
   - **내용 틀 고정**(디자이너 메모): 머리 안 줄과 본문은 폭 1197(안쪽 여백 20, 카드 폭 1157)로 고정하고 왼쪽 정렬. 창이 넓어져도 늘어나지 않고, 사이드바가 접히면 같은 크기로 왼쪽으로 162 옮겨 간다(같은 260ms). 머리의 흰 띠 배경만 끝까지.
   - 1024px 미만은 지금처럼 위쪽 바로 접히고 내용은 화면 폭에 맞춘다(고정 폭 금지).
5. **공용 모양**:
   - 위쪽 STEP 표시줄(`ProgressBadge`): 흰 카드 안 알약 5개 「STEP 1 날씨 연결 › STEP 2 AI 비전 학습 › STEP 3 IoT 센서 연결 › STEP 4 자동화 › FINAL 최종 성능 대결」, 완료(체크 원)·현재(Primary/Normal 면 흰 글자)·미도달(Disabled) 모양과 현재 알약 아래 작은 삼각 꼬리까지 JSON대로. 지금 정보(방·진행 코드 등 교사용 신호)는 접근성 이름이나 title로 남긴다.
   - 하위 단계 카드(`StepWizard`): 흰 카드 안 정사각에 가까운 카드 줄(AI 10개는 101.5×104 남짓, IoT 4개는 111×104 남짓, JSON 값), 번호 「01」 + 오른쪽 위 마크 + 아래 이름. 상태 색은 README 「단계 상태 조합」. 완료한 카드는 지금처럼 눌러 다시 보기. 미도달 카드는 `aria-disabled="true"`(흐린 글자가 대비 검사에 걸리지 않게).
   - 단계 제목: 「단계 4/10」 배지(Primary/Deep 면 흰 글자) + 16 Bold 제목 + 12 Medium 설명.
   - 이전/다음: 가운데 정렬, 「이전」 흰 바탕 테두리 단추, 「다음」 Primary/Normal 면 흰 글자(크기·모서리 JSON). 글자는 「이전」「다음」, 네 STEP의 마지막 끝 단추는 「종료」(가는 곳은 지금 그대로). 단계별 `nextLabel`이 있으면 그 글자(끝의 › 기호는 뺀다).
   - 코드 창(`CodeCell`·`CodeView` 등 검은 칸 전부): Dark/Background/Normal 면, 모서리 **12**, 위 바(신호등 점 3개 + 파일 탭 Inset 면 모서리 6), 코드 줄, 아래 실행 바(Elevated 면) + 실행 단추(Primary/Normal, play 또는 refresh 아이콘). 구문 색은 Dark/Accent(값·키워드)·Accent Light(키·파일명)·Label Assistive(주석·줄 번호)·Label(본문).
   - 안내 상자(circleInfo, 흰 면 테두리), 「Tip 한 걸음 더」 카드(Tip 배지 = Gradient/Button), 아코디언 줄(Sub/Normal 면 + chevronDown)은 IoT·AI 시안 모양대로 공용으로.
6. **대시보드(`page.tsx`)**: `sfl3-dashboard.png` 배치 그대로.
   - 왼쪽 히어로 카드 323×765: 배경 `public/lab/hero-bg.webp`(cover), 위 「스마트팜 실습실」, 제목 「4단계 데이터 연결로 / 보드가 스스로 판단하게」, 설명 두 줄, 아래 「성능 대결까지」 + 점·막대 진행 + 「n / 4」, 큰 단추 「STEP n 시작하기」(Gradient/Button, 다음 할 STEP으로 이동, 네 STEP을 다 하면 FINAL로). n은 지금 허브의 완료 계산을 쓴다.
   - 오른쪽 위 「실습 현황」: STEP 1~4 + FINAL 카드 5장(이름 「공공데이터 연결」「AI 비전 학습」「IoT 센서 연결」「캡스톤 자동화」「AI 성능 대결」), 상태 규칙 그대로, 누르면 그 화면으로.
   - 오른쪽 아래 왼쪽: 「STEP n」 배지 + 지금 할 STEP 이름 + 설명, 그 STEP의 **실제 하위 단계**를 번호 원 + 줄로 세로 목록(완료·현재·미도달 색, 사이 선). 하위 단계 이름과 진행은 각 화면의 `StepWizard` 이름·저장값(`wizardKey`)과 같아야 한다. 이름 목록을 한 곳(`displayMaps.ts` 등)에 두고 화면과 대시보드가 같이 쓰게 해도 된다. 넘치면 칸 안에서 스크롤.
   - 오른쪽 아래 오른쪽 「만들어지는 데이터」: 칩 「저장 위치 : 이 PC」, 폴더 아이콘 + 지금 STEP의 표 이름, 점선(Sub/Muted) 칸. 비었으면 inbox 아이콘 + 「아직 비어 있어요」, 행이 있으면 지금 대시보드 표 데이터(같은 출처)를 같은 토큰으로 보인다.
   - 지금 대시보드의 방 고르기(구버전 모드), 테스트 모드·저장 공간 배너, 방 초기화 확인창 같은 동작은 그대로 둔다.

### 2회차 A: AI 비전 학습
파일: `app/control/transfer/*`만. `sfl3-ai-vision.png`: STEP 표시줄 → 과제 세그먼트(「잎 질병 · 2가지 분류」/「딸기 익음 · 3단계 분류」, Fill/Normal 트랙 + 흰 손잡이) + 「준비 완료」 + 하위 단계 카드 10개 → 「단계 4/10」 카드(train_config.py 코드 창 + 「다시 실행」, 오른쪽 안내 한 줄 + 아코디언 「슬라이더로 설정」「학습 코드 보기 · train.py」) → 「학습 결과」(검증 정확도 큰 칸 + 훈련 정확도 + 훈련 손실, 오른쪽 안내) → 「학습 곡선」(손실·정확도 두 그래프, 실선 훈련·점선 검증, 범례, 최종값) → 「학습 로그」 어두운 칸(접기 chevron, 마지막 줄 Dark/Accent) → 이전/다음. 숫자는 시안 예시가 아니라 실제 학습 값. 하위 단계 이름은 시안대로(「홀드아웃 평가」 → 「시험 평가」). 다른 단계(견본·사진·진단 등) 화면은 같은 카드·코드 창·버튼 모양으로 맞추고 배치는 지금 그대로.

### 2회차 B: IoT 센서 연결
파일: `app/control/sensor/*`만. `sfl3-iot-sensor.png`: STEP 표시줄 → 하위 단계 카드(체험 모드 01 전원·02 측정 실험·03 이상치 탐정·04 SQL 조회) → 「단계 4/4 내 데이터 SQL로 조회하기」 카드(구분선 아래 「SQL 문장을 직접 타이핑하기」 + 설명, farm.sql 코드 창 + 「실행」, 안내 상자) → 「Tip 한 걸음 더」 카드 → 「이전」「종료」. 실물 키트 모드 화면은 같은 모양 규칙으로 맞추고 배치는 지금 그대로.

### 3회차: 나머지 화면
파일: `app/control/weather/*`, `auto/*`, `battle/*`, `quiz/*`, `app/k/*`, `app/t/*`, `app/teacher/*`, `app/learn/*`, `app/page.tsx`, `app/not-found.tsx`, `app/error.tsx`, `app/global-error.tsx`. 시안에 없는 화면이라 배치는 새로 짜지 않고, 토큰·카드·단추·코드 창·STEP 표시·안내 상자를 1회차 공용 모양으로 맞춘다. 남은 하드코딩 색·연두·파랑·옛 모서리 8 코드 칸을 없앤다.

## 지킬 것

- **동작 그대로**: 상태, 저장 키, API 호출, 라우팅, `lib/`, `app/api/`, `supabase/`, 펌웨어는 건드리지 않는다. 방 토큰·진행 보고(`app/control/layout.tsx`)도 그대로.
- **문구**: 시안에 보이는 자리의 글은 시안대로 바꾸고(영어 짝도 같이), 시안에 없는 자리의 `pick(lang, …)` 문구는 그대로. `role`·`aria-*`는 유지. 바뀐 문구 때문에 깨지는 e2e 기대값만 고친다(테스트 동작은 그대로).
- **대비**: 글자 4.5:1 이상(`e2e/a11y.spec.ts`). 미도달 흐린 글자는 `aria-disabled` 요소 안에만.
- **한글 줄바꿈**: `globals.css` 맨 위 `ko-linebreak` 블록 유지, 짧은 라벨은 한 줄.
- 여백·크기·굵기·자간·모서리·선은 JSON에서 재서 그대로(눈대중 금지). 그림자는 시안에 있을 때만.
- 하드코딩 #hex는 `@theme` 밖에 새로 쓰지 않는다(신호등 점 3색은 `@theme`에 토큰으로).
- 다른 파일은 지우지 말 것. git 명령 금지. 회차 범위 밖 파일 수정 금지(꼭 필요하면 고치지 말고 끝 보고에 적기).

## 끝내기 전 스스로 점검

1. `npm run build`와 `npx eslint app` 통과
2. 바꾼 파일과 파일마다 한 줄 요약
3. 시안과 다르게 한 곳과 이유(JSON 값과 다른 수치, 못 맞춘 모양, 정한 문구)
4. `grep -rniE "lime|#aef779|#0066ff|#005ce6" app` 결과(1회차 이후 0이어야 함, 토큰 정의 줄 제외)
