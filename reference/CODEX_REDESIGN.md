# 신버전 디자인 입히기 지시문 (초안, 2026-11-03)

> 11/3 주원 결정: 11/1 시안으로 지금 입히고, 11/13 1차 최종이 나오면 바뀐 곳만 다시 맞춘다. 시안 PNG 6장은 `reference/figma-draft1-1101/`에 있다(1차 최종에서 바뀌면 다시 받아 덮어쓴다). `-i`에는 고른 안만 넘긴다.
> 실행: `codex exec "reference/CODEX_REDESIGN.md를 읽고 1단계만 해 줘" -m gpt-6-astra -c model_reasoning_effort="high" -s workspace-write --skip-git-repo-check -C "$PWD" -i <PNG들> < /dev/null`

## 정할 것 (2026-11-03 주원이 정함)

1. 대시보드: A안 / B안 / C안 → [A안] 큰 카드 연두, 진행 중 단계 검정, 완료 단계 연파랑(`dashboard-A.png`)
2. AI 비전 학습: 1안 / 2안 → [1안] 진행 중 단계 검정, 완료 단계 연파랑(`ai-vision-1.png`)
3. 색: 시안대로 연두·검정·파랑으로 바꾼다 / 스마트팜 그린을 유지하고 모양만 따른다 → [시안대로] 연두 #AEF779 · 검정 #1B1C1E · 파랑 #0066FF
4. 글꼴: Pretendard로 바꾼다 / 제목만 Paperlogy 유지 → [전부 Pretendard] `app/fonts/Pretendard-{Regular,Medium,SemiBold,Bold}.woff2`(400·500·600·700)를 Claude가 넣어 둠. Paperlogy는 불러오지 않는다(파일은 보관). 시안 최대 굵기가 700이라 `font-extrabold`는 `font-bold`로 내린다.
5. 범위: 3개 화면 먼저 / 전체 한 번에 → [전체 한 번에] 1단계(3개 화면) 검수 뒤 2단계(나머지 전부)까지 이번에 한다.
6. 배치: 왼쪽 사이드바로 바꾼다 / 위쪽 바 유지 → [사이드바] lg(1024) 이상은 시안처럼 왼쪽 사이드바(폭 242, 로고·방·보드·선생님 확인·퀴즈 / 아래쪽 초기화·선생님 모드·언어), 그 아래 폭은 위쪽 바로 접는다. 지금 위쪽 바(`LabShell`)에 있는 버튼·링크의 이름·동작·`aria-*`는 그대로 옮긴다.
7. STEP 1 날씨 연결(`app/control/weather/page.tsx`): 와이어프레임대로 / 토큰·모양만 → [와이어프레임대로] 색·글꼴·카드는 1차 시안 토큰, 배치는 `figma-draft1-1101/wireframe/wr-weather-*.png`(단계 1/3 왼쪽 설명 카드 + 오른쪽 발급 방법, 3/3 코드 칸 + 오른쪽 「만들어지는 데이터」). 문구·동작·잠금 조건은 그대로 두고 자리만 옮긴다. 2단계에서 한다.
(코드 칸은 고정폭 유지로 정함. 빈칸 `___`과 들여쓰기가 비례폭에서는 어긋난다.)

## 목표

박수민 시안 3개 화면을 신버전에 입힌다. 값과 화면 짝은 `reference/figma-draft1-1101/README.md`, 모양은 같은 폴더 PNG가 정본이다.

- **1단계 (3개 화면)**: `app/control/page.tsx`(대시보드), `app/control/sensor/page.tsx`(IoT 센서 연결), `app/control/transfer/page.tsx`·`charts.tsx`(AI 비전 학습), 공용 `app/control/shared.tsx`, 토큰 `app/globals.css`, 글꼴 `app/layout.tsx`
- **2단계 (전체 적용, 1단계 검수 통과 뒤)**: 나머지 `app/control/*`, `app/learn/*`, `app/t/*`, `app/teacher/*`, `app/k/*`, `app/page.tsx`에 같은 토큰과 컴포넌트 모양을 입힌다. 시안에 없는 화면은 배치를 새로 짜지 말고 토큰·카드·버튼·단계 표시만 맞춘다.

## 방법

1. `app/globals.css`의 `@theme`에 시안 토큰을 새 이름으로 더한다(예: `--color-label-strong`, `--color-bg-alt`, `--color-inverse-bg`, `--color-lime-80`, `--color-primary`). 옛 토큰(g1~g5 등)은 2단계가 끝날 때까지 지우지 않는다.
2. 시안의 컴포넌트 이름을 기준으로 공용 모양을 만든다: `Upper Step / done·cur·todo`, `Callout`, `Task`, `Code / 파일명`(탭 + 코드 줄), `Button / 실행`, `Tip / 한 걸음 더`, `Step Navigation`(이전·다음). 이미 비슷한 공용 컴포넌트가 `shared.tsx`에 있으면 그걸 고친다(새로 만들지 말 것).
3. 카드: 모서리 12, 여백 20, 사이 24, 테두리 오른쪽·아래 1px. 버튼: 모서리 8, 높이 40. 글자 크기·굵기는 README 표 그대로.

## 지킬 것

- **동작은 그대로**: 상태, API 호출, 라우팅, `lib/`, `app/api/`, `supabase/`, 펌웨어는 건드리지 않는다.
- **문구·역할 그대로**: `pick(lang, 한국어, 영어)` 문구, 버튼 이름, `role`, `aria-*`를 바꾸지 않는다. e2e가 여기에 기댄다(예: `getByRole("button", { name: "다음 ›" })`, `getByText("AI 준비 완료")`, `getByRole("status")`).
- **기능색 예외**: 오류·경고 빨강·주황(`--color-red`, `--color-orange`), 코드 오류 표시 `ErrorText`의 빨강, 범주색 `cat-*`는 바꾸지 않는다.
- **코드 칸**: 고정폭 글꼴(`font-mono`) 유지. 바탕은 시안 `Inverse/Background` #1B1C1E, 글자 `Inverse/Label` #F7F7F8로 바꿔도 된다.
- **대비**: 글자 대비 4.5:1 이상(`e2e/a11y.spec.ts`의 axe color-contrast). 연두 #AEF779 위 글자는 검정 계열만, 흰 글자 금지.
- **한글 줄바꿈**: `globals.css` 맨 위 `ko-linebreak` 블록과 `word-break: keep-all`은 지우지 않는다.
- **글꼴 파일**: 샌드박스는 내려받기가 안 되니, Pretendard 파일이 `app/fonts/`에 없으면 멈추고 알린다(Claude가 넣어 줌).
- 하드코딩 색(#hex)은 `globals.css` `@theme` 밖에 새로 쓰지 않는다.
- 다른 파일은 지우지 말 것. git 명령 금지.

## 끝내기 전 스스로 점검

1. `npm run build`와 `npx eslint app` 통과
2. 바꾼 파일 목록과, 파일마다 무엇을 바꿨는지 한 줄
3. `pick(` 문구와 `aria-`·`role` 줄이 diff에서 바뀌지 않았는지 (`git diff`는 Claude가 본다. 너는 바꾸지 않았다고만 확인)
4. 「지킬 것」에서 못 지킨 곳이 있으면 그 이유

## Claude 검수 (Codex 다음)

- `localhost:3140`(launch 설정 `smartfarm-v2`)에서 1440·375 폭으로 찍어 PNG와 나란히 비교
- 브라우저에서 글자 크기·굵기·색·모서리를 `getComputedStyle`로 재서 README 표와 대조
- e2e smoke(3g·13d)와 `a11y.spec.ts`
- 운영 DB에 쓰는 버튼(측정값 보내기, 전원, 초기화, 점수 저장)은 누르지 않는다
- 결함은 번호 매겨 캡처와 함께 2회전으로 되돌린다
