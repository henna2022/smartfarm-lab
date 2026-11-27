#pragma once
// ─────────────────────────────────────────────────────────────
// 교육용(수업 16대) 공통 설정 — config_edu.example.h
//
// 사용법:
//   1) 이 파일을 include/config_edu.h 로 복사
//   2) 아래 [필수] 항목(WiFi, 교육용 Supabase URL/anon key)을 실제 값으로 채우기
//   3) pio run -e edu01 ~ edu16 으로 빌드/업로드 (scripts/flash_edu.sh 참고)
//
// config_edu.h 는 .gitignore 대상이라 커밋되지 않습니다.
// device_id 는 여기서 직접 쓰지 않습니다 — platformio.ini 의
// build_flags(-D DEVICE_NUM=N)로 "esp32-NN" 형식이 자동 생성됩니다.
// ─────────────────────────────────────────────────────────────

// ── [필수] WiFi (수업 장소 공유기) ─────────────
#define WIFI_SSID     "YOUR_CLASSROOM_WIFI_SSID"
#define WIFI_PASSWORD "YOUR_CLASSROOM_WIFI_PASSWORD"

// ── [선택] 예비 WiFi (리허설용 핫스팟 등) ──────
// 값을 채우면 보드가 기본망·예비망 중 보이는 쪽에 자동 접속합니다.
// 빈 문자열("")이면 기본망만 쓰는 기존 동작과 같습니다.
// 주의: ESP32는 2.4GHz 전용 — 폰 핫스팟은 2.4GHz 모드(아이폰: 호환성 최대화)여야 잡힙니다.
#define WIFI_SSID2     ""
#define WIFI_PASSWORD2 ""

// ── [필수] 교육용 Supabase (신설 프로젝트) ─────
// Dashboard → Project Settings → API 에서 복사 (anon key 사용)
#define SUPABASE_URL     "https://xxxxxxxxxxxx.supabase.co"
#define SUPABASE_API_KEY "your-edu-project-anon-key"

// ── 디바이스 ID 자동 생성 (수정 금지) ──────────
// platformio.ini 의 edu01~edu16 환경이 -D DEVICE_NUM=1~16 을 넘기고,
// 여기서 "esp32-01" ~ "esp32-16" 문자열 리터럴로 변환됩니다.
#ifndef DEVICE_NUM
#error "DEVICE_NUM is not defined. Build with an eduNN environment (e.g. pio run -e edu01)."
#endif
#if DEVICE_NUM < 0 || DEVICE_NUM > 99
#error "DEVICE_NUM must be between 0 and 99."
#endif
// DEVICE_NUM=0 은 교사 테스트 보드(edu00 env) — device_id "esp32-00"

#define EDU_STR_(x) #x
#define EDU_STR(x)  EDU_STR_(x)
#if DEVICE_NUM < 10
#define DEVICE_ID "esp32-0" EDU_STR(DEVICE_NUM)
#else
#define DEVICE_ID "esp32-"  EDU_STR(DEVICE_NUM)
#endif

// ── 핀 설정 (간이 스마트팜 키트 실측 2026-07-23) ──
#define DHT_PIN  25          // DHT11 DATA — 간이 스마트팜 16대 실측 (pindiag 스캔, 2026-07-23)
                             // (이관 전 구형 보드는 DHT=33/SOIL=32로 배선이 달랐음 — 혼용 금지)
#define DHT_TYPE DHT11

// 토양수분 센서 (ESP32 ADC1 핀만 사용: 32,33,34,35,36,39)
// WiFi 사용 중에는 ADC2(0,2,4,12~15,25~27)는 읽을 수 없음!
#define SOIL_PIN 34          // 간이 스마트팜 실측 (pindiag ADC 스캔, 2026-07-23)
                             // 공기 중 raw ≈ 2535로 유일하게 정전식 센서 대역(2500~3500) 안정값

// 토양수분 보정값 — 보정 절차는 docs/edu-provisioning.md ⑤ 참고
// 정전식 센서 기준: 공기/마른흙 ≈ 높음, 물속 ≈ 낮음
#define SOIL_RAW_DRY 2530    // 0%  — 간이 스마트팜 1호기 실측 (공기 중, 2026-07-23)
#define SOIL_RAW_WET 950     // 100% — 간이 스마트팜 1호기 실측 (물컵 침지 raw≈933)

// 조도센서 (KY-018 모양 3핀 아날로그 모듈: S·VCC·−) — STEP 4 자동화 「어두우면 LED」
// ADC1 핀만 된다(WiFi 중에는 ADC2 analogRead 불가). -1 로 두면 light 는 null, LED 자동 규칙은 쉰다.
#define LIGHT_PIN 35         // 간이 스마트팜 실측 (2026-10-21, 읽기 전용 진단 펌웨어)
// 밝기 보정값 — 어두울수록 raw 가 커진다(반비례). raw 를 이 두 값 사이에서 0~100%로 편다.
// 2026-10-21 실측: 실내 조명 1,245~1,295, 손으로 가림 3,400~4,095 (교실 불만 끈 값은 아직 모름 — 학생이 기준값으로 맞춘다)
// BRIGHT 850 이면 실내 조명이 약 86~88%로 나온다.
#define LIGHT_RAW_DARK   4095  // 0%
#define LIGHT_RAW_BRIGHT 850   // 100%

// 식물생장 LED (네오픽셀 스트립, PIN3 = GPIO4, 30개)
#define LED_PIN   4
#define LED_COUNT 30

// ── 액추에이터 (간이 스마트팜 실측 2026-07-23, actdiag PHASE A = HIGH-active) ──
#define LED2_PIN 18          // 추가 LED 조명 — 네오픽셀 스트립(GPIO4)과 별개, digitalWrite 제어
#define FAN_PIN  19          // 환기팬 (연속 동작, fan_on 토글)
#define PUMP_PIN 23          // 워터펌프 (1회 급수 시퀀스 전용)
// 1회 급수 시 펌프 가동 시간(ms). 1·6·9·14번은 물 끌어오는 힘이 약해 10초 (2026-10-24 실물 확인,
// 앱 lib/automation.ts pumpRunMs 와 같은 목록)
#if defined(DEVICE_NUM) && (DEVICE_NUM == 1 || DEVICE_NUM == 6 || DEVICE_NUM == 9 || DEVICE_NUM == 14)
#define PUMP_RUN_MS 10000
#else
#define PUMP_RUN_MS 4000
#endif
// 창문 서보 (MG90S, 자체 키트) — 신호 GPIO 26, 빨강 5V·갈색 GND(ESP32 GND 와 공통). 서보가 없는 키트는 이 세 줄을 지운다.
// 26번은 GPIO 탐구의 「반응 없는 핀」 자리다. 창문 키트는 펌웨어가 26번 탐구 펄스를 건너뛰어 탐구 정답(반응 없음)은 그대로다
#define WINDOW_PIN        26
#define WINDOW_CLOSED_DEG 0    // 닫힘 각도 — 케이스 경첩에 달고 실물로 맞춘다
#define WINDOW_OPEN_DEG   90   // 열림 각도
// (선택) 급수 후 쿨다운(ms) — 미정의 시 main.cpp 기본값 55000(55초) 사용.
// 쿨다운 중 pump_on=true 는 급수 없이 플래그만 리셋됨(물넘침 방지).
// 앱측 클라이언트 쿨다운(60초)보다 짧게 유지할 것 — 근거는 main.cpp 주석 참고.
// #define PUMP_COOLDOWN_MS 55000

// 1602 LCD (I2C, SDA=21 SCL=22, 주소 0x27)
#define LCD_ADDR 0x27
#define LCD_SDA  21
#define LCD_SCL  22
#define LCD_TITLE "MAKENEW"            // 1행 16칸(2행은 온습도)

// ── 전송 주기 (밀리초) ─────────────────────────
#define SEND_INTERVAL_MS 2000
#define CONTROL_POLL_MS  3000   // 제어상태(LED) 폴링 주기

// ── 부팅 시 device_id 표시 시간 (스티커 라벨링용) ──
#define BOOT_ID_SHOW_MS  5000
