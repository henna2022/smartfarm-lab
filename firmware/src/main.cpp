#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <Adafruit_NeoPixel.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include "config_edu.h"     // 수업용 16+1대: platformio.ini edu00~edu16 환경 (DEVICE_NUM → "esp32-NN")

DHT dht(DHT_PIN, DHT_TYPE);                                       // DHT11 DATA (DHT_PIN=25 실측)
Adafruit_NeoPixel led(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);  // 네오픽셀 스트립 (LED_PIN=4)
LiquidCrystal_I2C lcd(LCD_ADDR, 16, 2);                          // 1602 LCD (I2C 0x27)

bool g_ledOn = false;
bool g_fanOn = false;

// ── WiFi 연결 ──────────────────────────────
void connectWifi() {
  Serial.printf("WiFi 연결 중: %s\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\n연결 완료. IP: %s\n", WiFi.localIP().toString().c_str());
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
  http.end();
}

#ifdef EDU_BUILD
// ── 급수 완료 후 devices.pump_on 을 false 로 되돌림 (PATCH) ──
void clearPumpFlag() {
  HTTPClient http;
  String url = String(SUPABASE_URL) + "/rest/v1/devices?id=eq." + DEVICE_ID;
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_API_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_API_KEY);
  http.addHeader("Prefer", "return=minimal");
  int code = http.PATCH("{\"pump_on\": false}");
  if (code < 200 || code >= 300) {
    Serial.printf("[CTRL] pump_on 리셋 실패 HTTP %d\n", code);
  }
  http.end();
}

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
  clearPumpFlag();               // 스스로 pump_on=false 로 되돌림 (1회성 보장)
  Serial.println("[CTRL] PUMP 1회 급수 완료");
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
  // pump_on 컬럼 마이그레이션 전 15대 호환:
  // select 실패(HTTP 400) 시 기존 led_on,fan_on 만으로 즉시 폴백하고,
  // 이후 20회 폴링(약 1분)마다 pump_on 포함 select 를 재시도해
  // 마이그레이션이 끝나면 재부팅 없이 자동 복귀한다.
  static bool pumpColOk = true;
  static uint16_t pollCount = 0;
  if (!pumpColOk && (++pollCount % 20 == 0)) pumpColOk = true;

  int code = getDeviceState(http, pumpColOk ? "led_on,fan_on,pump_on"
                                            : "led_on,fan_on");
  if (code == 400 && pumpColOk) {
    pumpColOk = false;
    Serial.println("[CTRL] pump_on select 실패(컬럼 없음?) → led_on,fan_on 폴백");
    http.end();
    code = getDeviceState(http, "led_on,fan_on");
  }
#else
  int code = getDeviceState(http, "led_on,fan_on");
#endif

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
        unsigned long sincePump = millis() - g_pumpLastStartMs;  // 오버플로 안전 (unsigned 뺄셈)
        if (g_pumpHasRun && sincePump < PUMP_COOLDOWN_MS) {
          Serial.printf("[CTRL] PUMP 쿨다운 중이라 무시 (남은 %lu초) — pump_on 만 리셋\n",
                        (PUMP_COOLDOWN_MS - sincePump + 999UL) / 1000UL);
          clearPumpFlag();
        } else {
          runPumpOnce();
        }
      }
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
