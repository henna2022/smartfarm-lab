# 수업용 간이 스마트팜 키트 16대 프로비저닝 가이드

고등학생 수업용 **간이 스마트팜 키트 16대(현역 하드웨어)** 를 준비하는 절차입니다.
각 보드는 device_id `esp32-01`~`esp32-16`으로 **교육용 Supabase**(신설)의
`sensor_readings`에 온습도(DHT11)·토양수분을 POST하고,
`devices.led_on / fan_on / pump_on`을 폴링해 액추에이터를 제어합니다.
- `led_on` — 네오픽셀 스트립(GPIO4) + 추가 LED 조명(GPIO18) 동시 on/off
- `fan_on` — 환기팬(GPIO19) 연속 동작 토글
- `pump_on` — 워터펌프(GPIO23) **1회 급수**: true 감지 시 4초(`PUMP_RUN_MS`) 급수 후
  보드가 스스로 `pump_on=false`로 PATCH (연속 급수 방지).
  `pump_on` 컬럼이 없는 마이그레이션 전 DB에서도 `led_on,fan_on`만으로
  자동 폴백하므로 기존 배포와 호환됩니다. (핀맵 상세: `docs/wiring.md`)

- 빌드 환경: `platformio.ini`의 `edu01`~`edu16` (device_id는 `-D DEVICE_NUM=N`으로 자동 생성)
  — `default_envs = edu01`이라 env 지정 없이 `pio run` 해도 edu 빌드가 기본입니다.
- 공통 설정: `include/config_edu.h` (커밋 안 됨 — `include/config_edu.example.h` 복사 후 값 채우기)
- 키트 실측 핀(2026-07-23, pindiag): **DHT=GPIO25, SOIL=GPIO34**
  (이관 전 구형 보드는 33/32로 달랐음 — 혼용 금지)

---

## ① macOS에서 ESP32 시리얼이 안 잡힐 때

보드를 꽂아도 `ls /dev/cu.*`에 `usbserial`/`wchusbserial`/`SLAB` 계열이 안 보이면
(현재 이 맥이 그 상태입니다) 아래 순서로 점검하세요.

### 1. 케이블부터 의심 (가장 흔한 원인)
- **충전 전용 케이블**은 데이터선이 없어 시리얼이 절대 잡히지 않습니다.
  보조배터리 동봉 케이블·저가 케이블에 특히 많습니다.
- 확인법: 그 케이블로 폰을 맥에 연결했을 때 "사진 접근 허용" 등 데이터 연결 반응이
  없으면 충전 전용입니다. → **데이터 지원 케이블로 교체** 후 재시도.

### 2. USB-시리얼 드라이버 설치
보드(ESP32 개발보드)의 USB 칩에 따라 드라이버가 다릅니다. 칩에 적힌 글자를 확인하세요.

| 칩 | 잡히는 포트 이름 | 드라이버 |
|----|------------------|----------|
| CH340 / CH9102 (WCH) | `/dev/cu.wchusbserial*`, `/dev/cu.usbserial*` | WCH 공식 "CH34x VCP Driver for macOS" 설치 |
| CP210x (Silicon Labs) | `/dev/cu.SLAB_USBtoUART`, `/dev/cu.usbserial*` | Silicon Labs "CP210x VCP Driver for macOS" 설치 |

- 설치 후 macOS **시스템 설정 → 개인정보 보호 및 보안**에서 차단된 시스템 확장을
  "허용"해야 할 수 있습니다(허용 후 재부팅 요구될 수 있음).
- 최신 macOS는 CH340/CP210x 기본 드라이버(`/dev/cu.usbserial-XXXX`)가 내장된 경우도
  있으니, 케이블 교체만으로 잡히는지 먼저 확인하세요.

### 3. 그래도 안 되면
- 다른 USB 포트/허브 없이 직결로 시도
- `ls /dev/cu.*`를 꽂기 전/후로 비교해 새로 생기는 항목 확인
- 시스템 정보(⌥+애플메뉴 → 시스템 정보 → USB)에서 장치 인식 자체가 되는지 확인
  — USB 목록에도 없으면 케이블 또는 보드 하드웨어 문제

---

## ② 16대 플래시 절차

### 사전 준비 (1회)
1. `include/config_edu.example.h` → `include/config_edu.h` 복사
2. `config_edu.h`에서 채우기:
   - `WIFI_SSID` / `WIFI_PASSWORD` — **수업 장소** 공유기 (2.4GHz만 지원!)
   - `SUPABASE_URL` / `SUPABASE_API_KEY` — 교육용 Supabase 프로젝트의 URL·anon key
3. 교육용 Supabase에 테이블 준비:
   - `sensor_readings` (device_id, temp, hum, soil …)
   - `devices` — id가 `esp32-01`~`esp32-16`인 행 16개
     (`led_on`, `fan_on`, `pump_on` boolean — `pump_on`은 급수 후 보드가 스스로
     false로 되돌리므로 anon 키에 UPDATE 권한(RLS) 필요.
     컬럼 마이그레이션 전이라도 펌웨어는 `led_on,fan_on` 폴백으로 동작함)
4. 빌드 확인: `pio run -e edu01`

### 일괄 플래시
```bash
./scripts/flash_edu.sh        # 1번부터
./scripts/flash_edu.sh 7      # 7번부터 재개
./scripts/flash_edu.sh 7 12   # 7~12번만
```
스크립트가 안내하는 대로 **한 번에 1대씩** 꽂으면:
포트 자동 감지 → `pio run -e eduNN -t upload` → 성공 시 다음 번호로 진행합니다.

업로드 직후 보드 LCD 1행에 `esp32-NN`이 약 5초간 표시됩니다(그 후 평상시 화면으로 복귀).
**이 표시를 보고 바로 스티커를 붙이세요** — 나중에 구분할 방법이 없습니다.

---

## ③ 스티커 라벨링 · 방 번호 매핑표

- 스티커에는 `esp32-NN`의 **NN(두 자리 숫자)** 만 크게 적어도 충분합니다.
- 보드 본체와 **USB 어댑터/케이블 묶음**에 같은 번호를 붙이면 관리가 쉽습니다.

| 방(모둠) | device_id | 스티커 | 확인 ✓ |
|:---:|:---:|:---:|:---:|
| 교사 테스트 보드 | esp32-00 | 00 | |
| 1 | esp32-01 | 01 | |
| 2 | esp32-02 | 02 | |
| 3 | esp32-03 | 03 | |
| 4 | esp32-04 | 04 | |
| 5 | esp32-05 | 05 | |
| 6 | esp32-06 | 06 | |
| 7 | esp32-07 | 07 | |
| 8 | esp32-08 | 08 | |
| 9 | esp32-09 | 09 | |
| 10 | esp32-10 | 10 | |
| 11 | esp32-11 | 11 | |
| 12 | esp32-12 | 12 | |
| 13 | esp32-13 | 13 | |
| 14 | esp32-14 | 14 | |
| 15 | esp32-15 | 15 | |
| 16 | esp32-16 | 16 | |

> 방 N ↔ esp32-NN 을 1:1로 고정하면 앱/대시보드에서 "N번 방" = "esp32-NN"으로
> 바로 매칭됩니다. 예비 보드를 준비한다면 15·16번을 예비로 돌리는 것도 방법입니다.

---

## ④ 수업 당일 체크리스트 (전원만 켜면 되게)

**전날까지**
- [ ] 16대 전부 플래시·스티커 완료 (②·③)
- [ ] 수업 장소 WiFi SSID/비번이 `config_edu.h`에 넣은 값과 일치하는지 최종 확인
  (학교 WiFi가 캡티브 포털(로그인 페이지)이면 ESP32 연결 불가 → 별도 공유기 준비)
- [ ] 보드 1대를 실제로 켜서: LCD에 id 표시 → WiFi 연결 → Supabase에 행이 쌓이는지 확인
- [ ] 교육용 Supabase `devices`에 16행 존재 + `led_on`/`fan_on` 토글, `pump_on` 1회 급수 반응 확인
  (급수 테스트는 펌프 호스를 물통에 넣고! `pump_on`이 4초 뒤 자동 false로 돌아오는지 확인)
- [ ] DHT11·토양수분 센서·LED 스트립 체결 상태 확인
  (**간이 스마트팜 16대 실측 핀: DHT=GPIO25, SOIL=GPIO34**, LED=GPIO4 — `config_edu.h` 기준)
- [ ] DHT·토양수분이 안 읽히는 보드는 핀 스캔으로 배선 확인: `pio run -e pindiag -t upload`
  → 시리얼(115200)에서 DHT는 `[FOUND] GPIO=NN ...`, 토양수분은 이어지는
  `[ADC] 32=..~39=..` 스캔에서 2500~3500 안정값(공기 중)을 보이는 핀 확인
  (`src/pindiag/pindiag.cpp` 참고)

**당일 현장**
- [ ] 방 번호 순서대로 보드 배치 (매핑표 ③)
- [ ] USB 전원(어댑터/멀티탭) 연결 → 부팅 시 LCD 1행에 `esp32-NN` 표시로 번호 재확인
- [ ] 2~3분 뒤 대시보드에서 16대 전부 데이터 들어오는지 확인
- [ ] 안 들어오는 보드: LCD 2행에 온습도가 갱신되는지(센서 OK), 시리얼 로그로 WiFi 확인
- [ ] 예비: 데이터 케이블 1개 + 노트북(재플래시용), 여분 보드 있으면 함께

---

## ⑤ 토양수분 보정 (SOIL_RAW_DRY / SOIL_RAW_WET) 간이 절차

센서 개체차가 있어 기본값(3200/1300)으로도 수업은 가능하지만, 여유가 있으면 보정하세요.
(키트 1호기 실측: 공기 중 raw ≈ 2530 — 기본값 3200 기준으로는 공기 중에서도
35%로 표시되므로, 키트에서는 보정을 권장합니다.)

1. 아무 보드나 1대를 USB로 연결하고 시리얼 모니터 열기:
   `pio device monitor -b 115200`
   > pyserial 스크립트로 직접 읽는 경우 **반드시 dtr=False, rts=False 로 설정 후 open** 하세요.
   > 기본값(DTR/RTS=True)은 ESP32 자동 부트로더 회로가 보드를 리셋 상태로 홀드합니다.
   > RTS를 잠깐 True→False 펄스하면 원격 리부팅으로도 쓸 수 있습니다.
   > 예제 코드는 README의 "시리얼 판독 팁 (pyserial)" 절 참고. (현장 실측 확인)
2. 센서를 **공기 중(또는 완전 마른 흙)** 에 두고 `[SOIL] raw=XXXX` 값 기록 → `SOIL_RAW_DRY`
3. 센서 금속부를 **물컵에** 담그고(기판 상단 전자부는 물에 닿지 않게!) raw 값 기록 → `SOIL_RAW_WET`
4. `include/config_edu.h`의 두 값을 갱신 → 16대 재플래시(②)
   - 시간이 없으면 대표 1대 값으로 전체 적용해도 수업용으로는 충분합니다.
5. 검증: 마른 상태 ≈ 0%, 물속 ≈ 100%가 나오면 완료.

> 참고: 정전식(capacitive) 센서 기준 건조=raw 높음, 젖음=raw 낮음입니다.
> 저항식 센서를 섞어 쓰면 값 범위가 달라지니 같은 모델 16개로 통일하세요.
