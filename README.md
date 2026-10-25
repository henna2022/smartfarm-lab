# 스마트팜 실습실 (smartfarm-lab)

중고등학생 대상 키트 교육 프로그램 **스마트팜 실습실**. 2024년 아이디어를 바탕으로 2026년에 발전시킨 학교·기관 수업과 개인 학습용 웹앱입니다.
학생이 날씨·AI 비전·IoT 센서를 한 단계씩 "연결"하고, STEP 4에서 보드가 기준값대로 스스로 움직이게 한 뒤 AI 성능 대결로 마무리하는 체험형 웹앱입니다.

- 배포: https://doctor-green-edu.vercel.app (이번 변경의 루트는 개인 학습 홈, 학교 수업은 `/control`; 운영 배포는 별도)
- 방 번호 1~15. 진행 상태는 브라우저 localStorage(저장이 제한된 학교 PC에서는 세션 메모리 폴백 + 경고 배너), 학습한 모델은 IndexedDB, 실물 보드의 측정값·제어 상태는 교육용 Supabase에 있습니다
- **한/영 전환**: 모든 화면 헤더의 언어 토글 또는 `?lang=en`(1회 소비 후 주소에서 사라짐, localStorage `dg_lang`에 기억). 기본은 한국어. **저장 데이터 값(진단 라벨·카메라 노트 등)은 언어와 무관하게 한국어로 고정**되고 화면 표시만 바뀝니다. e2e가 한국어 원문을 byte 단위로 단언하므로 한국어 카피를 고칠 때는 e2e도 함께 봐야 합니다. 패턴·API는 [`lib/lang.ts`](lib/lang.ts) 상단 주석 참고


## 개인 학습 (2026-10-25)

- `/`: 입문·초보·고급 학습 홈. 각 과정 3개씩, 총 9개 미션.
- `/learn/kit`: 구성품·배선·센서 단위 준비 체크리스트와 농장 이름. 실제 기기 연결 확인이 아니다.
- `/learn/kit-intro`, `/learn/sensors`, `/learn/light`: 입력·판단·출력, 공기/흙 수분 구분, LED 조건문.
- `/learn/weather`, `/learn/rules`, `/learn/data`: 관측/예보/결측, 급수 대기·횟수 제한, 평균과 %p 변화.
- `/learn/ai`, `/learn/confidence`, `/learn/capstone`: **실제 브라우저 전이학습**(학습 24장·검증 8장), 점수 해석, 세 규칙의 종합 실험.
- `/learn/journal`: 관찰 기록, 새로고침 복원, JSON 내보내기. `smartfarm_personal_v1` 키로 학교 방 데이터와 분리한다. 최근 100개 기록을 보관하며 계정·기기 간 동기화와 가져오기는 미구현이다.

완료 조건은 실험 활동 확인 + 개념 문제 정답 + 관찰 노트 10자 이상이다. 난이도는 잠그지 않아 필요한 미션을 자유롭게 고를 수 있다. 개인 UI는 한국어이며 기존 학교 화면의 한영 전환은 유지한다. 실제 AI 분류기는 페이지 안에서 사용한 뒤 해제하며 결과만 노트에 보관한다. 나머지 환경 실험의 센서값·날씨는 **명시된 예제/시뮬레이션**이다.

**개인 실물 키트 등록·소유권 인증·가정 WiFi 설정은 아직 구현되지 않았다.** 개인 미션은 학교 공용 보드의 제어 API를 호출하지 않는다. 학교 수업의 실제 보드 연결은 기존 `/control` 경로를 사용한다. 개인 실물 판매 전 과제와 경쟁 제품 UI 조사 근거는 [`제품 검토 보고서`](docs/reports/2026-10-25-product-audit.md)를 참고한다.

```bash
npm run dev -- --hostname 127.0.0.1   # http://127.0.0.1:3000
E2E_BASE_URL=http://127.0.0.1:3000 npx playwright test e2e/personal-learning.spec.ts e2e/science-regression.spec.ts
```

이 환경에서 Turbopack CSS 컴파일 작업이 과도하게 생성되어, 개발·빌드 스크립트는 검증한 webpack 실행을 기본으로 사용한다.

## 구조

개인 학습(`/`, `/learn/*`)은 **작물 선택 → 학습 화면** 순서로 시작합니다. 잎채소(상추·청경채), 허브(바질·민트), 열매 식물(딸기·방울토마토), 새싹·콩류(무순·강낭콩)의 4분류·8종을 직접 그린 SVG로 표시합니다. 잎과 줄기가 있는 모종을 준비하는 것이 제품의 사용 조건입니다. 성장 상태 확인·사진 분석 단계는 없으며, 새 작물은 `growing` 상태로 시작합니다. 선택은 `smartfarm_personal_v1.plant`에 저장합니다. 「작물 변경」에서 바꿔도 기존 미션·노트·초안은 유지합니다. 구매 인증 기능은 없으며 개인 학습 경로와 단체 수업 경로로 사용 방식을 구분합니다.

학교·기관(`/control/*`)은 **방 번호 → 실습 허브**로 바로 진입합니다. 학생에게 작물 선택·변경 화면을 표시하지 않습니다. 납품 작물은 Vercel 빌드 환경변수 `NEXT_PUBLIC_CLASSROOM_CROP_ID`와 `NEXT_PUBLIC_CLASSROOM_GROWTH_STAGE`로 지정합니다. 기본은 `strawberry` / `unknown`입니다. 변경 후 재배포해야 하며, 이전 브라우저 선택이나 방 초기화가 납품 설정을 바꾸지 않습니다. 허용되지 않는 작물·단계 조합은 설정 오류로 처리합니다.

작물 정의와 수업 연결은 [`lib/crops.ts`](lib/crops.ts), 개인용 선택 화면은 [`app/learn/PlantSetup.tsx`](app/learn/PlantSetup.tsx), SVG 원본은 [`app/components/CropIllustration.tsx`](app/components/CropIllustration.tsx), 납품 설정은 [`lib/classroom.ts`](lib/classroom.ts)에 있습니다. 기존 딸기 AI 수업을 유지하며 나머지 7종은 딸기 예제로 학습하고, 그 결과가 선택한 작물의 진단이 아님을 안내합니다. 작물 선택은 급수 임계값을 변경하지 않습니다. 새 AI 수업을 연결하려면 종별 사진·클래스·모델 저장 구분·평가 문제·수업 화면을 함께 구현해야 합니다.

### 별도 Vercel 프로젝트

새 GitHub 저장소를 Import하고 프레임워크 `Next.js`, 루트 디렉터리 `.`, 빌드 명령 `npm run build`를 사용합니다. 기존 `.vercel` 연결 파일이나 `.env.local`을 복사하지 않습니다. 필요한 서버 환경변수는 `.env.local.example`을 참고해 새 프로젝트에 직접 등록합니다. 개인 학습은 브라우저에서 동작하며, 실제 학교 키트·DB 연결은 해당 납품 환경의 서버 설정이 필요합니다. 납품 예: `NEXT_PUBLIC_CLASSROOM_CROP_ID=basil`, `NEXT_PUBLIC_CLASSROOM_GROWTH_STAGE=seedling`. 작물 ID는 `lettuce`, `bok-choy`, `basil`, `mint`, `strawberry`, `cherry-tomato`, `radish-sprouts`, `kidney-bean`입니다.

`/control` 실습실은 4개 STEP + AI 성능 대결 + 마무리 활동으로 구성됩니다(2026-10-21 개편: 옛 STEP 4 카메라와 캡스톤 `/control/app`은 없앰).

| 단계 | 내용 | 동작 방식 |
|---|---|---|
| STEP 1 | 공공데이터 날씨 연결 | **실제 기상청 초단기실황 API** 호출. 서버 보관 키(`KMA_SERVICE_KEY`)를 쓰고, 키/네트워크 문제 시 🧪 체험 모드(시뮬레이션 날씨)로 폴백 |
| STEP 2 | AI 전이학습 (`/control/transfer`) | **브라우저 안 실제 전이학습**. 잎 질병·딸기 익음 두 모델, MobileNet v2 셀프호스팅 + dense 헤드 `model.fit()`, 학습한 모델은 방·모드별 IndexedDB에 저장. 선택한 모델만으로 카메라 판정(`camera_frames`, 촬영당 1행). 한 모델의 학습·평가·판정만으로 STEP 2 완료; 다른 모드는 별도로 진행 가능 |
| STEP 3 | IoT 센서 연결 | **실물 ESP32 보드**. 교육용 Supabase로 실측값 수신, SQL 콘솔(LCD 이름·GPIO 탐구), LED·환기팬·펌프 원격 제어. 보드가 없거나 응답이 없으면 체험 모드로 폴백 |
| STEP 4 | 미니 캡스톤 자동화 (`/control/auto`) | 기준값 세 개(밝기·습도·흙 수분)와 자동화 스위치를 `/api/device`로 저장하면 **보드가 스스로** LED·환기팬·펌프를 켠다(펌웨어 autoStep). 보드가 조용하면 같은 규칙(`lib/automation.ts` decide)의 체험 모드 |
| AI 성능 대결 | `/control/battle`. 4 STEP이 모두 연결돼야 열린다(테스트 모드 예외). 내 잎·딸기 모델이 같은 시험지(잎 10·딸기 9장)를 풀고 판정만 보내면 서버가 채점해 방별 최고 점수 순위를 남긴다(190점 만점, 화면은 100점 환산 소수 둘째 자리 `lib/examScore.ts` score100, 순위는 원점수). 시작 전 자리 코드 | 서버 채점(`app/api/battle`) |
| 대결 설명 · 내 AI 성능 검토하기 | STEP 4 「AI 성능 대결 →」이 여는 `/control/battle/intro`(규칙)와 `/control/battle/tune`. 판단보류 기준·epoch·학습률·예비 사진(클래스마다 0~150장, `public/tune`)·카메라 사진으로 다시 학습하고 평가 묶음(잎 20·딸기 15장)에 대결과 같은 채점. 최고 점수보다 높을 때만 STEP 2 모델 자리에 기준과 함께 저장. 제한 시간은 선생님이 3~15분, 1분 단위(`migration-013`, 없으면 5분) | 학습·채점은 브라우저, 제한 시간만 서버(`app/api/tune-limit`) |
| 마무리 퀴즈 | 골든벨 퀴즈 | 클라이언트 |
| 선생님 확인 | 방 번호·스테이션 진행 코드(예: `R07-…`)를 전체화면으로 표시. 교사가 순회 없이 일괄 확인 | 로컬 (무서버) |

선생님 전용 화면 `/teacher`에는 방별 리더보드(10초 갱신)·보드 현황·「교사용 방 열기」(0번 방, 보드 없이 화면 시연용 선생님 옵션)·AI 성능 대결 칸(전자칠판 보기·자리 코드표 링크·내 AI 성능 검토하기 제한 시간)·테스트 모드 칸·실습 데이터 초기화 패널이 있습니다. 방 배정 없이 열립니다. 딸린 화면은 `/teacher/board`(전자칠판 보기, AI 성능 대결 순위), `/teacher/codes`(자리 코드표), `/teacher/care`(15대 흙 수분 관리, 테스트 모드 기기에서 켜진 방에 물 주기), `/teacher/test`(테스트 모드 켜기·끄기)입니다.

보조 API 라우트: `app/api/kma`(기상청 프록시 · 격자 60초 캐시 + 격자 범위 검사 + 요청 제한), `app/api/geocode`(OSM 역지오코딩, 키 불필요 · 요청 제한), `app/api/device`(보드 제어 쓰기 프록시 · IP/보드별 제한), `app/api/score`(리더보드 기록 쓰기 프록시), `app/api/reset`(실습 데이터 초기화 · PIN 서버 검사 · 분당 8회), `app/api/test-mode`(단계 잠금 해제 비밀번호 검사), `app/api/battle`(AI 성능 대결 순위 읽기·채점 · 정답은 서버 전용 · 서비스 키로만 씀 · 방마다 분당 6번), `app/api/room-code`(자리 코드표·코드 확인 · 틀린 코드는 방마다 분당 8회), `app/api/tune-limit`(내 AI 성능 검토하기 제한 시간 읽기·쓰기 · 쓰기는 PIN 서버 검사 · 분당 8회). 모두 9개입니다.

요청 제한의 기준이 되는 요청자 IP는 [`lib/rateLimit.ts`](lib/rateLimit.ts)의 `clientIp()` 한 곳에서 정한다. `x-forwarded-for`의 맨 왼쪽 값은 클라이언트가 직접 써 보낼 수 있어(요청마다 바꾸면 제한이 통째로 무력화된다) 쓰지 않고, 앞단이 채우는 `x-vercel-forwarded-for` → `x-real-ip` → `x-forwarded-for`의 맨 오른쪽 순으로 읽는다.

### 보드 제어 쓰기가 서버를 거치는 이유

교육용 Supabase의 anon 키는 `NEXT_PUBLIC_`이라 브라우저 번들에 그대로 들어갑니다. 브라우저가 Supabase로 직접 PATCH 하는 구조에서는 개발자도구에서 같은 키로 **아무 방 보드나** 조작할 수 있습니다. 그래서 읽기(2초 폴링)는 Supabase로 직접 가지만, **쓰기는 전부 `/api/device`를 거칩니다**. 서버가 보드 이름·컬럼·GPIO 핀·LCD 규격을 검증하고 요청 수를 제한합니다.

`EDU_SUPABASE_SERVICE_KEY`(서버 전용)를 넣고 [`supabase/migration-005-lockdown.sql`](supabase/migration-005-lockdown.sql)을 적용하면 DB 단에서도 anon 쓰기가 잠깁니다(보드의 자가 리셋만 허용). 키를 비워 두면 서버가 기존처럼 anon 키로 쓰므로 동작은 그대로입니다. 리더보드(`room_scores`)도 같은 구조입니다. 쓰기는 `app/api/score`를 거치고, [`supabase/migration-006-scores-lockdown.sql`](supabase/migration-006-scores-lockdown.sql)을 적용하면 anon 직접 쓰기가 잠깁니다(읽기는 그대로 열려 있어야 `/teacher` 리더보드가 보입니다). 둘 다 **서비스 키 등록 → 재배포 → SQL 실행** 순서를 지켜야 합니다. 「AI 성능 대결」 순위표(`battle_scores`)는 [`supabase/migration-012-battle.sql`](supabase/migration-012-battle.sql)로 처음부터 잠근 채 만듭니다(anon 은 읽지도 쓰지도 못함). 채점과 저장은 `app/api/battle`이 서비스 키로만 하고, 정답은 서버 전용 `app/api/battle/answers.ts`에만 있어 응답에도 싣지 않습니다. 표가 없으면 학생 화면은 점수만 보여 주고 전자칠판은 실행할 파일을 알려 줍니다. 대결 점수에는 PC별 방 토큰(`lib/roomToken.ts`, 자리 코드로 받음)이 붙어 다른 PC가 남의 방 번호로 올리면 거절됩니다. 방마다 여러 번 도전하고 최고 점수만 남으므로 방별 기록 비우기는 없고, 「실습 데이터 초기화」가 모든 방 순위를 함께 지웁니다. STEP 4 자동화 칸(`devices.auto_on`·기준값)은 [`supabase/migration-011-automation.sql`](supabase/migration-011-automation.sql)이 만들고 anon 쓰기를 막습니다. 초기화는 서비스 키로 `auto_on`도 끕니다(켜진 채 남으면 보드가 흙이 마를 때마다 스스로 급수). 예전 캡스톤 표(`room_farm_scores`·`class_challenge`, migration-008·009)는 2026-10-21부터 쓰지 않습니다.

측정값(`sensor_readings`)만은 보드가 anon 키로 직접 INSERT 하는 구조라 같은 수를 쓸 수 없습니다. 대신 [`supabase/migration-007-readings-throttle.sql`](supabase/migration-007-readings-throttle.sql)이 보드당 최소 간격(1초)을 걸어 도배를 막습니다. 실측 전송 간격이 8초대라 정상 전송은 걸리지 않고, 앱·펌웨어 변경도 필요 없어 순서를 지킬 것이 없습니다.

수업 뒤 보드를 켜 둔 채 식물을 돌보는 기간을 위해 [`supabase/migration-010-care-cleanup.sql`](supabase/migration-010-care-cleanup.sql)이 측정값을 정리합니다. pg_cron 으로 매일 03:30~06:30(KST) 한 시간마다(한 번에 50만 행까지) 3시간 넘은 측정값을 30분 경계의 첫 30초치(`/teacher/care` 흐름이 읽는 창)만 남기고, 8일 넘은 것은 지우며(가장 긴 7일 보기에 하루 여유), 보드마다 마지막 1행은 남깁니다. 매분 명령 시각(`devices.cmd_at`, 켜는 방향일 때만 찍힘)부터 2분 넘게 그대로인 `pump_on`·`probe_pin`을 지워, 꺼진 보드가 켜지는 순간 묵은 명령으로 급수되지 않게 합니다. 측정 시각(`created_at`)은 INSERT 때 DB 가 정하므로 anon 키로 미래·과거 시각을 적어 넣을 수 없습니다. 앱 배포는 이 파일을 실행하고 결과 줄의 「pg_cron 켜짐」이 true 인 것을 확인한 뒤에 합니다(매분 정리가 없으면 꺼진 보드에 보낸 급수 명령이 취소되지 않아, STEP 3 화면이 3분 30초쯤 뒤 「선생님께 알려 주세요」를 띄우고 `/teacher` 초기화 패널의 「보드 상태」로만 풀립니다). `/api/device`는 마지막 측정값이 120초보다 오래된 보드에 펌프 명령(물 주기·23번 탐구)을 보내지 않고(409 `BOARD_OFF`), `EDU_PUMP_LOCK`이 켜져 있으면 켜는 쪽 명령(펌프·탐구 핀·LED·팬·LCD 글자)을 테스트 모드 기기에서만 받습니다(403 `PUMP_LOCKED`). `BOARD_OFF`는 안전장치일 뿐 인증이 아닙니다. 측정값은 anon 키로 누구나 지금 시각으로 한 행 넣을 수 있어 꺼진 보드도 120초 동안 켜진 것으로 보이고, 그렇게 남은 명령은 2분 정리가 지웁니다. 같은 이유로 지금 시각 측정값을 1초 남짓 간격으로 넣으면 진짜 측정값이 1초 간격 검사에 걸려 버려지고 관리 화면 흙 수분도 그 값을 따르며, anon 키의 보드 자가 리셋 경로(`pump_on=false`)로 보드가 가져가기 전의 급수 명령을 취소할 수도 있습니다. 관리 화면은 「2분쯤 뒤 흙 수분이 오르지 않았으면 다시」로 안내합니다. 위조까지 막으려면 펌웨어 후속(보드 인증, 부팅 직후 묵은 명령 무시)이 필요합니다. 측정 간격(1초)은 그대로이고, 15대 상시 켜짐의 정상 상태는 표만 약 180MB(대부분 색인)입니다. 공개 anon 키로 17대 모두 1초 간격(상한)으로 계속 넣으면 정리해도 500MB 언저리까지 갈 수 있습니다. 이미 커진 표는 지워도 파일 크기가 줄지 않으므로, 첫 정리 뒤 250MB 를 넘으면 수업 밖에서 `VACUUM FULL public.sensor_readings;` 를 따로 실행합니다(파일 머리 사용법).

테스트 모드(단계 잠금 해제)는 켜져 있다는 사실 자체를 서버가 HMAC 으로 서명한 httpOnly 쿠키로 들고 있습니다. 브라우저 스크립트가 그 쿠키를 읽지도 쓰지도 못하므로, 개발자도구에서 저장소 값을 바꾸는 것만으로는 잠금이 열리지 않습니다. 서명 비밀은 `EDU_TEST_SECRET`(필수 · 기본값 없음)입니다. 없으면 테스트 모드를 켤 수 없습니다. 테스트 모드의 「정답 채우기」 정답표는 서버 전용 `app/api/test-mode/answers.ts` 에만 있고, 이 쿠키가 확인될 때 `POST /api/test-mode {fill:true}` 로만 내려갑니다(GET 은 정답을 싣지 않음, 모든 응답 `Cache-Control: private, no-store`). 정답은 탭 메모리에만 두고 저장소에 쓰지 않으며, 클라이언트 번들에 들어가지 않는지는 `e2e/test-mode-fill.spec.ts` 가 import 경계로 검사합니다.

인증이 없는 수업용 구조라 **"요청한 브라우저가 정말 그 방인지"는 서버도 알 수 없습니다.** 위 조치가 없애는 것은 임의 값·임의 핀·무제한 반복이지 방 사칭이 아닙니다.

## 개발·배포

```bash
npm run dev       # 개발 서버
npm run build     # 프로덕션 빌드
npm run test:e2e       # Playwright 회귀 (로컬 dev 서버 자동 기동, 접근성·375px·서버 검증 시험 셋은 건너뜀)
npm run test:a11y      # 접근성 (critical/serious 0)
npm run test:mobile    # 375px 폭
npm run test:e2e:prod  # test:e2e 를 배포된 프로덕션 상대로 실행
npm run test:probes    # 서버 검증 시험 셋만 (서버 검사 코드를 고친 날, 로컬에서만)
npm run preflight      # 수업 전 원커맨드 점검 (lint·build·서버 키·프로덕션 회귀·접근성·375px)
vercel --prod     # 배포
```

- **`npm run preflight`(e2e 회귀 포함)는 `/teacher` 「실습 데이터 초기화」보다 먼저 돌립니다.** 수업 전 순서는 preflight → 초기화입니다. 초기화 뒤에 돌리면 회귀 시험 점수가 운영 리더보드에 남을 수 있었습니다.

- **배포 전 `npm run test:e2e`·`test:a11y`·`test:mobile` 세 가지로 회귀 확인**. 수동 리허설 없이 허브·STEP 1~4·AI 성능 대결·퀴즈·초기화 흐름을 검증합니다. 11개 파일 144개(기본 실행 119 · 접근성 12 · 모바일 12 · 서버 검증 1, 기준: 2026-10-23 네 갈래 합친 판)입니다. `test:e2e`는 smoke 51·AI 성능 대결 19·STEP 4 자동화 12·정답 채우기 7·교사용 방 5·교사 화면 4·관리 화면 8·펌프 판정 11·테스트 모드 페이지 2, 모두 119개를 돌리고, 접근성 12개(`A11Y=1`)·375px 12개(`MOBILE=1`)는 환경변수가 없으면 건너뛰므로 `test:a11y`·`test:mobile`로 따로 돌립니다. 아래 서버 검증 시험 1개는 `test:probes`로만 돕니다. 개수는 `npx playwright test --list`(서버 검증을 뺀 143개)에 `SERVER_PROBES=1 npx playwright test --list`(1개)를 더해 다시 셉니다.

- **서버 검증 시험 1개**(`e2e/teacher-room.spec.ts`의 교탁 보드 esp32-00 명령)는 막을 수 없는 진짜 POST 를 보내 서버가 DB 에 닿기 전에 거절하는지 봅니다. 로컬 서버도 운영 교육용 DB 키를 쓰므로, 거절 로직이 회귀하면 쓰기가 운영 DB·보드로 나갈 수 있습니다. AI 성능 대결 점수 검사는 서버에 보내지 않는 Node 함수 시험(`app/api/battle/check`)으로, 초기화·펌프 판정은 라우트 함수를 Node 에서 직접 부르는 시험(`e2e/pump-lock.spec.ts`)으로 따로 봅니다. 그래서 `playwright.config.ts`가 이 시험을 기본 실행(로컬·운영 모두)에서 빼고, `npm run test:probes`(`SERVER_PROBES=1`)일 때만 이것만 돌립니다. `app/api/device`·`test-mode`의 거절 검사를 고친 날, 로컬에서만 돌립니다.

- **환경변수** (모두 `vercel env add` 후 **재배포**해야 반영됩니다)

  | 변수 | 필수 | 용도 |
  |---|---|---|
  | `KMA_SERVICE_KEY` | 필수 | 기상청 인증키. 없으면 전 학생이 체험 모드 날씨 |
  | `NEXT_PUBLIC_EDU_SUPABASE_URL` | 실물 모드 | 교육용 Supabase. 없으면 STEP 3·4가 체험 모드이고 AI 성능 대결은 열리지 않음 |
  | `NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY` | 실물 모드 | 위와 한 쌍 (브라우저 번들에 인라인됨) |
  | `EDU_SUPABASE_SERVICE_KEY` | 권장(AI 성능 대결은 필수) | 「AI 성능 대결」(`app/api/battle`)은 이 키로만 읽고 써서, 없으면 503(`NO_SERVICE_KEY`)으로 막힙니다. 그 밖에 서버 경유 쓰기·초기화 삭제 권한·migration-005/006 전제, `EDU_ROOM_SECRET`이 없을 때 자리 코드 비밀의 재료 |
  | `EDU_RESET_PIN` | 자리 코드표 필수 | `/teacher` 초기화 PIN. 초기화는 미설정 시 코드 기본값 `4300`. 자리 코드표는 기본값이 없어, 등록하지 않으면 「서버에 비밀번호(EDU_RESET_PIN)가 설정되지 않아 쓸 수 없어요.」로 막힙니다 |
  | `EDU_TEST_PIN` | 권장 | 단계 잠금 해제용 테스트 모드 비밀번호. 등록을 권장합니다(미설정 시 코드 기본값 `0526`은 리허설용). 변수를 만들고 **값을 비워 두면 안 됩니다**. 빈 값은 코드 기본값으로 되돌아갑니다 |
  | `EDU_TEST_SECRET` | 필수 | 테스트 모드 쿠키 서명 비밀. 기본값이 없어, 없으면 테스트 모드를 켤 수 없습니다(「서버에 EDU_TEST_SECRET(테스트 모드 서명 비밀)이 등록되지 않아 켤 수 없습니다.」). 켜짐 상태는 이 서명으로만 인정되므로 브라우저 저장소 조작으로는 잠금이 열리지 않습니다 |
  | `EDU_PUMP_LOCK` | 선택 | 수업 기간이 끝나고 보드를 켜 둔 채 돌볼 때 `1`. 켜는 쪽 명령(펌프·탐구 핀·LED·팬·LCD 글자·STEP 4 자동화 켜기·기준값)을 테스트 모드 기기에서만 받고, 끄는 명령은 그대로 받습니다. 비어 있거나 `0`·`false`·`off`·`no`가 아니면 모두 잠금으로 봅니다. 수업 기간에는 비워 둡니다(켜 두면 학생 물 주기·LED·LCD 가 「보드 조작이 잠겨 있어요」로 막힙니다. 수업 전 `GET /api/test-mode` 의 `pumpLocked` 가 `false` 인지 봅니다). 켜는 날 `EDU_TEST_PIN`을 여덟 자리 이상으로 바꿉니다. 짧으면 테스트 모드가 켜지지 않습니다(409 `WEAK_PIN`, 화면에는 「확인에 실패했습니다. (HTTP 409)」). `EDU_TEST_SECRET`도 새 무작위 값으로 바꿉니다. 쿠키 서명에는 비밀번호가 들어가지 않아, 바꾸지 않으면 전에 켠 기기의 쿠키가 12시간 동안 그대로 잠금을 지납니다 |
  | `EDU_ROOM_SECRET` | 선택 | AI 성능 대결 자리 코드 서명 비밀. 없으면 서비스 키(`EDU_SUPABASE_SERVICE_KEY`)에서 만듭니다. 둘 다 없으면 `/teacher` 「자리 코드표」가 「서버에 비밀값(EDU_ROOM_SECRET 또는 서비스 키)이 없어 쓸 수 없어요.」로 막히고, 코드가 없으니 대결도 시작하지 못합니다. 바꾼 날은 코드표를 다시 뽑습니다 |
- 스택: Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · Recharts · lucide-react · Paperlogy 로컬 폰트

## 펌웨어 (firmware/)

수업용 간이 스마트팜 키트(ESP32) 펌웨어가 [`firmware/`](firmware/)에 함께 있습니다
(PlatformIO, env `edu00~16`, 일괄 플래시 `firmware/scripts/flash_edu.sh`, 상세는 [`firmware/README.md`](firmware/README.md)).
2026-07-23 구 hexa-smart-farm 저장소에서 이관됐고, 구 저장소는 보관용입니다.
실자격증명 파일 `firmware/include/config_edu.h`는 gitignore 대상이라 커밋되지 않습니다.

## 수업 자료

- 강사용 운영 가이드: [`docs/instructor-guide.md`](docs/instructor-guide.md)
- 수업 중 1분 문제해결 카드(교사용, 정본): [`docs/delivery/08_수업중_1분_문제해결카드.md`](docs/delivery/08_수업중_1분_문제해결카드.md)
- 막혔을 때 안내(학생용): [`docs/student-help.md`](docs/student-help.md)
- 슬라이드(정본): [`deck/slides-0912.dc.html`](deck/slides-0912.dc.html)(실행·안내는 [`deck/README.md`](deck/README.md). 서버가 안 뜨면 `deck/index.html` 직접 열기. 폴백 pptx는 없앰)
- 상세 교안·활동지·설명서 등 배부 정본은 `docs/` 바로 아래, 베타테스트·검증 리포트와 인수인계는 `docs/reports/`, 설계 문서는 `docs/design/`. 폴더 안내는 [`docs/README.md`](docs/README.md)

## 관련 문서

- [`docs/design/ADR-001-교사-모니터링.md`](docs/design/ADR-001-교사-모니터링.md): 교사 모니터링 방식 결정 (A안: 무서버 진행 코드)


## STEP 2 별도 최종 시험 (2026-10-25)

- 기본 견본: 잎 200장(건강·병해 각 100), 딸기 300장(세 단계 각 100). 기본 검증은 클래스당 12장으로 유지해 실제 학습에는 각각 176장·264장을 쓴다. 학생 사진은 여기에 추가된다.
- 학습 중 검증과 ⑤ 검증 채점은 기존 흐름을 유지한다. 마지막 카메라 단계의 **최종 시험 시작**은 별도 잎 100장(각 50), 딸기 120장(각 40)을 사용한다. 최종 사진은 학습·검증·보충 학습으로 보내지 않는다.
- 결과는 `정답/전체`, `판단보류`, `보류 없이 정답`을 함께 표시한다. 분류 정확도는 보류 사진도 최고점 클래스로 채점하므로 정답과 보류는 겹칠 수 있다. 점수를 인위적으로 99.9%로 제한하지 않는다.
- 최종 결과는 모델 메타의 `finalExam`으로 별도 저장한다. 재학습하거나 판단보류 기준을 바꿔 모델을 저장하면 이전 최종 결과를 지운다. 같은 시험을 보고 설정을 조정한 뒤 재시험한 결과는 독립 시험이 아니다. 예전 모델은 학습 사진 정보가 없어 최종 시험 전에 재학습해야 하며 카메라 기능은 유지한다.
- 사진 출처·라벨·분할: `scripts/transfer_dataset.json`. 원본은 로컬 AI Hub 딸기 원천 데이터이며, 잎은 원본 정상/질병 라벨(약한 증상 포함), 열매는 사진별 색상 육안 검수다. 증강으로 장수를 채우지 않았다. 원본 사진·파일·유사 픽셀 검사로 기존 견본·보충·대결 사진과 겹침을 차단한다. 동일 농장·개체·촬영일 전체를 분리한 외부 검증을 의미하지는 않는다.
- 재생성: `python scripts/make_transfer_dataset.py build --source-root <원본 데이터 폴더>`. 원본 없이 재검사: `python scripts/make_transfer_dataset.py check` (Pillow 필요).
- 회귀 검사: `npx playwright test e2e/final-exam.spec.ts`. 실제 모델 학습과 220장 최종 평가, 정답·보류 집계, 복원, 학습 사진 혼입 차단, 불완전한 시험지 저장 차단, 기준 변경 시 최종 점수 초기화·학습 사진 기록 보존을 검사한다.
