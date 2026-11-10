# 회로 연결 (ESP32)

> **대상 하드웨어 = 간이 스마트팜 키트(ESP32) 16+1대** (`include/config_edu.h`, env `edu00~16`).
> (이관 전 구형 보드는 DHT=GPIO33/SOIL=GPIO32로 배선이 달랐음 — 혼용 금지, 이력은 구 저장소 참고)
>
> | 신호 | GPIO (실측 2026-07-23) |
> |------|------|
> | DHT11 DATA | **25** |
> | SOIL AOUT  | **34** |
> | LED(네오픽셀) DIN | 4 |
> | 추가 LED 조명 | **18** (HIGH-active) |
> | 환기팬 | **19** (HIGH-active) |
> | 워터펌프 | **23** (HIGH-active) |
> | LCD SDA/SCL | 21 / 22 |
>
> 키트의 DHT·SOIL 핀은 pindiag 실측값입니다(DHT 스캔 + ADC1 6핀 스캔).
> 배선이 의심되면 핀 스캔: `pio run -e pindiag -t upload` (`src/pindiag/` 참고)
> — 부팅 후 DHT 스캔 1패스 → 이후 `[ADC] 32=..~39=..` 아날로그 스캔이 1초마다 출력됩니다.

## DHT11 (온·습도)
| DHT11 핀 | ESP32 핀 | 설명         |
|----------|----------|--------------|
| VCC      | 3.3V     | 전원         |
| GND      | GND      | 그라운드     |
| DATA     | **GPIO 25** | 데이터 — 간이 스마트팜 키트 실측 (`config_edu.h`의 DHT_PIN) |

> DHT11 DATA 핀과 VCC 사이에 **10kΩ 풀업 저항** 연결 권장

## 토양수분 센서 (아날로그)
| 센서 핀 | ESP32 핀 | 설명 |
|---------|----------|------|
| VCC     | 3.3V     | 전원 |
| GND     | GND      | 그라운드 |
| AOUT    | **GPIO 34** | 아날로그 출력 — 간이 스마트팜 키트 실측 (`config_edu.h`의 SOIL_PIN, pindiag ADC 스캔 2026-07-23) |

> ⚠️ **ADC1 핀(32,33,34,35,36,39)만 사용.** WiFi가 켜지면 ADC2 핀(0,2,4,12~15,25~27)은
> 읽히지 않습니다.
>
> **보정:** 업로드 후 시리얼 모니터(115200)의 `[SOIL] raw=...` 값을 보고,
> 센서를 마른 흙(또는 공기)에 둘 때의 raw → `SOIL_RAW_DRY`,
> 물에 담갔을 때의 raw → `SOIL_RAW_WET` 에 넣어 config_edu.h를 맞추세요.
> (교육용 16대 절차는 `docs/edu-provisioning.md` ⑤ 참고)
> 참고: 간이 스마트팜 키트 1호기의 공기 중 실측 raw ≈ 2530 — 기본값
> `SOIL_RAW_DRY=3200`보다 낮아 공기 중에서도 35%로 표시되므로 보정 권장.

## 조도센서 (KY-018 모양 3핀 아날로그 모듈) — STEP 4 자동화
| 센서 핀 | ESP32 핀 | 설명 |
|---------|----------|------|
| VCC     | 3.3V     | 전원 |
| −       | GND      | 그라운드 |
| S       | **GPIO 35** | 아날로그 출력 — 간이 스마트팜 키트 실측 2026-10-21 (`config_edu.h`의 LIGHT_PIN) |

> 어두울수록 raw 가 커진다(반비례). 2026-10-21 실측: 실내 조명 1,245~1,295, 손으로 가림 3,400~4,095.
> `LIGHT_RAW_DARK`(0%)·`LIGHT_RAW_BRIGHT`(100%)로 0~100%로 편다. 시리얼 `[LIGHT] raw=...` 로 보정.
> ADC1 핀이어야 한다(WiFi 중 ADC2 analogRead 불가). 다른 핀이면 `LIGHT_PIN` 숫자 하나만 바꾼다(-1 = 없음).

## 식물생장 LED (네오픽셀 스트립 30개)
| 스트립 핀 | ESP32 핀 | 설명 |
|-----------|----------|------|
| VCC       | 5V       | 전원 |
| GND       | GND      | 그라운드 |
| DIN       | GPIO 4   | 데이터 (`config_edu.h`의 LED_PIN) |

## 액추에이터 (추가 LED 조명 · 환기팬 · 워터펌프)
간이 스마트팜 키트 실측(actdiag GPIO 스윕 + 육안 식별, 2026-07-23). **전부 HIGH-active**
(actdiag PHASE A에서 반응). `config_edu.h`의 핀 정의 기준입니다.

| 액추에이터 | ESP32 핀 | 매크로 | 제어 방식 |
|-----------|----------|--------|-----------|
| 추가 LED 조명 | **GPIO 18** | `LED2_PIN` | `devices.led_on` — 네오픽셀 스트립(GPIO4)과 **동시에** on/off |
| 환기팬 | **GPIO 19** | `FAN_PIN` | `devices.fan_on` — 연속 동작 토글 |
| 워터펌프 | **GPIO 23** | `PUMP_PIN` | `devices.pump_on` — **1회 급수 시퀀스** (아래 참고) |
| 창문 서보 MG90S (자체 키트) | **GPIO 26** | `WINDOW_PIN` | `devices.window_open` — 열기·닫기 각도(`WINDOW_OPEN_DEG`·`WINDOW_CLOSED_DEG`). 빨강 5V·갈색 GND·주황 신호 |

> **펌프 1회 급수 방식:** `pump_on=true`를 폴링에서 감지하면 펌프를
> `PUMP_RUN_MS`(기본 4초) 동안 켰다 끄고, 보드가 **스스로 Supabase에
> `pump_on=false`를 PATCH**해 되돌립니다(연속 급수로 인한 침수 방지).
> 급수 4초 동안은 센서 전송이 1회 정도 결손될 수 있습니다(허용 범위).
>
> **마이그레이션 전 호환:** `devices`에 `pump_on` 컬럼이 아직 없으면 select가
> 400이 나는데, 펌웨어가 자동으로 `led_on,fan_on`만으로 폴백하고 약 1분마다
> 재시도하므로 기존 15대 펌웨어와 섞여 있어도 죽지 않습니다.

## 1602 LCD (I2C)
| LCD 핀 | ESP32 핀 | 설명 |
|--------|----------|------|
| VCC    | 5V       | 전원 |
| GND    | GND      | 그라운드 |
| SDA    | GPIO 21  | I2C 데이터 (LCD_SDA) |
| SCL    | GPIO 22  | I2C 클럭 (LCD_SCL) |

주소는 0x27 (`LCD_ADDR`).

## 토양수분 센서 4개로 늘릴 때
간이 스마트팜 키트는 GPIO 34가 이미 1번 센서이므로,
추가 센서는 **GPIO 32, 33, 36, 39** 중 빈 ADC1 핀에(35 는 조도센서) AOUT을 연결하세요
(전원·GND는 공유 가능). 펌웨어에서 핀을 읽어 `soil1~soil4` 로 POST 하면 됩니다.
(보드 추가 불필요)
