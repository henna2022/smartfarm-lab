# 3차 시안 수정 회차 (2026-11-07, Claude 브라우저 실측 결과)

> 정본은 그대로 `reference/figma-draft3-1107/`(README.md, sfl3-nodes.json, sfl3-*.png). 「지킬 것」은 `reference/CODEX_DRAFT3.md`와 같다.
> 실측 원자료: `/private/tmp/claude-501/-Users-henna-Desktop/b88ba9b9-fb17-42ed-99b6-8196f7c96f20/scratchpad/qa/`(ai-dom.json, ai-chart.json, iot-dom-pre.json, ai-content.txt, iot-content.txt, cmp-*.png 위=시안·아래=실제, z-*.png 확대 비교). 읽기만 할 것.

## 고칠 것

공용 (app/globals.css, app/control/shared.tsx, app/control/teacherCheck.tsx, app/control/icons.tsx, app/control/stepWizard.tsx)
1. **자간**: 시안은 글자마다 크기의 -2%(12px -0.24, 14px -0.28, 24px -0.48)인데, 지금은 body 16px의 -0.32px가 px로 상속돼 모든 글자가 1~2% 좁다. 글자 요소마다 자기 크기 기준 `-0.02em`이 되게 한다(예: 우선순위 0인 `:where(body *) { letter-spacing: -0.02em }`). 시안이 0%인 곳(「STEP n」 라벨, 파일 탭 글자, 코드·로그, 숫자 칩 등 JSON의 ls 0%)은 0으로.
2. **머리**: 아래 1px 선 없앰(시안에 없음). 부제 「오늘도 한 단계…」 SemiBold 600. 사이드바 가로 구분선 두 줄을 1px 위로(시안 y 79·731).
3. **상위 STEP 알약**(`ProgressBadge`): 「STEP n」 SemiBold 600 자간 0, 이름 자간 0(JSON 확인), 완료 알약 이름 색 Label/Strong #292A2D. 그러면 폭이 시안(127/127/133/101/131 등)과 맞아야 한다.
4. **현재 알약 아래 삼각 꼬리**: 지금 알약 가운데. 시안은 알약 왼쪽 끝에서 시작하는 29.4×19.8 삼각(JSON 위치 그대로).
5. **완료 체크 아이콘**: 하위 단계 카드 마크(24 원) 안 체크는 18 박스, 상위 알약 마크(16 원) 안 체크는 12 박스 크기의 가는 체크(시안 `z-marks.png`, `z-upper.png`). 지금은 크고 굵다.
6. **12px 설명 글자**: 시안 Medium 500인데 400으로 나오는 곳 전부(실행 힌트, 결과 안내·검증 기준, 범례, 차트 제목·읽기 힌트·최종값, Epoch·축 눈금, 코드 주석 줄). 색도 JSON대로: 결과 안내·범례·최종값 #292A2D(지금 #141415), 하위 단계 설명 #292A2D(지금 #37383C).
7. **코드 창 파일 탭**: 신호등과 탭 사이 14(지금 12), 탭 글자 자간 0.
8. **STEP 1 날씨(`app/control/weather/page.tsx`)와 그 밖에 `StepWizard`를 쓰는 화면**: 「단계 n/N」 제목 카드와 그 단계 내용이 아직 따로 떨어진 곳은 AI·IoT 시안처럼 한 흰 카드 안으로 합친다(배지·제목·설명 → 구분선 → 내용). 가능하면 `StepWizard` 쪽에서 공통으로.

AI 비전 (app/control/transfer/*)
9. 코드 창 「다시 실행」 단추 107×28, 아이콘 20(지금 102×30, 22). 실행 바 52, 코드 창 194가 되어야 아래 카드 2px 밀림이 풀린다.
10. 학습 결과: 검증 정확도 칸과 훈련 정확도 사이 세로 구분선(Sub/Normal #E9F4F6, 1×48, 양옆 16). 훈련 정확도·훈련 손실 값 Bold 700(지금 900). 안내 줄 circleInfo 아이콘 20.
11. train_config 코드 줄 구문 색: 키(`"epochs"`, `"learning_rate"`) Dark/Accent #7EC2C8, 값 Dark/Accent Light #B5DFE3, 나머지 흰색, 주석 Assistive. 지금은 textarea 한 색. 입력 칸을 유지하면서(기존 입력 검사·실행 그대로) 같은 글꼴·줄 위치의 색 입힌 겹침 층을 깔고 textarea 글자는 투명 + caret 흰색으로 하는 식. IoT farm.sql이 이미 하는 방식이 있으면 그걸 쓴다.
12. 손실 곡선 Y축 눈금: 시안처럼 0.2 간격 고른 눈금(0·0.2·0.4·0.6·0.8). 최대 손실에 맞춰 0.2(또는 0.1·0.5) 배수로 올림한 위 끝과 고른 눈금. 맨 위 눈금이 데이터에 붙지 않게.
13. 곡선 X축: 눈금 숫자를 2.5px 아래로, 「Epoch」 글자를 눈금 숫자와 같은 줄(시안).
14. 비활성 과제 세그먼트(「딸기 익음 · 3단계 분류」) 글자 #5A5C63 SemiBold 600.

둘러보기 팝업 (app/learn/TourDialog.tsx, tour.module.css)
15. 설명 줄(문장마다 한 줄)에 `text-wrap-style: balance`를 줘서 좁은 폭에서 「직접 학습시켜요.」처럼 한두 어절이 따로 넘어가지 않게.
16. 낮은 화면(1366×768, 1280×720)에서 대화 상자가 화면 밖으로 넘치지 않게: 높이 최대 화면 - 32, 넘치면 그림이 줄어들거나 상자 안에서 스크롤. 단추 줄은 늘 보이게.

e2e
17. 「AI 준비 완료」를 찾는 기대값(e2e/a11y.spec.ts, e2e/smoke.spec.ts)을 시안 문구 「준비 완료」로. 「센서 완료」(이번 작업 전부터 앱에 없던 문구)는 건드리지 않는다.

## 일부러 그대로 두는 것 (고치지 말 것)
- 이전/다음 단추 글자 「이전」「다음」「종료」(AI 시안의 「이전 문제」「다음 평가」는 단계마다 바뀌는 글이라 통일).
- IoT 체험 모드 주황 안내 띠, MAKENEW 로고(IoT 시안에만 빠져 있음), 코드 파일명 .js, 사이드바 아래 메뉴 순서.

## 끝내기 전 점검
1. `npx eslint app` 오류 0, 타입 오류 0(`.next/` 안의 「 3.ts」 같은 iCloud 복제 파일 오류는 무시)
2. 번호별로 고친 파일과 한 줄
3. 못 한 번호와 이유
다른 파일은 지우지 말 것, git 명령 금지.
