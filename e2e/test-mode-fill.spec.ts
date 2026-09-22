import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import Module from "node:module";
import { lockRoom, STATE_KEY } from "./helpers";

// ━━━ '@/…' 별칭을 Node 쪽에서도 풀어 준다 ━━━
//   테스트 A는 검사기 파일을 상대 경로로 직접 import한다(위 안내대로). 그런데 그
//   파일들이 저마다 안쪽에서 lib/lang·lib/typedCode 를 "@/lib/…" 별칭으로 불러오고,
//   Playwright의 TS 실행기는 스펙 파일이 직접 쓴 import만 tsconfig paths로 풀고 그
//   안쪽(전이) import까지는 못 푼다(실측 확인 — 파일 하나하나를 상대 경로로 고쳐 쓰면
//   손대는 프로덕션 파일이 수십 개로 번진다). 그래서 이 스펙에서만, "@/" 로 시작하는
//   요청을 저장소 루트 기준 경로로 바꿔 주는 Node 모듈 해석 훅을 하나 심는다 — 별칭이
//   "상대 경로였다면 가리켰을 자리"를 그대로 계산해 주는 것과 같은 효과다.
type ResolveFilename = (this: unknown, request: string, ...rest: unknown[]) => string;
const moduleWithResolve = Module as unknown as { _resolveFilename: ResolveFilename };
const resolveFilename = moduleWithResolve._resolveFilename;
moduleWithResolve._resolveFilename = function (request, ...rest) {
  const mapped = request.startsWith("@/") ? join(process.cwd(), request.slice(2)) : request;
  return resolveFilename.call(this, mapped, ...rest);
};

// ━━━ 테스트 모드 「정답 채우기」 회귀 테스트 ━━━
//   ▸ smoke.spec.ts 는 수정하지 않는다 — 이 스펙만 새로 둔다.
//   ▸ A·B 는 브라우저 없이 Node 에서 직접 돈다(정답표·검사기 파일을 그대로 import).
//     '@/…' 별칭은 Playwright 의 TS 트랜스폼에서 안 풀리므로(e2e 17번과 같은 이유로
//     확인됨) 전부 상대 경로로 import 한다.
//   ▸ C~H 는 실제 브라우저로 돈다. STEP 3(실물 보드) 코드가 프로브·PATCH 를 보내지
//     않도록 /api/device 와 교육용 Supabase REST 를 전부 막아 둔다 — 정답을 채운
//     LCD·GPIO 셀이 실수로라도 실물 보드를 건드리지 않게 하기 위해서다.

// PIN은 서버(.env.local의 EDU_TEST_PIN)와 같은 값이어야 한다 — 미등록 환경에서만 코드 기본값 0526
const TEST_PIN = process.env.EDU_TEST_PIN?.trim() || "0526";
const DEVICE = "esp32-03";

const EXPECTED_KEYS = [
  "weather.envLine",
  "weather.url.protocol",
  "weather.url.host",
  "weather.url.path",
  "weather.url.query",
  "yolo.config",
  "yolo.precision",
  "yolo.recall",
  "yolo.f1",
  "yolo.threshold",
  "sensor.lcdSql",
  "sensor.gpioSql",
  "sensor.selectSql",
  "camera.judgeCode",
  "camera.holdCell",
  "app.farmVar.soil",
  "app.farmVar.hum",
  "app.farmVar.temp",
  "app.farmVar.outside_temp",
  "app.farmVar.rain_forecast",
  "app.farmVar.disease",
  "app.farmVar.pest",
  "app.farmVar.fruit",
  "app.farmVar.wilting",
  "app.ruleCell.soilWater",
  "app.ruleCell.humFan",
  "app.ruleCell.weatherLed",
  "app.ruleCell.andExample",
  "app.combo.mission1",
  "app.combo.mission2",
  "app.hyst.on",
  "app.hyst.off",
].sort();

// RuleBuilder(app/control/app/page.tsx)의 ruleKey와 같은 식 — export되어 있지 않아 그대로 옮겨 둔다
const ruleKey = (r: { condition: string; condition2?: string; action: string }) =>
  `${[r.condition, r.condition2 ?? ""].sort().join("|")}→${r.action}`;

test("A. 정답표 검사기 통과 — TEST_ANSWERS 전 항목이 실제 검사기를 통과한다", async () => {
  const { TEST_ANSWERS } = await import("../app/api/test-mode/answers");
  const sub = (s: string) => s.replace("{device}", DEVICE);

  expect(Object.keys(TEST_ANSWERS).length).toBe(32);
  expect(Object.keys(TEST_ANSWERS).sort()).toEqual(EXPECTED_KEYS);

  const { checkEnvLine } = await import("../app/control/weather/checkEnvLine");
  expect(checkEnvLine(TEST_ANSWERS["weather.envLine"]).ok, "weather.envLine").toBe(true);

  const { checkUrlPart } = await import("../app/control/weather/urlAnatomy");
  for (const key of ["protocol", "host", "path", "query"] as const) {
    const res = checkUrlPart(key, TEST_ANSWERS[`weather.url.${key}`], "ko");
    expect(res.ok, `weather.url.${key}`).toBe(true);
  }

  const { parseConfigCell, parseMetricCell, parseThresholdCell } = await import(
    "../app/control/yolo/parseCells"
  );
  expect(parseConfigCell(TEST_ANSWERS["yolo.config"], "ko").ok, "yolo.config").toBe(true);
  expect(
    parseMetricCell(TEST_ANSWERS["yolo.precision"], "ko", "precision", "tp / (tp + fp)").ok,
    "yolo.precision"
  ).toBe(true);
  expect(
    parseMetricCell(TEST_ANSWERS["yolo.recall"], "ko", "recall", "tp / (tp + fn)").ok,
    "yolo.recall"
  ).toBe(true);
  expect(
    parseMetricCell(
      TEST_ANSWERS["yolo.f1"],
      "ko",
      "f1",
      "2 * precision * recall / (precision + recall)"
    ).ok,
    "yolo.f1"
  ).toBe(true);
  expect(parseThresholdCell(TEST_ANSWERS["yolo.threshold"], "ko").ok, "yolo.threshold").toBe(true);

  const { checkEduSql, checkEduSelectSql } = await import("../app/control/sensor/checkEduSql");
  expect(
    checkEduSql(sub(TEST_ANSWERS["sensor.lcdSql"]), "lcd_name", DEVICE, "ko").ok,
    "sensor.lcdSql"
  ).toBe(true);
  expect(
    checkEduSql(sub(TEST_ANSWERS["sensor.gpioSql"]), "probe_pin", DEVICE, "ko").ok,
    "sensor.gpioSql"
  ).toBe(true);
  expect(
    checkEduSelectSql(sub(TEST_ANSWERS["sensor.selectSql"]), DEVICE, "ko").ok,
    "sensor.selectSql"
  ).toBe(true);

  const { checkCameraCode, checkHoldCell } = await import(
    "../app/control/camera/checkCameraCode"
  );
  expect(checkCameraCode(TEST_ANSWERS["camera.judgeCode"], "ko").ok, "camera.judgeCode").toBe(
    true
  );
  expect(checkHoldCell(TEST_ANSWERS["camera.holdCell"], "ko").ok, "camera.holdCell").toBe(true);

  const { FARM_VARS, checkVarName } = await import("../app/control/app/farmVars");
  for (const v of FARM_VARS) {
    const res = checkVarName(v, TEST_ANSWERS[`app.farmVar.${v.name}`], "ko");
    expect(res.ok, `app.farmVar.${v.name}`).toBe(true);
  }

  const { parseRuleCell } = await import("../app/control/app/parseRuleCell");
  const ruleAnswerKeys = [
    "app.ruleCell.soilWater",
    "app.ruleCell.humFan",
    "app.ruleCell.weatherLed",
    "app.ruleCell.andExample",
    "app.combo.mission1",
    "app.combo.mission2",
  ];
  const parsed = ruleAnswerKeys.map((k) => {
    const res = parseRuleCell(TEST_ANSWERS[k], "ko");
    if (!res.ok) throw new Error(`${k}: ${res.error}`);
    return res;
  });
  const keys = parsed.map((r) => ruleKey(r));
  expect(new Set(keys).size, "규칙 6개의 ruleKey가 서로 달라야 한다").toBe(6);

  const { checkHysteresis } = await import("../app/control/app/checkHysteresis");
  expect(
    checkHysteresis(TEST_ANSWERS["app.hyst.on"], TEST_ANSWERS["app.hyst.off"], "ko").ok,
    "app.hyst"
  ).toBe(true);
});

test("B. import 경계 — answers.ts 는 route.ts 외에는 아무도 import하지 않는다", async () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(e.name)) files.push(p);
    }
  };
  // components/ 는 이 저장소에 없다 — app/, lib/ 만 훑는다
  walk("app");
  walk("lib");
  expect(files.length).toBeGreaterThan(0);

  const routeFile = join("app", "api", "test-mode", "route.ts");
  const offenders: string[] = [];
  for (const file of files) {
    if (file === routeFile) continue;
    const src = readFileSync(file, "utf-8");
    // "test-mode/answers" 뿐 아니라 "test-mode/route" (그 안에서 정적으로 answers를
    // import해 함께 번들에 실을 수 있다)도, 그리고 "./answers"·"../answers" 같은
    // 상대 경로 어디서든 answers 파일을 가리키는 지정자도 잡는다.
    if (
      /from\s+["'][./]*answers["']|import\(\s*["'][./]*answers["']\s*\)|test-mode\/(answers|route)/.test(
        src
      )
    ) {
      offenders.push(file);
    }
  }
  expect(offenders).toEqual([]);
});

test("C. API — GET 에는 정답이 없고, POST fill 은 쿠키가 유효할 때만 정답을 준다", async ({
  request,
}) => {
  const get1 = await request.get("/api/test-mode");
  expect(get1.ok()).toBeTruthy();
  expect(await get1.json()).not.toHaveProperty("answers");
  expect(get1.headers()["cache-control"] ?? "").toContain("no-store");

  // 쿠키 없이 fill — 403, 정답 없음
  const fillNoAuth = await request.post("/api/test-mode", { data: { fill: true } });
  expect(fillNoAuth.status()).toBe(403);
  const fillNoAuthBody = await fillNoAuth.json();
  expect(fillNoAuthBody.ok).toBe(false);
  expect(fillNoAuthBody).not.toHaveProperty("answers");

  // 테스트 모드를 켠다
  const unlock = await request.post("/api/test-mode", { data: { pin: TEST_PIN } });
  expect(unlock.ok()).toBeTruthy();
  expect(await unlock.json()).not.toHaveProperty("answers");

  // 켠 뒤 GET 에도 여전히 정답은 없다
  const get2 = await request.get("/api/test-mode");
  expect(await get2.json()).not.toHaveProperty("answers");

  // fill 을 눌러야만 정답이 온다
  const fillRes = await request.post("/api/test-mode", { data: { fill: true } });
  expect(fillRes.ok()).toBeTruthy();
  const fillBody = await fillRes.json();
  expect(fillBody.ok).toBe(true);
  expect(fillBody.answers["weather.url.host"]).toBe("apis.data.go.kr");
  expect(fillRes.headers()["cache-control"] ?? "").toContain("no-store");

  // 끈 뒤에는 fill 도 403
  const off = await request.post("/api/test-mode", { data: { off: true } });
  expect(off.ok()).toBeTruthy();
  const fillAfterOff = await request.post("/api/test-mode", { data: { fill: true } });
  expect(fillAfterOff.status()).toBe(403);
});

test.describe("브라우저 — 실물 보드 차단", () => {
  test.beforeEach(async ({ page }) => {
    // 실물 보드를 절대 건드리지 않는다 — LCD·GPIO 정답 셀이 채워지더라도 실행을
    // 누르기 전에는 요청이 안 나가야 하고, 이 스위트는 애초에 실행을 누르지 않는다.
    await page.route("**/api/device**", (r) => r.abort());
    await page.route("**/rest/v1/devices**", (r) => r.abort());
    await page.route("**/rest/v1/sensor_readings**", (r) => r.abort());
  });

  test("D. 날씨 — 허브에서 정답 채우기 후 STEP 1 링크로 들어가면 채워져 있다", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.goto("/control");

    page.once("dialog", (d) => d.accept(TEST_PIN));
    await page.getByRole("button", { name: "테스트 모드", exact: true }).click();
    await expect(page.getByRole("button", { name: "정답 채우기" })).toBeVisible();
    await page.getByRole("button", { name: "정답 채우기" }).click();
    await expect(page.getByRole("button", { name: "채운 정답 지우기" })).toBeVisible();

    // page.goto가 아니라 허브 카드의 Link를 눌러 들어간다 — 정답이 첫 렌더부터 있는 경로
    await page.getByRole("link", { name: /공공데이터 날씨 연결/ }).click();

    await page.getByRole("button", { name: "2단계 .env 만들기" }).click();
    await expect(page.locator("#kma-key-input")).toHaveValue(
      "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF"
    );
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect(page.getByText(".env.local 저장됨", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "3단계 실황 확인" }).click();
    for (let i = 0; i < 4; i++) {
      await page.getByRole("button", { name: "확인", exact: true }).first().click();
    }
    await expect(page.getByText("찾은 부위 4/4", { exact: false })).toBeVisible();
  });

  test("E. 정답 지우기 — 지우면 빈칸, 다시 채우면 다시 채워지고, 끄면 빈칸", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/weather");

    page.once("dialog", (d) => d.accept(TEST_PIN));
    await page.getByRole("button", { name: "테스트 모드", exact: true }).click();
    await page.getByRole("button", { name: "정답 채우기" }).click();

    await page.getByRole("button", { name: "2단계 .env 만들기" }).click();
    await expect(page.locator("#kma-key-input")).toHaveValue(
      "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF"
    );

    await page.getByRole("button", { name: "채운 정답 지우기" }).click();
    await expect(page.locator("#kma-key-input")).toHaveValue("");

    await page.getByRole("button", { name: "정답 채우기" }).click();
    await expect(page.locator("#kma-key-input")).toHaveValue(
      "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF"
    );

    await page.getByRole("button", { name: "테스트 모드 끄기" }).click();
    await expect(page.locator("#kma-key-input")).toHaveValue("");
  });

  test("F. 캡스톤 — farm_data 아홉 줄과 규칙 체인이 채워지고, 끄면 채운 규칙만 사라진다", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.goto("/control");

    // 정답은 모듈 메모리뿐이라 새로고침·완전 이동을 거치면 사라진다 — 캡스톤 게이트가
    // 테스트 모드에서 열리는 것을 이용해 허브에서 켜고 채운 뒤 Link로 그대로 들어간다
    // (0/4인 방을 page.goto("/control/app")로 바로 열면 잠김 화면만 뜬다).
    page.once("dialog", (d) => d.accept(TEST_PIN));
    await page.getByRole("button", { name: "테스트 모드", exact: true }).click();
    await page.getByRole("button", { name: "정답 채우기" }).click();
    await page.getByRole("link", { name: "캡스톤 시작 →" }).click();

    await expect(page.locator("#farmvar-soil")).toHaveValue("soil");
    await page.locator("#farmvar-soil").click();
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press("Enter");
    }

    await expect(page.locator("#rule-code-cell")).toHaveValue("if outside_temp > 30: led_on()");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await expect(page.locator("#rule-code-cell")).toHaveValue("if hum > 80: fan_on()");

    // 0/4인 방이라 테스트 모드를 끄면 캡스톤이 곧장 잠겨 RuleBuilder가 통째로
    // unmount된다 — 그래서 규칙 카드 수만 보면 removeRule이 실제로 돌았는지와
    // 무관하게 항상 0이 된다. 끄기 전 카드가 1장(추가한 weatherLed)인 것과, 끈
    // 뒤 저장된 automation_rules 자체가 비는 것을 함께 확인해야 실제로 지워졌다는
    // 증거가 된다.
    await expect(page.getByRole("button", { name: "규칙 삭제" })).toHaveCount(1);

    await page.getByRole("button", { name: "테스트 모드 끄기" }).click();
    await expect(page.getByRole("button", { name: "규칙 삭제" })).toHaveCount(0);
    await expect
      .poll(async () => {
        const raw = await page.evaluate((k) => localStorage.getItem(k), STATE_KEY);
        if (!raw) return null;
        return (JSON.parse(raw) as { automation_rules: unknown[] }).automation_rules.length;
      })
      .toBe(0);
  });

  test("G. 버튼이 안 보임 — 테스트 모드가 꺼져 있으면 정답 채우기 버튼이 없다", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.goto("/control");
    await expect(page.getByRole("button", { name: "정답 채우기" })).toHaveCount(0);
  });

  test("H. 초기화 — 테스트 모드를 켠 채 이 방을 초기화하면 테스트 모드도 꺼진다", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.goto("/control");

    page.once("dialog", (d) => d.accept(TEST_PIN));
    await page.getByRole("button", { name: "테스트 모드", exact: true }).click();
    await expect(page.getByRole("button", { name: /테스트 모드 켜짐/ })).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: /이 방 초기화/ }).click();

    await expect
      .poll(
        async () => {
          const res = await page.request.get("/api/test-mode");
          return (await res.json()).on;
        },
        { timeout: 10_000 }
      )
      .toBe(false);
  });
});
