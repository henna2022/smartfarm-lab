// 수업 모의 운영: 선생님 1명과 서로 다른 학생 여러 명이 입장부터 골든벨까지 실제 화면을 눌러 마친다.
//   쓰는 법은 README.md. 화면 밖으로 답을 넣지 않는다(저장소 심기 없음). 카메라만 잎 사진을 비추는 가짜다.
import { chromium } from "playwright";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadavg } from "node:os";

const arg = (k, d) => { const m = process.argv.find((a) => a.startsWith(`--${k}=`)); return m ? m.slice(k.length + 3) : d; };
const HOURS = Number(arg("hours", 2));
const ROOMS = arg("rooms", "") ? arg("rooms").split(",").map(Number) : Array.from({ length: Number(arg("students", 25)) }, (_, i) => i + 1);
const BASE = arg("base", "http://localhost:4310");
const VIA = arg("via", ""); // 4320 이면 화면 주소는 그대로 두고 연결만 line.mjs 회선으로 보낸다(주소를 바꾸면 서버가 다른 출처의 저장을 거절한다)
const OUT = arg("out", `rehearsal-out/${HOURS}h`);
const BROWSERS = Number(arg("browsers", 5));
const SYNC = arg("sync", "1") === "1"; // 선생님이 STEP 마다 다 같이 시작시킨다
const HEAVY = Number(arg("heavy", 6)); // 학생 PC 가 계산하는 구간(STEP 2, 대결 판정)을 한 번에 몇 명까지. 실제로는 1인 1PC 인데 여기서는 한 PC 메모리를 나눠 쓴다
const SLOW = Number(arg("patience", 1)); // 기다림 한도 배수
const DB = process.env.SFL_SUPABASE_URL;
const KITS = Number(process.env.KITS ?? 19);
for (const u of [BASE, DB]) if (!["localhost", "127.0.0.1"].includes(new URL(u).hostname)) throw new Error(`이 PC 밖 주소는 쓰지 않는다: ${u}`);
mkdirSync(OUT, { recursive: true });
const LOG = join(OUT, "events.jsonl");
writeFileSync(LOG, "");
const T0 = Date.now();
const log = (e) => appendFileSync(LOG, JSON.stringify({ t: Date.now() - T0, ...e }) + "\n");

// 방 번호로 정한 학생 25명. 한 학생이 두 성격을 겹쳐 갖기도 한다
const KIND = {
  1: "빠름", 2: "빠름", 3: "빠름", 4: "보통", 5: "보통", 6: "보통", 7: "느림", 8: "느림", 9: "느림",
  10: "오타", 11: "오타", 12: "오타", 13: "새로고침", 14: "새로고침", 15: "새로고침", 16: "뒤로 가기", 17: "뒤로 가기",
  18: "연결 끊김", 19: "연결 끊김", 20: "꺼진 키트", 21: "중간 입장", 22: "중간 입장", 23: "카메라 막힘", 24: "카메라 빗나감", 25: "키트 없음",
};
const THINK = { 빠름: 60, 느림: 1500 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 다 같이 시작 ── 중간 입장 학생은 빼고, 못 마치고 멈춘 학생도 뺀다
const waiting = new Map();
const active = new Set(ROOMS.filter((r) => KIND[r] !== "중간 입장"));
const releaseIfFull = () => { for (const w of waiting.values()) if ([...active].every((r) => w.here.has(r))) { w.go(); } };
async function together(room, name) {
  if (!SYNC || !active.has(room)) return;
  if (!waiting.has(name)) { let go; const p = new Promise((r) => (go = r)); waiting.set(name, { here: new Set(), p, go }); }
  const w = waiting.get(name);
  w.here.add(room);
  releaseIfFull();
  await w.p;
}

let free = HEAVY;
const queue = [];
const take = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((r) => queue.push(r)));
const give = () => { const next = queue.shift(); if (next) next(); else free++; };

const CAMERA = () => {
  if (!navigator.mediaDevices) return; // 빈 탭
  window.__cam = "/train-samples/bias_test/leaf_01.jpg";
  navigator.mediaDevices.getUserMedia = async () => {
    const c = document.createElement("canvas");
    c.width = 640; c.height = 480;
    const ctx = c.getContext("2d");
    const img = new Image();
    let cur = "";
    const draw = async () => {
      if (cur !== window.__cam) { cur = img.src = window.__cam; await img.decode().catch(() => {}); }
      ctx.drawImage(img, 80, 0, 480, 480);
    };
    await draw();
    setInterval(draw, 100);
    return c.captureStream(10);
  };
};
const NO_CAMERA = () => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError")); };

class Student {
  constructor(room, browser, code) {
    Object.assign(this, { room, browser, seat: code, kind: KIND[room] ?? "보통", at: "준비", incidents: [], http: {}, foreign: {}, notes: [] });
    this.think = THINK[this.kind] ?? 350;
    this.net = {}; this.retries = 0;
    this.board = `esp32-${String(room).padStart(2, "0")}`;
  }
  is(k) { return this.kind === k; }
  async open() {
    this.ctx = await this.browser.newContext({ viewport: { width: 1366, height: 768 }, locale: "ko-KR", timezoneId: "Asia/Seoul", permissions: ["geolocation"], geolocation: { latitude: 37.65, longitude: 127.04 } });
    if (this.is("카메라 막힘")) await this.ctx.addInitScript(NO_CAMERA);
    else if (!this.is("카메라 빗나감")) await this.ctx.addInitScript(CAMERA);
    this.ctx.on("request", (r) => {
      const u = new URL(r.url());
      if (/^https?:$/.test(u.protocol) && !["localhost", "127.0.0.1"].includes(u.hostname)) this.foreign[u.host] = (this.foreign[u.host] ?? 0) + 1;
    });
    this.ctx.on("response", (r) => { void this.weigh(r).catch(() => {});
      if (r.status() < 400) return;
      const k = `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`;
      this.http[k] = (this.http[k] ?? 0) + 1;
      log({ room: this.room, kind: "http", at: this.at, what: k });
    });
    this.p = await this.ctx.newPage();
    this.p.setDefaultTimeout(30_000 * SLOW);
    this.p.setDefaultNavigationTimeout(60_000 * SLOW);
    this.p.on("dialog", (d) => { log({ room: this.room, kind: "dialog", at: this.at, what: d.message() }); d.accept().catch(() => {}); });
    this.p.on("pageerror", (e) => { this.incidents.push({ at: this.at, what: `화면 오류: ${e.message}` }); log({ room: this.room, kind: "pageerror", at: this.at, what: e.message }); });
    this.p.on("console", (m) => {
      const t = m.text();
      if (t.includes("tfjs 로 학습")) { this.fallback = (this.fallback ?? 0) + 1; log({ room: this.room, kind: "tfjs-fallback", at: this.at, what: t.slice(0, 300) }); }
      else if (m.type() === "error" && !/Failed to load resource/.test(t)) log({ room: this.room, kind: "console", at: this.at, what: t.slice(0, 300) });
    });
  }
  /** 단계마다 회선으로 받은 파일과 크기(압축된 크기). net.mjs 가 이 목록으로 25명 동시 받기를 잰다 */
  async weigh(r) {
    const u = new URL(r.url()), at = this.at, q = r.request();
    if (q.method() !== "GET" || r.status() !== 200 || u.pathname.startsWith("/api/v2") || !/^https?:$/.test(u.protocol)) return;
    const { responseBodySize } = await q.sizes();
    if (responseBodySize > 0) (this.net[at] ??= []).push([u.pathname + u.search, responseBodySize, q.headers().rsc ? 1 : 0]);
  }
  retry(what) { this.notes.push(what); this.retries++; }
  /** 한 단계. 걸린 시간을 적고, 막히면 화면을 남긴 뒤 선생님이 하듯 새로고침하고 한 번 더 한다 */
  async step(name, fn) {
    for (let tries = 1; ; tries++) {
      this.at = name;
      const t = Date.now();
      try {
        await fn();
        log({ room: this.room, kind: "step", at: name, ms: Date.now() - t, tries });
        return;
      } catch (e) {
        const what = e.message.split("\n").slice(0, 3).join(" ").replace(/\x1b\[\d+m/g, "");
        const alerts = await this.p.getByRole("alert").allInnerTexts().catch(() => []);
        this.incidents.push({ at: name, what, alerts: alerts.filter(Boolean), url: this.p.url(), tries });
        log({ room: this.room, kind: "stuck", at: name, ms: Date.now() - t, tries, what, alerts, url: this.p.url() });
        await this.p.screenshot({ path: join(OUT, `stuck-${this.room}-${name.replace(/[^\w가-힣]+/g, "_")}-${tries}.png`), fullPage: true }).catch(() => {});
        if (tries === 2) throw new Error(`${name}: ${what}`);
        await this.p.reload().catch(() => {});
      }
    }
  }
  pause(k = 1) { return sleep(this.think * k * (0.7 + Math.random() * 0.6)); }
  btn(name, exact = true) { return this.p.getByRole("button", { name, exact }); }
  async press(l, k = 1) { await this.pause(k); await l.click(); }
  async type(l, text) { await this.pause(2); await l.fill(text); }
  see(l, ms = 30_000) { return l.first().waitFor({ state: "visible", timeout: ms * SLOW }); }
  async enabled(l, ms = 30_000) {
    const end = Date.now() + ms * SLOW;
    while (!(await l.isEnabled({ timeout: 1000 }).catch(() => false))) { if (Date.now() > end) throw new Error(`버튼이 열리지 않음: ${l}`); await sleep(150); }
  }
  get nextBtn() { return this.p.locator("button.lab-next"); }
  async next(ms = 30_000) { await this.see(this.nextBtn, ms); await this.enabled(this.nextBtn, ms); await this.press(this.nextBtn); }
  heading(name) { return this.see(this.p.getByRole("heading", { name, exact: true })); }
  /** 단계 칩으로 가기. 새로고침 뒤 이어 할 자리를 찾을 때 */
  async chip(re) { const c = this.p.locator("button.lab-wizard-card").filter({ hasText: re }); if (await c.isEnabled().catch(() => false)) { await c.click(); return true; } return false; }

  async review(step, last) {
    await this.p.waitForURL(/\/control\/review/);
    const items = this.p.getByTestId("review-item");
    const score = this.p.getByTestId("review-score");
    const lost = this.p.getByRole("alert").filter({ hasText: "주고받지 못했어요" });
    for (let i = 1; ; i++) { // 못 주고받았다는 안내가 뜨면 새로고침하고 다시 푼다(화면에는 「건너뛰기」도 있다)
      await this.see(items.or(lost));
      if (!(await lost.isVisible()) && !(await score.isVisible())) {
        for (let k = 0; k < (await items.count()); k++) await this.press(items.nth(k).getByRole("radio").nth((this.room + k) % 3), 1);
        await this.press(this.btn("확인하기"));
        await this.see(score.or(lost));
      }
      if (await score.isVisible()) break;
      this.retry(`복습(${step}) 주고받기 실패 ${i}회`);
      if (i === 3) throw new Error("복습을 세 번 못 냄");
      await sleep(2000);
      await this.p.reload();
    }
    await this.press(this.p.getByRole("link", { name: last ? "실습실로" : "다음 STEP 시작하기" }));
    await this.p.waitForURL((u) => !u.pathname.endsWith("/review"));
  }
  async assess(offline) {
    const from = Number((await this.p.getByText(/^\d \/ 8$/).innerText()).split(" ")[0]);
    for (let i = from; i <= 8; i++) {
      await this.see(this.p.getByText(`${i} / 8`, { exact: true }));
      await this.press(this.p.getByRole("radio").nth((this.room * 3 + i) % 5));
    }
    if (offline) await this.ctx.setOffline(true);
    await this.press(this.btn("제출"));
  }

  async enter() {
    await this.p.goto(`${BASE}/k/hana`);
    const start = this.p.getByRole("link", { name: "시작", exact: true });
    const mine = this.p.locator("h1", { hasText: `${this.room}번 방` });
    await this.see(start.or(mine));
    if (!(await mine.isVisible())) {
      await this.press(start);
      await this.press(this.btn(String(this.room)));
      const seat = this.p.getByLabel(/자리 코드/);
      if (this.is("오타")) {
        await this.type(seat, this.seat === "0000" ? "1111" : "0000");
        await this.press(this.btn("들어가기"));
        await this.see(this.p.getByRole("alert").filter({ hasText: /코드/ }));
      }
      await this.type(seat, this.seat);
      const lost = this.p.getByRole("alert").filter({ hasText: "연결하지 못했습니다" });
      for (let i = 1; ; i++) { // 「잠시 뒤 다시 시도」 안내가 뜨면 다시 누른다
        await this.press(this.btn("들어가기"));
        await sleep(300);
        await this.see(mine.or(lost));
        if (await mine.isVisible()) break;
        this.retry(`입장 보내기 실패 ${i}회`);
        if (i === 3) throw new Error("입장이 세 번 실패함");
        await sleep(2000);
      }
    }
    await this.press(this.p.getByRole("link", { name: "실습 시작" }));
    await this.p.waitForURL(/\/control\/pre/);
  }
  async pre() {
    if (this.is("새로고침")) { await this.press(this.p.getByRole("radio").nth(1)); await sleep(400); await this.p.reload(); }
    await this.see(this.p.getByText(/^\d \/ 8$/));
    await this.assess(this.is("연결 끊김"));
    if (this.is("연결 끊김")) { await sleep(9000); await this.ctx.setOffline(false); await this.p.goto(`${BASE}/control`); }
    await this.p.waitForURL((u) => u.pathname === "/control");
    await this.see(this.p.getByRole("link", { name: "STEP 1 시작하기" }));
  }
  async step1() {
    if (!/\/weather$/.test(this.p.url())) await this.p.goto(`${BASE}/control/weather`);
    const link = this.p.locator("a.lab-next");
    await this.see(this.nextBtn.or(link));
    if (await link.isVisible()) return this.press(link); // 새로고침 뒤 이미 받아 둔 날씨
    const env = this.p.getByLabel(".env.local 한 줄: 변수 이름과 값");
    if (!(await env.isVisible())) await this.next();
    await this.see(env);
    if (this.is("오타")) {
      for (const bad of ["kma_service_key=makenew2026", "KMA_SERVICE_KEY = makenew2026", "KMA_SERVICE_KEY=abc", "ㅏㅡㅁ_SERVICE_KEY=makenew2026"]) {
        await this.type(env, bad);
        await this.press(this.btn("저장"));
        await this.enabled(this.btn("저장"));
        if (await this.nextBtn.isEnabled()) throw new Error(`틀린 줄이 통과함: ${bad}`);
      }
    }
    await this.type(env, this.room % 2 ? "KMA_SERVICE_KEY=makenew2026" : "KMA_SERVICE_KEY=TESTKEY1234567890ABCDEF");
    await this.press(this.btn("저장"));
    await this.next();
    if (this.is("새로고침")) await this.p.reload();
    if (this.room % 3) await this.press(this.p.getByRole("button", { name: /내 위치 날씨/ }));
    else {
      const region = this.p.getByRole("button", { name: ["서울", "양평", "광주", "부산", "제주"][this.room % 5], exact: true });
      if (!(await region.isVisible().catch(() => false))) await this.press(this.p.getByRole("button", { name: /다른 지역|지역/ }));
      await this.press(region);
    }
    await this.see(this.p.locator("a.lab-next"), 40_000);
    if (HOURS === 4) {
      const raw = this.p.getByRole("button", { name: /원문/ });
      await this.see(raw);
      await this.press(raw);
    }
    await this.press(this.p.locator("a.lab-next"));
  }

  /** STEP 2 의 AI 엔진 준비. 회선이 끊겨 안내가 뜨면 학생처럼 「AI 엔진 다시 받기」를 누른다 */
  async engine() {
    const ready = this.p.getByText("준비 완료", { exact: false }), again = this.btn("AI 엔진 다시 받기");
    for (let i = 1; ; i++) {
      await this.see(ready.or(again), 180_000);
      if (await ready.first().isVisible() || i > 3) return this.see(ready, 180_000); // 세 번 누른 뒤에는 기다린다
      this.retry(`AI 엔진 다시 받기 ${i}`);
      await this.press(again.first());
      await sleep(1000);
    }
  }
  async samples(names) {
    for (const n of names) {
      const b = this.btn(`${n} 견본 불러오기`);
      await this.enabled(b, 180_000);
      await this.press(b);
      await this.p.waitForFunction((n) => {
        const b = [...document.querySelectorAll("button")].find((x) => (x.getAttribute("aria-label") ?? x.textContent).trim() === `${n} 견본 불러오기`);
        const d = b && document.getElementById(b.getAttribute("aria-describedby"));
        return !!d && d.textContent.startsWith("견본 불러오기 완료");
      }, n, { timeout: 180_000 * SLOW });
    }
  }
  async shoot(srcs) {
    await this.heading("웹캠으로 내 데이터 만들기");
    await this.press(this.btn("웹캠 켜기"));
    if (this.is("카메라 막힘")) { await this.see(this.p.getByText("카메라 권한이 막혀", { exact: false })); return; }
    const shots = this.p.getByRole("button", { name: /으로 캡처$/ });
    await this.enabled(shots.first(), 60_000);
    const n = await shots.count();
    for (let i = 0; i < 16 && !(await this.nextBtn.isEnabled()); i++) {
      const c = i % n;
      if (srcs[c]) await this.p.evaluate((s) => (window.__cam = s), srcs[c]);
      await sleep(350);
      await this.press(shots.nth(c));
      await this.enabled(shots.nth(c), 60_000);
    }
  }
  async train(epochs) {
    await this.next(60_000);
    await this.heading("시험 문제 고르기");
    if (this.room % 4 === 0) await this.press(this.p.getByRole("button", { name: "무작위로 다시 뽑기" }).first());
    await this.next();
    const cell = this.p.locator("#transfer-config-cell");
    await this.see(cell);
    if (this.is("오타")) {
      for (const bad of ['const config = { epochs: 15, learningRate: 0.001 };', 'config = {"epochs": 15, "learningRate": 0.001}', 'config = {"epochs": ___, "learning_rate": 0.001}']) {
        await this.type(cell, bad);
        await this.press(this.btn("실행"));
        await sleep(200);
        if (await this.btn("다시 실행").isVisible()) throw new Error(`틀린 코드가 실행됨: ${bad}`);
      }
    }
    await this.type(cell, `config = {"epochs": ${epochs}, "learning_rate": 0.001}`);
    const t = Date.now();
    await this.press(this.btn("실행"));
    await this.see(this.btn("다시 실행"), 240_000);
    log({ room: this.room, kind: "train", at: this.at, ms: Date.now() - t });
    await this.next();
    await this.press(this.btn("홀드아웃 테스트 시작"));
    await this.see(this.btn("다시 채점하기"), 120_000);
  }
  async leafData() {
    if (!/\/transfer$/.test(this.p.url())) await this.p.goto(`${BASE}/control/transfer`);
    await this.engine();
    if (!(await this.p.getByRole("heading", { name: "견본 데이터 불러오기" }).isVisible())) await this.chip(/견본 데이터/);
    await this.samples(["건강한 잎", "병해 잎"]);
    if (this.is("새로고침") && !this.reloaded) { this.reloaded = true; await this.p.reload(); await this.engine(); await this.samples(["건강한 잎", "병해 잎"]); }
    await this.next();
    await this.shoot(["/train-samples/bias_test/leaf_01.jpg"]);
  }
  async leafTrain() {
    if (!(await this.p.locator("button.lab-next").isEnabled().catch(() => false))) await this.leafData(); // 새로고침 뒤에는 사진부터 다시
    await this.train([15, 10, 20][this.room % 3]);
  }
  async leafLab() { // 3·4시간판에만 있는 네 단계
    const cell = async (id, code) => { await this.type(this.p.locator(`#${id}`), code); await this.press(this.p.locator(".lab-code-cell", { has: this.p.locator(`#${id}`) }).getByRole("button", { name: "실행", exact: true })); };
    await cell("transfer-precision-cell", "precision = tp / (tp + fp)");
    await cell("transfer-recall-cell", "recall = tp / (tp + fn)");
    await cell("transfer-f1-cell", "f1 = 2 * precision * recall / (precision + recall)");
    await this.next();
    await this.press(this.p.getByRole("button", { name: /실험 ①-A 시작/ }));
    await this.next(240_000);
    await this.pause();
    await this.p.getByLabel("판단보류 기준 신뢰도 (50~95%)").press("End");
    await this.next();
    for (let i = 0; i < 3; i++) { const b = this.btn("새 잎 사진 진단하기"); await this.enabled(b, 60_000); await this.press(b); }
    await this.enabled(this.btn("새 잎 사진 진단하기"), 60_000);
    await this.next();
    await this.heading("데이터 편향 찾기");
    await this.press(this.btn("내 모델로 판정하기"));
    await this.see(this.p.getByText(/건강한 잎으로 맞혔어요|모두 병해라고 했어요/), 90_000);
    await this.press(this.btn("생각해 봤으면 정답 보기"));
    await this.press(this.btn("여러 각도로 찍은 건강한 잎 더하기"));
    await this.see(this.p.getByRole("button", { name: /여러 각도 건강한 잎 \d+장 더했어요/ }), 90_000);
    await this.press(this.btn("다시 학습하고 채점하기"));
    await this.see(this.p.getByText("건강한 잎 새 사진", { exact: true }), 240_000);
    await this.next(60_000);
  }
  async python() {
    if (!(await this.btn("기본 예제 300장 불러오기").isVisible().catch(() => false))) await this.chip(/파이썬/);
    const load = this.btn("기본 예제 300장 불러오기");
    await this.see(load, 60_000);
    await this.press(load);
    const run = this.btn("파이썬 학습 실행");
    await this.enabled(run, 150_000);
    const t = Date.now();
    await this.press(run);
    const ok = this.p.getByRole("region", { name: "Python 학습 결과", exact: true });
    const bad = this.p.getByRole("alert").filter({ hasText: "코드 또는 연결 상태" });
    await this.see(ok.or(bad), 200_000);
    if (await bad.isVisible()) throw new Error(`파이썬 단계 오류: ${(await bad.innerText()).slice(0, 200)}`);
    log({ room: this.room, kind: "python", ms: Date.now() - t });
    await this.press(this.btn("새 사진 100장 시험"));
    await this.see(this.p.getByRole("region", { name: "100장 시험 결과", exact: true }), 150_000);
  }
  async camera(src) {
    await this.heading("카메라로 판정하기");
    const exam = this.p.getByRole("region", { name: "별도 최종 시험" });
    if (this.room % 5 === 0) { // 다섯 중 하나는 최종 시험까지
      await this.press(exam.getByRole("button", { name: "최종 시험 시작", exact: true }));
      await this.see(exam.getByRole("button", { name: "같은 최종 시험 다시 보기", exact: true }), 300_000);
    }
    if (this.is("카메라 막힘")) { // 화면이 주는 다른 길: 켜기에 실패하면 견본 사진으로
      await this.press(this.btn("웹캠 켜기"));
      await this.press(this.btn("견본 사진으로 판정"));
    } else {
      if (!this.is("카메라 빗나감")) await this.p.evaluate((s) => (window.__cam = s), src);
      await this.press(this.btn("웹캠 켜기"));
      await this.enabled(this.btn("촬영 · 판정"), 60_000);
      await this.press(this.btn("촬영 · 판정"));
    }
    await this.see(this.p.getByText("STEP 2를 마쳤어요."), 90_000);
  }
  async leafCamera() {
    await this.press(this.btn("잎 모델로 카메라 판정하기"));
    await this.camera("/train-samples/bias_test/leaf_02.jpg");
  }
  async berry() {
    await this.press(this.btn("딸기 익음 · 3단계 분류"));
    await this.heading("견본 데이터 불러오기");
    await this.samples(["덜 익음", "반쯤 익음", "다 익음"]);
    await this.next();
    await this.shoot(["/train-samples/unripe/unripe_01.jpg", "/train-samples/half/half_01.jpg", "/train-samples/ripe/ripe_01.jpg"]);
    await this.train(15);
    await this.press(this.btn("딸기 모델로 카메라 판정하기"));
    await this.camera("/train-samples/ripe/ripe_02.jpg");
  }
  async leaveTo(step) {
    await this.press(this.p.locator("a.lab-next"));
    await this.review(step);
  }

  async sql(label, code) {
    const box = this.p.getByLabel(label);
    if (this.is("오타")) { await this.type(box, code.replace(/;$/, "")); await this.press(this.btn("실행")); await this.see(this.p.getByText(/세미콜론/)); }
    await this.type(box, code);
    await this.press(this.btn("실행"));
  }
  async sensor() {
    if (!/\/sensor$/.test(this.p.url())) await this.p.goto(`${BASE}/control/sensor`);
    const real = this.p.getByRole("heading", { name: "내 보드 확인하기" });
    const power = this.p.getByRole("heading", { name: "센서 보드 전원 켜기" });
    const wizard = this.p.locator("button.lab-wizard-card");
    await this.see(wizard, 60_000);
    if ((await wizard.count()) === 6) {
      this.mode = "실물";
      if (this.room > KITS) this.notes.push("키트가 없는데 실물 모드");
      if (!(await real.isVisible())) await this.chip(/내 보드/);
      await this.next();
      const done = this.p.getByText("UPDATE 1: 1개 행이 바뀌었어요");
      await this.sql("LCD 이름 변경 SQL 입력", `UPDATE public.devices SET lcd_name = 'ROOM ${this.room}' WHERE id = '${this.board}';`);
      await this.see(done);
      if (this.is("연결 끊김")) { await this.ctx.setOffline(true); await sleep(12_000); await this.ctx.setOffline(false); }
      await this.next();
      await this.heading("GPIO 탐구");
      for (const pin of [18, 19, 23, 26, 27]) {
        await this.sql("GPIO 신호 보내기 SQL 입력", `UPDATE public.devices SET probe_pin = ${pin} WHERE id = '${this.board}';`);
        await this.see(done);
        await sleep(3500); // 보드가 움직이는 것을 본다
      }
      for (const [pin, v] of Object.entries({ 18: "led", 19: "fan", 23: "pump", 26: "none", 27: "none" })) await this.p.getByLabel(`GPIO ${pin} 관찰 결과`).selectOption(v);
      await this.press(this.btn("채점하기"));
      await this.see(this.p.getByText("5 / 5 맞혔어요"));
      if (this.is("새로고침")) { await this.p.reload(); await this.see(this.nextBtn, 60_000); }
      await this.next();
      await this.pause(3);
      await this.next();
      await this.heading("실물 기계 움직여보기");
      await this.press(this.btn("LED 켜기", false));
      await this.see(this.p.getByText("● LED 켜짐"));
      await this.press(this.btn("환기팬 켜기", false));
      await this.see(this.p.getByText("● 환기팬 켜짐"));
      const pump = this.p.getByRole("button", { name: /물 주기/ });
      // GPIO 23 탐구에서 이미 펌프를 돌렸으면 화면이 1분 30초쯤 「쉬는 중」으로 막는다. 빠른 학생은 풀릴 때까지 다시 눌러 급수가 끝나는 것까지 본다
      const running = this.p.getByRole("button", { name: /^급수 중/ }), resting = this.p.getByText(/쉬는 중이에요/);
      for (let i = 0; i < 15; i++) {
        await this.press(pump);
        await this.see(running.or(resting).first(), 10_000);
        this.pump = (await running.isVisible()) ? "급수함" : "쉬는 중 안내";
        if (this.pump === "급수함") { await this.see(this.p.getByText("급수를 마쳤어요", { exact: false }), 60_000); this.pump = "급수 완료"; break; }
        if (!this.is("빠름")) break;
        await sleep(8000);
      }
      await this.pause(3);
      await this.next();
    } else {
      this.mode = "체험";
      if (this.room <= KITS) this.notes.push("켜진 키트가 있는데 체험 모드");
      if (!(await power.isVisible())) await this.chip(/전원/);
      if (await this.btn("전원 켜기").isVisible()) await this.press(this.btn("전원 켜기"));
      await this.next();
      await this.press(this.btn("측정값 1회 전송"));
      await this.press(this.btn("물 주기 (토양수분 ↑)"));
      await this.next();
      await this.press(this.btn("탐정 시작"));
      await this.see(this.p.getByText("습도가 튄 건 몇 번째였나요?"), 40_000);
      await this.press(this.btn("7"));
      await this.next();
    }
    await this.sql("SELECT 조회 SQL 입력", `SELECT hum, soil, created_at FROM public.sensor_readings WHERE device_id = '${this.board}' ORDER BY created_at DESC LIMIT 5;`);
    await this.see(this.p.getByText(/SELECT \d+: \d+개 행을 찾았어요/));
    if (this.is("뒤로 가기")) { await this.p.goBack(); await sleep(1500); await this.p.goForward(); await this.see(this.p.locator("a.lab-next"), 60_000).catch(async () => { await this.p.goto(`${BASE}/control/sensor`); await this.chip(/SQL 조회/); }); }
    await this.press(this.p.locator("a.lab-next"));
    await this.review("sensor");
  }
  async auto() {
    if (!/\/auto$/.test(this.p.url())) await this.p.goto(`${BASE}/control/auto`);
    const sw = this.p.getByRole("switch", { name: "자동화" });
    await this.see(sw, 60_000);
    await sleep(2500); // 보드에 저장된 값이 먼저 온다
    this.autoMode = (await this.p.getByText("체험 모드", { exact: true }).isVisible()) ? "체험" : "실물";
    if ((await sw.getAttribute("aria-checked")) !== "true") await this.press(sw);
    this.soil = (this.soil ?? 44 + (this.room % 20)) + 1; // 기본값 40 과 다르게. 다시 할 때는 또 다른 값
    await this.p.getByLabel("흙 수분 기준값").fill(String(this.soil));
    if (this.is("새로고침") && !this.autoReloaded) { this.autoReloaded = true; await this.p.reload(); return this.auto(); }
    await this.press(this.btn("보드에 저장"));
    await this.see(this.p.getByText("자동화를 켜고 기준값을 바꿔 저장했어요."));
    await this.press(this.p.getByRole("link", { name: /복습하고 실습실로/ }));
    await this.review("auto", true);
  }
  async tune() {
    await this.press(this.p.locator("a.lab-hero-cta").first());
    await this.p.waitForURL(/battle\/intro/);
    if (this.is("빠름")) return;
    await this.press(this.p.getByRole("link", { name: /검토하기/ }));
    await this.see(this.p.getByText(/점 \/ 100점/), 180_000);
    await this.p.getByLabel("판단보류 기준 신뢰도 (50~95%)").first().fill("70");
    await this.press(this.btn("기준만 바꿔 다시 평가하기").first());
    await this.see(this.p.getByText(/최고 점수를 넘/), 90_000);
  }
  async battle() {
    const go = this.p.getByRole("link", { name: /대결 시작하기/ });
    if (!/\/battle$/.test(this.p.url())) { if (await go.first().isVisible()) await this.press(go.first()); else await this.p.goto(`${BASE}/control/battle`); }
    const start = this.btn("대결 시작");
    await this.enabled(start, 120_000);
    if (this.is("연결 끊김") && !this.cut) {
      this.cut = true;
      await this.press(start);
      await sleep(2500);
      await this.ctx.setOffline(true); // 판정 중에 끊겨 채점을 못 보낸다
      await this.see(this.p.getByRole("alert").filter({ hasText: "하지 못했어요" }), 90_000);
      await this.ctx.setOffline(false);
    }
    await this.press(this.btn("대결 시작").or(this.btn("다시 도전")));
    await this.see(this.p.getByText(/^우리 방 최고 [\d.]+점/), 180_000);
  }
  async quiz() {
    if (!/\/quiz$/.test(this.p.url())) await this.press(this.p.locator('a[href="/control/quiz"]').first());
    const post = this.p.getByRole("heading", { name: "사후 문항" });
    const bell = this.p.getByRole("heading", { name: "마무리 골든벨" });
    await this.see(post.or(this.btn("골든벨로")).or(bell), 60_000);
    if (await post.isVisible()) { await this.assess(); await this.see(this.btn("골든벨로").or(bell)); this.report = true; }
    if (await this.btn("골든벨로").isVisible()) { await this.pause(3); await this.press(this.btn("골든벨로")); }
    await this.see(bell);
    const sets = this.p.locator("fieldset");
    for (let i = 0; i < (await sets.count()); i++) await this.press(sets.nth(i).getByRole("radio").nth((this.room + i) % 2));
    await this.press(this.btn("채점하기"));
    await this.see(this.p.getByText("골든벨을 마쳤어요", { exact: false }).or(this.p.getByRole("link", { name: /실습실로|허브/ })));
  }

  async run() {
    const seq = [
      ["입장", () => this.enter()], ["사전 문항", () => this.pre()], ["STEP 1 날씨", () => this.step1()], ["STEP 1 복습", () => this.review("weather")],
      ["STEP 2 잎 사진", () => this.leafData()], ["STEP 2 잎 학습·평가", () => this.leafTrain()],
      ...(HOURS >= 3 ? [["STEP 2 잎 실험·진단·편향", () => this.leafLab()]] : []),
      ...(HOURS === 4 ? [["STEP 2 파이썬", () => this.python()]] : []),
      ["STEP 2 잎 카메라 판정", () => this.leafCamera()],
      ...(HOURS >= 3 ? [["STEP 2 딸기", () => this.berry()]] : []),
      ["STEP 2 복습", () => this.leaveTo("ai")],
      ["STEP 3 센서", () => this.sensor()], ["STEP 4 자동화", () => this.auto()],
      ["AI 성능 검토", () => this.tune()], ["AI 성능 대결", () => this.battle()], ["사후 문항·골든벨", () => this.quiz()],
    ];
    const gates = new Set(["STEP 1 날씨", "STEP 1 복습", "STEP 3 센서", "STEP 4 자동화", "AI 성능 검토", "사후 문항·골든벨"]);
    // 이 구간은 자리(HEAVY)를 얻어야 들어간다. STEP 1 복습을 마치면 곧바로 STEP 2 화면이 AI 를 받기 시작하므로 거기서부터다
    const from = new Set(["STEP 1 복습", "AI 성능 검토"]), to = new Set(["STEP 2 복습", "AI 성능 대결"]);
    try {
      if (this.is("중간 입장")) { this.at = "늦음"; while (!waiting.get("STEP 1 복습")?.here.size && SYNC && active.size) await sleep(500); }
      await this.open();
      for (const [name, fn] of seq) { if (gates.has(name)) { this.at = `${name} 기다림`; await together(this.room, name); await sleep(((this.room * 7) % 25) * 400); } // 선생님 말에 10초 안에서 저마다 누른다
        if (this.back) { await this.p.goto(this.back); this.back = null; }
        if (from.has(name)) { this.at = `${name} 차례`; await take(); this.slot = true; }
        await this.step(name, fn);
        if (to.has(name)) { // AI 가 쓰던 메모리를 돌려준다: 탭을 비웠다가 다음 구간 때 같은 주소를 다시 연다(저장소는 그대로)
          const url = this.p.url();
          await this.p.goto("about:blank"); give(); this.slot = false; this.back = url;
        } }
      this.done = true;
      await sleep(3000); // 마지막 진행 보고가 나갈 틈
    } catch (e) { this.failed = e.message; }
    if (this.slot) give();
    active.delete(this.room);
    releaseIfFull();
    this.local = await this.p?.evaluate((r) => {
      const s = JSON.parse(localStorage.getItem(`dg_sim_state:${r}`) ?? "null");
      return s && { steps: Object.fromEntries(Object.entries(s.stations).map(([k, v]) => [k, v.active])), quiz: s.quiz, leaf: s.stations.transfer.payload?.accuracy, berry: s.stations.transfer.payload?.ripenessAccuracy };
    }, String(this.room)).catch(() => null);
    this.ms = Date.now() - T0;
    log({ room: this.room, kind: this.done ? "완료" : "중단", ms: this.ms, what: this.failed });
    await Promise.race([this.ctx?.close().catch(() => {}), sleep(4000)]);
  }
}

// ── 선생님 ──
async function teacher(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const p = await ctx.newPage();
  const T = { http: {}, notes: [] };
  ctx.on("response", (r) => { if (r.status() >= 400) { const k = `${r.status()} ${new URL(r.url()).pathname}`; T.http[k] = (T.http[k] ?? 0) + 1; log({ room: 0, kind: "http", what: k }); } });
  p.on("dialog", (d) => d.accept().catch(() => {}));
  await p.goto(`${BASE}/t`);
  await p.getByRole("button", { name: "비밀번호로 로그인" }).click();
  await p.getByLabel("이메일").fill("teacher@rehearsal.test");
  await p.getByLabel("비밀번호").fill(process.env.TEACHER_PASSWORD ?? "rehearsal");
  await p.getByRole("button", { name: "로그인", exact: true }).click();
  await p.getByRole("link", { name: "수업 준비" }).first().click();
  await p.locator("#class-hours").selectOption(String(HOURS));
  await p.locator("form", { has: p.locator("#class-hours") }).getByRole("button", { name: "저장" }).click();
  await p.getByText("수업 판을 저장했습니다", { exact: false }).waitFor();
  const inst = new URL(p.url()).searchParams.get("institution");
  await p.goto(`${BASE}/t/codes?institution=${inst}`);
  await p.locator(".code-cell").first().waitFor();
  const codes = {};
  for (const t of await p.locator(".code-cell").allInnerTexts()) { const [, r, c] = /^(\d+)번 방\s+(\d{4})/.exec(t); codes[r] = c; }
  await p.goto(`${BASE}/t/class?institution=${inst}`);
  const board = await ctx.newPage();
  await board.goto(`${BASE}/t/board?institution=${inst}`);
  return {
    codes, T,
    async finish() {
      await sleep(12_000);
      await p.screenshot({ path: join(OUT, "teacher-class.png"), fullPage: true });
      await board.screenshot({ path: join(OUT, "teacher-board.png"), fullPage: true });
      T.board = (await board.locator("main").innerText()).slice(0, 1500);
      T.classText = (await p.locator("main").innerText()).slice(0, 3000);
      await p.goto(`${BASE}/t/result?institution=${inst}`);
      await sleep(3000);
      await p.screenshot({ path: join(OUT, "teacher-result.png"), fullPage: true });
      T.result = (await p.locator("main").innerText()).slice(0, 3000);
    },
  };
}

// 학생 PC 처럼 그래픽 장치를 쓴다. 기본 헤드리스 셸은 CPU 로 흉내 내(SwiftShader) 특징 뽑기가 열 배쯤 느리다
const ARGS = [...(VIA ? [`--proxy-server=socks5://127.0.0.1:${VIA}`, "--proxy-bypass-list=<-loopback>;127.0.0.1:4311"] : []), ...(process.platform === "darwin" ? ["--use-angle=metal"] : []), "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]; // 브라우저도 이 PC 밖으로 못 나간다
// 하나씩 띄우고 창이 열리는지 본다. 한꺼번에 띄우면 가끔 창을 못 여는 크롬이 섞인다
const browsers = [];
while (browsers.length < BROWSERS) {
  const b = await chromium.launch({ channel: "chromium", args: ARGS });
  const ok = await Promise.race([b.newPage().then((p) => p.goto(`${BASE}/k/hana`)).then((r) => r.ok(), () => false), sleep(20_000)]);
  if (ok) browsers.push(b); else { console.log("크롬이 응답하지 않아 다시 띄움"); void b.close().catch(() => {}); }
}
const desk = await teacher(browsers[0]);
const students = ROOMS.map((r, i) => new Student(r, browsers[i % BROWSERS], desk.codes[r]));
const loads = [];
const beat = setInterval(() => {
  loads.push(Math.round(loadavg()[0]));
  const by = {};
  for (const s of students) { const k = s.done ? "완료" : s.failed ? "중단" : s.at; (by[k] ??= []).push(s.room); }
  console.log(`${Math.round((Date.now() - T0) / 1000)}초 부하 ${loads.at(-1)} ` + Object.entries(by).map(([k, v]) => `${k}:${v.length > 6 ? v.length + "명" : v.join(",")}`).join(" | "));
}, 20_000);
await Promise.all(students.map((s, i) => sleep(i * 1500).then(() => s.run())));
clearInterval(beat);
await desk.finish().catch((e) => { desk.T.notes.push(`선생님 화면: ${e.message}`); });

const q = async (sql) => { const r = await fetch(`${DB}/__sql`, { method: "POST", headers: { Authorization: `Bearer ${process.env.SFL_SUPABASE_SERVICE_KEY}` }, body: sql }); if (!r.ok) throw new Error(await r.text()); return r.json(); };
const run = `run = (select assess_run from public.institutions limit 1)`;
const db = {
  progress: await q(`select room, weather, ai, sensor, auto, trial from public.room_progress where ${run} order by room`),
  assess: await q(`select room, array_agg(phase order by phase) phases from public.assessments where ${run} group by room order by room`),
  reviews: await q(`select room, count(*)::int n from public.room_reviews where ${run} group by room order by room`),
  battle: await q(`select room, score from public.battle_scores order by room`),
};
const at = (t, r) => db[t].find((x) => x.room === r);
// 완료 = 화면에서 끝까지 갔고, 서버에도 네 STEP·사전·사후·복습 4개·대결 점수가 남았다
const rows = students.map((s) => {
  const g = at("progress", s.room) ?? {};
  const missing = [
    ...(s.done ? [] : ["화면 끝까지"]), ...(g.weather && g.ai && g.sensor && g.auto ? [] : ["서버 진행 4칸"]),
    ...(at("assess", s.room)?.phases.length === 2 ? [] : ["사전·사후"]), ...(at("reviews", s.room)?.n === 4 ? [] : ["복습 4개"]),
    ...(at("battle", s.room) ? [] : ["대결 점수"]), ...(s.local?.quiz ? [] : ["골든벨"]),
    ...(s.mode === (s.room <= KITS ? "실물" : "체험") ? [] : [`STEP 3 이 ${s.mode ?? "?"} 모드`]),
    ...(s.autoMode === (s.room <= KITS ? "실물" : "체험") ? [] : [`STEP 4 가 ${s.autoMode ?? "?"} 모드`]),
    ...(s.mode === "실물" && s.is("빠름") && s.pump !== "급수 완료" ? ["급수 확인"] : []), // 켜진 키트가 있는 자리는 실물로 마쳐야 한다
  ];
  return { room: s.room, kind: s.kind, mode: s.mode, autoMode: s.autoMode, pump: s.pump, retries: s.retries, net: s.net, complete: !missing.length, missing, failed: s.failed, ms: s.ms, incidents: s.incidents, http: s.http, foreign: s.foreign, fallback: s.fallback ?? 0, local: s.local, notes: s.notes };
});
writeFileSync(join(OUT, "result.json"), JSON.stringify({ hours: HOURS, base: BASE, startedAt: new Date(T0).toISOString(), totalMs: Date.now() - T0, loads, students: rows, teacher: desk.T, db }, null, 1));
const n = rows.filter((r) => r.complete).length;
console.log(`${HOURS}시간판: 완료 ${n}/${rows.length}명, 멈춘 일 ${rows.reduce((a, r) => a + r.incidents.length, 0)}건, 안내를 보고 다시 누른 일 ${rows.reduce((a, r) => a + r.retries, 0)}건, 학습 우회 ${rows.reduce((a, r) => a + r.fallback, 0)}회`);
for (const r of rows.filter((r) => !r.complete || r.incidents.length)) console.log(` ${r.room}번(${r.kind}) ${r.complete ? "완료" : "미완료: " + r.missing.join(", ")} ${r.incidents.map((i) => `[${i.at}] ${i.what.slice(0, 160)}`).join(" / ")}`);
await Promise.race([Promise.all(browsers.map((b) => b.close())), sleep(4000)]);
process.exit(n === rows.length ? 0 : 1);
