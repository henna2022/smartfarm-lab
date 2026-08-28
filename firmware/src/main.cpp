#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <Adafruit_NeoPixel.h>
#include <Wire.h>
#include <LiquidCrystal_PCF8574.h>
#include "config_edu.h"     // 수업용 16+1대: platformio.ini edu00~edu16 환경 (DEVICE_NUM → "esp32-NN")

DHT dht(DHT_PIN, DHT_TYPE);                                       // DHT11 DATA (DHT_PIN=25 실측)
Adafruit_NeoPixel led(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);  // 네오픽셀 스트립 (LED_PIN=4)
LiquidCrystal_PCF8574 lcd(LCD_ADDR);                              // 1602 LCD (I2C 0x27)

bool g_ledOn = false;
bool g_fanOn = false;

// ── WiFi 연결 ──────────────────────────────
//   기본망(WIFI_SSID)에 더해 예비망(WIFI_SSID2 — 리허설용 핫스팟 등)을 등록해 두면
//   보이는 쪽에 자동 접속한다. 덕분에 집 테스트 → 과학관 수업을 재플래시 없이 오간다.
//   WIFI_SSID2 가 빈 문자열이면 기존과 완전히 같은 단일망 동작이다.
#include <WiFiMulti.h>
static WiFiMulti wifiMulti;

// 한 번의 connectWifi() 시도가 이 시간 안에 못 붙으면 일단 loop() 로 되돌아간다
// (postReading/pollControl 이 계속 돌 수 있게 하기 위함 — 무한 블로킹 방지).
#ifndef WIFI_CONNECT_TIMEOUT_MS
#define WIFI_CONNECT_TIMEOUT_MS 15000UL
#endif
// AP 가 응답을 안 주는 상태가 이만큼 누적되면 워치독도 못 잡는 이 블로킹 루프 대신
// 스스로 재부팅해 복구를 시도한다 (감시 없는 무한 대기 방지, 최후 안전망).
#ifndef WIFI_RESTART_AFTER_MS
#define WIFI_RESTART_AFTER_MS 300000UL
#endif

void connectWifi() {
  static bool registered = false; // 재접속 때 addAP 가 중복 누적되지 않게 1회만 등록
  static unsigned long downSinceMs = 0;  // 연속 연결 실패가 시작된 시각(0=현재 정상)
  if (!registered) {
    wifiMulti.addAP(WIFI_SSID, WIFI_PASSWORD);
#if defined(WIFI_SSID2)
    if (WIFI_SSID2[0] != '\0') wifiMulti.addAP(WIFI_SSID2, WIFI_PASSWORD2);
#endif
    registered = true;
  }
  Serial.printf("WiFi 연결 중: %s%s\n", WIFI_SSID,
#if defined(WIFI_SSID2)
                WIFI_SSID2[0] != '\0' ? " (+예비망)" :
#endif
                "");
  if (downSinceMs == 0) downSinceMs = millis();
  unsigned long attemptStart = millis();
  // 재시도 간격에 보드별 지터(0~299ms, DEVICE_NUM 기반)를 더해, AP/백엔드
  // 장애로 여러 보드가 동시에 끊겼다가 동시에 재시도를 몰아치는 것(retry
  // storm)을 완화한다. 16대가 완전히 같은 타이밍에 재시도하지 않게 하는
  // 목적이라 진짜 난수는 필요 없다 — 보드마다 고정된 값이면 충분하다.
  unsigned long retryDelayMs = 500UL + ((unsigned long)DEVICE_NUM * 37UL) % 300UL;
  while (wifiMulti.run() != WL_CONNECTED) {
    delay(retryDelayMs);
    Serial.print(".");
    if (millis() - attemptStart > WIFI_CONNECT_TIMEOUT_MS) {
      unsigned long downFor = millis() - downSinceMs;
      Serial.printf("\n[WiFi] %lu ms 동안 미연결 — 이번 시도 포기, 다음 주기에 재시도 (누적 %lu ms)\n",
                    WIFI_CONNECT_TIMEOUT_MS, downFor);
      if (downFor > WIFI_RESTART_AFTER_MS) {
        Serial.println("[WiFi] 장시간 연결 실패 — 재부팅으로 복구 시도");
        delay(100);
        ESP.restart();
      }
      return;  // 연결 미완료 상태로 반환 — 호출자는 WiFi.status() 로 계속 확인
    }
  }
  downSinceMs = 0;  // 연결 성공 — 누적 실패 시각 리셋
  Serial.printf("\n연결 완료: %s · IP: %s\n", WiFi.SSID().c_str(),
                WiFi.localIP().toString().c_str());
}

// ── 네트워크 회복 안전망 ───────────────────────
// WiFi(L2)는 CONNECTED 로 유지된 채 실제 HTTPS 요청(TLS 핸드셰이크 등)만
// 계속 실패하는 경우, connectWifi() 는 WiFi.status() 만 보므로 전혀
// 트리거되지 않는다 — 이 사각지대를 메우는 최후 안전망.
// 연속 실패가 임계치를 넘으면 스스로 재연결을 시도해 저하된 링크/세션을
// 새로 맺는다. postReading/patchDeviceSelf/getDeviceState 가 공유해서 쓴다.
#ifndef NET_FAIL_RECONNECT_THRESHOLD
#define NET_FAIL_RECONNECT_THRESHOLD 3
#endif
static uint8_t g_netFailStreak = 0;
static void noteNetResult(bool ok) {
  if (ok) { g_netFailStreak = 0; return; }
  if (++g_netFailStreak >= NET_FAIL_RECONNECT_THRESHOLD) {
    Serial.printf("[NET] 연속 %u회 통신 실패(WiFi는 연결 상태) — 강제 재연결 시도\n", g_netFailStreak);
    g_netFailStreak = 0;
    WiFi.disconnect();
    connectWifi();
  }
}

// ── LED 켜기/끄기 (네오픽셀 30개, 켜면 따뜻한 흰색) ──
// EDU 빌드는 추가 LED 조명(LED2_PIN=GPIO18, HIGH-active)도 동시에 on/off
void setLed(bool on) {
  uint32_t c = on ? led.Color(80, 80, 60) : led.Color(0, 0, 0);
  for (int i = 0; i < LED_COUNT; i++) led.setPixelColor(i, c);
  led.show();
#ifdef EDU_BUILD
  digitalWrite(LED2_PIN, on ? HIGH : LOW);
#endif
  g_ledOn = on;
}

// ── LCD 1번째 줄: 기본 타이틀 또는 학생 이름(devices.lcd_name) ──
// HD44780 은 한글을 못 그리므로 출력 가능한 ASCII(32~126)만 남기고 16자로 자른다.
// 정제 결과가 비면(null/빈 문자열/비ASCII만) 기본 타이틀(LCD_TITLE)로 복귀.
// 마지막 표시값을 캐시해 값이 바뀔 때만 다시 그린다 (폴링마다 LCD 쓰기 방지).
static char g_lcdName[17] = "\x01";  // 부팅 직후 첫 호출이 반드시 그리도록 유효하지 않은 초기값
void applyLcdName(const char *raw) {
  char clean[17];
  int n = 0;
  for (const char *p = raw; *p && n < 16; ++p) {
    if (*p >= 32 && *p < 127) clean[n++] = *p;
  }
  clean[n] = '\0';
  if (strcmp(clean, g_lcdName) == 0) return;
  strcpy(g_lcdName, clean);
  char line[17];
  snprintf(line, sizeof(line), "%-16s", n > 0 ? clean : LCD_TITLE);  // 16칸 패딩 (잔상 제거)
  lcd.setCursor(0, 0);
  lcd.print(line);
  Serial.printf("[LCD] 1행 표시: %s\n", n > 0 ? clean : LCD_TITLE " (기본)");
}

// ── LCD 2번째 줄에 온습도 표시 ──
void updateLcd(float temp, float hum) {
  char line[17];
  snprintf(line, sizeof(line), "T:%dC  H:%d%%", (int)temp, (int)hum);
  // 16칸 채우기 (이전 글자 잔상 제거)
  int n = strlen(line);
  for (int i = n; i < 16; i++) line[i] = ' ';
  line[16] = '\0';
  lcd.setCursor(0, 1);
  lcd.print(line);
}

// ── 토양수분 읽기 (SOIL_PIN=34, ADC1) ─────
int readSoil() {
  int raw = analogRead(SOIL_PIN);
  long pct = map(raw, SOIL_RAW_DRY, SOIL_RAW_WET, 0, 100);
  if (pct < 0)   pct = 0;
  if (pct > 100) pct = 100;
  Serial.printf("[SOIL] raw=%d -> %ld%%\n", raw, pct);
  return (int)pct;
}

// ── Supabase에 센서 데이터 POST ────────────
void postReading(float temp, float hum, int soil) {
  if (WiFi.status() != WL_CONNECTED) { connectWifi(); }

  HTTPClient http;
  String url = String(SUPABASE_URL) + "/rest/v1/sensor_readings";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_API_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_API_KEY);
  http.addHeader("Prefer", "return=minimal");

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["temp"]      = serialized(String(temp, 1));
  doc["hum"]       = serialized(String(hum, 1));
  doc["soil"]      = soil;

  String body;
  serializeJson(doc, body);

  int code = http.POST(body);
  if (code == 201) {
    Serial.printf("[OK] temp=%.1f°C  hum=%.1f%%  soil=%d%%\n", temp, hum, soil);
  } else {
    Serial.printf("[ERR] HTTP %d  body=%s\n", code, http.getString().c_str());
  }
  noteNetResult(code > 0);  // code>0 이면 TLS까지는 통과(응답 코드 자체는 실패여도 무관)
  http.end();
}

#ifdef EDU_BUILD
// ── devices 자기 행 PATCH 공용 헬퍼 (1회성 플래그 자가 리셋용) ──
// 반환값: PATCH 성공 여부 — 호출자가 실패 시 "리셋 미확인" 상태를 기억해
// 다음 폴링에서 액추에이터를 재구동하지 않고 리셋만 재시도하도록 한다.
static bool patchDeviceSelf(const char *body, const char *tag) {
  HTTPClient http;
  String url = String(SUPABASE_URL) + "/rest/v1/devices?id=eq." + DEVICE_ID;
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_API_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_API_KEY);
  http.addHeader("Prefer", "return=minimal");
  int code = http.PATCH(body);
  bool ok = (code >= 200 && code < 300);
  if (!ok) {
    Serial.printf("[CTRL] %s 리셋 실패 HTTP %d\n", tag, code);
  }
  noteNetResult(code > 0);  // code>0 이면 TLS까지는 통과(응답 코드 자체는 실패여도 무관)
  http.end();
  return ok;
}

// ── 급수 완료 후 devices.pump_on 을 false 로 되돌림 (PATCH) ──
bool clearPumpFlag() { return patchDeviceSelf("{\"pump_on\": false}", "pump_on"); }

// ── GPIO 탐구 처리 후 devices.probe_pin 을 null 로 되돌림 (PATCH) ──
static bool clearProbePin() { return patchDeviceSelf("{\"probe_pin\": null}", "probe_pin"); }

// ── 펌프 쿨다운 (물넘침 방지 — 보드측 최후 방어선) ──────────────
// 캡스톤 앱은 자체 60초 클라이언트 쿨다운(전송 시각 기준)을 두지만,
// DB의 pump_on 을 직접 PATCH 하는 반복 요청은 앱을 우회할 수 있으므로
// 보드도 스스로 급수 간격을 제한한다. 쿨다운 중 pump_on=true 를 보면
// 급수는 건너뛰되 플래그는 반드시 false 로 리셋한다(1회 급수 규약 유지).
//
// 기본 55초인 이유: 앱 쿨다운(60초)은 PATCH 전송 시각 기준이고, 보드
// 쿨다운은 급수 시작 시각(= 폴링으로 플래그를 본 시각, 전송 후 최대
// CONTROL_POLL_MS 지연) 기준이라, 둘 다 60초면 정상적인 "60초 후 재급수"
// 요청이 폴링 지연 겹침으로 억제될 수 있다. 55초로 두면 앱이 허용하는
// 최소 간격보다 항상 먼저 풀리므로 정상 흐름을 방해하지 않는다.
// config_edu.h 에서 #define PUMP_COOLDOWN_MS 로 재정의 가능.
#ifndef PUMP_COOLDOWN_MS
#define PUMP_COOLDOWN_MS 55000UL
#endif
static unsigned long g_pumpLastStartMs = 0;  // 마지막 급수 시작 시각 (millis)
static bool g_pumpHasRun = false;            // 부팅 후 급수 이력 (첫 급수를 쿨다운으로 오판하지 않기 위함)
// 급수(또는 쿨다운 스킵) 뒤 pump_on=false 리셋 PATCH 가 아직 성공을 확인하지
// 못한 상태. true 인 동안은 DB에 pump_on=true 가 남아 있어도 재급수하지
// 않고 리셋만 재시도한다 — 리셋 실패가 곧 "다시 급수하라"는 신호로 잘못
// 읽혀 쿨다운이 오히려 반복 급수를 유발하는 것을 막기 위함.
static bool g_pumpClearPending = false;

// ── 1회 급수 시퀀스: PUMP_RUN_MS 동안 HIGH → LOW → 서버 플래그 리셋 ──
// PUMP_RUN_MS(4초) 동안 blocking — 전송주기 2초라 센서 1회 결손은 허용 범위.
// 급수 시작 시각을 기록해 이후 PUMP_COOLDOWN_MS 동안의 pump_on=true 는
// pollControl() 에서 급수 없이 플래그 리셋만 수행한다 (물넘침 방지).
void runPumpOnce() {
  g_pumpLastStartMs = millis();
  g_pumpHasRun = true;
  Serial.println("[CTRL] PUMP 급수 시작");
  digitalWrite(PUMP_PIN, HIGH);
  delay(PUMP_RUN_MS);
  digitalWrite(PUMP_PIN, LOW);
  g_pumpClearPending = !clearPumpFlag();  // 스스로 pump_on=false 로 되돌림 (1회성 보장) — 실패 시 재급수 대신 리셋만 재시도
  Serial.println("[CTRL] PUMP 1회 급수 완료");
}

// ── GPIO 탐구 모드 (devices.probe_pin) ─────────────────────────
// 학생이 앱에서 핀 번호를 넣으면(devices.probe_pin) 보드가 폴링에서 감지해
// "화이트리스트에 있는 핀만" 잠깐 HIGH 펄스를 주고, pump_on 과 같은 1회성
// 규약으로 probe_pin 을 스스로 null 로 되돌린다. 목록 밖 핀은 절대 건드리지
// 않는다 (시리얼 로그만 남기고 플래그 리셋).
//
// 화이트리스트 설계 (wiring.md 실측 배선 기준):
//   18 LED2  — 추가 LED 조명, HIGH-active. 1.5초 펄스 → 불이 깜빡 켜졌다 꺼짐.
//   19 FAN   — 환기팬, HIGH-active. 1.5초 펄스 → 팬이 잠깐 돈다.
//   23 PUMP  — 워터펌프. 침수 방지를 위해 1.0초만, 기존 급수 쿨다운(PUMP_COOLDOWN_MS)
//              적용 — 쿨다운 중이면 펄스 없이 플래그만 리셋.
//   26, 27   — 미배선 데코이. 이 키트에서 물리적으로 아무 것도 연결돼 있지 않고
//              (배선: 4·18·19·21·22·23·25·34 사용, 32/33/35/36/39 는 토양센서 증설
//              예약), 스트래핑 핀(0/2/5/12/15)도 입력전용 핀(34/35/36/39)도 아니라
//              HIGH 펄스가 전기적으로 무해하다. "핀을 켰는데 아무 일도 안 일어난다"
//              를 직접 겪게 하는 게 교육 목적.
struct ProbePin {
  uint8_t  pin;
  uint16_t pulseMs;
  const char *label;
};
static const ProbePin PROBE_WHITELIST[] = {
  { LED2_PIN, 1500, "LED2"  },   // GPIO 18
  { FAN_PIN,  1500, "FAN"   },   // GPIO 19
  { PUMP_PIN, 1000, "PUMP"  },   // GPIO 23 (쿨다운 공유)
  { 26,       1500, "DECOY" },   // 미배선 — 무반응이 정상
  { 27,       1500, "DECOY" },   // 미배선 — 무반응이 정상
};

// 직전 탐구의 probe_pin 리셋 PATCH 가 아직 확인되지 않은 상태.
// true 인 동안 같은 핀이 다시 들어오면(=DB 값이 안 바뀐 것) 재펄스하지 않고
// 리셋만 재시도한다 — pump_on 과 같은 이유로, 리셋 실패가 "다시 펄스하라"는
// 신호로 잘못 읽혀 폴링 주기(3초)마다 반복 펄스되는 것을 막기 위함.
static bool g_probeClearPending = false;
static int  g_probeLastPin = -1;

// 펄스 동안 blocking (최대 1.5초 < 급수 4초) — 센서 전송 1회 결손은 허용 범위.
void handleProbe(int pin) {
  if (g_probeClearPending && pin == g_probeLastPin) {
    Serial.printf("[PROBE] GPIO %d — 이전 리셋 PATCH 미확인, 재펄스 대신 리셋만 재시도\n", pin);
    g_probeClearPending = !clearProbePin();
    return;
  }
  g_probeLastPin = pin;
  const ProbePin *hit = nullptr;
  for (const ProbePin &p : PROBE_WHITELIST) {
    if ((int)p.pin == pin) { hit = &p; break; }
  }
  if (!hit) {
    Serial.printf("[PROBE] GPIO %d — 화이트리스트 밖, 핀 미조작 · 플래그만 리셋\n", pin);
    g_probeClearPending = !clearProbePin();
    return;
  }
  if (hit->pin == PUMP_PIN) {
    // 펌프는 탐구 모드에서도 기존 급수 쿨다운을 그대로 지킨다 (물넘침 최후 방어선).
    unsigned long sincePump = millis() - g_pumpLastStartMs;  // 오버플로 안전
    if (g_pumpHasRun && sincePump < PUMP_COOLDOWN_MS) {
      Serial.printf("[PROBE] GPIO %d (PUMP) — 쿨다운 중이라 펄스 생략 (남은 %lu초) · 플래그만 리셋\n",
                    pin, (PUMP_COOLDOWN_MS - sincePump + 999UL) / 1000UL);
      g_probeClearPending = !clearProbePin();
      return;
    }
    g_pumpLastStartMs = millis();  // 탐구 펄스도 급수 이력으로 계산 (쿨다운 우회 방지)
    g_pumpHasRun = true;
  }
  Serial.printf("[PROBE] GPIO %d (%s) — %u ms HIGH 펄스 시작\n", pin, hit->label, hit->pulseMs);
  pinMode(hit->pin, OUTPUT);       // 데코이 핀은 setup 에서 초기화하지 않으므로 여기서
  digitalWrite(hit->pin, HIGH);
  delay(hit->pulseMs);
  // 펄스 후 원래 논리 상태로 복원 — LED2/FAN 은 토글 상태(g_ledOn/g_fanOn) 유지, 나머지는 LOW
  bool restoreHigh = (hit->pin == LED2_PIN && g_ledOn) || (hit->pin == FAN_PIN && g_fanOn);
  digitalWrite(hit->pin, restoreHigh ? HIGH : LOW);
  g_probeClearPending = !clearProbePin();
  Serial.printf("[PROBE] GPIO %d 펄스 완료 · probe_pin 리셋\n", pin);
}
#endif

// ── devices 테이블에서 제어 상태 GET (호출자가 http.end() 책임) ──
static int getDeviceState(HTTPClient &http, const char *cols) {
  String url = String(SUPABASE_URL) + "/rest/v1/devices?id=eq." + DEVICE_ID +
               "&select=" + cols;
  http.begin(url);
  http.addHeader("apikey", SUPABASE_API_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_API_KEY);
  return http.GET();
}

// ── 제어 상태 폴링: devices.led_on/fan_on/pump_on 읽어 액추에이터 반영 ──
void pollControl() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
#ifdef EDU_BUILD
  // 컬럼 마이그레이션 전 호환 (기존 pump_on 폴백 패턴의 일반화):
  //   tier 0: led_on,fan_on,pump_on,lcd_name,probe_pin  (migration-003 이후 전체)
  //   tier 1: led_on,fan_on,pump_on                     (migration-002 까지 적용된 DB)
  //   tier 2: led_on,fan_on                             (초판 스키마)
  // 없는 컬럼을 select 하면 HTTP 400 이므로 한 단계씩 좁혀 즉시 재시도하고,
  // 이후 20회 폴링(약 1분)마다 tier 0 부터 다시 시도해 마이그레이션이 끝나면
  // 재부팅 없이 자동 복귀한다. (평시 요청 수는 폴링당 1회 그대로)
  static const char *SEL_TIERS[] = {
    "led_on,fan_on,pump_on,lcd_name,probe_pin",
    "led_on,fan_on,pump_on",
    "led_on,fan_on",
  };
  static uint8_t selTier = 0;
  static uint16_t pollCount = 0;
  if (selTier > 0 && (++pollCount % 20 == 0)) selTier = 0;

  int code = getDeviceState(http, SEL_TIERS[selTier]);
  while (code == 400 && selTier < 2) {
    selTier++;
    Serial.printf("[CTRL] select 실패(컬럼 없음?) → 폴백 tier %u: %s\n",
                  selTier, SEL_TIERS[selTier]);
    http.end();
    code = getDeviceState(http, SEL_TIERS[selTier]);
  }
#else
  int code = getDeviceState(http, "led_on,fan_on");
#endif
  noteNetResult(code > 0);  // code>0 이면 TLS까지는 통과(응답 코드 자체는 실패여도 무관)

  if (code == 200) {
    JsonDocument doc;
    if (deserializeJson(doc, http.getString()) == DeserializationError::Ok &&
        doc.is<JsonArray>() && doc.size() > 0) {
      // devices 에 이 device_id 행이 없으면 빈 배열([]) → 아무것도 안 함 (에러 아님)
      bool wantLed = doc[0]["led_on"] | false;
      if (wantLed != g_ledOn) {
        setLed(wantLed);
        Serial.printf("[CTRL] LED → %s\n", wantLed ? "ON" : "OFF");
      }
#ifdef EDU_BUILD
      // 환기팬(FAN_PIN=GPIO19): 연속 동작 토글
      bool wantFan = doc[0]["fan_on"] | false;
      if (wantFan != g_fanOn) {
        digitalWrite(FAN_PIN, wantFan ? HIGH : LOW);
        g_fanOn = wantFan;
        Serial.printf("[CTRL] FAN → %s\n", wantFan ? "ON" : "OFF");
      }
      // 워터펌프(PUMP_PIN=GPIO23): pump_on=true 감지 시 1회 급수 후 스스로 리셋.
      // 쿨다운 중이면 급수는 건너뛰되 플래그는 즉시 리셋 (플래그가 true 로
      // 남아 UI/브리지가 완료를 기다리며 매달리는 것 방지).
      if (doc[0]["pump_on"] | false) {
        if (g_pumpClearPending) {
          // 직전 급수의 리셋 PATCH 가 아직 확인되지 않음 — 재급수하지 않고 리셋만 재시도.
          Serial.println("[CTRL] PUMP 이전 리셋 PATCH 미확인 — 재급수 대신 리셋만 재시도");
          g_pumpClearPending = !clearPumpFlag();
        } else {
          unsigned long sincePump = millis() - g_pumpLastStartMs;  // 오버플로 안전 (unsigned 뺄셈)
          if (g_pumpHasRun && sincePump < PUMP_COOLDOWN_MS) {
            Serial.printf("[CTRL] PUMP 쿨다운 중이라 무시 (남은 %lu초) — pump_on 만 리셋\n",
                          (PUMP_COOLDOWN_MS - sincePump + 999UL) / 1000UL);
            g_pumpClearPending = !clearPumpFlag();
          } else {
            runPumpOnce();
          }
        }
      }
      // LCD 이름(lcd_name): 설정되면 1행에 표시, 비우면 기본 타이틀 복귀.
      // 폴백 tier 에선 키가 없어 "" 가 되고, 캐시 비교 덕에 LCD 재쓰기는 없다.
      applyLcdName(doc[0]["lcd_name"] | "");
      // GPIO 탐구(probe_pin): 숫자가 들어 있으면 1회 처리 후 스스로 null 리셋.
      // (null 이거나 폴백 tier 로 키 자체가 없으면 is<int>() 가 false → 아무것도 안 함)
      JsonVariant probe = doc[0]["probe_pin"];
      if (probe.is<int>()) handleProbe(probe.as<int>());
#endif
    }
  }
  http.end();
}

// ──────────────────────────────────────────
void setup() {
  Serial.begin(115200);

#ifdef EDU_BUILD
  // 액추에이터 핀 초기화 — 부팅 직후 오동작 방지 (전부 OUTPUT/LOW)
  pinMode(LED2_PIN, OUTPUT);  digitalWrite(LED2_PIN, LOW);
  pinMode(FAN_PIN,  OUTPUT);  digitalWrite(FAN_PIN,  LOW);
  pinMode(PUMP_PIN, OUTPUT);  digitalWrite(PUMP_PIN, LOW);
#endif

  // LCD 초기화
  Wire.begin(LCD_SDA, LCD_SCL);
  lcd.begin(16, 2);
  lcd.setBacklight(255);
  lcd.clear();

#ifdef EDU_BUILD
  // 부팅 시 device_id 표시 (스티커 라벨링용) → 몇 초 뒤 기존 화면으로 복귀
  lcd.setCursor(0, 0);
  lcd.print(DEVICE_ID);          // 예: "esp32-07"
  lcd.setCursor(0, 1);
  lcd.print("<- label me!");
  Serial.printf("[EDU] device_id = %s\n", DEVICE_ID);
  delay(BOOT_ID_SHOW_MS);
  lcd.clear();
#endif

  lcd.setCursor(0, 0);
  lcd.print(LCD_TITLE);

  led.begin();
  setLed(false);          // 시작은 꺼짐
  dht.begin();
  delay(2000);
  connectWifi();
  // 전송/폴링 주기 시작점에도 보드별 지터(0~1999ms, DEVICE_NUM 기반)를 둔다.
  // SEND_INTERVAL_MS·CONTROL_POLL_MS 값 자체는 16대가 동일해도(교육용 공통
  // 빌드), 주기가 시작되는 시각을 어긋나게 하면 정전·AP 재시작 등으로 여러
  // 보드가 한꺼번에 재부팅된 뒤에도 전송/재시도가 한 타이밍에 몰리지 않는다.
  delay(((unsigned long)DEVICE_NUM * 173UL) % 2000UL);
}

unsigned long lastSend = 0;
unsigned long lastPoll = 0;

void loop() {
  unsigned long now = millis();

  if (now - lastPoll >= CONTROL_POLL_MS) {
    lastPoll = now;
    pollControl();
  }

  if (now - lastSend >= SEND_INTERVAL_MS) {
    lastSend = now;
    float temp = dht.readTemperature();
    float hum  = dht.readHumidity();
    if (isnan(temp) || isnan(hum)) {
      Serial.println("[DHT] 읽기 실패, 재시도 대기");
    } else {
      updateLcd(temp, hum);           // 보드 LCD에도 표시
      int soil = readSoil();
      postReading(temp, hum, soil);
    }
  }
}
