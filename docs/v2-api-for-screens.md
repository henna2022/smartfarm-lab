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
| `GET /api/v2/kit` | | `200 { led_on, fan_on, pump_on, lcd_name, probe_pin, auto_on, light_th, hum_th, soil_th, pump_run_ms, soil_dry_raw, soil_wet_raw, cmd, cmdExpiresAt }` (2분 지난 명령은 `pump_on:false, probe_pin:null`) | `404 NO_KIT` |
| `POST /api/v2/kit` | `{ temp?, hum?, soil?, light?, led_on?, fan_on?, pump_ran? }` | `201 { ok: true }` | `400 BAD_READING` |
| `PATCH /api/v2/kit` | `{ cmd, pump_on?: false, probe_pin?: null }` | `200 { acked: true | false }` (false = 그 사이 새 명령, 다시 읽기) | `400 BAD_CMD`, `400 BAD_ACK` |

## 꺼진 구버전 API (사이트 점검 H5)

`SFL_SUPABASE_URL` 이 있는 배포에서 `POST /api/device`·`POST /api/score` 는 `410 MOVED_TO_V2`. 신버전 화면은 `/api/v2/device`·`/api/v2/score` 만 쓴다.
