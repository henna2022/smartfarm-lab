// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 테스트 모드 「정답 채우기」 정답표 — 서버 전용
//
//   ▸ route.ts 만 이 파일을 import 한다. 클라이언트 코드(app/**, lib/**)에서
//     import 하면 정답이 그대로 번들에 실려 나간다 — 절대 하지 않는다
//     (e2e/test-mode-fill.spec.ts 가 import 경계를 검사한다).
//   ▸ 방에 따라 값이 달라지는 SQL 은 자리표시자 `{device}` 를 정확히 한 번 담는다.
//     클라이언트는 자신의 deviceId(esp32-NN)로, e2e 검사는 esp32-03 으로 채워 넣는다.
//   ▸ 키 32개 — tm-design.json cell_table 에서 "not filled / not prefilled" 행을
//     뺀 것과 같다. sensor.selectSql 은 실물·체험 두 SELECT 셀이 공유하는 한 키다.
//   ▸ 사용자가 2026-09-22에 확정한 네 값: sensor.lcdSql 은 'TEST', sensor.gpioSql 은
//     18번(LED, 절대 23번 펌프가 아니다), yolo.threshold 는 0.85, camera.holdCell 은
//     0.6 — 전부 슬라이더·판정이 실제로 움직이는 값으로 골랐다.
export const TEST_ANSWERS: Readonly<Record<string, string>> = {
  "weather.envLine": "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF",
  "weather.url.protocol": "https",
  "weather.url.host": "apis.data.go.kr",
  "weather.url.path": "getUltraSrtNcst",
  "weather.url.query": "?",

  "yolo.config": "const config = { epochs: 15, learningRate: 0.001 };",
  "yolo.precision": "const precision = tp / (tp + fp);",
  "yolo.recall": "const recall = tp / (tp + fn);",
  "yolo.f1": "const f1 = 2 * precision * recall / (precision + recall);",
  "yolo.threshold": "const threshold = 0.85;",

  "sensor.lcdSql": "update public.devices set lcd_name = 'TEST' where id = '{device}';",
  "sensor.gpioSql": "update public.devices set probe_pin = 18 where id = '{device}';",
  "sensor.selectSql":
    "select hum, soil, created_at from public.sensor_readings where device_id = '{device}' order by created_at desc limit 5;",

  "camera.judgeCode": "const shot = webcam.capture();\nconst result = model.predict(shot);",
  "camera.holdCell": "const HOLD = 0.6;",

  "app.farmVar.soil": "soil",
  "app.farmVar.hum": "hum",
  "app.farmVar.temp": "temp",
  "app.farmVar.outside_temp": "outside_temp",
  "app.farmVar.rain_forecast": "rain_forecast",
  "app.farmVar.disease": "disease",
  "app.farmVar.pest": "pest",
  "app.farmVar.fruit": "fruit",
  "app.farmVar.wilting": "wilting",

  "app.ruleCell.soilWater": "if soil < 40: give_water()",
  "app.ruleCell.humFan": "if hum > 80: fan_on()",
  "app.ruleCell.weatherLed": "if outside_temp > 30: led_on()",
  "app.ruleCell.andExample": "if hum > 80 and temp > 30: fan_on()",
  "app.combo.mission1": "if soil > 60 and disease: notify()",
  "app.combo.mission2": "if soil < 40 and wilting: give_water()",

  "app.hyst.on": "40",
  "app.hyst.off": "45",
};
