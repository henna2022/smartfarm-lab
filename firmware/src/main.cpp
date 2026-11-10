#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <Adafruit_NeoPixel.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#ifdef PERSONAL_LINK
#include "config_combo.h"     // 시험용 겸용 키트(개인+기관): platformio.ini combo 환경
#include "personal_link.h"
#else
#include "config_edu.h"     // 수업용 16+1대: platformio.ini edu00~edu16 환경 (DEVICE_NUM → "esp32-NN")
// 수업용 빌드에는 개인 연결이 없다
static inline void personalLinkBegin() {}
static inline bool personalLinkBusy() { return false; }
static inline bool personalLinkWifi() { return false; }
static inline bool personalLinkSavedWifi(String &, String &) { return false; }
static inline void personalLinkSend(float, float, int, int) {}
#endif

DHT dht(DHT_PIN, DHT_TYPE);                                       // DHT11 DATA (DHT_PIN=25 실측)
Adafruit_NeoPixel led(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);  // 네오픽셀 스트립 (LED_PIN=4)
LiquidCrystal_I2C lcd(LCD_ADDR, 16, 2);                          // 1602 LCD (I2C 0x27)

bool g_ledOn = false;
bool g_fanOn = false;

// ── STEP 4 자동화 (migration-011 devices.auto_on·light_th·hum_th·soil_th) ──
// auto_on 이 true 면 보드가 측정할 때마다 스스로 판단한다(autoStep). 값은 제어 폴링(3초)이 채운다.
// 폴링이 끊겨도 마지막으로 받은 값으로 계속 판단한다(보드가 직접 판단하는 이유).
static bool g_autoOn  = false;
static int  g_lightTh = 40;   // 밝기 %가 이보다 낮으면 LED 켬
static int  g_humTh   = 70;   // 습도 %가 이보다 높으면 환기팬
static int  g_soilTh  = 40;   // 흙 수분 %가 이보다 낮으면 펌프 4초
// 직전 측정값을 보낸 뒤 펌프가 돌았나 — 다음 측정값(sensor_readings.pump_ran)에 실어 보내고 성공하면 내린다
static bool g_pumpRan = false;

// 조도센서 (KY-018 모양 3핀 아날로그 모듈, config_edu.h). -1 = 없음 → light 는 null, LED 자동 규칙은 쉼
#ifndef LIGHT_PIN
#define LIGHT_PIN -1
#endif
#ifndef LIGHT_RAW_DARK
#define LIGHT_RAW_DARK 4095
#endif
#ifndef LIGHT_RAW_BRIGHT
#define LIGHT_RAW_BRIGHT 850
#endif
// WiFi 를 켜면 ADC2(0,2,4,12~15,25~27)는 analogRead 가 실패한다(WiFi 드라이버가 ADC2 를 쓴다). ADC1 핀만 받는다
#if LIGHT_PIN >= 0 && !(LIGHT_PIN == 32 || LIGHT_PIN == 33 || LIGHT_PIN == 35 || LIGHT_PIN == 36 || LIGHT_PIN == 39)
#error "LIGHT_PIN 은 ADC1 핀(32·33·35·36·39)이어야 합니다. WiFi 중에는 ADC2 를 analogRead 할 수 없습니다."
#endif

// 창문 서보 (MG90S, 신호 WINDOW_PIN·전원 5V, config_edu.h). -1 = 없음 → window_open 을 읽지 않는다(서보 없는 키트는 예전 그대로)
#ifndef WINDOW_PIN
#define WINDOW_PIN -1
#endif
#if WINDOW_PIN >= 34
#error "WINDOW_PIN 은 출력 핀이어야 합니다(34~39 는 입력 전용)."
#endif
// 닫힘·열림 각도(0~180). 케이스 경첩에 달고 실물로 맞춘다
#ifndef WINDOW_CLOSED_DEG
#define WINDOW_CLOSED_DEG 0
#endif
#ifndef WINDOW_OPEN_DEG
#define WINDOW_OPEN_DEG 90
#endif
// 각도 신호를 주는 시간. 다 돌면 신호를 끊어 멈춰 있는 동안 떨림·소음·전류를 없앤다
// ponytail: 신호를 끊으면 서보가 힘을 빼서, 창이 무거워 처지면 신호를 계속 주게 바꿔야 한다(docs/window-servo-checklist.md 4번)
#ifndef WINDOW_MOVE_MS
#define WINDOW_MOVE_MS 600
#endif
static const uint8_t WINDOW_LEDC_CH = 0;  // 서보 PWM 채널. 네오픽셀은 RMT 를 써서 LEDC 를 쓰는 곳은 여기뿐이다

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
  if (personalLinkBusy()) return;
  static bool registered = false; // 재접속 때 addAP 가 중복 누적되지 않게 1회만 등록
  static unsigned long downSinceMs = 0;  // 연속 연결 실패가 시작된 시각(0=현재 정상)
  if (!registered) {
    String s, p;
    if (personalLinkSavedWifi(s, p)) wifiMulti.addAP(s.c_str(), p.c_str());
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

// ── 환기팬 켜기/끄기 (FAN_PIN=GPIO19, HIGH-active, 연속 동작) ──
static void setFan(bool on) {
  digitalWrite(FAN_PIN, on ? HIGH : LOW);
  g_fanOn = on;
}

// ── 창문 서보 열기/닫기 (WINDOW_PIN, MG90S) ──
// 50Hz(한 주기 20ms) 펄스 폭 0.5~2.4ms 가 0~180°. WINDOW_MOVE_MS 동안 막혀서 돌고 신호를 끊는다. 서보가 없으면 상태만 바꾼다
static bool g_windowOpen = false;
static void setWindow(bool open) {
#if WINDOW_PIN >= 0
  const uint32_t pulseUs = 500 + (uint32_t)(open ? WINDOW_OPEN_DEG : WINDOW_CLOSED_DEG) * 1900 / 180;
  ledcWrite(WINDOW_LEDC_CH, pulseUs * 65535 / 20000);  // 16비트 듀티: 20000us 중 pulseUs
  delay(WINDOW_MOVE_MS);
  ledcWrite(WINDOW_LEDC_CH, 0);
#endif
  g_windowOpen = open;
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

// ── 밝기 읽기 (LIGHT_PIN, ADC1) — 0~100%, 센서가 없으면 -1 ──
// 어두울수록 raw 가 커진다(반비례). 보정값 두 개 사이를 0~100 으로 펴고 밖은 자른다.
int readLight() {
  if (LIGHT_PIN < 0) return -1;
  int raw = analogRead(LIGHT_PIN);
  long pct = map(raw, LIGHT_RAW_DARK, LIGHT_RAW_BRIGHT, 0, 100);
  if (pct < 0)   pct = 0;
  if (pct > 100) pct = 100;
  Serial.printf("[LIGHT] raw=%d -> %ld%%\n", raw, pct);
  return (int)pct;
}

// ── Supabase에 센서 데이터 POST ────────────
// withAuto: migration-011 새 칸(light·led_on·fan_on·pump_ran)도 싣는가
static String readingJson(float temp, float hum, int soil, int light, bool withAuto) {
  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["temp"]      = serialized(String(temp, 1));
  doc["hum"]       = serialized(String(hum, 1));
  doc["soil"]      = soil;
  if (withAuto) {
    if (light >= 0) doc["light"] = light;  // 센서가 없으면 빼서 null
    doc["led_on"]   = g_ledOn;
    doc["fan_on"]   = g_fanOn;
    doc["pump_ran"] = g_pumpRan;
  }
  String body;
  serializeJson(doc, body);
  return body;
}

static int postReadingBody(const String &body) {
  HTTPClient http;
  String url = String(SUPABASE_URL) + "/rest/v1/sensor_readings";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_API_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_API_KEY);
  http.addHeader("Prefer", "return=minimal");
  int code = http.POST(body);
  if (code != 201) {
    Serial.printf("[ERR] HTTP %d  body=%s\n", code, http.getString().c_str());
  }
  http.end();
  return code;
}

void postReading(float temp, float hum, int soil, int light) {
  if (personalLinkBusy()) return;
  if (WiFi.status() != WL_CONNECTED) { connectWifi(); }

  // migration-011 전 DB 는 없는 칸이 섞인 POST 를 400 으로 거절한다 → 예전 네 칸으로 곧바로 다시 보내고
  // 그 사실을 기억한다. 20회(약 1분)마다 새 칸을 다시 시도해, 마이그레이션 뒤 재부팅 없이 돌아온다(pollControl 과 같은 방식).
  static bool legacy = false;
  static uint8_t legacyCount = 0;
  if (legacy && ++legacyCount % 20 == 0) legacy = false;

  int code = postReadingBody(readingJson(temp, hum, soil, light, !legacy));
  if (code == 400 && !legacy) {
    Serial.println("[POST] 새 칸 거절(migration-011 전?) → 예전 네 칸으로 다시");
    legacy = true;
    legacyCount = 0;
    code = postReadingBody(readingJson(temp, hum, soil, light, false));
  }
  if (code == 201) {
    Serial.printf("[OK] temp=%.1f°C  hum=%.1f%%  soil=%d%%  light=%d%%\n", temp, hum, soil, light);
    g_pumpRan = false;
  }
  noteNetResult(code > 0);  // code>0 이면 TLS까지는 통과(응답 코드 자체는 실패여도 무관)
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
// 급수 본체 — 물 주기(pump_on)와 자동화(autoStep)가 같이 쓴다. 급수 시각은 둘의 쿨다운이 함께 본다.
static void pumpFor(unsigned long ms) {
  g_pumpLastStartMs = millis();
  g_pumpHasRun = true;
  g_pumpRan = true;
  digitalWrite(PUMP_PIN, HIGH);
  delay(ms);
  digitalWrite(PUMP_PIN, LOW);
}

void runPumpOnce() {
  Serial.println("[CTRL] PUMP 급수 시작");
  pumpFor(PUMP_RUN_MS);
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
//              (배선: 4·18·19·21·22·23·25·34·35(조도) 사용, 32/33/36/39 는 토양센서
//              증설 예약), 스트래핑 핀(0/2/5/12/15)도 입력전용 핀(34/35/36/39)도 아니라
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
  // 창문 키트는 서보 신호선(WINDOW_PIN, 보통 26 데코이 자리)에 펄스를 주지 않는다. 서보는 HIGH 한 덩이를 각도로 읽지 못하고
  // pinMode 가 서보 PWM 연결을 끊는다. 데코이처럼 「반응 없음」이라 탐구 화면 정답은 그대로다
  if (hit && (int)hit->pin == WINDOW_PIN) hit = nullptr;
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
    g_pumpRan = true;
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

// ── STEP 4 자동화: 측정할 때마다 보드가 스스로 판단 (auto_on=true 일 때만 loop 가 부른다) ──
// 켜는 쪽은 화면에 보이는 규칙 그대로(기준값을 넘는 순간), 끄는 쪽은 AUTO_HYST %p 더 지나야 한다.
// 경계값 근처에서 측정값이 1~2%p 흔들려도 LED·팬이 깜빡이지 않게 하는 히스테리시스.
#ifndef AUTO_HYST
#define AUTO_HYST 3
#endif
// 자동 급수 사이 최소 간격 — 물이 흙에 스며들어 수분 센서 값이 오를 시간. 물 주기(pump_on)·23번 탐구와 같은 급수 시각을 본다
#ifndef AUTO_PUMP_COOLDOWN_MS
#define AUTO_PUMP_COOLDOWN_MS 180000UL
#endif
// 흙이 min(기준값 + AUTO_HYST, 100) 까지 젖지 않은 채 연속으로 이만큼 자동 급수하면 멈춘다.
// 센서가 흙 밖으로 빠졌거나 기준값을 100 가까이 올려 두면 3분마다 끝없이 물을 주게 되기 때문(물넘침 방지).
// 흙이 젖거나 자동화를 껐다 켜면 다시 센다.
#ifndef AUTO_PUMP_MAX_RUNS
#define AUTO_PUMP_MAX_RUNS 3
#endif
static uint8_t g_autoPumpRuns = 0;

static void autoStep(float hum, int soil, int light) {
  // 끄는 값은 센서 범위(0~100) 안으로 자른다. 안 자르면 밝기 기준 98 은 101%, 습도 기준 2 는 -1% 가 되어 영영 안 꺼진다.
  // lib/automation.ts decide() 와 같은 규칙
  const int ledOffAt  = min(g_lightTh + AUTO_HYST, 100);
  const int fanOffAt  = max(g_humTh - AUTO_HYST, 0);
  const int soilWetAt = min(g_soilTh + AUTO_HYST, 100);
  if (LIGHT_PIN >= 0) {
    if (light < g_lightTh) {
      if (!g_ledOn) { setLed(true);  Serial.printf("[AUTO] 밝기 %d%% < %d%% → LED ON\n", light, g_lightTh); }
    } else if (light >= ledOffAt) {
      if (g_ledOn)  { setLed(false); Serial.printf("[AUTO] 밝기 %d%% → LED OFF\n", light); }
    }
  }
  if (hum > g_humTh) {
    if (!g_fanOn) { setFan(true);  Serial.printf("[AUTO] 습도 %.0f%% > %d%% → FAN ON\n", hum, g_humTh); }
  } else if (hum <= fanOffAt) {
    if (g_fanOn)  { setFan(false); Serial.printf("[AUTO] 습도 %.0f%% → FAN OFF\n", hum); }
  }
  // 창문은 환기팬과 함께 여닫는다(같은 습도 기준·히스테리시스). 화면도 자동화 중 창문을 팬 상태로 보여 준다(lib/automation)
  if (WINDOW_PIN >= 0 && g_windowOpen != g_fanOn) {
    setWindow(g_fanOn);
    Serial.printf("[AUTO] 습도 %.0f%% → WINDOW %s\n", hum, g_fanOn ? "OPEN" : "CLOSE");
  }
  if (soil >= soilWetAt) g_autoPumpRuns = 0;
  if (soil < g_soilTh && g_autoPumpRuns < AUTO_PUMP_MAX_RUNS) {
    unsigned long since = millis() - g_pumpLastStartMs;  // 오버플로 안전 (unsigned 뺄셈)
    // 부팅 직후 AUTO_PUMP_COOLDOWN_MS 동안은 자동 급수를 하지 않는다. 급수 횟수·쉼 시각은 RAM 이라
    // 재부팅(브라운아웃·전원 다시 꽂기)이면 0 이 되어 바로 또 물을 주기 때문. LED·팬은 바로 판단한다
    if (millis() >= AUTO_PUMP_COOLDOWN_MS && (!g_pumpHasRun || since >= AUTO_PUMP_COOLDOWN_MS)) {
      g_autoPumpRuns++;
      Serial.printf("[AUTO] 흙 수분 %d%% < %d%% → PUMP %lu ms (연속 %u회)\n", soil, g_soilTh,
                    (unsigned long)PUMP_RUN_MS, g_autoPumpRuns);
      pumpFor(PUMP_RUN_MS);
      if (g_autoPumpRuns >= AUTO_PUMP_MAX_RUNS)
        Serial.println("[AUTO] 연속 급수 한도 — 흙이 젖거나 자동화를 다시 켤 때까지 자동 급수 멈춤");
    }
  }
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
  if (personalLinkBusy() || WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
#ifdef EDU_BUILD
  // 컬럼 마이그레이션 전 호환 (기존 pump_on 폴백 패턴의 일반화):
  //   (창문 키트만) … + window_open                      (migration-014 창문 서보)
  //   tier 0: … + auto_on,light_th,hum_th,soil_th       (migration-011 STEP 4 자동화)
  //   tier 1: led_on,fan_on,pump_on,lcd_name,probe_pin  (migration-003 이후)
  //   tier 2: led_on,fan_on,pump_on                     (migration-002 까지 적용된 DB)
  //   tier 3: led_on,fan_on                             (초판 스키마)
  // 없는 컬럼을 select 하면 HTTP 400 이므로 한 단계씩 좁혀 즉시 재시도하고,
  // 이후 20회 폴링(약 1분)마다 tier 0 부터 다시 시도해 마이그레이션이 끝나면
  // 재부팅 없이 자동 복귀한다. (평시 요청 수는 폴링당 1회 그대로)
  static const char *SEL_TIERS[] = {
#if WINDOW_PIN >= 0
    "led_on,fan_on,pump_on,lcd_name,probe_pin,auto_on,light_th,hum_th,soil_th,window_open",
#endif
    "led_on,fan_on,pump_on,lcd_name,probe_pin,auto_on,light_th,hum_th,soil_th",
    "led_on,fan_on,pump_on,lcd_name,probe_pin",
    "led_on,fan_on,pump_on",
    "led_on,fan_on",
  };
  static const uint8_t LAST_TIER = sizeof(SEL_TIERS) / sizeof(SEL_TIERS[0]) - 1;
  static uint8_t selTier = 0;
  static uint16_t pollCount = 0;
  if (selTier > 0 && (++pollCount % 20 == 0)) selTier = 0;

  int code = getDeviceState(http, SEL_TIERS[selTier]);
  while (code == 400 && selTier < LAST_TIER) {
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
      // STEP 4 자동화: 폴백 tier 에선 키가 없어 false·기본값 → 지금처럼 수동
      bool autoOn = doc[0]["auto_on"] | false;
      if (autoOn != g_autoOn) {
        Serial.printf("[CTRL] AUTO → %s\n", autoOn ? "ON" : "OFF");
        g_autoOn = autoOn;
#ifdef EDU_BUILD
        g_autoPumpRuns = 0;
#endif
      }
      g_lightTh = doc[0]["light_th"] | 40;
      g_humTh   = doc[0]["hum_th"]   | 70;
      g_soilTh  = doc[0]["soil_th"]  | 40;
      // 자동화 중 LED·팬은 보드가 정한다(조도센서가 없으면 LED 만 수동). 자동화를 끄면 그 폴링에서 바로 led_on·fan_on 으로 돌아간다
      bool wantLed = doc[0]["led_on"] | false;
      if (!(g_autoOn && LIGHT_PIN >= 0) && wantLed != g_ledOn) {
        setLed(wantLed);
        Serial.printf("[CTRL] LED → %s\n", wantLed ? "ON" : "OFF");
      }
#ifdef EDU_BUILD
      // 환기팬(FAN_PIN=GPIO19): 연속 동작 토글
      bool wantFan = doc[0]["fan_on"] | false;
      if (!g_autoOn && wantFan != g_fanOn) {
        setFan(wantFan);
        Serial.printf("[CTRL] FAN → %s\n", wantFan ? "ON" : "OFF");
      }
#if WINDOW_PIN >= 0
      // 창문 서보: 팬처럼 자동화 중에는 보드가 정한다. 폴백 tier 에선 키가 없어 false(닫힘)
      bool wantWindow = doc[0]["window_open"] | false;
      if (!g_autoOn && wantWindow != g_windowOpen) {
        setWindow(wantWindow);
        Serial.printf("[CTRL] WINDOW → %s\n", wantWindow ? "OPEN" : "CLOSE");
      }
#endif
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
  if (LIGHT_PIN >= 0) pinMode(LIGHT_PIN, INPUT);
#if WINDOW_PIN >= 0
  ledcSetup(WINDOW_LEDC_CH, 50, 16);
  ledcAttachPin(WINDOW_PIN, WINDOW_LEDC_CH);
  setWindow(false);  // 부팅하면 닫는다(전원이 나갔다 와도 아는 상태에서 시작)
#endif
#endif
  personalLinkBegin();  // 핀을 묶은 뒤, 아래 긴 대기들보다 먼저 (USB 응답을 바로 받게)

  // LCD 초기화
  Wire.begin(LCD_SDA, LCD_SCL);
  lcd.init();
  lcd.backlight();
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
  if (personalLinkWifi()) {             // USB 로 받은 새 망을 저장했으면 재접속 목록에도 넣는다
    String s, p;
    // ponytail: 같은 SSID 의 비밀번호만 바꾸면 재부팅 전까지 옛 항목이 먼저 쓰인다(부팅 때는 저장 망을 먼저 등록하므로 재부팅하면 풀린다)
    if (personalLinkSavedWifi(s, p)) wifiMulti.addAP(s.c_str(), p.c_str());
  }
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
      int light = readLight();
#ifdef EDU_BUILD
      if (g_autoOn) autoStep(hum, soil, light);  // 판단은 보드가 — 급수면 4초 막힌 뒤 그 결과를 이번 측정값에 실어 보낸다
#endif
      postReading(temp, hum, soil, light);
      personalLinkSend(temp, hum, soil, light);
    }
  }
}
