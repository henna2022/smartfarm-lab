# 스마트팜 실습실 (smartfarm-lab)

중고등학생이 날씨와 센서 데이터를 읽고, 사진으로 AI를 학습시키고, ESP32 키트의 LED·환기팬·펌프를 제어해 보는 교육용 웹앱입니다. 개인은 10개 미션 중 원하는 활동을 고르고, 학교·기관에서는 선생님과 함께 4단계 실습과 AI 성능 대결을 진행합니다.

## 어디로 들어가나요?

| 사용자 | 시작 주소 | 첫 화면과 준비물 |
| --- | --- | --- |
| 처음 방문한 사람 | [smartfarm-lab.com](https://smartfarm-lab.com) | `/start`에서 역할 선택 또는 둘러보기 |
| 개인 학습자 | [personal.smartfarm-lab.com](https://personal.smartfarm-lab.com) | `/` 또는 `/learn`에서 키트 연결 코드 입력 |
| 기관 수업 학생 | [student.smartfarm-lab.com](https://student.smartfarm-lab.com) | `/k`에서 수업 코드 입력 후 방 선택과 자리 코드 확인 |
| 선생님 | [teacher.smartfarm-lab.com](https://teacher.smartfarm-lab.com) | `/t`에서 로그인 후 수업 준비·진행·결과 확인 |
| 기관 관리자 | [org.smartfarm-lab.com](https://org.smartfarm-lab.com) | `/t`에서 로그인 후 기관 구성원과 수업 관리 |

[`proxy.ts`](proxy.ts)와 [`lib/site.ts`](lib/site.ts)가 호스트에 따라 루트(`/`) 요청을 위 경로로 연결합니다. 주소창에는 원래 주소가 남습니다. 팀 점검용 `test.smartfarm-lab.com`은 별도 테스트 환경에서 `/test`로 연결됩니다.

## 로컬에서 시작하기

[CI](.github/workflows/ci.yml)와 같은 Node.js 22와 npm을 사용합니다. Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 기반이며 개발과 빌드에 webpack을 사용합니다.

```bash
npm ci
npm run dev
```

- 환경변수 없이 [역할 선택](http://localhost:3000/start), [개인 학습 입장](http://localhost:3000/), [학생 입장](http://localhost:3000/k), [교사 로그인](http://localhost:3000/t)을 열 수 있습니다. 호스트별 동작은 `student.localhost:3000`처럼 확인합니다.
- **개인 미션을 DB 없이 체험**하려면 로컬 `.env.local`에 `PERSONAL_TEST_KIT_CODE`를 설정하고 개발 서버를 다시 시작합니다. [코드 규칙](lib/personal/types.ts)에 맞춰 숫자 `2`~`9`와 영문 대문자(`I`, `L`, `O` 제외)로 8자리를 만듭니다. 이 코드는 가상 키트용이며 실물 센서 신호를 만들지 않습니다.
- **기관 수업을 로컬에서 예행연습**하려면 [수업 리허설 안내](scripts/rehearsal/README.md)를 따릅니다. `.env.local`이 없는 별도 작업 폴더에서 모의 API, PGlite, 가상 보드로 실행합니다.

`/start`와 `/control`에서는 언어 전환 버튼이나 `?lang=en`을 사용할 수 있습니다. 앱이 언어 값을 읽으면 주소에서 해당 매개변수를 지우고 브라우저의 `dg_lang`에 선택을 기억합니다. 개인 학습 화면은 한국어입니다.

## 개인 학습

1. 키트 연결 코드 8자리를 입력합니다. `/api/personal/session`이 코드를 확인하고 30일간 유효한 HttpOnly 세션 쿠키를 발급합니다. 이 절차에서 확인하는 것은 코드 소지 여부입니다.
2. 처음에 [작물과 성장 단계](app/learn/PlantSetup.tsx)를 고릅니다. 상추·청경채, 바질·민트, 딸기·방울토마토, 무순·강낭콩 중 선택할 수 있습니다. 작물을 바꿔도 진도는 유지됩니다. AI 사진 실습은 딸기 예제를 사용합니다.
3. 난이도에 상관없이 원하는 미션을 고릅니다. 실험 결과를 얻고 개념 문제에 정답을 선택한 뒤 **답 확인하기**를 누르면 **미션 완료하기** 버튼이 활성화됩니다.

| 난이도 | 미션 경로 | 배우는 내용 |
| --- | --- | --- |
| 입문 3개 | `/learn/kit-intro`, `/learn/sensors`, `/learn/light` | 키트의 입력과 출력, 공기 습도와 흙 수분, LED 조건문 |
| 초보 3개 | `/learn/weather`, `/learn/rules`, `/learn/data` | 관측과 예보, 급수 규칙, 전후 데이터 해석 |
| 고급 4개 | `/learn/ai`, `/learn/python-ai`, `/learn/confidence`, `/learn/capstone` | 잎 분류, Python 학습과 시험, 확신 점수 해석, 자동화 설계 |

[미션 정의](lib/learning.ts)와 [실습 화면](app/learn/LessonWorkspace.tsx)에서 과제와 완료 조건을 확인할 수 있습니다.

- `/learn/ai`에서는 잎 사진 24장으로 학습하고 8장으로 검증합니다.
- `/learn/python-ai`에서는 기본 사진 300장(학습·검증·시험 각 100장) 또는 직접 준비한 사진으로 브라우저에서 Python과 NumPy를 사용해 분류기를 학습합니다. 시험 100장의 결과까지 확인해야 실험이 끝납니다. 모델은 IndexedDB에 저장할 수 있고, 실습 코드는 Jupyter 노트북으로 내보낼 수 있습니다.

### 기록과 실물 키트

- `/learn/journal`에서 최근 기록 100개를 확인하고 JSON으로 내보낼 수 있습니다. 진도와 기록은 현재 브라우저의 localStorage(`smartfarm_personal_v1`)에 저장됩니다. 같은 코드로 다른 기기나 도메인에 입장해도 자동으로 동기화되지 않습니다.
- `/learn/kit`에서 농장 이름과 준비 체크리스트를 관리합니다. 실물 키트를 연결하려면 PC의 Chrome 또는 Edge에서 USB(Web Serial)로 [개인용 펌웨어](firmware-personal/README.md)가 설치된 보드의 식별자를 확인합니다. 2.4 GHz Wi-Fi 비밀번호는 USB로만 전달합니다.
- 보드가 `/api/personal/device/heartbeat`에 보낸 마지막 신호를 받은 지 20초가 지나지 않았을 때 온라인으로 표시합니다. 개인 미션의 급수·자동화 실험은 시뮬레이션으로 동작하며 학교 보드에 명령을 보내지 않습니다.

## 기관 수업(v2)

**학생**은 `/k`에서 수업 코드를 입력하고 `/k/[code]`에서 기관을 확인합니다. `/k/[code]/room`에서 방과 4자리 자리 코드를 입력하면 `/api/v2/enter`가 방 토큰을 발급합니다. 기관 화면에서 실습을 시작하면 `/control`로 이동합니다. 이번 회차의 사전 평가와 실습을 아직 시작하지 않은 방은 `/control/pre`에서 사전 문항에 답합니다.

**선생님과 기관 관리자**는 `/t`에서 이메일 링크 또는 이메일과 비밀번호로 로그인합니다. 서버가 기관 소속과 역할을 확인합니다.

| 할 일 | 화면 |
| --- | --- |
| 구성원 초대와 관리 | `/t/members` |
| 수업 준비와 자리 코드 확인 | `/t/ready`에서 2·3·4시간 과정 선택(기본 3시간), `/t/codes`에서 코드 확인 |
| 수업 진행 | `/t/class`에서 방별 진도와 도움 요청 확인, `/t/board`에서 전자칠판 표시 |
| 수업 후 관리 | `/t/result`와 `/t/report`에서 결과·평가 확인, `/t/care`에서 키트 돌봄 |

[수업 시간](lib/v2/classHours.ts)에 따라 실습 범위가 달라집니다. 2시간 과정은 잎 모델 심화 실험을 줄이고, 4시간 과정은 날씨 요청 주소 분석과 잎 모델 Python 실습을 추가합니다.

방 수는 기관별로 최대 40개이며 0번은 시연용입니다. `/t/test`에서는 점수와 대결 기록을 저장하지 않지만 실제 시연 보드가 움직일 수 있습니다.

### 같은 실습 화면에서 수업을 구분하는 방법

- **기관 수업**은 [방 세션](lib/v2/roomSession.ts)의 토큰을 `x-room-token`으로 보냅니다. [`labFetch`](lib/v2/labMode.ts)가 제어·점수·대결 요청을 `/api/v2/*`로 연결하며, 서버가 토큰으로 기관과 방을 확인합니다. 토큰은 한국 시간 자정에 만료되며 다시 입장해야 합니다. [화면별 API 안내](docs/v2-api-for-screens.md)와 [서버 구현](lib/server/v2/)을 함께 참고하세요.
- [실습 레이아웃](app/control/layout.tsx)은 기관 수업 중 화면·단계·도움 요청이 바뀔 때와 60초마다 `/api/v2/progress`에 상태를 보냅니다. 교사 화면에서 수업 회차별 진행 상황을 확인할 수 있습니다.
- **기존 수업**은 기관 세션이 없는 브라우저에서 `/control`을 열고 1~15번 방을 선택합니다. 선생님 화면은 `/teacher`, 전자칠판은 `/teacher/board`, 자리 코드표는 `/teacher/codes`, 돌봄은 `/teacher/care`입니다. 자리 코드는 AI 성능 대결 전에 확인합니다.
- 두 방식 모두 [방별 실습 진도](lib/sim.ts)는 localStorage에, 학습한 모델은 IndexedDB에 저장합니다. 브라우저가 진도 저장을 제한하면 경고를 표시하고 메모리에 임시 보관합니다.

## 수업 실습과 AI 성능 대결

| 단계 | 화면 | 학생이 하는 일 |
| --- | --- | --- |
| STEP 1 | `/control/weather` | `/api/kma`로 기상청 날씨를 조회합니다. 키가 없거나 조회에 실패하면 체험용 날씨를 사용합니다. |
| STEP 2 | `/control/transfer` | 잎 병해 또는 딸기 익음 분류기를 학습하고 검증한 뒤 카메라로 시험합니다. |
| STEP 3 | `/control/sensor` | ESP32 측정값을 읽고 [SQL 실습](app/control/sensor/checkEduSql.ts)으로 LCD·GPIO를 탐구합니다. 실물 보드가 응답하지 않으면 체험 모드를 사용할 수 있습니다. |
| STEP 4 | `/control/auto` | 밝기·습도·흙 수분 기준을 정합니다. 실물은 [보드 펌웨어](firmware/src/main.cpp)가, 체험 모드는 [브라우저](lib/automation.ts)가 LED·환기팬·펌프 동작을 결정합니다. |

네 단계를 마치면 `/control/battle/intro`에서 규칙을 읽고 `/control/battle/tune`에서 모델을 개선할 수 있습니다. `/control/battle`에서는 같은 시험지(잎 10장, 딸기 9장)에 대한 예측을 서버에 보내 채점합니다. 한 모델만 제출하면 다른 과목은 0점입니다. `/control/quiz`에서 골든벨로 마무리합니다.

### STEP 2의 학습·검증·최종 시험

브라우저에서 MobileNet v2로 사진의 특징을 뽑고, Web Worker의 Python(Pyodide)과 NumPy로 분류기를 학습합니다. Python 초기화에 실패하면 TensorFlow.js로 학습합니다. 아래 수치는 학생 사진을 추가하기 전 [기본 견본](public/train-samples/manifest.json)과 [별도 최종 시험지](public/final-exam/manifest.json) 기준입니다.

| 모델 | 기본 견본 | 학습 | 검증(클래스당 12장) | 최종 시험 |
| --- | ---: | ---: | ---: | ---: |
| 잎 병해(2종) | 200 | 176 | 24 | 100 |
| 딸기 익음(3단계) | 786 | 750 | 36 | 120 |

- 카메라 단계의 **최종 시험 시작**은 학습·검증·보충 학습과 분리한 사진을 사용합니다. 판단을 보류한 사진도 최고점 클래스로 채점하므로 정답 수와 보류 수는 겹칠 수 있습니다.
- 결과는 모델의 `finalExam`에 저장합니다. 재학습하거나 판단보류 기준을 바꾸고 저장하면 이전 결과가 지워집니다. 시험 결과를 보고 설정을 바꿨다면 재시험 점수는 독립적인 평가로 해석할 수 없습니다.
- [데이터 출처와 분할](scripts/transfer_dataset.json)을 확인하고 Pillow가 있는 환경에서 `python3 scripts/make_transfer_dataset.py check`로 사진 중복을 검사합니다. 이 검사는 같은 농장·개체·촬영일의 사진이 서로 다른 묶음에 들어갈 가능성까지 배제하지는 않습니다.
- 견본을 바꿀 때는 [미리 계산한 이미지 특징](scripts/make_sample_embeddings.mjs)도 함께 확인합니다. [최종 시험 회귀 테스트](e2e/final-exam.spec.ts)는 `npx playwright test e2e/final-exam.spec.ts`로 실행합니다.

## 환경변수와 데이터베이스

필요한 설정만 [수업용 예시](.env.local.example)와 [개인용 예시](personal/environment.example)에서 골라 `.env.local`에 넣습니다. **개인용, 기관용 v2, 기존 수업용은 각각 별도 Supabase 프로젝트를 사용합니다.** `NEXT_PUBLIC_` 값은 빌드할 때 브라우저 번들에 포함됩니다. 서비스 키, 서명 비밀값, PIN은 서버에만 두고 저장소에 올리지 않습니다.

| 용도 | 환경변수와 설정 |
| --- | --- |
| 개인 키트 | `PERSONAL_SUPABASE_URL`, `PERSONAL_SUPABASE_SERVICE_KEY`, `PERSONAL_APP_ORIGIN`. 접속 주소의 프로토콜·호스트·포트를 정확히 맞춥니다. [개인 키트 설정](personal/README.md)과 [마이그레이션](personal/migrations/)을 참고하세요. |
| 기관 수업 v2 | [v2 스키마](supabase/v2/schema.sql), `SFL_SUPABASE_URL`, `SFL_SUPABASE_SERVICE_KEY`, 32자 이상의 `SFL_ROOM_SECRET` |
| 기관 교직원 로그인 | `NEXT_PUBLIC_SFL_SUPABASE_URL`, `NEXT_PUBLIC_SFL_SUPABASE_ANON_KEY`. Supabase Auth에 해당 사이트의 `/t` 복귀 주소를 등록합니다. |
| 수업용 날씨 | `KMA_SERVICE_KEY` |
| 수업용 작물 | `NEXT_PUBLIC_CLASSROOM_CROP_ID`, `NEXT_PUBLIC_CLASSROOM_GROWTH_STAGE`. 기본값(딸기·단계 모름)을 쓰려면 두 변수를 모두 생략합니다. 직접 지정할 때는 빈 문자열을 피하고 [작물 정의](lib/crops.ts)의 유효한 조합을 사용합니다. |
| 기존 수업용 DB | `NEXT_PUBLIC_EDU_SUPABASE_URL`, `NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY`. 쓰기 권한을 제한한 DB와 AI 성능 대결에는 `EDU_SUPABASE_SERVICE_KEY`가 필요합니다. |
| 기존 수업 관리 | `EDU_RESET_PIN`은 초기화·자리 코드표·대결 시간 설정에, `EDU_TEST_PIN`과 `EDU_TEST_SECRET`은 테스트 모드 인증과 쿠키 서명에 사용합니다. `EDU_ROOM_SECRET`을 생략하면 자리 코드 서명에 서비스 키를 사용합니다. |

### 기존 수업을 유지하는 경우

- [쓰기 제한](lib/rateLimit.ts)에 따라 `SFL_SUPABASE_URL`이 설정되어 있거나 `EDU_LEGACY_WRITES=off`이면 기존 `/api/device`, `/api/score`, `/api/battle`, `/api/reset`, `/api/tune-limit`의 쓰기 요청에 `410 MOVED_TO_V2`를 반환합니다.
- 기존 수업에서는 브라우저가 측정값을 조회하고, 제어와 점수 저장은 서버가 입력을 검사한 뒤 처리합니다. 기존 방식의 방 번호만으로는 요청자의 소속을 확인할 수 없습니다. `EDU_PUMP_LOCK=1`은 펌프·LED·환기팬 켜기와 자동화 설정 등도 제한합니다. 교사용 테스트 모드에는 예외가 있습니다.
- [기존 스키마](supabase/schema.sql)와 [마이그레이션 목록](supabase/)에서 대상 DB의 적용 이력을 확인하세요. 제어·점수 쓰기 권한을 제한하는 [005](supabase/migration-005-lockdown.sql)와 [006](supabase/migration-006-scores-lockdown.sql)을 적용하기 전에 서버 서비스 키를 설정하고 재배포해야 합니다.
- 기존 보드는 측정값을 직접 전송합니다. [007](supabase/migration-007-readings-throttle.sql)은 측정값 저장 빈도를 제한하고, [010](supabase/migration-010-care-cleanup.sql)은 오래된 명령과 측정값을 정리합니다. 자동화·대결·수업 설정은 011~013, 선택 사양인 창문 서보는 014에 해당합니다.

## 변경 사항 검증

먼저 `.env.local`과 셸에 운영 키가 없고 `E2E_BASE_URL`이 설정되지 않았는지 확인하세요. [Playwright 설정](playwright.config.ts)도 `.env.local`을 읽습니다. 로컬 서버도 설정에 따라 운영 DB에 연결될 수 있습니다.

```bash
npm run lint
npm run test:ci
npm run audit:dependencies
npm run build
npm run test:db
npm run test:db:personal
npx playwright install chromium
npx playwright test --list
npm run test:e2e
npm run test:a11y
npm run test:mobile
```

- `test:db`는 기관용 v2 DB 권한을, `test:db:personal`은 [개인용 마이그레이션](personal/migrations/) 전체를 번호순으로 적용한 뒤 권한과 동작을 검사합니다. 두 검사 모두 별도 메모리 DB(PGlite)를 사용합니다.
- `test:e2e`는 기본적으로 `localhost:3000`의 개발 서버를 시작하거나 재사용합니다. 접근성 검사와 375px 모바일 검사는 별도 명령으로 실행합니다.
- `E2E_BASE_URL`을 지정하면 Playwright가 로컬 서버를 띄우지 않습니다. 새 테스트에서 점수·제어·초기화 요청은 [테스트 도우미](e2e/helpers.ts)의 `blockWrites` 또는 모의 응답으로 차단하세요.
- **실제 보드 명령이나 배포 환경을 대상으로 하는 검사**는 따로 실행합니다. `npm run test:probes`는 교탁 보드 명령의 거부 여부를 실제 POST로 확인하므로 격리된 로컬 환경에서만 실행하세요. `npm run test:e2e:prod`와 `npm run preflight`는 [실행 스크립트](package.json)와 [사전 점검 스크립트](scripts/preflight.sh)에 지정된 기존 배포를 호출합니다. 실행 전 대상 주소와 권한을 확인하세요.

`npm run build` 후 `npm run start`로 빌드 결과를 실행할 수 있습니다. Vercel에서는 Next.js, 루트 `.`, 빌드 명령 `npm run build`를 사용합니다. 환경변수를 변경한 뒤에는 다시 배포합니다.

### 의존성 보안 검사

- `npm run audit:dependencies`는 설치 없이 `package-lock.json`의 운영·개발 의존성을 npm 레지스트리와 대조합니다. 중간(`moderate`) 이상 권고가 있으면 CI의 `audit` 작업이 실패합니다. [정기 검사](.github/workflows/dependency-audit.yml)는 매일 한국 시간 08:17에 같은 명령만 실행합니다. GitHub의 **Actions → Dependency audit → Run workflow**에서도 실행할 수 있습니다.
- `npm run test:ci`는 브랜치 보호 규칙과 두 워크플로의 읽기 권한, 체크아웃 인증정보 저장 여부, 액션의 전체 커밋 SHA 고정을 검사합니다.
- [Dependabot](.github/dependabot.yml)은 GitHub Actions의 버전 업데이트를 매주 묶어서 제안합니다. 일반 npm 버전 PR은 열지 않습니다. npm 보안 업데이트 PR은 저장소에서 [Dependabot 보안 업데이트](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-security-updates)를 켜야 생성됩니다.

## main 브랜치 보호 적용

**PR을 머지해도 GitHub 보호 규칙은 자동으로 활성화되지 않습니다.** [CODEOWNERS](.github/CODEOWNERS)가 `main`에 들어가면 다음 PR부터 저장소 소유자에게 리뷰를 요청합니다. 관리자가 [규칙 파일](.github/rulesets/main.json)을 적용하면 `main`에는 코드 소유자가 승인한 PR을 통해서만 변경을 반영할 수 있습니다. 변경 내용이 달라지면 다시 승인을 받아야 하며 강제 푸시와 브랜치 삭제는 차단됩니다.

1. 관리자는 먼저 [승인 절차](CLAUDE.md)를 확인하세요. 코드 소유자가 한 명이고 [작성자는 자기 PR을 승인할 수 없습니다](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews). 소유자가 직접 작업할 때는 다른 기여자가 PR을 열고 소유자가 검토할 수 있도록 미리 합의하세요.
2. `main`에 반영된 파일로 `npm run test:ruleset`을 실행하세요. 이 검사는 로컬 규칙과 코드 소유자, [CI](.github/workflows/ci.yml) 작업 이름을 대조하며 GitHub 설정을 변경하지 않습니다.
3. [저장소 설정](https://github.com/henna2022/smartfarm-lab/settings/rules)에서 **Rules → Rulesets → New ruleset → Import a ruleset**으로 `.github/rulesets/main.json`을 가져오세요. 대상이 `main`이고 우회 목록이 비어 있는지 확인하고 **Active**로 저장하세요. 기존 `Protect main`이 있으면 해당 규칙을 갱신하세요.
4. 아래 읽기 전용 명령으로 적용된 규칙을 확인하세요. 출력이 비어 있으면 활성화 상태와 대상 브랜치를 다시 확인하세요. 다음 PR에서 코드 소유자 승인과 최신 `main` 기준 GitHub Actions 검사 6개(`audit`, `db`, `verify (1)`부터 `verify (4)`까지)가 필수로 표시되는지도 확인하세요.

```bash
gh api repos/henna2022/smartfarm-lab/rules/branches/main --paginate --jq '.[] | {type, parameters}'
```

필수 검사 이름을 바꿀 때는 새 검사가 실행되는 것을 확인한 후 GitHub의 필수 목록을 갱신하고 기존 검사를 제거하세요. 이전 이름이 남으면 머지가 계속 대기 상태가 될 수 있습니다.

## 펌웨어와 수업 자료

- [수업용 ESP32](firmware/README.md)는 PlatformIO 환경 `edu00`~`edu16`을 사용합니다. 현재 [수업용 펌웨어](firmware/src/main.cpp)는 Supabase REST로 직접 통신합니다. [v2 키트 API](app/api/v2/kit/route.ts)와 [개인 키트 펌웨어](firmware-personal/README.md)는 통신 방식이 다릅니다. 실제 자격 증명이 든 `firmware/include/config_edu.h`는 커밋하지 않습니다.
- 기존 수업의 방별 진행 코드는 [교사 모니터링 설계 기록](docs/design/ADR-001-교사-모니터링.md)에서 배경을 확인할 수 있습니다.
- [강사 운영 가이드](docs/instructor-guide.md) · [수업 중 1분 문제해결 카드](docs/delivery/08_수업중_1분_문제해결카드.md) · [학생 도움말](docs/student-help.md) · [전체 문서](docs/README.md)
- [수업 슬라이드 원본](deck/slides-0912.dc.html)과 [실행 안내](deck/README.md)를 참고하세요. `npm run build`가 `deck/`에서 `public/deck/`를 다시 생성하므로 슬라이드는 `deck/`에서 수정합니다.
