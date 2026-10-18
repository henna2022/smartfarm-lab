// scripts/make_capstone_captures.mjs
//
// 캡스톤 ③ AI 공통 시험 · ④⑤ 대결과 선생님 화면 캡처: docs/guide-img/cap/cap-{capstone,teacher}-*.png
//   개발 서버를 먼저 띄운 뒤: BASE=http://localhost:3000 node scripts/make_capstone_captures.mjs [student teacher tools board codes]
//   (묶음 이름을 주면 그 묶음만 다시 찍는다)
//   ▸ 쓰기 요청(POST 등)은 전부 끊는다. 실물 보드·DB 로 아무것도 나가지 않는다.
//   ▸ 공통 시험·순위표의 DB 조회(class_challenge·room_farm_scores·/api/challenge status)는 예시 응답으로 받는다.
//     그래서 점수·순위는 화면 예시다(문서 캡션에 「화면 예시」로 적는다). 대결 점수는 farmSim 이 실제로 계산한 값.
//   ▸ 방 12에 규칙 3개와 STEP 2 시험 기록 24장을 시드한다(lib/sim.ts 저장 형식).
import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const BASE = process.env.BASE ?? "http://localhost:3000";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "docs/guide-img/cap");
const R = path.join(ROOT, "public/train-samples") + "/";
const img = (p) => `data:image/jpeg;base64,${readFileSync(R + p).toString("base64")}`;
const PHOTOS = [img("healthy/healthy_03.jpg"), img("healthy/healthy_04.jpg"), img("diseased/blight_03.jpg"), img("diseased/blight_04.jpg"), img("healthy/healthy_05.jpg"), img("diseased/blight_05.jpg")];
const now = new Date().toISOString();
const ROOM = "12";
const tests = [...Array(11).fill({ truth: "병", pred: "병" }), { truth: "병", pred: "병", hold: true },
  ...Array(11).fill({ truth: "건강", pred: "건강" }), { truth: "건강", pred: "병" }];
const state = {
  stations: Object.fromEntries(["weather","yolo","sensor","camera"].map(k => [k, { active: true, payload: {} }])),
  weather_cache: [], diagnoses: [], sensor_readings: [], camera_frames: [], yolo_runs: [], yolo_tests: tests,
  yolo_quality: [], yolo_loss_runs: [], camera_summary: "",
  automation_rules: [
    { id: 1, source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)", action: "물을 준다" },
    { id: 2, source: "sensor", condition: "습도가 80%를 넘으면(과습)", action: "환기팬을 켠다" },
    { id: 3, source: "yolo", condition: "병해가 의심되면", action: "농장주에게 알림을 보낸다" },
  ],
  quiz: null, gpio_guesses: {}, sql_attempts: { runs: 0, errors: 0 },
};
const exam = { id: 7, judged: [
  { cls: "healthy", hold: false, conf: 96, outOfScope: false },
  { cls: "diseased", hold: false, conf: 88, outOfScope: false },
  { cls: "diseased", hold: true, conf: 97, outOfScope: true },
  { cls: "diseased", hold: false, conf: 93, outOfScope: false },
  { cls: "healthy", hold: false, conf: 90, outOfScope: false },
  { cls: "diseased", hold: true, conf: 68, outOfScope: false },
], submitted: true, result: { score: 44, correct: 3, held: 2, wrong: 1, marks: ["ok", "wrong", "hold", "ok", "ok", "hold"], answers: ["healthy", "healthy", "diseased", "diseased", "healthy", "diseased"] } };

const ONLY = process.argv.slice(2);
const want = (n) => !ONLY.length || ONLY.includes(n);
// 자리 코드표 예시 값(화면 예시, 실제 코드는 날마다 서버가 만든다)
const CODES = ["4821", "0937", "5164", "7302", "2689", "8415", "3076", "6250", "1948", "5713", "9062", "2384", "7529", "0651", "4197"];
const browser = await chromium.launch();
async function ctx({ closed = true, viewport = { width: 800, height: 9000 }, dsf = 2 } = {}) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: dsf, locale: "ko-KR" });
  await c.route("**/*", (r) => {
    const req = r.request(); const u = req.url(); const m = req.method();
    if (u.includes("/rest/v1/class_challenge")) return r.fulfill({ json: u.includes("select=photos") ? [{ photos: PHOTOS }] : [{ id: 7, mode: "leaf", created_at: now, closed_at: closed ? now : null }] });
    if (u.includes("/rest/v1/room_farm_scores")) return r.fulfill({ json: [
      { room: 3, disease_score: 97, growth_score: 61913, updated_at: now },
      { room: 7, disease_score: 83, growth_score: 38445, updated_at: now },
      { room: 12, disease_score: 52, growth_score: 8863, updated_at: now } ] });
    if (u.endsWith("/api/room-code") && m === "POST") return r.fulfill({ json: { day: "2026-10-20", codes: CODES.map((code, i) => ({ room: i + 1, code })) } });
    if (u.endsWith("/api/challenge") && m === "POST") {
      const b = req.postDataJSON();
      if (b.action === "status") return r.fulfill({ json: closed ? { closed: true, rooms: [3, 7, 12], answers: ["healthy","healthy","diseased","diseased","healthy","diseased"],
        results: [ { room: 3, score: 57, correct: 5, held: 1, wrong: 0, created_at: now }, { room: 12, score: 44, correct: 3, held: 2, wrong: 1, created_at: now }, { room: 7, score: 40, correct: 4, held: 0, wrong: 2, created_at: now } ],
        photos: [ { ok: 3, hold: 0, wrong: 0 }, { ok: 1, hold: 0, wrong: 2 }, { ok: 1, hold: 2, wrong: 0 }, { ok: 3, hold: 0, wrong: 0 }, { ok: 3, hold: 0, wrong: 0 }, { ok: 1, hold: 2, wrong: 0 } ] } : { closed: false, rooms: [3, 7] } });
      return r.abort();
    }
    if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") { console.log("BLOCK", m, u); return r.abort(); }
    return r.continue();
  });
  await c.addInitScript(([room, s, e]) => {
    localStorage.setItem("dg_sim_room", room);
    localStorage.setItem(`dg_sim_state:${room}`, s);
    localStorage.setItem(`dg_exam:${room}`, e);
  }, [ROOM, JSON.stringify(state), JSON.stringify(exam)]);
  return c;
}
const hideDev = (p) => p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
const section = (p, name) => p.locator("section", { has: p.getByRole("heading", { name }) }).first();

if (want("student")) { // 학생 ③·④ (사진이 많아 1.5배: PDF 크기)
  const c = await ctx({ dsf: 1.5 }); const p = await c.newPage();
  await p.goto(BASE + "/control/app", { waitUntil: "networkidle" }); await hideDev(p);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(2500);
  const ex = section(p, /AI 공통 시험/);
  await ex.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
  await ex.screenshot({ path: `${OUT}/cap-capstone-exam.png` });
  const bt = section(p, /자동 스마트팜 대결/);
  await bt.getByRole("button", { name: /병해 대결 시작/ }).click();
  await p.waitForTimeout(7500);
  { const b = await bt.boundingBox(); const d = await bt.locator("dl").first().boundingBox();
    await p.screenshot({ path: `${OUT}/cap-capstone-battle.png`, clip: { x: b.x, y: b.y, width: b.width, height: d.y + d.height - b.y + 32 } }); }
  // 생육 대결은 찍지 않는다(문서에는 병해 대결 한 판만)
  await c.close();
}
if (want("teacher")) { // 선생님: 마감 뒤 순위표, 대결 순위표
  const c = await ctx(); const p = await c.newPage();
  await p.goto(BASE + "/teacher", { waitUntil: "networkidle" }); await hideDev(p);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(3500);
  { const sec = section(p, /AI 공통 시험/); const b = await sec.boundingBox(); const t = await sec.locator("table").first().boundingBox();
    await p.screenshot({ path: `${OUT}/cap-teacher-exam.png`, clip: { x: b.x, y: b.y, width: b.width, height: t.y + t.height - b.y + 28 } }); }
  await section(p, /자동 스마트팜 대결/).screenshot({ path: `${OUT}/cap-teacher-farm.png` });
  await c.close();
}
if (want("tools")) { // 선생님 도구: 진행 중 시험, 사진 6장·정답 (비밀번호는 넣지 않는다)
  const c = await ctx({ closed: false, dsf: 1.5 }); const p = await c.newPage();
  await p.goto(BASE + "/teacher", { waitUntil: "networkidle" }); await hideDev(p);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(3500);
  const ep = section(p, /AI 공통 시험/);
  await ep.getByText("선생님 도구", { exact: false }).first().click();
  await p.waitForTimeout(500);
  const files = ["healthy/healthy_03.jpg", "healthy/healthy_04.jpg", "diseased/blight_03.jpg", "diseased/blight_04.jpg", "healthy/healthy_05.jpg", "diseased/blight_05.jpg"].map((f) => R + f);
  await ep.getByLabel(/사진 고르기/).setInputFiles(files);
  await p.waitForTimeout(1500);
  for (const [i, a] of ["건강한 잎", "건강한 잎", "병해 잎", "병해 잎", "건강한 잎", "병해 잎"].entries()) await ep.getByLabel(`정답 ${i + 1}`).selectOption({ label: a });
  await p.waitForTimeout(500);
  await ep.locator("details").first().screenshot({ path: `${OUT}/cap-teacher-exam-tools.png` });
  await c.close();
}
if (want("board")) { // 전자칠판 보기(대결): 1280×720 프로젝터 화면, 문서용이라 1.2배(PDF 크기)
  const c = await ctx({ viewport: { width: 1280, height: 720 }, dsf: 1.2 }); const p = await c.newPage();
  await p.goto(BASE + "/teacher/board?view=farm", { waitUntil: "networkidle" }); await hideDev(p);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(3000);
  await p.screenshot({ path: `${OUT}/cap-teacher-board.png` });
  await c.close();
}
if (want("codes")) { // 자리 코드: 학생 입력 칸(방 12, 숫자만 넣고 누르지 않음) · 선생님 코드표
  //   코드표는 비밀번호를 넣지 않고 폼을 바로 제출한다. /api/room-code 는 위에서 예시 응답으로 가로챈다.
  const c = await ctx({ viewport: { width: 1000, height: 1400 }, dsf: 1.5 }); const p = await c.newPage();
  await p.goto(BASE + "/control/app", { waitUntil: "networkidle" }); await hideDev(p);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(2500);
  const gate = p.locator("#cap-code");
  await gate.getByLabel(/번 방 코드/).fill(CODES[11]);
  await gate.scrollIntoViewIfNeeded(); await p.waitForTimeout(500);
  await gate.screenshot({ path: `${OUT}/cap-room-code.png` });
  await p.goto(BASE + "/teacher/codes", { waitUntil: "networkidle" }); await hideDev(p);
  await p.evaluate(() => document.fonts.ready);
  await p.locator("form").first().evaluate((f) => f.requestSubmit());
  await p.getByText("15번 방").waitFor(); await p.waitForTimeout(800);
  await p.locator("main").screenshot({ path: `${OUT}/cap-teacher-codes.png` });
  await c.close();
}
await browser.close();
