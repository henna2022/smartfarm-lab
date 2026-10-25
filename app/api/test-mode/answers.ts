// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 테스트 모드 「정답 채우기」 정답표 — 서버 전용
//
//   ▸ route.ts 만 이 파일을 import 한다. 클라이언트 코드(app/**, lib/**)에서
//     import 하면 정답이 그대로 번들에 실려 나간다 — 절대 하지 않는다
//     (e2e/test-mode-fill.spec.ts 가 import 경계를 검사한다).
//   ▸ 방에 따라 값이 달라지는 SQL 은 자리표시자 `{device}` 를 정확히 한 번 담는다.
//     클라이언트는 자신의 deviceId(esp32-NN)로, e2e 검사는 esp32-03 으로 채워 넣는다.
//   ▸ 키 13개 — STEP 1~3 코드 칸. sensor.selectSql 은 실물·체험 두 SELECT 셀이 공유하는 한 키다.
//     옛 STEP 4 카메라(camera.*)·캡스톤(app.*) 칸은 2026-10-21 에 화면과 함께 없앴다.
//     STEP 4 자동화(/control/auto)는 기준값 숫자만 바꾸는 화면이라 채울 코드 칸이 없다.
//   ▸ 사용자가 2026-09-22에 확정한 값: sensor.lcdSql 은 'TEST', sensor.gpioSql 은
//     18번(LED, 절대 23번 펌프가 아니다), transfer.threshold 는 0.85 — 슬라이더·판정이 실제로 움직이는 값으로 골랐다.
export const TEST_ANSWERS: Readonly<Record<string, string>> = {
  "weather.envLine": "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF",
  "weather.url.protocol": "https",
  "weather.url.host": "apis.data.go.kr",
  "weather.url.path": "getUltraSrtNcst",
  "weather.url.query": "?",

  "transfer.config": "const config = { epochs: 15, learningRate: 0.001 };",
  "transfer.precision": "const precision = tp / (tp + fp);",
  "transfer.recall": "const recall = tp / (tp + fn);",
  "transfer.f1": "const f1 = 2 * precision * recall / (precision + recall);",
  "transfer.threshold": "const threshold = 0.85;",

  "sensor.lcdSql": "UPDATE public.devices SET lcd_name = 'TEST' WHERE id = '{device}';",
  "sensor.gpioSql": "UPDATE public.devices SET probe_pin = 18 WHERE id = '{device}';",
  // 판서처럼 세 줄 (SQL 콘솔은 줄바꿈을 한 칸 공백으로 읽는다)
  "sensor.selectSql":
    "SELECT hum, soil, created_at\nFROM public.sensor_readings WHERE device_id = '{device}'\nORDER BY created_at DESC LIMIT 5;",
};
