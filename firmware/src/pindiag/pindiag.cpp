// ─────────────────────────────────────────────────────────────
// [진단 전용] DHT11 DATA 핀 스캐너 — 간이 스마트팜 키트 검수용
//
// 용도: 키트 배선이 문서(docs/wiring.md)와 다를 의심이 있을 때,
//       DHT11의 DATA선이 실제로 어느 GPIO에 물려 있는지 자동 탐색.
//       (2026-07 간이 스마트팜 16대 검수에 사용 — 남은 보드 검수 시 재사용)
//
// 사용법:
//   pio run -e pindiag -t upload --upload-port /dev/cu.usbserial-0001
//   시리얼 115200bps 로 관찰 → "[FOUND] GPIO=NN temp=.. hum=.." 라인 확인
//
// 아날로그(토양수분) 스캔 모드:
//   부팅 후 DHT 스캔 1패스가 끝나면 ADC1 6핀(32,33,34,35,36,39)을
//   매 1초 전부 analogRead 하여 아래 형식으로 무한 출력:
//     [ADC] 32=nnnn 33=nnnn 34=nnnn 35=nnnn 36=nnnn 39=nnnn
//   정전식 소일 센서는 공기 중 raw ≈ 2500~3500 안정값,
//   플로팅 핀은 심하게 출렁이거나 0/4095 근처로 나타남.
//
// 주의:
//   * PINDIAG_BUILD 가드 때문에 일반 env(edu00~16)에서는
//     이 파일이 빈 파일로 컴파일됨 — 기존 펌웨어에 영향 없음.
//   * 21/22(LCD I2C), 입력전용 34/35/36/39 는 후보에서 제외.
//   * 프로브는 핀당 2회, 시도 직후 INPUT으로 해제 — 팬 드라이버 등
//     다른 주변장치가 물린 핀을 오래 구동하지 않도록 함.
// ─────────────────────────────────────────────────────────────
#ifdef PINDIAG_BUILD

#include <Arduino.h>
#include <DHT.h>

// 후보 핀 (21/22 = LCD I2C 제외, 34/35/36/39 = 입력전용 제외)
static const int CANDIDATE_PINS[] = {4, 13, 14, 16, 17, 18, 19, 23, 25, 26, 27, 32, 33};
static const int NUM_PINS = sizeof(CANDIDATE_PINS) / sizeof(CANDIDATE_PINS[0]);

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println();
  Serial.println("[PINDIAG] DHT11 DATA pin scanner start");
  Serial.printf("[PINDIAG] candidates: %d pins\n", NUM_PINS);
}

// 한 핀에 대해 DHT11 읽기 시도 (attempts회, 간격 1.5초)
// 성공 시 true 반환 + [FOUND] 출력
static bool probePin(int pin) {
  Serial.printf("[PROBE] GPIO=%d ... ", pin);

  // DHT 객체를 스택에 생성 — 프로브 후 소멸
  DHT dht(pin, DHT11);
  dht.begin();

  bool found = false;
  for (int attempt = 0; attempt < 2; attempt++) {
    delay(1500);                              // DHT11 안정화 / 시도 간격
    float t = dht.readTemperature(false, true);  // force=true: 실제 프로토콜 수행
    float h = dht.readHumidity();                // 직전 read의 캐시 사용 (연속 강제읽기 금지)
    if (!isnan(t) && !isnan(h)) {
      Serial.println();
      Serial.printf("[FOUND] GPIO=%d temp=%.1f hum=%.1f\n", pin, t, h);
      found = true;
      break;
    }
  }
  if (!found) Serial.println("no response");

  // 핀 해제 — 다른 주변장치가 물린 핀을 계속 구동하지 않도록 함
  pinMode(pin, INPUT);
  return found;
}

// ── 아날로그(토양수분) 스캔 — ADC1 6핀 ────────────────────────
static const int ADC1_PINS[] = {32, 33, 34, 35, 36, 39};
static const int NUM_ADC1 = sizeof(ADC1_PINS) / sizeof(ADC1_PINS[0]);

static void adcScanOnce() {
  Serial.print("[ADC]");
  for (int i = 0; i < NUM_ADC1; i++) {
    int raw = analogRead(ADC1_PINS[i]);
    Serial.printf(" %d=%d", ADC1_PINS[i], raw);
  }
  Serial.println();
}

void loop() {
  // 1) 부팅 후 DHT 스캔 1패스
  Serial.println("[PINDIAG] ---- DHT scan pass start ----");
  int foundPin = -1;
  for (int i = 0; i < NUM_PINS; i++) {
    if (probePin(CANDIDATE_PINS[i])) foundPin = CANDIDATE_PINS[i];
  }
  if (foundPin >= 0) {
    Serial.printf("[PINDIAG] ==== pass done: DHT on GPIO=%d ====\n", foundPin);
  } else {
    Serial.println("[PINDIAG] ==== pass done: DHT NOT FOUND on any candidate ====");
  }

  // 2) 이후 아날로그 스캔 무한 루프 (1초 간격) — loop()로 돌아가지 않음
  Serial.println("[PINDIAG] ---- ADC1 analog scan start (1s interval) ----");
  analogReadResolution(12);  // 0~4095
  for (;;) {
    adcScanOnce();
    delay(1000);
  }
}

#endif  // PINDIAG_BUILD
