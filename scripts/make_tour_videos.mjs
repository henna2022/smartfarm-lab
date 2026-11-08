// scripts/make_tour_videos.mjs
//
// 실행법
//   개발 서버를 먼저 띄운 뒤(기본 http://localhost:3140):
//     BASE=http://localhost:3140 node scripts/make_tour_videos.mjs [쪽 번호 …]   (예: 3 5, 없으면 1~5 전부)
//
// 무엇을 만드는가: public/tour/N.mp4(둘러보기 영상) + public/tour/N.webp(첫 장면 정지 그림, poster)
//   실제 앱을 Playwright chromium(1440×900, DPR 1)으로 조작하며 크롬 화면 프레임(CDP screencast)을 받아
//   ffmpeg 로 30fps H.264 로 묶는다. Playwright 기본 녹화(recordVideo)는 글자가 뭉개져서 쓰지 않는다.
//   헤드리스 녹화에는 마우스가 안 찍히므로 scripts/tour-cursor.js 가 보이는 커서와 클릭 물결을 그린다.
//
// 바깥으로 아무것도 쓰지 않는다
//   GET·HEAD·OPTIONS 아닌 요청은 전부 끊는다. 학생 화면은 체험(시뮬레이션) 방 15 의 localStorage 상태만 쓰고,
//   선생님 화면(5쪽)은 /api/v2 응답을 화면 예시로 대신 준다.
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.env.OUT || path.join(ROOT, "public/tour");
const BASE = process.env.BASE || "http://localhost:3140";
const CURSOR = process.env.CURSOR || path.join(ROOT, "scripts/tour-cursor.js");
const W = 1440, H = 900, ROOM = "15";

const now = Date.now();
const ago = (ms) => new Date(now - ms).toISOString();

// ━━━ 커서 움직임 ━━━
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
async function glide(page, x, y, ms = 700) {
  const [x0, y0] = page.cur ?? [x, y];
  const start = Date.now(); // 움직임마다 왕복 지연이 쌓이므로 걸음 수 대신 실제 경과 시간으로
  for (let t = 0; t < 1; ) {
    t = Math.min(1, (Date.now() - start) / ms);
    await page.mouse.move(x0 + (x - x0) * ease(t), y0 + (y - y0) * ease(t));
    await page.waitForTimeout(10);
  }
  page.cur = [x, y];
}
async function centerOf(loc) {
  const b = await loc.boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
}
async function click(page, loc, { ms, hold = 400 } = {}) {
  const [x, y] = await centerOf(loc);
  await glide(page, x, y, ms);
  await page.waitForTimeout(150);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
  await page.waitForTimeout(hold);
}

// ━━━ 녹화: CDP screencast 프레임 → ffconcat(프레임마다 실제 간격) → mp4 ━━━
async function startRecording(page) {
  // 개발 서버의 Next.js 표시(N)는 영상에 안 나오게(초기 스크립트로 넣으면 하이드레이션 때 지워진다)
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  // 커서를 쉼 자리에 먼저 둔다: 첫 장면(=정지 그림)부터 커서가 보이고, 준비 중 누른 자리의 hover 말풍선도 사라진다
  await page.mouse.move(page.cur[0], page.cur[1] + 1);
  await page.waitForTimeout(1200); // 화면이 나타나는 애니메이션이 끝난 뒤부터
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const t0 = Date.now() / 1000;
  let pausedAt = null, cut = 0; // pause()~resume() 사이는 영상에서 잘라 낸다
  cdp.on("Page.screencastFrame", (e) => {
    const t = e.metadata.timestamp;
    if (t >= t0 && pausedAt === null) frames.push({ data: e.data, t: t - cut }); // 시작 전에 그려 둔 묵은 장면은 버린다
    cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: W, maxHeight: H });
  await page.mouse.move(...page.cur); // 1px 움직여 첫 프레임을 바로 받는다
  save.pause = () => { pausedAt = Date.now() / 1000; };
  save.resume = () => { cut += Date.now() / 1000 - pausedAt; pausedAt = null; };
  return save;
  async function save(n) {
    const end = Date.now() / 1000 - cut;
    await cdp.send("Page.stopScreencast");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tour-${n}-`));
    // screencast 는 화면이 바뀔 때만 프레임을 준다 → 30fps 시점마다 그때 화면이던 프레임을 골라 순번 그림(하드 링크)으로 넘긴다.
    // (ffconcat 의 duration 은 1/25초로 반올림돼 겹친 시각이 뒤로 밀리며 영상이 1~2초 늘어났다)
    frames.sort((a, b) => a.t - b.t);
    frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `${i}.jpg`), Buffer.from(f.data, "base64")));
    for (let k = 0, j = 0; k < Math.ceil((end - frames[0].t) * 30); k++) {
      while (j + 1 < frames.length && frames[j + 1].t <= frames[0].t + k / 30) j++;
      fs.linkSync(path.join(dir, `${j}.jpg`), path.join(dir, `f${String(k).padStart(5, "0")}.jpg`));
    }
    const mp4 = path.join(OUT, `${n}.mp4`);
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-framerate", "30", "-i", path.join(dir, "f%05d.jpg"),
      // JPEG 프레임은 풀 레인지(yuvj420p)라 사파리에서 색이 어긋나지 않게 표준 범위 yuv420p 로 바꾼다
      "-vf", `scale=${W}:${H}:in_range=pc:out_range=tv,format=yuv420p`, "-color_range", "tv", "-c:v", "libx264", "-preset", "slow", "-crf", "22", "-movflags", "+faststart", "-an", mp4]);
    execFileSync("cwebp", ["-quiet", "-q", "85", "-m", "6", path.join(dir, "0.jpg"), "-o", path.join(OUT, `${n}.webp`)]);
    fs.rmSync(dir, { recursive: true });
    console.log(`${n}.mp4  ${(end - frames[0].t).toFixed(1)}s  ${frames.length} frames  ${Math.round(fs.statSync(mp4).size / 1024)}KB`);
  };
}

// ━━━ 컨텍스트: 쓰기 차단 + 커서 + (학생) 체험 방 상태 ━━━
let lastPage; // 실패하면 이 화면을 fail-N.png 로 남긴다
async function open(browser, { ls = {}, routes } = {}) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: "ko-KR", permissions: ["camera"] });
  await ctx.addInitScript({ path: CURSOR });
  await ctx.addInitScript((ls) => {
    if (sessionStorage.getItem("tourSeeded")) return; // 페이지가 넘어가도 앱이 바꾼 상태를 덮어쓰지 않게 처음 한 번만
    sessionStorage.setItem("tourSeeded", "1");
    for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v);
  }, ls);
  const page = lastPage = await ctx.newPage();
  page.on("pageerror", (e) => console.error("[pageerror]", String(e).slice(0, 300)));
  page.on("console", (m) => m.type() === "error" && console.error("[console]", m.text().slice(0, 300)));
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method())) return route.abort();
    if (routes) {
      const body = routes(new URL(req.url()));
      if (body !== undefined) return route.fulfill({ status: body ? 200 : 404, contentType: "application/json", body: JSON.stringify(body ?? { error: "NOT_FAKED" }) });
    }
    return route.continue();
  });
  return { ctx, page };
}
const simState = (extra = {}) => ({
  plant: { cropId: "strawberry", stageId: "unknown" },
  stations: {
    weather: { active: true, payload: { region: "서울", temp: 14, sky: "맑음" } },
    transfer: { active: true, payload: { accuracy: 96.7, images: 100 } },
  },
  ...extra,
});
const simLs = (state, more = {}) => ({ dg_sim_room: ROOM, [`dg_sim_state:${ROOM}`]: JSON.stringify(state), ...more });
const sensorLs = (state, i, done) => simLs(state, { [`dg_sensormode:${ROOM}`]: "virtual", [`dg_wizard:sensor:${ROOM}:virtual`]: JSON.stringify({ i, done }) });
async function reveal(page, loc) { // 화면 밖 단추는 휠로 끌어올려 보이게
  for (let i = 0; i < 20; i++) {
    const b = await loc.boundingBox();
    if (b.y + b.height <= H - 80) return;
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(30);
  }
}
async function scrollTop(page) {
  for (let i = 0; i < 12 && (await page.evaluate(() => scrollY)) > 0; i++) {
    await page.mouse.wheel(0, -60);
    await page.waitForTimeout(30);
  }
}

// ━━━ 쪽마다 촬영 ━━━
const scenes = {
  // 1쪽 대시보드: STEP 카드를 훑고 「STEP 3 시작하기」로 들어간다
  async 1(browser) {
    const { ctx, page } = await open(browser, { ls: sensorLs(simState(), 0, []) });
    await page.goto(`${BASE}/control`, { waitUntil: "networkidle" });
    const start = page.getByRole("link", { name: "STEP 3 시작하기" });
    await start.waitFor();
    page.cur = [1180, 780];
    const save = await startRecording(page);
    await page.waitForTimeout(600);
    const cards = page.locator(".lab-station-card");
    for (let i = 0; i < 3; i++) {
      await glide(page, ...(await centerOf(cards.nth(i))), i ? 450 : 800);
      await page.waitForTimeout(450);
    }
    await click(page, start, { ms: 900, hold: 0 });
    await page.getByRole("button", { name: "전원 켜기" }).waitFor();
    await page.waitForTimeout(1800);
    await save(1);
    await ctx.close();
  },

  // 2쪽 센서 측정 → 대시보드: 보낸 측정값이 「만들어지는 데이터」에 바로 보인다
  async 2(browser) {
    const { ctx, page } = await open(browser, { ls: sensorLs(simState(), 0, []) });
    await page.goto(`${BASE}/control/sensor`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "전원 켜기" }).waitFor();
    page.cur = [1180, 780];
    const save = await startRecording(page);
    await page.waitForTimeout(600);
    await click(page, page.getByRole("button", { name: "전원 켜기" }), { ms: 800, hold: 700 });
    await click(page, page.getByRole("button", { name: /^다음/ }), { hold: 900 });
    const slider = page.getByRole("slider", { name: /^온도/ });
    await slider.waitFor();
    const b = await slider.boundingBox();
    const at = (v) => b.x + 8 + (b.width - 16) * (v / 40); // 엄지 지름만큼 양끝을 뺀다
    await glide(page, at(24), b.y + b.height / 2, 800);
    await page.mouse.down();
    await glide(page, at(29), b.y + b.height / 2, 600);
    await page.mouse.up();
    await page.waitForTimeout(300);
    const send = page.getByRole("button", { name: "측정값 1회 전송" });
    await reveal(page, send);
    await click(page, send, { hold: 800 });
    await click(page, send, { ms: 250, hold: 800 });
    await scrollTop(page);
    await click(page, page.getByRole("link", { name: "스마트팜 실습실" }), { ms: 900, hold: 0 });
    await page.getByRole("link", { name: "STEP 4 시작하기" }).waitFor(); // 측정값을 보내면 STEP 3 이 연결됨으로 바뀐다
    await glide(page, 1180, 600, 900);
    await page.waitForTimeout(1600);
    await save(2);
    await ctx.close();
  },

  // 3쪽 AI 학습: 견본·웹캠 사진으로 ④까지 간 뒤(녹화 밖), 「다시 실행」을 누르면 학습 곡선이 epoch 마다 그려진다.
  //   딸기 익음(3단계, 견본 786장)으로 찍는다: 잎(2가지)은 검증이 24장뿐이라 열에 일곱 번은 100%가 나와 시연이 과장돼 보인다
  async 3(browser) {
    const { ctx, page } = await open(browser, { ls: simLs(simState({ stations: { weather: simState().stations.weather } }), { [`dg_transfer_task:${ROOM}`]: "ripeness" }) });
    page.setDefaultTimeout(120_000);
    await page.goto(`${BASE}/control/transfer`, { waitUntil: "networkidle" });
    await page.getByText("준비 완료", { exact: true }).waitFor({ timeout: 240_000 });
    const next = page.getByRole("button", { name: "다음" });
    for (const name of ["덜 익음", "반쯤 익음", "다 익음"]) {
      await page.getByRole("button", { name: `${name} 견본 불러오기`, exact: true }).click();
      await page.waitForFunction((n) => {
        const b = [...document.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === `${n} 견본 불러오기`);
        const d = b?.getAttribute("aria-describedby");
        return /완료/.test(b?.getAttribute("aria-description") ?? "") || (d && /완료/.test(document.getElementById(d)?.textContent ?? ""));
      }, name, { timeout: 240_000 });
    }
    await next.click();
    // 웹캠(크롬 가짜 카메라)으로 클래스마다 몇 장 찍어 다음 단계를 연다
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const shots = page.getByRole("button", { name: /으로 캡처$/ });
    await shots.first().waitFor();
    const unlocked = page.getByText("다음 단계는 열려 있어요", { exact: false });
    for (let i = 0; i < 12 && !(await unlocked.isVisible()); i++) {
      await shots.nth(i % (await shots.count())).click();
      await page.waitForTimeout(800);
    }
    await next.click();
    await page.getByRole("heading", { name: "시험 문제 고르기" }).waitFor();
    await next.click();
    const cell = page.locator("#transfer-config-cell");
    await cell.fill("const config = { epochs: 15, learningRate: 0.001 };");
    await page.getByRole("button", { name: "실행", exact: true }).click();
    const again = page.getByRole("button", { name: "다시 실행", exact: true });
    await again.waitFor({ timeout: 420_000 });
    // 둘러보기 3쪽 정지 그림과 같은 틀: 단계 제목이 화면 위쪽에
    await page.evaluate(() => {
      const h = [...document.querySelectorAll("h1,h2,h3")].find((e) => e.textContent?.includes("학습 사진으로 AI를 학습시켜요"));
      if (h) scrollTo(0, scrollY + h.getBoundingClientRect().top - 40);
    });
    // 다시 학습하면 곡선 칸이 잠깐 비어 문서가 짧아지고 스크롤이 맨 위로 튄다 → 화면 밖 맨 아래에 여백을 둬 위치를 지킨다
    await page.addStyleTag({ content: "body::after{content:'';display:block;height:1400px}" });
    const rest = [1250, 290]; // 오른쪽 빈 곳(그래프 위에 두면 말풍선이 뜬다)
    page.cur = rest;
    const save = await startRecording(page);
    await page.waitForTimeout(600);
    // 다시 학습하면 첫 epoch 까지 약 0.6초 결과·곡선 칸이 내려가 화면이 깜박인다 → 그 사이만 잘라 낸다(물결이 퍼지는 건 남긴다)
    await glide(page, ...(await centerOf(again)), 1000);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.waitForTimeout(250);
    save.pause();
    await page.mouse.up();
    await page.getByRole("button", { name: /학습 중… epoch [1-9]/ }).waitFor();
    await page.waitForTimeout(100);
    save.resume();
    await page.waitForTimeout(300);
    await glide(page, ...rest, 900);
    await again.waitFor({ timeout: 120_000 }); // 15 epoch × 0.5초, 곡선이 다 그려지면 단추가 돌아온다
    await page.waitForTimeout(2000);
    await page.waitForTimeout(300);
    await save(3);
    await ctx.close();
  },

  // 4쪽 SQL: 문장을 타이핑하고 실행하면 결과 표가 나온다
  async 4(browser) {
    const readings = [[24.8, 58.8, 55], [24.6, 59.6, 55], [24.4, 61, 55], [24.3, 61.4, 56], [24.1, 60.3, 56]]
      .map(([temp, hum, soil], i) => ({ id: i + 1, created_at: ago((5 - i) * 60_000), device_id: `esp32-${ROOM}`, temp, hum, soil }));
    const { ctx, page } = await open(browser, { ls: sensorLs(simState({ sensor_readings: readings }), 0, ["power", "measure", "detective"]) });
    await page.goto(`${BASE}/control/sensor`, { waitUntil: "networkidle" });
    // 전원은 저장되지 않는 화면 상태라 녹화 전에 켜고 「다음」으로 SQL 단계까지 간다
    await page.getByRole("button", { name: "전원 켜기" }).click();
    const input = page.locator("#select-sql-input");
    for (let i = 0; i < 4 && !(await input.isVisible()); i++) {
      const send = page.getByRole("button", { name: "측정값 1회 전송" });
      if (await send.isVisible()) await send.click();
      await page.getByRole("button", { name: /^다음/ }).click();
      await page.waitForTimeout(400);
    }
    await input.waitFor();
    await input.fill("");
    page.cur = [1180, 780];
    const save = await startRecording(page);
    await page.waitForTimeout(600);
    await click(page, input, { ms: 900, hold: 200 });
    await page.keyboard.type(`SELECT hum, soil, created_at\nFROM public.sensor_readings WHERE device_id = 'esp32-${ROOM}'\nORDER BY created_at DESC LIMIT 5;`, { delay: 28 });
    await page.waitForTimeout(300);
    await click(page, page.getByRole("button", { name: "실행", exact: true }), { ms: 600, hold: 500 });
    await reveal(page, page.locator("table").last()); // 결과 표가 화면 아래에 생긴다
    await page.waitForTimeout(1900);
    await glide(page, 1180, 780, 900);
    await page.waitForTimeout(400);
    await save(4);
    await ctx.close();
  },

  // 5쪽 선생님 화면: 급한 일을 눌러 그 방 카드로 간다
  async 5(browser) {
    const A = "00000000-0000-4000-8000-00000000000a";
    const inst = { id: A, code: "makenew", name: "MAKENEW", crop_id: "strawberry", room_count: 12, tune_minutes: 7, role: "admin" };
    const overview = { now: new Date(now).toISOString(), rooms: Array.from({ length: 13 }, (_, room) => {
      const kit = room === 9 ? null : `makenew-${String(room).padStart(2, "0")}`;
      const live = kit && room !== 2;
      return { room, kit, lastAt: kit ? ago(room === 2 ? 5 * 60_000 : 5_000) : null, latest: live ? { temp: 23.5, hum: 55, soil: room % 3 === 0 ? 30 : 55, light: 60 } : null,
        progress: room === 0 ? null : { weather: true, ai: room % 2 === 1, sensor: room < 6, auto: room <= 2, at: room === 6 ? "sensor" : "hub", atSince: ago(room === 6 ? 15 * 60_000 : 60_000), trial: room === 4 ? "kit" : null },
        valAcc: room && room <= 8 ? 0.6 + room / 40 : null, battle: [1, 3, 5].includes(room) ? { score: 100 - room * 7, leaf: 50, ripe: 50 - room * 7 } : null };
    }) };
    const { ctx, page } = await open(browser, {
      ls: { sfl_staff_session: JSON.stringify({ access_token: "at", refresh_token: "rt", expires_at: 4102444800 }) },
      routes: (u) => !u.pathname.startsWith("/api/v2/") ? undefined
        : u.pathname === "/api/v2/me" ? { email: "edu@makenew.kr", operator: false, institutions: [inst] }
        : u.pathname === "/api/v2/teacher/overview" ? overview
        : u.pathname === "/api/v2/institution" ? { code: "makenew", name: "MAKENEW", roomCount: 12 }
        : u.pathname === "/api/v2/teacher/test-mode" ? { on: false } : null,
    });
    await page.goto(`${BASE}/t/class?institution=${A}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "방별 진행" }).waitFor();
    page.cur = [1180, 780];
    const save = await startRecording(page);
    await page.waitForTimeout(700);
    await click(page, page.getByRole("link", { name: /2번 방\s*키트 끊김/ }), { ms: 900, hold: 1600 });
    await click(page, page.getByRole("link", { name: /6번 방\s*센서/ }), { ms: 800, hold: 3400 }); // 강조가 3초 뒤 풀리는 것까지
    await glide(page, 1180, 780, 900);
    await scrollTop(page); // 처음 장면으로 돌아가 반복이 이어지게
    await page.waitForTimeout(500);
    await save(5);
    await ctx.close();
  },
};

const only = process.argv.slice(2);
// 실제 GPU(Metal)로 그린다: 기본 SwiftShader 는 화면 프레임을 받는 동안 TF.js 학습이 멈춘다(딸기 익음 다시 학습이 0 epoch 에서 1분 넘게 멈춤)
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
for (const [n, scene] of Object.entries(scenes)) {
  if (only.length && !only.includes(n)) continue;
  await scene(browser).catch(async (e) => {
    process.exitCode = 1;
    console.error(`${n}쪽 실패:`, e.message.split("\n").slice(0, 3).join(" "));
    await lastPage?.screenshot({ path: path.join(OUT, `fail-${n}.png`) }).catch(() => {});
  });
}
await browser.close();
