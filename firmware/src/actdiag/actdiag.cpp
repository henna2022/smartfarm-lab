// ─────────────────────────────────────────────────────────────
// [진단 전용] 액추에이터(팬·워터펌프) GPIO 스윕 스캐너
//
// 용도: 간이 스마트팜 키트의 팬·워터펌프가 어느 GPIO에 물려 있는지
//       사용자가 보드를 눈으로 보면서 식별. 각 후보 핀을 2.5초씩
//       구동하고, 그 순간 LCD 1행에 페이즈+핀 번호를 크게 표시한다.
//       팬이 돌거나 펌프가 동작하는 순간의 LCD 번호를 읽으면 끝.
//
// 사용법:
//   pio run -e actdiag -t upload --upload-port /dev/cu.usbserial-0001
//   → LCD를 보면서 팬/펌프가 반응하는 순간의 "A: GPIO NN" 또는
//     "B: GPIO NN" 을 기록. 시리얼(115200)에도 동일 로그 미러됨.
//
// 동작 (무한 반복):
//   PHASE A (HIGH-active): 핀을 OUTPUT HIGH 2.5초 → LOW → INPUT 해제
//   PHASE B (LOW-active) : 전 핀 HIGH 유지 상태에서 하나씩 LOW 2.5초 → HIGH
//                          (릴레이/드라이버 모듈이 LOW 액티브인 경우 대비)
//   각 페이즈 시작 시 LCD에 "PHASE x start" 3초 표시.
//
// 후보 핀 제외 사유:
//   * 34/35/36/39 — 입력 전용(출력 불가)
//   * 4(네오픽셀) / 21·22(LCD I2C) / 25(DHT11) — 확정 배선
//   * GPIO12는 부트 스트랩 핀이지만 부팅 완료 후 구동은 안전
//
// 주의: ACTDIAG_BUILD 가드 때문에 일반 env(edu01~16 등)에서는
//       이 파일이 빈 파일로 컴파일됨 — 기존 펌웨어에 영향 없음.
// ─────────────────────────────────────────────────────────────
#ifdef ACTDIAG_BUILD

#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_PCF8574.h>

// LCD (확정 배선: SDA=21, SCL=22, 주소 0x27)
static const int LCD_SDA = 21;
static const int LCD_SCL = 22;
static LiquidCrystal_PCF8574 lcd(0x27);

// 후보 핀 (입력전용 34/35/36/39, 확정 핀 4/21/22/25 제외)
static const int CANDIDATE_PINS[] = {5, 12, 13, 14, 16, 17, 18, 19, 23, 26, 27, 32, 33};
static const int NUM_PINS = sizeof(CANDIDATE_PINS) / sizeof(CANDIDATE_PINS[0]);

static const unsigned long DRIVE_MS  = 2500;  // 핀당 구동 시간
static const unsigned long BANNER_MS = 3000;  // 페이즈 시작 배너 표시 시간

// LCD 1행에 문자열 표시 (16칸 패딩으로 잔상 제거)
static void lcdLine1(const char *msg) {
  char buf[17];
  snprintf(buf, sizeof(buf), "%-16s", msg);
  lcd.setCursor(0, 0);
  lcd.print(buf);
}

static void lcdLine2(const char *msg) {
  char buf[17];
  snprintf(buf, sizeof(buf), "%-16s", msg);
  lcd.setCursor(0, 1);
  lcd.print(buf);
}

// 페이즈 시작 배너 (LCD 3초 + 시리얼)
static void phaseBanner(char phase) {
  char buf[17];
  snprintf(buf, sizeof(buf), "PHASE %c start", phase);
  lcdLine1(buf);
  lcdLine2(phase == 'A' ? "HIGH-active scan" : "LOW-active scan");
  Serial.printf("[ACT] ==== PHASE %c start (%s-active, %d pins, %.1fs each) ====\n",
                phase, phase == 'A' ? "HIGH" : "LOW", NUM_PINS, DRIVE_MS / 1000.0);
  delay(BANNER_MS);
}

// 핀 구동 중 LCD/시리얼 표시
static void showDriving(char phase, int pin) {
  char buf[17];
  snprintf(buf, sizeof(buf), "%c: GPIO %d ON", phase, pin);
  lcdLine1(buf);
  lcdLine2("watch fan/pump!");
  Serial.printf("[ACT] phase=%c gpio=%d ON\n", phase, pin);
}

void setup() {
  Serial.begin(115200);
  delay(500);

  Wire.begin(LCD_SDA, LCD_SCL);
  lcd.begin(16, 2);
  lcd.setBacklight(255);
  lcd.clear();
  lcdLine1("ACT PIN SWEEP");
  lcdLine2("fan/pump finder");

  Serial.println();
  Serial.println("[ACT] actuator pin sweep start");
  Serial.printf("[ACT] candidates(%d):", NUM_PINS);
  for (int i = 0; i < NUM_PINS; i++) Serial.printf(" %d", CANDIDATE_PINS[i]);
  Serial.println();
  delay(2000);
}

void loop() {
  // ── PHASE A: HIGH-active — 핀 하나씩 HIGH 2.5초 ──────────────
  phaseBanner('A');
  for (int i = 0; i < NUM_PINS; i++) {
    int pin = CANDIDATE_PINS[i];
    pinMode(pin, OUTPUT);
    digitalWrite(pin, HIGH);
    showDriving('A', pin);
    delay(DRIVE_MS);
    digitalWrite(pin, LOW);
    pinMode(pin, INPUT);          // 해제 — 다른 주변장치 핀을 계속 구동하지 않음
    Serial.printf("[ACT] phase=A gpio=%d off\n", pin);
  }

  // ── PHASE B: LOW-active 대비 — 전 핀 HIGH 유지, 하나씩 LOW ──
  phaseBanner('B');
  for (int i = 0; i < NUM_PINS; i++) {  // 전 핀 OUTPUT HIGH (릴레이 OFF 상태)
    pinMode(CANDIDATE_PINS[i], OUTPUT);
    digitalWrite(CANDIDATE_PINS[i], HIGH);
  }
  Serial.println("[ACT] phase=B all pins held HIGH");
  delay(1000);                          // HIGH 기준 상태 안정화

  for (int i = 0; i < NUM_PINS; i++) {
    int pin = CANDIDATE_PINS[i];
    digitalWrite(pin, LOW);
    showDriving('B', pin);
    delay(DRIVE_MS);
    digitalWrite(pin, HIGH);
    Serial.printf("[ACT] phase=B gpio=%d off\n", pin);
  }

  for (int i = 0; i < NUM_PINS; i++) {  // 사이클 종료 — 전 핀 해제
    pinMode(CANDIDATE_PINS[i], INPUT);
  }
  Serial.println("[ACT] ==== cycle done, restarting ====");
  lcdLine1("cycle done");
  lcdLine2("restarting...");
  delay(2000);
}

#endif  // ACTDIAG_BUILD
