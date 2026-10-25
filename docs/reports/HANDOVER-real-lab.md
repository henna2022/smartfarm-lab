# 인수인계 보고서: 실물 실습(real-lab) 전환

> **이 문서는 2026-07-26 시점 스냅샷이다.** 이후 베타테스트 10회차(2026-08-01~03)로 상태가 크게 바뀌었다. 현재 인수인계는 [`docs/reports/베타테스트_10회차_인수인계_20260801.md`](베타테스트_10회차_인수인계_20260801.md) 를 본다.
> **2026-08-21**: 저장소·로컬 폴더·패키지 이름이 `smartfarm-lab`으로 바뀌었다(GitHub 옛 주소는 자동으로 넘어간다). 배포 주소 `doctor-green-edu.vercel.app`은 QR과 배부 문서에 인쇄돼 있어 그대로 둔다. 아래 본문의 `doctor-green-edu` 경로는 당시 기록이다.

- 작성일: 2026-07-23 (최종 갱신: 2026-07-23 저녁. 액추에이터 육안 확인 완료, 슬라이드 33장·인쇄용 PDF·활동지 실물 기준 재작업 반영)
- 대상 독자: 이 프로젝트를 처음 보는 AI 에이전트/개발자 (이 문서 하나로 작업을 이어받을 수 있어야 함)
- 프로젝트 소유자: 이주원 (GitHub `henna2022`)

---

## 1. 프로젝트 지형도: 저장소 3개

| 저장소 | 경로 | 역할 | git 상태 |
|---|---|---|---|
| **doctor_green** | `/Users/henna/Desktop/doctor_green` | 본 서비스(실제 스마트팜 앱, Next.js 16) + `docs/`(교안 docx·슬라이드 pptx·활동지 PDF) + `training/`(AI Hub 딸기 이미지 데이터 준비 파이프라인) | git repo, 현재 브랜치 `training/aihub-data-prep`(clean, **origin 푸시됨**), 원격 `henna2022/doctor-green` |
| **doctor-green-edu** | `/Users/henna/Desktop/doctor-green-edu` | 수업용 실습실 웹앱 (본 서비스와 의도적으로 분리된 독립 프로젝트). Vercel 배포: https://doctor-green-edu.vercel.app | git repo(비공개 `henna2022/doctor-green-edu`), 현재 브랜치 **`real-lab`**(clean, **origin 푸시됨**, main 미병합) |
| **hexa-smart-farm** | `/Users/henna/Desktop/hexa-smart-farm` | (구) ESP32 펌웨어 저장소. **`doctor-green-edu/firmware/` 디렉터리로 통합(2026-07-23), 구 저장소는 보관용(read-only)**. 레거시(원조 보드) env·config 이력은 구 저장소에만 남음 | git repo(비공개 `github.com/henna2022/hexa-smart-farm`), README 상단에 이관 공지 |

**저장소 GitHub 완비** → "다른 PC에서 작업 = GitHub clone" 워크플로가 공식화됨(비밀 파일만 별도 복사: edu `.env.local`, `firmware/include/config_edu.h`).

**수업 정보**: 서울로봇인공지능과학관, 고등학생 15명, 120분 1차시, **2026년 7월 말 예정**(ADR 기준 마감 ~7/25). 학생 1인 1보드(방 번호 N ↔ `esp32-NN`), 예비 1대.

데이터 흐름: **ESP32 보드 → (WiFi) → 교육용 Supabase REST 직접 POST/폴링 ← 실습실 웹앱(PostgREST 2초 폴링)**. 중간 서버 없음. 펌웨어: `doctor-green-edu/firmware/src/main.cpp`, 앱 클라이언트: `doctor-green-edu/lib/eduSupabase.ts`.

---

## 2. 2026-07-22~23 대전환: 가상 실습실 → 실물 전환 (사용자 확정)

원래 실습실은 "완전 가상"(브라우저 시뮬레이션)이었으나, 사용자의 원 의도는 "API만 시뮬레이션, 나머지는 실물"이었음이 확인되어 2026-07-22에 실물 전환을 확정했다. **가상 모드는 폴백(수업 안전망)으로 유지**된다.

### STEP별 현재 상태 (`doctor-green-edu/app/control/`)

| 단계 | 내용 | 상태 |
|---|---|---|
| STEP 1 `weather/` | **실제 기상청 초단기실황 API**: 서버 보관 키 `KMA_SERVICE_KEY` 사용, 학생 키 입력은 잠금 해제 연출. 실패 시 체험 모드(가상 날씨) 폴백. 프록시: `app/api/kma/`, `app/api/geocode/` | 완료·배포됨 |
| STEP 2 `transfer/` | **TFjs 앱 내 실제 전이학습**: MobileNet v2(α0.5, ~2.8MB) `public/models/` 셀프호스팅(외부 네트워크 0) → dense64 헤드 `model.fit()`. 견본 `public/train-samples/`(healthy/diseased + manifest.json). 학습 헤드는 방별 IndexedDB 저장. 공용 로직: `lib/trainer.ts` | 완료·배포됨 |
| STEP 3 `sensor/` | **실물 센서 이중모드**: env 2종이 있으면 실물 프로브(최근 60초 내 측정값 → 실물 모드), 없거나 실패 시 가상 시뮬레이션 폴백. 원격제어 **액추에이터 3종 UI**: LED(`led_on`)·팬(`fan_on` 토글)·펌프(`pump_on` 1회 급수) | 완료·배포됨 |
| STEP 4 `camera/` | **NC-150 USB 웹캠** getUserMedia 실카메라 + STEP 2에서 학생이 학습한 자기 모델로 판정. 웹캠 실패 시 가상 폴백 | 완료·배포됨 |
| 캡스톤 `app/` | 자동화 규칙("~이면 → ~한다"). `RealActuatorBridge`가 규칙을 실물 보드에 연동("물을 준다"→펌프 등, 10초 평가). 펌프는 보드당 60초 쿨다운, 상태 **변화 시에만 PATCH** | 완료·배포됨 |

### real-lab 브랜치 커밋 5개 (origin 푸시됨, main 미병합)

- `af9a7de` feat: 실물 대전환 1차(TFjs 실학습·실물 센서·웹캠·캡스톤 LED 연동)
- `2405cdf` chore: 표기 정리("헥사보드" → "간이 스마트팜 보드")
- `174d363` test: e2e 실물 모드 견고화(보드 live여도 결정적 통과, `e2e/helpers.ts`)
- `ea70134` feat: 실물 액추에이터 확장(환기팬·워터펌프 원격 제어)
- `22289cd` fix: 수업 전 검토 반영(장애 시나리오 10건 수정)

### 검토 2차 10건 수정 (커밋 `22289cd`, 배포됨)

견본 부분 로드 이어받기, IndexedDB 차단 PC 메모리 폴백, 캡스톤 변화 시에만 PATCH, PC 시계 스큐 보정(Date 헤더+lastId), 실물 모드 해제 버튼 정리, 이미지 라벨 정정, 오류 배너, 웹캠 onended 처리, clearClass 초기화, 폴링 순서 가드.

### 배포·테스트 상태

- **프로덕션 배포 완료**(2026-07-23 밤, `vercel --prod`): `d08c8f0` 시점 코드로, 검토 수정 8건(`1aaecb2`)·STEP2 Colab풍 학습 곡선(`d08c8f0`)까지 반영, prod e2e 10/10 재확인. 이전 배포는 `a787700` 시점 코드로, 실물 제어 3종 + 실습 위주 개편(방 번호 교사 고정 진입·STEP1 코드 편집기·생각 정리 제거·"가상"→"체험 모드"·닥터그린 명칭 제거·STEP2 렉 수정·타이포/외곽선 정돈) 전부 반영. 참고: 에이전트의 `vercel --prod` 실행은 권한 분류기가 차단하므로, 배포는 사용자가 직접 실행하는 체제.
- e2e 스모크 **10종**(`e2e/smoke.spec.ts`: 진입/방잠금/?room재정의(1b)/STEP1/STEP2/STEP3/STEP4/STEP4폴백(5b)/캡스톤/퀴즈/초기화) 로컬·프로덕션 10/10 통과(prod e2e 2026-07-23 저녁, a787700 배포 후). a11y **9종**(`e2e/a11y.spec.ts`, 진입 화면 포함, axe serious 0건 유지). 실행: `npm run test:e2e` / `test:e2e:prod` / `test:a11y` / `preflight`(수업 전 원커맨드, `scripts/preflight.sh`).
- 실기기 종단 리허설 성공(2026-07-23, 과학관 현장): 실보드(esp32-01) 실측값이 2초 주기로 Supabase → 프로덕션 STEP 3 실물 모드에 표시, 원격 `led_on=true` → 실물 LED 점등, LCD 정상(사용자 육안 확인).
- **esp32-00 원격 종단검증 성공**(2026-07-23 오후): LED·팬·펌프 전 단계를 시리얼 타임스탬프로 입증. 펌프는 `pump_on=true` 후 자동 리셋까지 ~8초, 재급수도 정상. 팬 회전·물 분사의 육안 확인만 남음(§6-3).

---

## 3. 인프라

### 교육용 Supabase (본 서비스 Supabase와 **완전 별개**, 수업 전용 일회성)

- URL: `https://abqdshwwfyiodplvehli.supabase.co`
- anon 키 위치(⚠️ 문서·커밋에 원문 금지): `doctor-green-edu/.env.local`(`NEXT_PUBLIC_EDU_SUPABASE_URL` / `NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY`), `doctor-green-edu/firmware/include/config_edu.h`(`SUPABASE_URL` / `SUPABASE_API_KEY`, gitignore 대상). **수업 후 프로젝트·키 폐기 전제.**
- 스키마: `doctor-green-edu/supabase/schema.sql` (신규 프로젝트용 완전판, migration-002까지 반영·커밋됨)
  - `sensor_readings`(device_id/temp/hum/soil/created_at, 보드가 2초마다 INSERT). RLS: anon INSERT+SELECT만
  - `devices`(id/led_on/fan_on/pump_on/updated_at, 시드 esp32-00~16). RLS: anon SELECT+UPDATE, grant는 `led_on, fan_on, pump_on` 컬럼만
- **migration-002 실행 완료**(2026-07-23, 사용자가 SQL Editor에서 직접 실행): `doctor-green-edu/supabase/migration-002-actuators.sql`: `devices.pump_on` 컬럼·UPDATE grant·`esp32-00`(교사 테스트 보드) 시드가 라이브 DB에 적용됨. 멱등 스크립트라 재실행해도 안전. 앱(`lib/eduSupabase.ts`의 `pumpColumnMissing`)과 펌웨어에는 컬럼 부재 시 `led_on,fan_on` 폴백이 그대로 남아 있음(새 Supabase 프로젝트로 갈아탈 때의 안전망).
- **무료 티어 주의**: Supabase 무료 플랜은 **1주 미사용 시 프로젝트 자동 일시정지**. 수업 당일 첫 요청이 실패할 수 있으니 수업 며칠 전·전날 대시보드에서 활성 상태 확인 필수. (이 리스크 때문에 교사 모니터링 B안은 Firebase RTDB로 결정된 이력: `doctor-green-edu/docs/design/ADR-001-교사-모니터링.md`)

### Vercel (doctor-green-edu 프로젝트)

- production 환경변수: `NEXT_PUBLIC_EDU_SUPABASE_URL`, `NEXT_PUBLIC_EDU_SUPABASE_ANON_KEY`(실물 모드 스위치 2종) + `KMA_SERVICE_KEY`(STEP 1 기상청 키).
- **⚠️ `NEXT_PUBLIC_*`은 빌드 타임에 번들로 인라인**된다(`lib/eduSupabase.ts` 상단 주석). env 값을 바꾸면 **반드시 재배포**해야 반영됨.

---

## 4. 하드웨어 확정 사실 (실측 2026-07-23)

현역 하드웨어는 **간이 스마트팜 키트 16+1대**. 원조 헥사보드는 **레거시(완전 미사용, 사용자 확정)**. 배선이 다르므로 혼용 금지(레거시 `esp32dev` env + `config.h` 이력은 구 hexa-smart-farm 저장소에만 보존, firmware/에는 미이관). 근거 문서: `firmware/docs/wiring.md`, `firmware/docs/edu-provisioning.md`, 실값: `firmware/include/config_edu.h`.

### 핀맵 (config_edu.h 기준, pindiag/actdiag 실측이며 팬·펌프·보조LED는 actdiag 스윕+사용자 육안 식별)

| 신호 | GPIO | 비고 |
|---|---|---|
| DHT11 DATA | **25** | 레거시 헥사보드는 33 이라 다름! |
| 토양수분 AOUT | **34** (ADC1) | 레거시는 32. 보정: `SOIL_RAW_DRY=2530` / `SOIL_RAW_WET=950` (1호기 공기 중·물컵 침지 실측; 기본값 3200/1300 아님) |
| 네오픽셀 LED DIN | 4 | 30개(`LED_COUNT`), 레거시와 동일 |
| 추가 LED 조명 | 18 (`LED2_PIN`) | HIGH-active, `led_on`으로 네오픽셀과 동시 on/off |
| 환기팬 | 19 (`FAN_PIN`) | HIGH-active, `fan_on` 연속 토글 |
| 워터펌프 | 23 (`PUMP_PIN`) | HIGH-active. **1회 급수 규약**: `pump_on=true` 감지 → 4초(`PUMP_RUN_MS`) 급수 → 보드가 **스스로 Supabase에 `pump_on=false` PATCH**(침수 방지). 급수 중 센서 전송 1회 결손 허용 |
| LCD I2C SDA/SCL | 21 / 22 | 1602, 주소 0x27 |

### 디바이스·플래시

- `esp32-00` = 교사 테스트 보드(**현재 플래시된 보드**, LED·팬·펌프 원격 종단검증 완료 §2), `esp32-01`~`16` = 학생용(방 번호 1:1). **02~16은 미플래시** → `cd /Users/henna/Desktop/doctor-green-edu/firmware && ./scripts/flash_edu.sh 2 16` (1대씩 꽂으며 진행; 업로드 직후 LCD에 `esp32-NN` 5초 표시 → 그때 스티커 라벨링, 나중엔 구분 불가). 플래시 세션 때 **보드 온라인 감시 모니터 재가동** 병행.
- WiFi: `ROBOT-SCIENCE`(과학관). `config_edu.h`에 하드코딩(gitignore). 2.4GHz만 지원, 캡티브 포털 불가.
- 빌드: `default_envs = edu01`(`platformio.ini`). env 미지정 `pio run`도 edu 빌드. CP2102(USB 허브 경유, `/dev/cu.usbserial-0001`) 기준 **첫 플래시 대당 ~5.5분 / 증분 ~20초** (16대 전체 ≈ 1.5시간, 여유 확보 필수).
- 진단 도구(15대 검수에 재사용): `pio run -e pindiag -t upload`(`src/pindiag/`: DHT 핀 스캔 + ADC1 6핀 1초 주기 스캔), `pio run -e actdiag -t upload`(`src/actdiag/`: 팬·펌프 GPIO 스윕, LCD에 후보 핀 표시).
- **시리얼 판독 주의**: pyserial로 모니터링 시 `dtr=False, rts=False`로 열어야 함. 기본값이면 DTR/RTS가 보드를 리셋 홀드 상태로 잡는다. 반대로 RTS 펄스를 주면 원격 리부팅 가능. (`firmware/README.md` "시리얼 판독 팁" 절에 문서화됨)

---

## 5. 작업 규칙 (사용자 지시, 위반 금지)

1. **오케스트레이션 원칙**: 메인 모델(대화 담당 에이전트)은 코드를 직접 짜거나 검증하지 않는다. 설계·비판적 검토 역할만 하고, 구현·검증은 하위 에이전트에 위임한다.
2. **프로덕션 배포(`vercel --prod`)는 사용자 승인 필요.** 임의 배포 금지.
3. doctor-green-edu의 `lib/sim.ts`와 `app/control/shared.tsx`는 여러 STEP 화면이 공유하는 코어이고 **병렬 에이전트 작업 충돌의 단골 지점**이므로 수정 시 다른 작업과 겹치지 않는지 확인.
4. **본 서비스(doctor_green) Supabase·API 키 회전이 백로그 최우선**(2026-07-07 감사, NCPMS·팜맵 키가 GitHub에 커밋된 이력). 교육용 Supabase와는 별개 건이며, 사용자가 직접 재발급해야 하는 사람-작업.
5. **교안·카피에 과장된 극적 연출 금지**. "전부 진짜였다" 같은 클라이맥스 연출을 사용자가 명시적으로 거부함. 담백한 설명체 유지.

---

## 6. 미완료 작업 (우선순위순)

0. **1차 베타테스트: 보드 1대 단독**(2026-07-26 사용자 확정): 15대 플래시 전에 흐름·문구·실물 연동을 1대로 먼저 검증한다. 준비 목록은 `docs/beta-test-checklist.md`(§0~§11이 1대 베타, §12가 교실 규모 확장). **전제 한 가지**: 앱의 방 번호는 1~15(`lib/sim.ts`의 `ROOMS`)이고 방 N ↔ `esp32-NN` 이라, 현재 플래시된 `esp32-00`은 학생 앱에서 열리지 않는다. 보드를 `esp32-01`로 재플래시해 방 1번으로 테스트한다(`./scripts/flash_edu.sh 1 1`, 증분 약 20초). 앱에 0번 방을 여는 방식은 본 수업 코드에 임시 코드가 섞이므로 쓰지 않는다.
0-b. **2026-07-25~26 보안·교사 화면 작업**(커밋 `50de34a`·`d4495bc`·`853329a`·문서 커밋): ① **보드 제어 쓰기 서버 경유**: anon 키가 번들에 있어 개발자도구로 아무 방 보드나 PATCH 할 수 있던 것을 `/api/device` 하나로 모아 값·핀·요청 수를 검증. `lib/eduSupabase.patchDevice` 가 그 라우트를 호출한다. ② **migration-004**(값 안전장치·리더보드 최고 기록 트리거)·**migration-005**(anon 은 끄는 방향만 되도록 트리거로 잠금) 신규, **둘 다 라이브 DB 미실행**. 005는 반드시 서비스 키 등록 → 재배포 → SQL 실행 순서. ③ **`/teacher` 신설**: 리더보드를 학생 허브에서 떼어내고 실습 데이터 초기화 패널(`/api/reset`, PIN 은 서버 검사) 추가. ④ 캡스톤 온도 조건을 "바깥 기온"(STEP 1)과 "센서 온도"(STEP 3)로 분리, STEP 3 위저드 실물/체험 키 분리, 접근성·조사 처리·체험 모드 평년 기온 등 수정. **신규 env 2종**: `EDU_SUPABASE_SERVICE_KEY`(선택·005 전제), `EDU_RESET_PIN`(미설정 시 코드 기본값 `4300`). 검증: tsc·lint·build 통과, smoke 18/18. **프로덕션 재배포 필요**(이 변경분 전부 미배포).
0-c. **2026-07-26 QA 교차검증 4갈래 결과**(실물 보드·서버 라우트·앱 회귀·교재 정합성): ① **보드 타이밍이 설정값과 크게 다름**: `SEND_INTERVAL_MS 2000`·`CONTROL_POLL_MS 3000`은 도달 불가능한 하한이고, esp32-01 실측은 **측정값 간격 중앙값 8.3초·평균 10.3초·최대 45.3초**, **제어 반응 5~16초**, 급수 클릭→자가 리셋 34.4초, 쿨다운 해제까지 70.7초. 원인은 루프가 전부 블로킹이고 TLS 핸드셰이크가 매 요청 새로 일어나는 것(펌웨어 개선 여지는 세션 재사용·논블로킹, 수업 후 과제). 이에 맞춰 `STALE_SEC` 15→50, `hasFreshReading` 기본 창 60→120초, GPIO 재전송 잠금을 고정 4초에서 **보드가 `probe_pin`을 null로 되돌릴 때까지**(최대 30초)로 변경, 앱·교재 문구를 "10초쯤 기다리기 / 20초 넘으면 확인 / GPIO 23번은 약 2분 뒤 재시험"으로 정정. ② **`/api/reset`에 요청 제한이 없어** 4자리 PIN 전수 대입이 가능했음 → 분당 8회 제한 추가(커밋 `1650534`). ③ **SQL 판서 슬라이드 번호 오기**: 문서가 19·20으로 안내했으나 실제는 **21·22**(19는 STEP 3 표지, 20은 개념). STEP 3이 통째로 막히는 오류라 강사 가이드·체크리스트 정정(교안 docx는 미반영, 다음 개정 때). ④ README STEP 표가 STEP 2·3·4를 "클라이언트 시뮬레이션"으로 적고 있어 실물 기준으로 정정. ⑤ ~~미해결~~ → **해결됨(2026-07-26)**: `LCD_TITLE` 은 「RAIM Smart Farm」으로 교체·재플래시 완료(firmware/include/config_edu.h), 교안 docx의 리더보드 위치·슬라이드 번호 서술, `/api/kma` 격자 범위 검사, e2e 미커버 경로(초기화 패널·`/api/reset`·캡스톤 두 온도 조건·STEP 2→4 모델 인계 성공 경로).
1. **15대 플래시 + 라벨링**: `cd /Users/henna/Desktop/doctor-green-edu/firmware && ./scripts/flash_edu.sh 1 16` (§4: **1번 보드 포함**, LCD 이름·GPIO 탐구 펌웨어가 전 보드에 필요) + **보드 온라인 감시 모니터 재가동**. 펌프 쿨다운은 esp32-00 하드웨어 검증 통과(2026-07-24). **플래시 전**: ① 테스트 보드에서 lcd_name·probe_pin 실기 검증(펌웨어 커밋 `46a6d73` 검증 절차 참고) ② `config_edu.h` WiFi를 과학관 `ROBOT-SCIENCE`로 복원.
1-b. **2026-07-24 실습 대확장** (사용자 "20분 → 120분" 요청): 전 STEP 세부 단계 위저드 전환, STEP 3에 SQL 콘솔 실습 2종(LCD 이름 `lcd_name`·GPIO 탐구 `probe_pin`, 전문 타이핑+엄격 검사+오류창), STEP 2에 데이터 품질·판단보류 실험 + 학습 곡선 페이싱·검증 정확도 대표 표기, 방별 리더보드(`room_scores`), 모바일 375px 대응 + QR 자산(docs/), 교안 29쪽·슬라이드 35장(SQL 전판서 19·20)·활동지 2쪽 확장판. **migration-003 라이브 DB 실행 완료**(리더보드 upsert 실측으로 확인). e2e 체계: smoke 14·a11y 10·mobile 11.
1-c. **2026-07-24 교안·교재 비판적 검토 반영**(전 STEP 코드 대조 검증 후 수정): ① **제어 폴링 표기 정정**: 센서 전송은 2초지만 제어 명령 폴링은 3초(`CONTROL_POLL_MS`)인데 교안·화면·문서가 전부 2초로 안내하고 있었음. 펌웨어는 그대로 두고 **문구만 "약 3초"로 통일**(교안 5곳·앱 5곳·주석 2곳·md 3종·슬라이드 5곳). ② **예비 보드 절차 정정**: `?room=16`은 앱이 1~15만 허용해 무시됨. 고장 보드 번호로 재플래시하는 절차로 교안 부록 D·§13·강사 가이드 수정. ③ **GPIO 23번 함정 명시**: 펌웨어 `PUMP_COOLDOWN_MS 55000`을 급수와 공유해 직전 급수 후 23번 탐구가 무반응(학생이 '아무 일 없음' 오답 기록 위험). 앱 안내 박스·교안·트러블슈팅에 "약 1분 뒤 재시험" 추가. ④ **"오늘의 비밀 공개" 전면 삭제**(사용자 지시): 교안 §12 절·슬라이드 1장·강사 가이드 3곳 제거, 학생이 물으면 그 자리에서 사실대로 설명하는 방식으로 대체(§5 극적 연출 금지 규칙과 정합). ⑤ **퀴즈 7→9문항**: SQL UPDATE·GPIO 배선 문항 추가(ESP32 뒤 6·7번, 판단보류가 8번으로 이동해 교안 §7 "퀴즈 8번" 서술과 일치), e2e 3파일의 문항 수 단언 갱신(`QUIZ_COUNT` 상수화). ⑥ **슬라이드 35→37장**: STEP 2 실험 2종 전용 슬라이드 2장 신규(16·17), 정리 퀴즈 8문항 2장 분할(29·30), 심화 상세 4장을 덱 맨 뒤 부록(34~37)으로 이동, 쪽 번호 전체 재부여. ⑦ 교육과정 연계표에 피지컬 컴퓨팅·데이터 저장 관리·알고리즘과 프로그래밍 3행 추가, 활동지에 **활동 4(STEP 4 촬영·판정) 신설**(기존 캡스톤은 활동 5). PDF 3종(교안 29쪽·활동지 2쪽·방배정표 1쪽) 재생성. 검증: tsc·lint·build 통과, smoke 14/14·a11y 10/10·mobile 11/11. 백업: `*.backup-20260724b.docx` / `*.backup-20260724b.pptx`. **프로덕션 재배포 필요**(퀴즈 문항·안내 문구 변경분).
2. ~~교안 전면 개편 완료 후 슬라이드·PDF 재작업~~ **완료(2026-07-23)**: 교안 개편은 커밋 `b2f36b8`(실물 기준 120분 재배분, 23쪽), 이후 슬라이드 33장(`스마트팜실습실_수업_슬라이드.pptx`, 백업 `*.backup-20260723.pptx`)·교안 인쇄용 PDF(23쪽)·활동지 PDF(부록 B 재추출) 전부 실물 기준으로 재작업됨. 심화 모듈 슬라이드 24~28은 변경 없음(현행 유지로 판단).
3. ~~액추에이터 육안 확인~~ **완료(2026-07-23)**: 팬 실제 회전·펌프 물 분사 사용자 육안 확인 답변 수령.
4. **NC-150 단독(학생 PC 없는 자리) 스트리밍**: ESP32에 USB 웹캠 직결은 불가로 결론. **라즈베리파이 수배 대기**(사용자). 현재 STEP 4는 학생 PC에 NC-150을 꽂는 구성으로 동작하므로 수업 블로커는 아님.
5. ~~real-lab → main 병합~~ **완료(2026-07-23 저녁)**: main이 real-lab을 fast-forward로 따라감. 이후 커밋도 real-lab 작업 후 main 동기화 체제. **수정 검토판(사전 점검 3종 보고서 반영 커밋)은 프로덕션 재배포 필요**(사용자가 `vercel --prod` 직접 실행).
6. **수업 직전**: Supabase SQL Editor에서 `truncate sensor_readings;` + `update public.devices set led_on=false, fan_on=false, pump_on=false;`(schema.sql 6절 주석 참고) → `npm run preflight`.
7. (별개 트랙) 본 서비스 키 회전(§5-4), doctor_green `training/aihub-data-prep` 브랜치의 별도 객체 탐지 모델 학습 작업.

---

## 7. 함정 목록 (다음 에이전트가 밟기 쉬운 것)

- **e2e를 "고치지" 말 것**: 실물 보드가 live면 STEP 3이 실물 모드로 열리는데, `e2e/helpers.ts`의 `openVirtualSensorLab`이 "가상 모드로 전환" 버튼으로 빠져나와 결정적으로 통과하게 견고화돼 있다(커밋 174d363). 테스트에 **센서 절대값 검증을 넣지 말 것**. 기준점 대비(개수 증가 등)로만 검증하는 패턴 유지.
- **프로덕션 env는 빌드 타임 인라인**(`NEXT_PUBLIC_*`). Vercel env 변경만으로는 반영 안 됨, 재배포 필수.
- **ADR·커밋 메시지에 본 서비스 키 유출을 언급하지 말 것**. GitHub push protection이 차단했던 이력 있음(`docs/ADR-001` 관련 메모리). 키 회전 건은 문서에 "키 회전"으로만 지칭.
- **`firmware/include/config_edu.example.h`는 2026-07-23 실측 핀맵으로 갱신됨**(DHT=25, SOIL=34, 보정 2530/950, LED2=18, FAN=19, PUMP=23). 이제 예제에서 재생성해도 핀은 안전하다. 단 WiFi 자격증명·Supabase 키는 예제에 없으므로 실파일(`firmware/include/config_edu.h`, gitignore) 분실 시 별도 복원 필요. 기준값 교차 확인: §4 표·`firmware/docs/wiring.md`.
- **교육용 anon 키는 수업 후 폐기 전제**다. 공개 노출에 과민할 필요는 없지만, 문서·커밋에 원문을 남기지 말고 위치만 가리킬 것(§3).
- **ADC 주의**: WiFi 사용 중 ESP32 ADC2 핀은 못 읽는다. 토양수분 추가 센서는 ADC1(32/33/35/36/39)만.
- doctor-green-edu는 **Next.js 16**이라 학습 데이터와 API가 다를 수 있음. doctor_green 쪽 `AGENTS.md` 규칙(코드 작성 전 `node_modules/next/dist/docs/` 확인)을 edu에도 준용할 것.

---

## 8. 처음 온 에이전트가 5분 안에 할 일

- [ ] `cd /Users/henna/Desktop/doctor-green-edu && git status && git log --oneline -5`: real-lab 브랜치·clean·HEAD가 `22289cd`인지 확인(달라졌으면 이 문서보다 워킹트리가 진실)
- [ ] 교육용 Supabase 대시보드에서 프로젝트 **일시정지 여부** 확인(무료 티어 1주 미사용 자동 정지, §3)
- [ ] https://doctor-green-edu.vercel.app/control/sensor 접속: 실물 프로브 동작 확인(보드 꺼져 있으면 가상 폴백이 정상)
- [ ] `npm run test:e2e` (로컬 9종, ~30초): 기준선 green 확인
- [ ] §5 작업 규칙 5개 숙지 (특히: 직접 코딩 금지·배포는 사용자 승인·극적 연출 금지)
- [ ] 사용자에게 확인할 것: ① 액추에이터 육안 확인(팬 회전·물 분사) 답변 ② 교안 개편 에이전트 진행 상태 ③ 라즈베리파이 수배 진행 상황 ④ 수업 확정 날짜·15대 플래시 일정
