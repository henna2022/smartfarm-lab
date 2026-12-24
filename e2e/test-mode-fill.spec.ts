import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import Module from "node:module";
import { blockWrites, enableTestMode, lockRoom, skipWithoutTestSecret } from "./helpers";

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
  "transfer.config",
  "transfer.precision",
  "transfer.recall",
  "transfer.f1",
  "transfer.threshold",
  "sensor.lcdSql",
  "sensor.gpioSql",
  "sensor.selectSql",
].sort();

test("A-0. 견본 키 smartfarmlab·makenew2026·raimsmartfarm(과학관판 교안) 은 16자 미만이어도 통과, 다른 짧은 값은 막힌다", async () => {
  const { checkEnvLine } = await import("../app/control/weather/checkEnvLine");
  expect(checkEnvLine("KMA_SERVICE_KEY=smartfarmlab")).toEqual({ ok: true, value: "smartfarmlab" });
  expect(checkEnvLine("KMA_SERVICE_KEY=SMARTFARMLAB").ok).toBe(true);
  expect(checkEnvLine("KMA_SERVICE_KEY=makenew2026")).toEqual({ ok: true, value: "makenew2026" });
  expect(checkEnvLine("KMA_SERVICE_KEY=MAKENEW2026").ok).toBe(true);
  expect(checkEnvLine("KMA_SERVICE_KEY=raimsmartfarm")).toEqual({ ok: true, value: "raimsmartfarm" });
  expect(checkEnvLine("KMA_SERVICE_KEY=makenew").ok).toBe(false);
  expect(checkEnvLine("KMA_SERVICE_KEY=smartfarm").ok).toBe(false);
  expect(checkEnvLine("kma_service_key=smartfarmlab").ok).toBe(false); // 이름 규칙은 그대로
});

test("A. 정답표 검사기 통과 — TEST_ANSWERS 전 항목이 실제 검사기를 통과한다", async () => {
  const { TEST_ANSWERS } = await import("../app/api/test-mode/answers");
  const sub = (s: string) => s.replace("{device}", DEVICE);

  expect(Object.keys(TEST_ANSWERS).length).toBe(13);
  expect(Object.keys(TEST_ANSWERS).sort()).toEqual(EXPECTED_KEYS);

  const { checkEnvLine } = await import("../app/control/weather/checkEnvLine");
  expect(checkEnvLine(TEST_ANSWERS["weather.envLine"]).ok, "weather.envLine").toBe(true);

  const { checkUrlPart } = await import("../app/control/weather/urlAnatomy");
  for (const key of ["protocol", "host", "path", "query"] as const) {
    const res = checkUrlPart(key, TEST_ANSWERS[`weather.url.${key}`], "ko");
    expect(res.ok, `weather.url.${key}`).toBe(true);
  }

  const { parseConfigCell, parseMetricCell, parseThresholdCell } = await import(
    "../app/control/transfer/parseCells"
  );
  expect(parseConfigCell(TEST_ANSWERS["transfer.config"], "ko").ok, "transfer.config").toBe(true);
  expect(
    parseMetricCell(TEST_ANSWERS["transfer.precision"], "ko", "precision", "tp / (tp + fp)").ok,
    "transfer.precision"
  ).toBe(true);
  expect(
    parseMetricCell(TEST_ANSWERS["transfer.recall"], "ko", "recall", "tp / (tp + fn)").ok,
    "transfer.recall"
  ).toBe(true);
  expect(
    parseMetricCell(
      TEST_ANSWERS["transfer.f1"],
      "ko",
      "f1",
      "2 * precision * recall / (precision + recall)"
    ).ok,
    "transfer.f1"
  ).toBe(true);
  expect(parseThresholdCell(TEST_ANSWERS["transfer.threshold"], "ko").ok, "transfer.threshold").toBe(true);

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
});

test("A-1. SQL 도움 받기: 칸 이름·핀 번호·LIMIT 범위·WHERE 빠짐·명령어 오류는 그 자리를 짚는 힌트로 간다(한·영)", async () => {
  const { checkEduSql, checkEduSelectSql } = await import("../app/control/sensor/checkEduSql");
  const { sqlFailCode } = await import("../lib/v2/process");
  const { SQL_HINTS, HINT_STEPS } = await import("../lib/v2/hints");
  const select = (where: string, limit: string) =>
    `SELECT hum, soil, created_at FROM public.sensor_readings WHERE ${where} = '${DEVICE}' ORDER BY created_at DESC LIMIT ${limit};`;
  const cases = (lang: "ko" | "en") => [
    ["S07", checkEduSql(`UPDATE public.devices SET lcd_name = 'HANA' WHERE device_id = '${DEVICE}';`, "lcd_name", DEVICE, lang), "where_col", /WHERE/],
    ["S10", checkEduSql(`UPDATE public.devices SET probe_pin = 25 WHERE id = '${DEVICE}';`, "probe_pin", DEVICE, lang), "value", /시험할 수 있는 핀|Pins you can try/],
    ["S18", checkEduSelectSql(select("id", "5"), DEVICE, lang), "where_col", /WHERE/],
    ["S20", checkEduSelectSql(select("device_id", "100"), DEVICE, lang), "value", /LIMIT.*1( to |~)20/],
    ["S06", checkEduSql("UPDATE public.devices SET lcd_name = 'HANA';", "lcd_name", DEVICE, lang), "where", /WHERE/],
    ["S12", checkEduSql(`UPDAET public.devices SET probe_pin = 26 WHERE id = '${DEVICE}';`, "probe_pin", DEVICE, lang), "keyword", /명령어|commands/],
    ["S13", checkEduSql(`UPDATE public.devices probe_pin = 26 WHERE id = '${DEVICE}';`, "probe_pin", DEVICE, lang), "keyword", /명령어|commands/],
    // 옆 문장은 원래 자리 그대로
    ["SET 칸 철자", checkEduSql(`UPDATE public.devices SET lcd_nmae = 'HANA' WHERE id = '${DEVICE}';`, "lcd_name", DEVICE, lang), "column", /철자|spelling/],
    ["WHERE 빠짐", checkEduSelectSql(select("device_id", "5").replace("WHERE ", ""), DEVICE, lang), "where", /WHERE/],
    ["LIMIT 빠짐", checkEduSelectSql(select("device_id", "5").replace(" LIMIT 5", ""), DEVICE, lang), "keyword", /명령어|commands/],
  ] as const;
  for (const [i, lang] of (["ko", "en"] as const).entries())
    for (const [id, res, code, where] of cases(lang)) {
      const got = res.ok ? "통과" : sqlFailCode(res.error);
      expect(got, `${id} ${lang}`).toBe(code);
      expect(SQL_HINTS[got], `${id} ${lang}`).toHaveLength(HINT_STEPS);
      expect(SQL_HINTS[got][1][i], `${id} ${lang} 2단계`).toMatch(where);
    }
});

test("B. import 경계 — answers.ts 는 테스트 모드 서버 라우트 외에는 아무도 import하지 않는다", async () => {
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

  // 서버 라우트 둘만: 구버전 /api/test-mode 와 신버전 /api/v2/teacher/test-mode(TC_08)
  const routeFiles = [join("app", "api", "test-mode", "route.ts"), join("app", "api", "v2", "teacher", "test-mode", "route.ts")];
  const offenders: string[] = [];
  for (const file of files) {
    if (routeFiles.includes(file)) continue;
    const src = readFileSync(file, "utf-8");
    // "test-mode/answers" 뿐 아니라 "test-mode/route" (그 안에서 정적으로 answers를
    // import해 함께 번들에 실을 수 있다)도, 그리고 "./answers"·"../answers" 같은
    // 상대 경로 어디서든 answers 파일을 가리키는 지정자도 잡는다.
    //   (app/api/battle/answers.ts 는 다른 파일이라 상대 경로는 실제로 가리키는 파일로 따진다)
    const target = join("app", "api", "test-mode", "answers");
    const specs = [...src.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);
    if (specs.some((sp) => (sp.startsWith(".") && join(dirname(file), sp) === target) || /test-mode\/(answers|route)/.test(sp))) {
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
  test.skip(unlock.status() === 503, "서버에 EDU_TEST_SECRET 이 없어 테스트 모드를 켤 수 없는 빌드");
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
    // 리더보드·대결·시험 쓰기(/api/score 등)도 운영 DB 로 가지 않게 함께 끊는다.
    await blockWrites(page);
    await page.route("**/api/device**", (r) => r.abort());
    await page.route("**/rest/v1/devices**", (r) => r.abort());
    await page.route("**/rest/v1/sensor_readings**", (r) => r.abort());
  });

  test("D. 날씨 — 허브에서 정답 채우기 후 STEP 1 링크로 들어가면 채워져 있다", async ({
    page,
  }) => {
    await lockRoom(page);
    await skipWithoutTestSecret(page, TEST_PIN);
    await enableTestMode(page, TEST_PIN); // 스위치는 /teacher 「이 PC 정리」에 있다
    await page.goto("/control");

    await expect(page.getByRole("button", { name: "정답 채우기" })).toBeVisible();
    await page.getByRole("button", { name: "정답 채우기" }).click();
    await expect(page.getByRole("button", { name: "채운 정답 지우기" })).toBeVisible();

    // page.goto가 아니라 허브 카드의 Link를 눌러 들어간다 — 정답이 첫 렌더부터 있는 경로
    await page.getByRole("link", { name: /공공데이터 연결/ }).click();

    await page.getByRole("button", { name: "2단계 .env 만들기" }).click();
    await expect(page.locator("#kma-key-input")).toHaveValue(
      "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF"
    );
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect(page.getByText(".env.local 저장됨", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "3단계 실황 확인" }).click();
    // URL 해부 칸(한 걸음 더)은 2026-10-21 꺼서 정답 채우기 확인은 실황 단계 진입까지만
    await expect(page.getByRole("heading", { name: "진짜 날씨 받아오기" })).toBeVisible();
  });

  test("E. 정답 지우기 — 지우면 빈칸, 다시 채우면 다시 채워지고, 끄면 빈칸", async ({ page }) => {
    await lockRoom(page);
    await skipWithoutTestSecret(page, TEST_PIN);
    await enableTestMode(page, TEST_PIN);
    await page.goto("/control/weather");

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
    await skipWithoutTestSecret(page, TEST_PIN);
    await enableTestMode(page, TEST_PIN); // 스위치는 /teacher 「이 PC 정리」에 있다
    await page.goto("/control");
    await expect(page.getByText("이 PC는 테스트 모드예요", { exact: false })).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: /데이터 초기화/ }).click();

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
