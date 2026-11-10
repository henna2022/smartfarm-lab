# 신버전 화면이 붙일 API 목록 (R3 나머지, 2026-11-01)

R1 화면(`app/k/**`, `app/t/**`, A-01·T-05·T-06)이 부를 서버 API. 이번 브랜치(`feat/r3-rest`)에서 새로 생기거나 바뀐 것만 적는다.
기존 `/api/v2/enter`·`readings`·`device`·`score`·`battle`·`tune-limit`·`me`·`teacher/codes`·`teacher/reset`·`teacher/tune-limit`·`ops/*` 는 코드 머리 주석이 명세다.

## 공통

- 오류는 `{ "error": "코드" }`. 쓰기(POST·PATCH·DELETE)는 같은 출처에서만(`403 BAD_ORIGIN`). 키트 API만 예외.
- 신버전 DB가 설정 안 됨 `503 NOT_CONFIGURED`, DB 응답 실패 `502 UPSTREAM_ERROR`, 요청이 너무 잦음 `429 RATE_LIMITED`.
- 선생님 API는 `Authorization: Bearer <Supabase access token>`(`lib/v2/staffSession.ts` 의 `staffFetch`). 없거나 틀리면 `401 NOT_SIGNED_IN`, 권한 밖이면 `403 FORBIDDEN`.
- 학생 API는 `x-room-token`(`lib/v2/roomSession.ts` 의 `roomFetch`).

## A-01 선생님 관리 (AD_01, FR-R3-04) — 담당자·운영자만

### `GET /api/v2/admin/members?institution=<기관 ID>`
- 응답 `200 { members: [{ user_id, email, role, created_at }], invitations: [{ id, email, role, expires_at, created_at }] }`
  - `invitations` 는 아직 수락 안 된 초대만, 최근 순. 만료 지난 초대도 들어 있으니 화면이 `expires_at` 으로 「만료」 표시.
- 오류 `401`, `403 FORBIDDEN`(선생님·남의 기관)

### `POST /api/v2/admin/invitations`
- 요청 `{ institution, email, role: "admin" | "teacher" }`
- 응답 `201 { id, email, role, expires_at, mailed, link }`
  - 7일 뒤 만료. 같은 이메일에 기다리는 초대가 있으면 지우고 새로 보낸다(「다시 보내기」 버튼도 이 API).
  - `mailed:false` 면 메일이 안 나간 것. `link` 를 담당자에게 보여 주고 직접 전하게 한다(수락은 그 이메일로 로그인해야 됨).
- 오류 `400 BAD_EMAIL`, `400 BAD_ROLE`, `409 ALREADY_MEMBER`(이미 소속, A-01 「이미 소속된 이메일이면 거절」), `401`, `403`, `429`

### `DELETE /api/v2/admin/invitations` (초대 취소)
- 요청 `{ institution, id }` → `200 { ok: true }`
- 오류 `400 BAD_ID`, `404 NO_INVITATION`(이미 수락됐거나 남의 기관), `401`, `403`

### `DELETE /api/v2/admin/members` (내보내기)
- 요청 `{ institution, userId }` → `200 { ok: true }`. 계정은 남고 소속만 빠진다. 그 사람이 켠 테스트 모드도 바로 꺼진다.
- 오류 `409 LAST_ADMIN`(마지막 담당자. 화면은 그 줄의 버튼을 Disabled), `404 NOT_MEMBER`, `400 BAD_USER`, `401`, `403`

## 초대 수락 — T-01 로그인 화면

초대 메일 링크는 `<사이트>/t?invite=<토큰 43자>` 로 돌아온다(주소 `#` 뒤에 Supabase 로그인 토큰도 붙음).
화면은 `takeSessionFromUrl()` 로 로그인을 저장한 다음 아래를 부르고, 주소에서 `invite` 를 지운다.

### `POST /api/v2/invitations/accept`
- 요청 `{ token }` + Bearer
- 응답 `200 { institution: { id, code, name } }` → 그 뒤 `GET /api/v2/me` 를 다시 부르면 새 소속이 보인다.
- 오류 `404 INVALID_INVITATION`(토큰 틀림·만료·이미 씀·로그인한 이메일이 초대 이메일과 다름. 화면 문구 「초대받은 이메일로 로그인해 주세요.」), `401`, `429`

## T-06 테스트 모드 (TC_08) — 선생님·담당자·운영자

쿠키 `sfl_tm`(httpOnly, `/api/v2` 에만, 12시간)라 화면 스크립트는 못 읽는다. 상태는 GET 으로 묻는다.
켜진 PC 에서 학생 API는 그 기관 **시연 방(0번)** 으로 돈다: 측정값·키트 명령은 0번 키트, 점수·대결은 채점만 하고 실습 DB에 쓰지 않는다
(`score` → `{ posted:false, test:true }`, `battle` POST → `{ ..., saved:false, best:false, test:true }`). 단계 잠금 풀기는 화면 몫.

### `GET /api/v2/teacher/test-mode`
- 응답 `200 { on: false }` 또는 `{ on: true, until: ISO 시각, code: 기관 코드 }`. 정답은 없다. 로그인 필요 없음(학생 화면도 부름).

### `POST /api/v2/teacher/test-mode`
| 요청 | 로그인 | 응답 | 오류 |
|---|---|---|---|
| `{ institution, on: true }` | 필요 | `200 { on: true, until }` + 쿠키 | `401`, `403 FORBIDDEN`, `429`, `503 NO_SECRET` |
| `{ on: false }` | 필요 없음 | `200 { on: false }` + 쿠키 지움 | |
| `{ fill: true }` | 쿠키 | `200 { answers: { 칸 ID: 정답 } }` (「정답 채우기」 누른 순간만) | `403 NOT_TEST_MODE` |

- 운영자가 켠 테스트 모드는 시연 키트 명령이 `403 FORBIDDEN`(부록 2-2: 키트 명령 운영자 ×).

## T-05 흙 수분 관리 물 주기 (TC_07) — 그 기관 선생님·담당자만(운영자 ×)

### `POST /api/v2/teacher/water`
- 요청 `{ institution, room: 0 ~ 방 수 }` (0 = 시연 키트)
- 응답 `200 { ok: true, kit: "hana-03" }`
- 오류 `409 BOARD_OFF`(마지막 측정값 120초 넘음, 「키트가 꺼져 있어요」), `429 PUMP_COOLDOWN { waitMs }`(학생·선생님 물 주기 합쳐 55초에 한 번), `404 NO_KIT`, `400 BAD_ROOM`, `401`, `403`, `429 RATE_LIMITED`
- 학생 펌프 잠금(`EDU_PUMP_LOCK`)과 상관없이 된다.

## O-02 키트 비밀 키 (P1) — 운영자만

### `PATCH /api/v2/ops/kits` 에 `newKey: true`
- 요청 `{ id: "hana-03", newKey: true }` (방·보정값과 함께 보내도 됨)
- 응답 `200 { id, room, pump_run_ms, soil_dry_raw, soil_wet_raw, key }` — `key` 는 **이때 한 번만** 보인다. 화면은 복사 버튼과 「다시 볼 수 없음」 안내.
  다시 누르면 새 키, 옛 키는 바로 무효. 키가 생긴 키트는 공개 키 경로가 막히므로 펌웨어에 키를 넣은 뒤 누른다.
- 오류 `400 BAD_NEW_KEY`, `404 NO_KIT`, `401`, `403`

## 키트 API (P1) — 화면은 안 부름, 펌웨어용

`Authorization: Kit <키트 이름>.<비밀 키>`. 출처 검사 없음. 틀리면 `401 BAD_KIT_KEY`. 키트마다 분당 120.

| 메서드 | 요청 | 응답 | 오류 |
|---|---|---|---|
| `GET /api/v2/kit` | | `200 { led_on, fan_on, pump_on, window_open, lcd_name, probe_pin, auto_on, light_th, hum_th, soil_th, pump_run_ms, soil_dry_raw, soil_wet_raw, cmd, cmdExpiresAt }` (2분 지난 명령은 `pump_on:false, probe_pin:null`) | `404 NO_KIT` |
| `POST /api/v2/kit` | `{ temp?, hum?, soil?, light?, led_on?, fan_on?, pump_ran? }` | `201 { ok: true }` | `400 BAD_READING` |
| `PATCH /api/v2/kit` | `{ cmd, pump_on?: false, probe_pin?: null }` | `200 { acked: true | false }` (false = 그 사이 새 명령, 다시 읽기) | `400 BAD_CMD`, `400 BAD_ACK` |

## 꺼진 구버전 API (사이트 점검 H5)

`SFL_SUPABASE_URL` 이 있는 배포에서 `POST /api/device`·`POST /api/score` 는 `410 MOVED_TO_V2`. 신버전 화면은 `/api/v2/device`·`/api/v2/score` 만 쓴다.

## 학생 진행 보고(K-02·T-04, FR-R3)

### `POST /api/v2/progress`

- 방 토큰(`roomFetch`) 요청: `{ steps: { weather: boolean, ai: boolean, sensor: boolean, auto: boolean }, at: "hub" | "weather" | "ai" | "sensor" | "auto" | "battle" | "tune" | "quiz", trial: null | "internet" | "kit" | "choice" }`
- 응답 `200 { ok: true }`. 테스트 모드 PC·시연 방(0)은 검사만 하고 `200 { ok: true, test: true }`, 저장하지 않는다.
- 토큰의 기관·방·오늘 KST 날짜로 `room_progress` 한 줄을 upsert한다. `at`이 바뀔 때만 `at_since`를 갱신하고, 같은 화면이면 유지한다.
- 화면은 단계·완료 칸이 바뀔 때와 같은 화면에서 60초마다 한 번 보낸다.
- 오류 `400 BAD_PROGRESS`, `401 BAD_TOKEN`, `429 RATE_LIMITED`(방마다 분당 30회).

## T-04 수업 현황(FR-R3, 선생님·담당자·운영자)

### `GET /api/v2/teacher/overview?institution=<ID>`

- 응답 `200 { now: ISO, rooms: Room[] }`. `rooms`는 시연 방 0부터 기관 방 수까지 빠짐없이 번호순이다.
- `Room` 모양:

```ts
{
  room: number,
  kit: string | null,
  lastAt: ISO | null,
  latest: { temp: number | null, hum: number | null, soil: number | null, light: number | null } | null,
  progress: {
    weather: boolean, ai: boolean, sensor: boolean, auto: boolean,
    at: string, atSince: ISO, trial: string | null, updatedAt: ISO
  } | null,
  valAcc: number | null,
  battle: { score: number, leaf: number | null, ripe: number | null } | null,
  assess: { pre: boolean, post: boolean } | null   // R4: 오늘 · 이번 회차에 사전 · 사후를 냈는지. 0번 방은 null
}
```

- `progress`는 오늘 KST 날짜의 보고만. 0번 방의 `progress`·`valAcc`·`battle`은 항상 null이다.
- `valAcc`는 STEP 2 시험 정확도 0~1, `battle`은 대결 최고 점수다.
- 화면 판정: 키트 끊김은 `kit`이 있고 (`lastAt`이 없거나 `now - lastAt > 50초`), 체험 모드는 `progress.trial`이 있음, 막힘은 `progress`가 있고 `at !== "hub"`이며 `now - atSince > 10분`. 서버는 이 판정을 하지 않는다.
- 오류 `400 BAD_INSTITUTION`, `401 NOT_SIGNED_IN`, `403 FORBIDDEN`, `429 RATE_LIMITED`(기관마다 분당 60회).

## T-05 흙 수분 흐름(FR-R3, 선생님·담당자·운영자)

### `GET /api/v2/teacher/care?institution=<ID>&range=24h|7d`

- 응답 `200 { range: "24h" | "7d", bucketMinutes: 30 | 180, rooms: [{ room: number, kit: string | null, series: [{ t: ISO, soil: number | null, temp: number | null, hum: number | null }], watered: ISO[] }] }`
- 24h는 24시간 전부터 30분 평균, 7d는 7일 전부터 180분 평균이다. 방 0부터 방 수까지 모두 포함한다.
- `series`는 오래된 구간부터, `watered`는 `pump_ran`이 참이었던 구간의 시작 시각이다. 측정값이 없으면 빈 배열이다.
- 오류 `400 BAD_RANGE`, `400 BAD_INSTITUTION`, `401 NOT_SIGNED_IN`, `403 FORBIDDEN`, `429 RATE_LIMITED`(기관마다 분당 20회).
- `prune_sensor_readings` 는 3시간 지난 측정값을 30분마다 하나(경계 첫 30초)만 남기고 8일 지나면 지운다. 물 준 기록(`pump_ran`)은 8일까지 남겨 7일 흐름의 `watered` 가 빠지지 않는다. 3시간 넘은 구간 평균은 남은 값 기준이다.

## T-07 준비시간(FR-R4, 그 기관 선생님·담당자만, 운영자 ×)

### `GET /api/v2/teacher/prep?institution=<ID>`

- 응답 `200 { log: { logDate: "YYYY-MM-DD", minutes: number, note: string | null } | null }`. 해당 기관의 내 가장 최근 기록이다.

### `POST /api/v2/teacher/prep`

- 요청 `{ institution, minutes: 0~600 정수, note?: string }` 또는 R4 항목별 `{ institution, parts: { read?, training?, kit?, rehearsal?, other? }, note? }`(각 0~600 정수, 빠진 항목은 0). parts 를 보내면 minutes 는 그 합(600 이하)으로 정한다. 메모는 500자까지.
- 응답 `200 { log: { logDate: "YYYY-MM-DD", minutes: number, note: string | null, parts: { read, training, kit, rehearsal, other } | null } }`. GET 도 같은 모양.
- 기존 기록이 있으면 그 날짜(`log_date`)의 행을 고치고, 없으면 오늘 KST 날짜로 만든다. 생략한 메모는 null이다.
- 오류 `400 BAD_MINUTES`, `400 BAD_PARTS`(모르는 항목·범위 밖·합 600 초과), `400 BAD_NOTE`, `401 NOT_SIGNED_IN`, `403 FORBIDDEN`, `429 RATE_LIMITED`.
- GET·POST 합쳐 사용자·기관마다 분당 20회. 운영자는 그 기관 소속이 있어도 GET·POST 모두 거절한다.

## A-02 학기 말 설문(FR-R4, 그 기관 선생님·담당자만, 운영자 ×)

학기는 KST 3~8월 `YYYY-1`, 9~2월 `YYYY-2`이며 1·2월은 전년도 `-2`다. 예를 들어 2027년 2월은 `2026-2`다.

### `GET /api/v2/teacher/survey?institution=<ID>`

- 응답 `200 { term: "2026-2", survey: { intent: 1 | 2 | 3 | 4, reason: string | null, createdAt: ISO } | null }`. 해당 기관의 이번 학기 내 응답이다.

### `POST /api/v2/teacher/survey`

- 요청 `{ institution, intent: 1~4 정수, reason?: string }`. 이유는 1000자까지.
- 응답 `200 { term, survey: { intent: 1 | 2 | 3 | 4, reason: string | null, createdAt: ISO } }`.
- 이번 학기 응답이 있으면 PATCH하고 생성 시각은 유지한다. 없으면 새로 만들며 `role`은 현재 기관 소속 역할을 쓴다. 생략한 이유는 null이다.
- intent: 1 이어서 쓰겠음, 2 아마 쓰겠음, 3 잘 모르겠음, 4 쓰지 않겠음.
- 오류 `400 BAD_INTENT`, `400 BAD_REASON`, `401 NOT_SIGNED_IN`, `403 FORBIDDEN`, `429 RATE_LIMITED`.
- GET·POST 합쳐 사용자·기관마다 분당 20회. 운영자는 그 기관 소속이 있어도 GET·POST 모두 거절한다.

## R4 사전·사후 문항(S-03·S-12, FR-R4-01~03·07, 2026-11 구현)

설계: `Desktop/MAKENEW/스마트팜/개발/설계/R4_사전사후문항(2026.11)` 설계안. 문항 문장은 `lib/r4.ts`(정답 없음), 정답·채점·요약은 `lib/server/v2/assessment.ts`(서버 전용).
회차(run)는 기관마다 하나(`institutions.assess_run`)이고 「실습 데이터 초기화」(`POST /api/v2/teacher/reset`)가 1 늘린다. 응답은 지우지 않는다.

### `GET /api/v2/assessment` (학생, 방 토큰)

- 응답 `200 { set: "r4-v1", pre: boolean, post: boolean }` — 토큰의 기관 · 방 · 오늘 KST · 기관의 지금 회차에 냈는지. 테스트 모드 PC 는 `{ set, pre: false, post: false, test: true }`.
- 오류 `401 BAD_TOKEN`, `429 RATE_LIMITED`(GET·POST 합쳐 방마다 분당 20회), `503 NOT_CONFIGURED`.

### `POST /api/v2/assessment` (학생, 방 토큰)

- 요청 `{ phase: "pre" | "post", set: "r4-v1", answers: number[8] }`. 답은 0~3(보기), 4(모르겠어요). 기관 · 방 · 날짜 · 회차는 서버가 정한다(몸통 값은 무시).
- 응답 `201 { saved: true }`. 같은 회차 같은 단계 두 번째는 `409 ALREADY_SUBMITTED`(화면은 저장된 것으로 본다). 테스트 모드 PC 는 `200 { saved: false, test: true }`, 저장 안 함.
- 오류 `400 BAD_PHASE`, `400 BAD_SET`, `400 BAD_ANSWERS`, `401 BAD_TOKEN`, `429 RATE_LIMITED`.
- 화면(`app/control/AssessmentForm.tsx`, `lib/v2/assessment.ts`): 사전은 `/control` 관문(`PreGate`)이 이번 회차 미응답 + 이 PC 완료 STEP 0개일 때 `/control/pre` 로, 사후는 `/control/quiz` 앞. 제출이 끊기면 이 PC 에 두고 다음 화면에서 다시 보낸다.

### `GET /api/v2/teacher/assessment?institution=<ID>&date=YYYY-MM-DD` (선생님 · 담당자 · 운영자)

- `date` 를 빼면 오늘 KST. 응답 `200 { date, minPairs: 5, runs: Run[] }`, 회차 오름차순.
- `Run` = `{ run, pre, post, paired, preOnly, postOnly, preAvg, postAvg, gainPp, improved, unknownPre, unknownPost, items: [{ concept, pre, post }] }`. 비율은 0~100(소수 한 자리).
  평균 · 비율 · 문항별 값은 사전 · 사후를 모두 낸 방(짝)만 모아 계산하고, 짝이 `minPairs` 미만이면 null. 방 번호별 점수는 돌려주지 않는다.
- 오류 `400 BAD_INSTITUTION`, `400 BAD_DATE`, `401`, `403 FORBIDDEN`, `429 RATE_LIMITED`(기관마다 분당 30회).

### `GET /api/v2/teacher/assessment/csv?institution=<ID>&from=&to=` (선생님 · 담당자 · 운영자)

- 기간을 빼면 이번 학년도 3월 1일 ~ 오늘 KST, 최대 1년. `text/csv`(UTF-8 BOM), 파일 이름 `assessment-<기관코드>-<from>-<to>.csv`.
- 머리줄 `날짜,회차,짝번호,단계,문항세트,문1~문8,맞힌수,문항수,제출시각`. 문항 칸은 1 맞음 · 0 틀림 · ? 모르겠어요. 짝번호는 기관 · 날짜 · 회차 · 방을 `SFL_ROOM_SECRET` 으로 섞은 8자리(방 번호 없음).
- 오류 `400 BAD_RANGE`, `401`, `403`, `429`(분당 10회), `503 NO_SECRET`.

보관: `prune_assessments()`(pg_cron 매일 04:10 KST)가 수집 학년도가 끝나고 1년 지난 응답을 지운다(2027학년도 → 2029-03-01).
