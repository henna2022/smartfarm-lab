# 새 기관 납품 시 리브랜딩 절차

기관 고유 브랜딩(기관명·배포 주소·로고)은 저장소 전체에 흩어져 있지 않고
루트 `branding.config.json` 한 곳에 모여 있다. 앱 헤더 로고는 `lib/branding.ts`
를 거쳐 이 값을 그대로 쓴다(`app/control/shared.tsx`). 문서·덱처럼 앱 빌드에
포함되지 않는 파일들은 `scripts/rebrand.mjs` 로 한 번에 치환한다.

## 절차

1. `branding.config.json` 을 새 기관 값으로 수정한다.
   ```json
   {
     "institutionName": "새 기관명",
     "deployUrl": "새기관-도메인.vercel.app",
     "appLogo": { "src": "/새로고파일.png", "width": 0, "height": 0 }
   }
   ```
   `appLogo.width`/`height` 는 실제 로고 원본 픽셀 크기로 채운다(Next.js
   `<Image>` 가 레이아웃 시프트 방지에 쓴다).

2. `node scripts/rebrand.mjs --dry` 로 먼저 확인한다. 파일별 치환 건수만
   출력되고 아무것도 쓰지 않는다. 건수가 기대와 다르면(0건인데 값이 바뀌었다면
   등) 여기서 멈추고 원인을 확인한다.

3. 이상 없으면 `node scripts/rebrand.mjs` 로 실제 치환을 실행한다.

4. 수동 후속 작업 — 스크립트가 손대지 않는 것들:
   - ① 로고 파일 교체 2곳: `public/<appLogo.src>` (앱 헤더),
     `deck/assets/img/museum-logo.png` (사용설명서·덱). 교체 후
     `branding.config.json` 의 `appLogo.width`/`height` 를 새 파일의 실제
     크기로 다시 맞춘다.
   - ② QR 인쇄물 재생성: `docs/스마트팜실습실_QR*.{png,pdf}` (새 배포 주소로).
   - ③ 이진 배부물(docx·pptx·pdf) 재생성 — 원본 스크립트로 다시 렌더링한다.
   - ④ 펌웨어 LCD 타이틀: `firmware/include/config_edu.h` 의 `LCD_TITLE`.
   - ⑤ e2e 허용 목록: `e2e/smoke.spec.ts` 의 영어 모드 「남은 한국어 없음」
     검사 `ALLOWED` 목록에 기관명이 고유명사로 들어 있다(`서울로봇인공지능과학관`
     검색). 새 기관명으로 바꿔야 e2e 가 통과한다.
   - ⑥ `docs/reports`·`docs/design` 은 과거 기록이므로 치환하지 않는다
     (당시 기관·주소를 그대로 남겨 두는 것이 맞다).

5. 검증
   - `npm run lint`
   - `npm run build`
   - 앱을 띄워 헤더 로고와 alt 텍스트가 새 기관 값으로 보이는지 눈으로 확인.

## Vercel 배포

기관마다 별도 Vercel 프로젝트 + 별도 도메인으로 배포한다(주소를 공유하지
않는다). 환경변수는 `.env.local.example` 을 참고해 새 프로젝트에 새로
설정한다 — 특히 교육용 Supabase 프로젝트와 `EDU_RESET_PIN` 은 기관마다 새로
발급/설정해야 하며, 이전 기관의 값을 재사용하지 않는다.

## 한계 — 재실행은 1회용

`scripts/rebrand.mjs` 는 "저장소 출하 시 기본값 → 새 값" 1회 치환만
가정한다. 이미 한 번 리브랜딩을 마친 저장소에 대고 다시 실행해도(기관을
재배정하거나 실수를 되돌리려는 경우) 파일 안에 더 이상 출하 기본값이 남아
있지 않으므로 치환이 일어나지 않는다. 다시 실행해야 한다면 먼저
`git checkout -- <대상 파일들>` 등으로 출하 기본값 상태를 복원한 뒤 절차를
처음부터 다시 밟는다.

## 선택 — 날씨 수업 폴백 지역 교체

`app/control/weather/page.tsx` 의 `REGIONS` 배열에는 "양평"이 들어 있다.
이는 스마트팜 실습실 개발 과정에서 협업한 지역이라 예시로 넣어 둔 것으로,
브랜딩 값과는 무관하게 남아 있어도 동작에 문제는 없다. 새 기관 수업에
맞춰 지역 목록을 바꾸고 싶다면 이 배열만 직접 수정하면 된다(자동 치환
대상 아님).
