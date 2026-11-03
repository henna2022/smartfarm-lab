// scripts/make_guide_captures.mjs
//
// 실행법
//   개발 서버를 먼저 띄운 뒤(기본 http://localhost:3000):
//     E2E_BASE_URL=http://localhost:3000 node scripts/make_guide_captures.mjs [묶음 이름 …]
//   묶음 이름: cap-room cap-hub cap-hub-steps cap-check cap-wizard cap-sensor-sql cap-yolo cap-yolo-steps cap-battle cap-tune
//              cap-room-code cap-battle-intro cap-auto cap-teacher cap-teacher-codes cap-board-battle cap-quiz
//   (cap-yolo 는 cap-yolo-modes·cap-yolo-camera, cap-battle·cap-tune 은 cap-yolo 와 같은 컨텍스트에서 모델을 만들고 찍는다.
//    cap-yolo-steps 는 앱 화면을 실제로 눌러 ①~⑤(잎·딸기)를 지나며 ③·⑤ 를 찍는다(견본 불러오기 포함 몇 분 걸린다).
//    cap-teacher 는 cap-teacher-tune-limit 도 찍는다)
//   대결 숫자가 서로 맞게 cap-yolo·cap-battle·cap-tune·cap-board-battle·deck-battle 은 한 번에 돌린다(모델을 실행마다 새로 학습한다).
//   이 스크립트는 서버를 띄우지 않는다. /control 이 200을 주지 않으면 멈춘다.
//
// 무엇을 만드는가: docs/guide-img/cap/*.png (교안 make_guideline.py · 사용설명서가 함께 쓴다)
//   실제 앱 화면(Playwright chromium, DPR 2)을 CSS 760px 안팎 폭으로 잘라 찍고, 필요한 곳만
//   g1(#0F4636) 동그라미 번호를 얹는다. 전체 화면을 그대로 줄여 인쇄하면 글자가 7pt 밑으로 떨어진다.
//
// 바깥으로 아무것도 쓰지 않는다
//   ▸ 컨텍스트마다 guard(): 교육용 DB(REST) 읽기·/api/battle·/api/room-code(코드표)·/api/tune-limit 읽기(5분)는 화면 예시 응답으로
//     받고, 그 밖의 GET·HEAD·OPTIONS 아닌 요청은 전부 끊는다. 운영 DB·실물 보드로 나가는 요청은 없다.
//   ▸ 그래서 리더보드·보드 현황·자동화 측정값·대결 순위·자리 코드는 「화면 예시」다(문서 캡션에 적는다).
//   ▸ 비밀번호는 어디에도 읽거나 넣지 않는다. 테스트 모드는 켜지 않는다.
//
// 방 상태 시드(lib/sim.ts 저장 형식 그대로, 앱 코드는 건드리지 않는다)
//   방 7(보드 esp32-07). 허브·선생님 확인은 4/4(진행 코드 R07-W1Y1S1A1).
//   STEP 2 모델: 견본(public/train-samples)으로 이 스크립트가 브라우저 안에서 직접 학습해 IndexedDB 에 넣는다
//     (앱과 같은 특징 추출기·헤드 구조·③ 세 묶음 비율·학습 범위 규칙). 그래서 카메라 판정·대결의 판정은 그 모델이 실제로 낸 값이고,
//     대결 점수는 서버 정답(app/api/battle/answers.ts)으로 이 스크립트가 같은 규칙(맞힘 10·판단보류 7·틀림 0)으로 매긴다.
//   웹캠: getUserMedia 를 견본 사진을 흘려보내는 캔버스로 바꾼다(e2e/smoke.spec.ts 와 같은 방법, window.__camSrc 로 사진을 바꾼다).
//   카메라 판정은 모드마다 그 모드 모델만 쓴다: 잎 ⑩ 에서 건강한 잎 한 장 → 딸기 ⑥ 에서 다 익은 딸기 한 장(모드마다 따로 마침, 한 모드만 해도 STEP 2 완료).
//
// 만드는 파일
//   cap-room.png            방 선택 화면 ① 방 번호 버튼 ② 보드 스티커 안내
//   cap-hub-top.png         허브 헤더 ③ 선생님 확인 ④ 언어 토글
//   cap-hub-progress.png    허브 진행도 4/4 ① (대결 입구는 허브에 없다: STEP 4 화면에 생긴다)
//   cap-hub-steps.png       STEP 카드 넷(STEP 1~3 연결됨, STEP 4 다음) ②
//   cap-hub-bottom.png      허브 아래 ⑤ 이 방 초기화 ⑥ 방별 리더보드 링크
//   cap-check-room.png      선생님 확인 ① 방 번호
//   cap-check-code.png      선생님 확인 ② 진행 코드(R07-W1Y1S1A1)
//   cap-wizard.png          STEP 위저드(센서·체험 모드) ① 단계 표시줄 ② 다음 버튼과 잠긴 이유 ③ 체험 모드 배너
//   cap-sensor-sql.png      STEP 3 SQL 칸에 SELECT 세 줄과 결과 표
//   cap-yolo-modes.png      STEP 2 모드 버튼(두 모델 시험 정확도)
//   cap-yolo-camera.png     STEP 2 딸기 ⑥ 카메라 판정 결과(딸기 모델 · 익음 점수)와 camera_frames 표(이 화면 표는 지금 모드 줄만: 딸기 한 줄)
//   cap-yolo-split.png      STEP 2 ③ 학습 · 검증 · 시험 세 묶음 띠와 한 줄 설명(잎, 내 사진 4장 포함)
//   cap-yolo-eval.png       STEP 2 ⑤ 잎 시험 정확도 · 혼동행렬 · 지표 줄(정밀도 · 재현율 · 오탐 · 놓침)과 해설
//   cap-yolo-eval-ripe.png  STEP 2 ⑤ 딸기 시험 정확도 · 3×3 혼동행렬 · 「다 익음」 기준 지표 줄과 구간 판정 설명
//   cap-auto.png            STEP 4 미니 캡스톤 자동화(지금 값 · 기준값 · 장치 상태 · 자동화 스위치 · 보드에 저장)
//   cap-battle.png          AI 성능 대결 채점 뒤(점수 · 잎 시험지 첫 줄)
//   cap-battle-intro.png    AI 성능 대결 규칙 화면(/control/battle/intro) ① 규칙 ② 내 AI 성능 검토하기 ③ 대결 시작하기
//   cap-tune.png            내 AI 성능 검토하기(1024px, 두 단) 1회차(STEP 2 모델) 채점 뒤 ① 남은 시간 ② 잎·딸기 탭
//                           ③ 다시 학습·기준만 바꿔 평가 ④ 대결에 쓰는 모델 점수 ⑤ 검토 기록
//   cap-room-code.png       AI 성능 대결 위 자리 코드 칸(숫자만 넣고 누르지 않음)
//   cap-teacher-boards.png  /teacher 보드 현황(교사용 방 열기 포함)
//   cap-teacher-table.png   /teacher 리더보드 ① 표 ② 「N개 방이 기록을 올렸어요」
//   cap-teacher-battle.png  /teacher AI 성능 대결 칸 위쪽(전자칠판 보기 · 자리 코드표)
//   cap-teacher-tune-limit.png /teacher 「내 AI 성능 검토하기 제한 시간」 ① −·+(3~15분) ② 비밀번호 ③ 저장(누르지 않음)
//   cap-teacher-reset.png   /teacher 실습 데이터 초기화 ③
//   cap-teacher-local.png   /teacher 이 PC 정리 ④
//   cap-teacher-codes.png   /teacher/codes 자리 코드표(첫 줄)
//   cap-board-battle.png    /teacher/board 전자칠판 AI 성능 대결 순위판(1280×720)
//   cap-quiz.png            마무리 골든벨 문제 카드 한 장
//
// 덱 그림(이름을 줄 때만 찍는다: node scripts/make_guide_captures.mjs deck-hub deck-battle …)
//   deck/assets/img/app-hub-44.png   (2320×940) 7번 방 허브 4/4: 위 카드(진행 막대 · 방 · 보드)와 STEP 카드 넷, 1280px 화면
//   deck/assets/img/app-battle.jpg   (2400×1200) 대결 채점 뒤 위쪽: 점수 카드와 「잎 시험지」 첫 줄 다섯 장, 1280px 화면
//   deck/assets/img/app-mode-buttons.png (2272×102) STEP 2 모드 버튼 두 개(잎 눌림, 두 모델 정확도), 1280px 화면   ← deck-modes
//   deck/assets/img/app-camera-judge.jpg (2400×1250) 딸기 ⑥ 카메라 판정 뒤 단계 제목 · 웹캠 · 결과 · camera_frames, 1280px  ← deck-camera
//     (deck-modes·deck-camera 는 cap-yolo 컨텍스트에서 찍는다. deck-battle 과 함께 돌리면 숫자가 맞는다)
//   deck/assets/img/app-step2.png    (1740×1185) 12번 방 STEP 2 ① 첫 화면, 1160×790 화면 DPR 1.5   ← deck-step2
//   deck/assets/img/demo-15a-exp4-table.png (CSS 1136 폭) 잎 ④ 실험 ④ 기록표(epochs 15 → 30 → 5) 카드   ← deck-exp4
//   deck/assets/img/demo-40c-lr01.png (CSS 1120 폭) 딸기 ④ learning_rate 0.1 · epochs 15 학습 숫자와 곡선 ← deck-lr01
//     (deck-exp4·deck-lr01 은 cap-yolo-steps 컨텍스트에서 찍는다)
//   덱 칸 크기가 정해져 있어 크롭 크기(CSS 1160×470 · 1200×600, DPR 2)를 고정하고, 남는 높이는 위아래 여백으로 나눈다.
//
// 화면 밖 검사: shoot() 은 크롭이 뷰포트를 넘으면 멈춘다. 그때는 그 캡처의 뷰포트를 키운다.

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "docs/guide-img/cap");
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const TF_JS = path.join(ROOT, "node_modules/@tensorflow/tfjs/dist/tf.min.js");
const DSF = 2;
const ROOM = "7";
const ALL4 = { weather: true, yolo: true, sensor: true, auto: true };

fs.mkdirSync(OUT_DIR, { recursive: true });

// ━━━ 화면 예시 데이터(목 응답) ━━━
const ago = (s) => new Date(Date.now() - s * 1000).toISOString();
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const dev = (n) => `esp32-${String(n).padStart(2, "0")}`;

// 리더보드(⑤ 잎 시험 정확도, 시험 50장이라 2% 단위 · 표본 수 = 학습 사진 120 + 내 사진 4) — 12개 방이 올린 상태
const ROOM_SCORES = [0.92, 0.88, 0.96, 0.86, 0.94, 0.9, 0.96, 0.92, 0.94, 0.88, 0.9, 0.98].map((v, i) => ({
  room: i + 1,
  val_acc: v,
  samples: 124,
  age: 900 - i * 50,
}));
// 보드 현황: 13대 응답 · 9번 조용함 · 14번 응답 없음
const DEVICES = Array.from({ length: 15 }, (_, i) => ({
  id: dev(i + 1),
  led_on: i % 3 === 0,
  fan_on: i % 4 === 1,
  pump_on: false,
  lcd_name: i % 5 === 0 ? "RAIM" : null,
  probe_pin: null,
  age: 60,
}));
const READINGS_ALL = Array.from({ length: 15 }, (_, i) => i + 1)
  .filter((n) => n !== 14)
  .map((n) => ({
    id: 1000 + n,
    device_id: dev(n),
    temp: 23.5 + (n % 4) * 0.4,
    hum: 54 + (n % 6) * 2,
    soil: 36 + (n % 7) * 3,
    age: n === 9 ? 78 : 4 + (n % 8) * 3,
  }));
// STEP 4 자동화: 교실 불을 끈 직후(밝기 12% → LED 켜짐), 45초 전에 자동 급수(펌프 쉬는 중)
const AUTO_DEVICE = { auto_on: true, light_th: 40, hum_th: 70, soil_th: 40, led_on: true, fan_on: false };
const AUTO_READINGS = [
  { hum: 63, soil: 37, light: 12, led_on: true, fan_on: false, pump_ran: false, age: 3 },
  { hum: 62, soil: 36, light: 13, led_on: true, fan_on: false, pump_ran: false, age: 12 },
  { hum: 62, soil: 35, light: 84, led_on: false, fan_on: false, pump_ran: false, age: 21 },
  { hum: 61, soil: 33, light: 85, led_on: false, fan_on: false, pump_ran: false, age: 36 },
  { hum: 61, soil: 31, light: 85, led_on: false, fan_on: false, pump_ran: true, age: 45 },
];

// 시각(age 초 전)은 응답할 때 매긴다 — 스크립트를 띄울 때 매기면 전체 실행(10분 넘게)의 뒤쪽 화면에서 측정값이 낡아
//   STEP 4 가 체험 모드로, 보드 현황이 「응답 없음」으로 보였다
const stamp = (rows, key) => rows.map(({ age, ...r }) => ({ ...r, [key]: ago(age) }));

function restMock(url) {
  const u = new URL(url);
  const table = u.pathname.split("/rest/v1/")[1];
  const q = decodeURIComponent(u.search);
  if (table === "room_scores") return stamp(ROOM_SCORES, "updated_at");
  if (table === "devices") return q.includes("auto_on") ? [AUTO_DEVICE] : stamp(q.includes("id=eq.") ? DEVICES.filter((d) => q.includes(d.id)) : DEVICES, "updated_at");
  if (table === "sensor_readings")
    return stamp(q.includes("light") ? AUTO_READINGS : q.includes("device_id=eq.") ? READINGS_ALL.filter((r) => q.includes(r.device_id)) : READINGS_ALL, "created_at");
  return [];
}

// AI 성능 대결: 서버 정답으로 같은 규칙(lib/examScore)으로 채점하고, 방별 최고 점수를 순위표에 둔다
const ANSWERS = (() => {
  const src = fs.readFileSync(path.join(ROOT, "app/api/battle/answers.ts"), "utf8");
  const list = (k) => JSON.parse(new RegExp(`${k}:\\s*(\\[[^\\]]*\\])`).exec(src)[1]);
  return { leaf: list("leaf"), ripeness: list("ripeness") };
})();
const BATTLE_MAX = { leaf: ANSWERS.leaf.length * 10, ripeness: ANSWERS.ripeness.length * 10 };
let battleRows = [
  [3, 100, 77],   // 점수는 맞힘 10 · 판단보류 7 로 나올 수 있는 값(잎 11장 · 딸기 10장, 시험지마다 키트 사진 1장 포함)
  [12, 97, 77],
  [5, 94, 74],
  [1, 90, 70],
  [9, 97, 60],
  [2, 84, 67],
  [11, 90, 57],
  [6, 80, 64],
  [10, 87, 50],
  [4, 74, 57],
].map(([room, l, r], i) => ({ room, score: l + r, leaf_score: l, ripe_score: r, correct: 0, held: 0, wrong: 0, updated_at: ago(400 - i * 20) }));
function scorePart(answers, preds) {
  if (!preds) return null;
  const marks = answers.map((a, i) => (preds[i].hold ? "hold" : preds[i].cls === a ? "ok" : "wrong"));
  const n = (m) => marks.filter((x) => x === m).length;
  return { marks, correct: n("ok"), held: n("hold"), wrong: n("wrong"), score: n("ok") * 10 + n("hold") * 7 };
}
function scoreBattle(body) {
  const leaf = scorePart(ANSWERS.leaf, body.leaf);
  const ripeness = scorePart(ANSWERS.ripeness, body.ripeness);
  const score = (leaf?.score ?? 0) + (ripeness?.score ?? 0);
  battleRows = [
    ...battleRows.filter((r) => r.room !== body.room),
    { room: body.room, score, leaf_score: leaf?.score ?? null, ripe_score: ripeness?.score ?? null, correct: 0, held: 0, wrong: 0, updated_at: ago(0) },
  ];
  return { score, max: BATTLE_MAX, leaf, ripeness, saved: true, best: true };
}
// 자리 코드표 예시 값(실제 코드는 날마다 서버가 만든다)
const CODES = ["4821", "0937", "5164", "7302", "2689", "8415", "3076", "6250", "1948", "5713", "9062", "2384", "7529", "0651", "4197"];

/** 쓰기는 모두 끊고, 읽기 가운데 교육용 DB·대결·코드표만 예시 응답으로 받는다 */
async function guard(ctx) {
  await ctx.route("**/*", (route) => {
    const req = route.request();
    const url = req.url();
    const m = req.method();
    const p = new URL(url).pathname;
    if (url.includes("/rest/v1/")) return m === "GET" || m === "HEAD" ? route.fulfill({ json: restMock(url) }) : route.abort();
    if (p === "/api/battle") return m === "GET" ? route.fulfill({ json: { rows: battleRows, max: BATTLE_MAX } }) : route.fulfill({ json: scoreBattle(req.postDataJSON()) });
    if (p === "/api/tune-limit" && m === "GET") return route.fulfill({ json: { minutes: 5 } }); // POST(저장)는 아래에서 끊는다
    if (p === "/api/room-code" && m === "POST" && req.postDataJSON()?.action === "sheet")
      return route.fulfill({ json: { day: today(), codes: CODES.map((code, i) => ({ room: i + 1, code })) } });
    if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
      console.log(`[make_guide_captures] 막음 ${m} ${url}`);
      return route.abort();
    }
    return route.continue();
  });
}

async function newCtx(browser, viewport, { dsf = DSF } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dsf, locale: "ko-KR" });
  await guard(ctx);
  return ctx;
}

function roomStateJSON(active, extra = {}) {
  const stations = Object.fromEntries(["weather", "yolo", "sensor", "auto"].map((k) => [k, { active: !!active[k], payload: {} }]));
  return JSON.stringify({ stations, ...extra });
}

/** 방 상태 시드. keep=true 면 이미 있는 값은 두고(같은 컨텍스트에서 화면을 옮겨 가며 상태가 이어지게) 없을 때만 넣는다 */
async function seedRoom(ctx, { room = ROOM, active = ALL4, sensorMode = null, extra = {}, keys = {}, keep = false } = {}) {
  await ctx.addInitScript(
    ([room, stateJSON, sensorMode, keys, keep]) => {
      const set = (k, v) => {
        if (!keep || localStorage.getItem(k) == null) localStorage.setItem(k, v);
      };
      set("dg_sim_room", room);
      set(`dg_sim_state:${room}`, stateJSON);
      if (sensorMode) set(`dg_sensormode:${room}`, sensorMode);
      for (const [k, v] of Object.entries(keys)) set(k, v);
    },
    [room, roomStateJSON(active, extra), sensorMode, keys, keep]
  );
}

/** 견본으로 잎·딸기 모델을 학습해 이 컨텍스트의 IndexedDB·localStorage 에 넣는다(앱 lib/trainer.ts 와 같은 구조·규칙).
 *  ③ 처럼 클래스마다 시험 25% · 검증 15% · 학습 60%로 나눈다(견본 100장이면 25 · 15 · 60). 검증 사진은 학습에 쓰지 않는다.
 *  돌려주는 값: 모드별 시험 정확도(%)와, 웹캠 대역 사진(camSample: 잎은 건강한 잎, 딸기는 다 익음 학습 사진 가운데 그 클래스 평균과 가장 닮은 것).
 *  딸기 견본을 단계마다 50장으로 늘린 뒤(2026-10-23) 고정 사진(ripe_05)은 웹캠으로 다시 찍으면 학습 범위 밖으로
 *  떨어져, 카메라 판정 캡처에 딸기 모델 판정이 나오지 않았다 */
async function trainModels(ctx, room = ROOM) {
  const page = await ctx.newPage();
  await page.goto(`${BASE_URL}/teacher/board`, { waitUntil: "networkidle" }); // 같은 출처면 어느 화면이든 된다
  await page.addScriptTag({ path: TF_JS });
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "public/train-samples/manifest.json"), "utf8"));
  const acc = await page.evaluate(
    async ({ room, manifest }) => {
      const tf = window.tf;
      const ext = await tf.loadGraphModel("/models/mobilenet_v2_050_224/model.json");
      const embed = async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = c.height = 224;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 224, 224);
        const t = tf.tidy(() => ext.predict(tf.browser.fromPixels(c).toFloat().div(255).expandDims(0)).squeeze());
        const d = await t.data();
        t.dispose();
        return Array.from(d);
      };
      const unit = (v) => {
        const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
        return v.map((x) => x / n);
      };
      const out = {};
      const MODES = {
        leaf: { keys: ["healthy", "diseased"], names: ["건강한 잎", "병해 잎"], camKey: "healthy" },
        ripeness: { keys: ["unripe", "half", "ripe"], names: ["덜 익음", "반쯤 익음", "다 익음"], camKey: "ripe" },
      };
      out.camSample = {};
      for (const [mode, { keys, names, camKey }] of Object.entries(MODES)) {
        const train = [];
        const test = [];
        for (const [ci, key] of keys.entries()) {
          for (const [i, f] of manifest[key].entries()) {
            const k = i % 20; // 0~4 시험(25%) · 5~7 검증(15%, 학습에 안 씀) · 나머지 학습(60%)
            if (k >= 5 && k < 8) continue;
            (k < 5 ? test : train).push({ e: await embed(`/train-samples/${key}/${f}`), y: ci, src: `/train-samples/${key}/${f}` });
          }
        }
        const head = tf.sequential({
          layers: [
            tf.layers.dense({ inputShape: [1280], units: 64, activation: "relu" }),
            tf.layers.dropout({ rate: 0.25 }),
            tf.layers.dense({ units: keys.length, activation: "softmax" }),
          ],
        });
        head.compile({ optimizer: tf.train.adam(0.001), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
        const xs = tf.tensor2d(train.map((s) => s.e));
        const ys = tf.oneHot(tf.tensor1d(train.map((s) => s.y), "int32"), keys.length);
        await head.fit(xs, ys, { epochs: 15, batchSize: 16, shuffle: true });
        const pred = head.predict(tf.tensor2d(test.map((s) => s.e))).argMax(1).dataSync();
        const accuracy = Math.round((test.filter((s, i) => pred[i] === s.y).length / test.length) * 1000) / 10;
        // 학습 범위(lib/trainer.ts buildScope 와 같은 규칙: 판정 울타리 배수 2, FENCE_K)
        const units = train.map((s) => unit(s.e));
        const centroids = keys.map((_, c) => {
          const sum = new Array(1280).fill(0);
          units.forEach((u, i) => train[i].y === c && u.forEach((x, k) => (sum[k] += x)));
          return unit(sum).map((x) => Math.round(x * 1e5) / 1e5);
        });
        const sims = units.map((u) => Math.max(...centroids.map((c) => c.reduce((s, x, k) => s + x * u[k], 0)))).sort((a, b) => a - b);
        const q = (p) => sims[Math.floor((sims.length - 1) * p)];
        const threshold = Math.max(sims[0], q(0.25) - 2 * (q(0.75) - q(0.25)));
        await head.save(`indexeddb://dg-head-${mode}:${room}`);
        localStorage.setItem(
          `dg_model_meta_${mode}:${room}`,
          JSON.stringify({ task: mode, classNames: names, accuracy, samples: train.length, epochs: 15, savedAt: new Date().toISOString(), scope: { centroids, threshold } })
        );
        out[mode] = accuracy;
        const c = keys.indexOf(camKey);
        const sim = (i) => centroids[c].reduce((s, x, k) => s + x * units[i][k], 0);
        const idx = train.map((s, i) => i).filter((i) => train[i].y === c);
        out.camSample[mode] = train[idx.reduce((a, b) => (sim(b) > sim(a) ? b : a))].src;
      }
      return out;
    },
    { room, manifest }
  );
  await page.close();
  console.log(`[make_guide_captures] 견본으로 학습한 모델 시험 정확도: 잎 ${acc.leaf}% · 딸기 ${acc.ripeness}%`);
  return acc;
}

/** 웹캠 대신 사진 한 장을 흘려보낸다(e2e/smoke.spec.ts 와 같은 방법). 페이지에서 window.__camSrc 를 바꾸면 그 사진으로 바뀐다 */
async function fakeWebcam(ctx, src) {
  await ctx.addInitScript((src) => {
    window.__camSrc = src;
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 480;
      const g = c.getContext("2d");
      const img = new Image();
      let cur = "";
      const draw = async () => {
        if (cur !== window.__camSrc) {
          cur = window.__camSrc;
          img.src = cur;
          await img.decode().catch(() => undefined);
        }
        g.fillStyle = "#20302a";
        g.fillRect(0, 0, 640, 480);
        g.drawImage(img, 80, 0, 480, 480);
      };
      await draw();
      setInterval(draw, 100);
      return c.captureStream(10);
    };
  }, src);
}

const rectOf = (loc) =>
  loc.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });

function fail(msg) {
  console.error(`[make_guide_captures] ${msg}`);
  process.exit(1);
}

async function preflight() {
  try {
    const res = await fetch(`${BASE_URL}/control`);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    fail(
      `dev 서버(${BASE_URL}/control)에 닿지 못했습니다. 이 스크립트는 서버를 직접 띄우지 않습니다 — ` +
        `\`npm run dev\`로 먼저 띄운 뒤 다시 실행하세요. (${err?.message ?? err})`
    );
  }
}

/** Next.js 개발 표시(왼쪽 아래 배지)를 숨긴다 — 앱 코드는 건드리지 않고 뷰어 쪽 CSS만 */
async function hideDevIndicator(page) {
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}

async function ready(page) {
  await page.mouse.move(0, 0); // 방금 누른 버튼의 hover 색이 남지 않게
  await page.evaluate(() => document.fonts.ready);
}

// ── 번호 주석: 요소 실제 위치(getBoundingClientRect) 기준으로 페이지에 직접 얹는다 ──
async function annotate(page, marks) {
  await page.evaluate((marks) => {
    document.querySelectorAll("[data-cap-badge]").forEach((el) => el.remove());
    for (const { x, y, n } of marks) {
      const d = document.createElement("div");
      d.setAttribute("data-cap-badge", "1");
      d.textContent = String(n);
      Object.assign(d.style, {
        position: "fixed",
        left: `${x - 12}px`,
        top: `${y - 12}px`,
        width: "24px",
        height: "24px",
        lineHeight: "24px",
        borderRadius: "50%",
        background: "#0F4636",
        color: "#fff",
        font: "700 13px system-ui, -apple-system, sans-serif",
        textAlign: "center",
        boxShadow: "0 0 0 2px #fff, 0 1px 4px rgba(0,0,0,.45)",
        zIndex: "2147483647",
        pointerEvents: "none",
      });
      document.body.appendChild(d);
    }
  }, marks);
}

// 요소 위 중앙에 배지를 놓는 자리 (버튼·핏 등 작은 대상용)
const above = (r) => ({ x: r.x + r.w / 2, y: r.y - 16 });
// 요소 왼쪽 가운데에 배지를 놓는 자리 (문단·표 제목 등 텍스트 줄용)
const besideLeft = (r) => ({ x: r.x - 18, y: r.y + r.h / 2 });

// ── 겹침 기계 검사 ──
//   배지(원 반지름 12 + 흰 테두리 2 = 14, 요청한 여유 2를 더해 16)가 앱의 글자·svg
//   아이콘·input/라디오·체크박스·칩(배경색 있는 작은 알약)과 한 픽셀이라도 겹치면
//   실패시킨다. 겹쳐도 되는 것은 테두리 선과 빈 배경뿐이다.
const BADGE_HALF = 16; // 12(반지름) + 2(흰 테두리) + 2(여유)

async function findOverlap(page, mark) {
  return page.evaluate(
    ({ cx, cy, half }) => {
      const bx0 = cx - half,
        bx1 = cx + half,
        by0 = cy - half,
        by1 = cy + half;
      const hit = (l, r, t, b) => !(r <= bx0 || l >= bx1 || b <= by0 || t >= by1);
      const isBadge = (el) => !!(el && el.closest && el.closest("[data-cap-badge]"));

      // 1) 글자 — 실제 텍스트 노드의 Range.getClientRects() (placeholder는 접근성 트리에
      //    없는 CSS 의사요소라 여기서 못 잡는다 — input/textarea는 아래 3)에서 통째로 막는다)
      //    sr-only 라벨(예: <label className="sr-only">, htmlFor로 input과 짝지은 접근성
      //    전용 글자)은 화면에 안 보이는데도 absolute+너비 1px 로 "제자리"에 남아 있어
      //    Range 좌표가 실제 입력칸 자리와 겹친다 — 부모 요소 자신의 크기가 사실상
      //    0(1~2px 이하)이면 시각적으로 안 보이는 것으로 보고 건너뛴다.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.nodeValue;
        if (!text || !text.trim()) continue;
        const parent = node.parentElement;
        if (!parent || isBadge(parent)) continue;
        const cs = getComputedStyle(parent);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        // 닫힌 <details> 안 글자(예: "코드가 어려우면 버튼으로 만들기" 접힘 상자의
        // 힌트 문단)는 display/visibility가 멀쩡한데도 화면엔 안 보인다 —
        // checkVisibility()가 이런 경우까지 정확히 잡아낸다.
        if (typeof parent.checkVisibility === "function" && !parent.checkVisibility()) continue;
        const pr = parent.getBoundingClientRect();
        if (pr.width <= 2 && pr.height <= 2) continue; // sr-only 등 시각적으로 숨김
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width <= 0 || r.height <= 0) continue;
          if (hit(r.left, r.right, r.top, r.bottom)) {
            return { kind: "글자", detail: text.trim().slice(0, 24) };
          }
        }
      }
      // 2) svg 아이콘
      for (const el of document.querySelectorAll("svg")) {
        if (isBadge(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (hit(r.left, r.right, r.top, r.bottom)) {
          return { kind: "svg 아이콘", detail: (el.getAttribute("class") || "").slice(0, 40) };
        }
      }
      // 3a) 라디오·체크박스 — 작은 통제 요소라 칸 전체를 막는다(네이티브+커스텀 role)
      for (const el of document.querySelectorAll(
        "input[type=radio], input[type=checkbox], [role=radio], [role=checkbox]"
      )) {
        if (isBadge(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (hit(r.left, r.right, r.top, r.bottom)) {
          return { kind: "라디오/체크박스", detail: el.id || el.type || el.tagName };
        }
      }
      // 3b) 자유입력 input/textarea — 칸 전체가 아니라 실제 글자(값 또는 자리표시자)
      //    폭만 막는다. farm_rules.py처럼 칸은 넓고(658px) 글자는 짧을 때, 빈 칸까지
      //    통째로 막으면 배지를 둘 자리가 아예 없어진다 — 폰트에 맞춰 캔버스로 잰다.
      let measureCtx = null;
      for (const el of document.querySelectorAll("input:not([type=radio]):not([type=checkbox]), textarea")) {
        if (isBadge(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const text = el.value || el.placeholder || "";
        if (!text) continue;
        const cs = getComputedStyle(el);
        measureCtx ??= document.createElement("canvas").getContext("2d");
        measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const textWidth = measureCtx.measureText(text).width;
        const padLeft = parseFloat(cs.paddingLeft) || 0;
        const tl = r.left + padLeft;
        const tr = tl + textWidth;
        if (hit(tl, tr, r.top, r.bottom)) {
          return { kind: "입력칸 글자", detail: text.slice(0, 24) };
        }
      }
      // 4) 칩 — rounded-full + 흰색이 아닌 배경 + 작은 크기(정보를 색으로 담은 알약).
      //    버튼 자체의 흰/거의흰 알약 배경은 "빈 배경"으로 보고 봐준다.
      for (const el of document.querySelectorAll("*")) {
        if (isBadge(el)) continue;
        const cls = el.className;
        if (typeof cls !== "string" || !/rounded-full/.test(cls)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.width > 260 || r.height > 48) continue;
        const bg = getComputedStyle(el).backgroundColor;
        const m = bg && bg.match(/\d+(\.\d+)?/g);
        if (!m) continue;
        const [rr, gg, bb, aa] = m.map(Number);
        if (aa === 0 || (rr > 245 && gg > 245 && bb > 245)) continue; // 투명·거의 흰색
        if (hit(r.left, r.right, r.top, r.bottom)) {
          return { kind: "칩", detail: (el.textContent || "").trim().slice(0, 20) };
        }
      }
      return null;
    },
    { cx: mark.x, cy: mark.y, half: BADGE_HALF }
  );
}

/** marks 전부를 검사해 하나라도 겹치면 배지 번호·겹친 요소를 찍고 종료 코드 1로 끝낸다. */
async function checkMarks(page, file, marks) {
  for (const m of marks) {
    const violation = await findOverlap(page, m);
    if (violation) {
      console.error(
        `[make_guide_captures] 겹침 발견 — ${file} 배지 ${m.n} (x=${Math.round(m.x)},y=${Math.round(
          m.y
        )}) 이(가) ${violation.kind}와 겹칩니다: "${violation.detail}"`
      );
      process.exit(1);
    }
  }
}

/** 네 변 잘림 기계 검사 — 최종 크롭 rect를 스크린샷 찍기 직전 살아있는 페이지에 대고
 *  검사한다(측정 시점과 다를 수 있는 실시간 데이터 — 예: 10초마다 새로고침되는
 *  리더보드 — 를 반영하기 위해 "찍기 직전"이 중요하다).
 *  ① 글자: 크롭 경계에 조금이라도 걸친 텍스트 노드는 전부 위반(가운데를 지나가는
 *     것도 안 된다 — 글자는 통째로 있거나 아예 없어야 한다).
 *  ② 둥근 카드: rounded-xl 이상 + 40px 이상인 요소의 네 모서리 중 1~3개만 크롭 안에
 *     들면(=모서리가 걸리면) 위반. 모서리가 0개(크롭이 곧게 가운데를 지나가는 경우 —
 *     이미 승인된 farm_data.py 같은 코드 박스 중간 자르기)나 4개(완전히 들어있음)는
 *     허용한다. */
async function checkEdgeClipping(page, file, clip) {
  const v = await page.evaluate(
    ({ x, y, width, height }) => {
      const cL = x,
        cR = x + width,
        cT = y,
        cB = y + height;
      const EPS = 0.5;
      const inside = (l, r, t, b) => l >= cL - EPS && r <= cR + EPS && t >= cT - EPS && b <= cB + EPS;
      const outside = (l, r, t, b) => r <= cL + EPS || l >= cR - EPS || b <= cT + EPS || t >= cB - EPS;
      const straddles = (l, r, t, b) => !inside(l, r, t, b) && !outside(l, r, t, b);

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.nodeValue;
        if (!text || !text.trim()) continue;
        const parent = node.parentElement;
        if (!parent) continue;
        const cs = getComputedStyle(parent);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        // 닫힌 <details> 안 글자(예: "코드가 어려우면 버튼으로 만들기" 접힘 상자의
        // 힌트 문단)는 display/visibility가 멀쩡한데도 화면엔 안 보인다 —
        // checkVisibility()가 이런 경우까지 정확히 잡아낸다.
        if (typeof parent.checkVisibility === "function" && !parent.checkVisibility()) continue;
        const pr = parent.getBoundingClientRect();
        if (pr.width <= 2 && pr.height <= 2) continue; // sr-only
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width <= 0 || r.height <= 0) continue;
          if (!straddles(r.left, r.right, r.top, r.bottom)) continue;
          // 전체화면 모달(예: "선생님 확인") 아래 깔린 배경 페이지 글자는 display/visibility가
          // 멀쩡해도 화면엔 안 보인다 — 그 글자 한가운데에서 실제로 맨 위에 뜨는 요소가
          // 이 글자의 조상/자손이 아니면(=다른 불투명한 것에 덮였으면) 안 보이는 것으로 친다.
          const midX = (r.left + r.right) / 2,
            midY = (r.top + r.bottom) / 2;
          if (midX < 0 || midY < 0 || midX > innerWidth || midY > innerHeight) continue;
          const topEl = document.elementFromPoint(midX, midY);
          if (topEl && topEl !== parent && !parent.contains(topEl) && !topEl.contains(parent)) continue;
          return { kind: "글자 줄 걸림", detail: text.trim().slice(0, 30) };
        }
      }

      const cornerInside = (l, r, t, b) =>
        [
          [l, t],
          [r, t],
          [l, b],
          [r, b],
        ].filter(([px, py]) => px >= cL - EPS && px <= cR + EPS && py >= cT - EPS && py <= cB + EPS).length;
      for (const el of document.querySelectorAll("*")) {
        const cls = el.className;
        if (typeof cls !== "string" || !/rounded-(xl|2xl|3xl|full)/.test(cls)) continue;
        const rc = el.getBoundingClientRect();
        if (rc.width < 40 || rc.height < 40) continue; // 카드급만(작은 배지·버튼 제외)
        const l = rc.left,
          r = rc.right,
          t = rc.top,
          b = rc.bottom;
        if (!straddles(l, r, t, b)) continue;
        // 전체화면 모달 아래 깔린 카드도 같은 이유로 제외(위 글자 검사와 동일한 논리) —
        // 카드 한가운데에서 맨 위에 뜨는 요소가 이 카드의 자손/자신이 아니면 안 보인다.
        const midX = (l + r) / 2,
          midY = (t + b) / 2;
        if (midX >= 0 && midY >= 0 && midX <= innerWidth && midY <= innerHeight) {
          const topEl = document.elementFromPoint(midX, midY);
          if (topEl && topEl !== el && !el.contains(topEl)) continue;
        }
        const n = cornerInside(l, r, t, b);
        if (n > 0 && n < 4) {
          return { kind: "둥근 카드 테두리 걸림", detail: cls.slice(0, 40) };
        }
      }
      return null;
    },
    clip
  );
  if (v) {
    console.error(`[make_guide_captures] 네 변 잘림 — ${file}: ${v.kind} "${v.detail}"`);
    process.exit(1);
  }
}

function markBox(m) {
  return { x: m.x - 12, y: m.y - 12, w: 24, h: 24 };
}

function unionRects(rects) {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: x1 - x, h: y1 - y };
}

/** 번호 주석을 얹고, 본문 요소+배지가 전부 들어가게 크롭해 저장한다.
 *  pad: 네 변 공통 여백, 또는 {left,right,top,bottom} 로 변마다 다르게(옆에 잘라내야
 *  할 다른 요소가 바싹 붙어 있을 때 — 예: 헤더의 다른 배지·로고).
 *  minY/maxX/maxY: 그 값을 넘어 번지지 않게 막는 안전판(반대쪽에 통째로 빼야 하는 다른
 *  요소가 있을 때 — 안 막으면 배지 여백만큼 번져 그 요소의 조각이 섞여 보인다). */
async function shoot(
  page,
  file,
  contentRects,
  marks,
  { pad = 16, minY = null, maxX = null, maxY = null } = {}
) {
  const p = typeof pad === "number" ? { left: pad, right: pad, top: pad, bottom: pad } : pad;
  await checkMarks(page, file, marks); // 겹침 기계 검사 — 겹치면 여기서 종료 코드 1
  await annotate(page, marks.map(({ n, ...pt }) => ({ n, ...pt })));
  const all = [...contentRects.filter(Boolean), ...marks.map(markBox)];
  const u = unionRects(all);
  const x0 = Math.max(0, u.x - p.left);
  let y0 = Math.max(0, u.y - p.top);
  if (minY != null) y0 = Math.max(y0, minY);
  let x1 = u.x + u.w + p.right;
  let y1 = u.y + u.h + p.bottom;
  if (maxX != null) x1 = Math.min(x1, maxX);
  if (maxY != null) y1 = Math.min(y1, maxY);
  const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  // 화면(뷰포트) 밖으로 걸친 크롭은 잘린 띠로 찍힌다 — 조용히 쓰지 말고 멈춘다.
  const vp = page.viewportSize();
  if (vp && (y1 > vp.height + 1 || x1 > vp.width + 1)) {
    fail(`${file}: 크롭(${Math.round(x1)}×${Math.round(y1)})이 화면 ${vp.width}×${vp.height} 밖으로 넘칩니다 — 이 캡처의 뷰포트를 키우세요`);
  }
  if (clip.width > 762) {
    console.warn(`[make_guide_captures] ${file}: 크롭 폭 ${clip.width}px — 760px 예산 초과`);
  }
  await checkEdgeClipping(page, file, clip); // 네 변 잘림 기계 검사 — 찍기 직전 실시간 상태로
  await page.screenshot({ path: path.join(OUT_DIR, file), clip });
  console.log(
    `wrote ${path.relative(ROOT, path.join(OUT_DIR, file))}` +
      ` (crop ${Math.round(clip.width)}x${Math.round(clip.height)} css px)`
  );
  return clip;
}

function badgeDivHtml(x, y, n) {
  return (
    `<div style="position:absolute;left:${x - 12}px;top:${y - 12}px;width:24px;height:24px;` +
    `line-height:24px;border-radius:50%;background:#0F4636;color:#fff;` +
    `font:700 13px system-ui,-apple-system,sans-serif;text-align:center;` +
    `box-shadow:0 0 0 2px #fff,0 1px 4px rgba(0,0,0,.45);">${n}</div>`
  );
}

/** 실제 페이지에 배지를 놓을 빈 자리가 없을 때 — PNG 캔버스를 지정한 배경색으로
 *  넓히고, 그 새로 생긴 여백(margins)에 배지를 그린다. coreRect(page 좌표)만 실제
 *  페이지에서 찍고, 결과 PNG를 <img>로 얹은 별도 래퍼 페이지에서 최종 스크린샷을 뜬다
 *  — 이미지 처리 라이브러리 없이 Playwright만으로 캔버스를 늘리는 방법이다.
 *  marks의 x·y는 core 스크린샷을 찍기 전 "page 좌표"로 준다(음수·범위 밖도 된다 —
 *  실제 페이지에는 아무것도 없는 자리이므로 겹침 검사가 자연히 통과한다). */
async function shootWithCanvas(page, file, coreRect, margins, bg, marks) {
  await checkMarks(page, file, marks); // 겹침 기계 검사 — core 밖(여백)에 놓인 배지는 실제 페이지에 아무 요소도 없어 자연히 통과한다
  await checkEdgeClipping(page, file, coreRect); // 네 변 잘림 기계 검사 — core(실제로 페이지에서 찍는 부분)만 대상
  const buf = await page.screenshot({ clip: coreRect });
  const b64 = buf.toString("base64");
  const W = Math.round(coreRect.width + margins.left + margins.right);
  const H = Math.round(coreRect.height + margins.top + margins.bottom);
  const badgesHtml = marks
    .map((m) => badgeDivHtml(m.x - coreRect.x + margins.left, m.y - coreRect.y + margins.top, m.n))
    .join("");
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><style>` +
    `*{margin:0;padding:0;box-sizing:border-box}` +
    `html,body{width:${W}px;height:${H}px;background:${bg};overflow:hidden}` +
    `#wrap{position:relative;width:${W}px;height:${H}px;}` +
    `#wrap img{position:absolute;left:${margins.left}px;top:${margins.top}px;` +
    `width:${coreRect.width}px;height:${coreRect.height}px;}` +
    `</style></head><body><div id="wrap"><img src="data:image/png;base64,${b64}">` +
    `${badgesHtml}</div></body></html>`;
  const wrapper = await page.context().newPage();
  await wrapper.setViewportSize({ width: W, height: H });
  await wrapper.setContent(html);
  await wrapper.waitForLoadState("networkidle"); // data: URI 이미지 디코딩 대기
  await wrapper.screenshot({ path: path.join(OUT_DIR, file) });
  await wrapper.close();
  if (W > 762) console.warn(`[make_guide_captures] ${file}: 크롭 폭 ${W}px — 760px 예산 초과`);
  console.log(`wrote ${path.relative(ROOT, path.join(OUT_DIR, file))} (canvas ${W}x${H} css px, 여백 확장)`);
}

// 인자로 묶음 이름을 주면 그 묶음만 다시 찍는다(예: node scripts/make_guide_captures.mjs cap-auto cap-battle)
const ONLY = process.argv.slice(2);
const want = (name) => ONLY.length === 0 || ONLY.includes(name);
const wantDeck = (name) => ONLY.includes(name); // 덱 그림은 이름을 줄 때만(전체 실행이 덱 파일을 덮어쓰지 않게)
const DECK_DIR = path.join(ROOT, "deck/assets/img");

/** 덱 그림: 내용(rect)을 가운데에 두고 정해진 CSS 크기(w×h)로 잘라 찍는다. 내용이 그 크기를 넘으면 멈춘다 */
async function shootDeck(page, file, rect, w, h) {
  if (rect.w > w || rect.h > h) fail(`${file}: 내용 ${Math.round(rect.w)}×${Math.round(rect.h)} 이 고정 크기 ${w}×${h} 를 넘습니다`);
  const clip = { x: Math.round(rect.x - (w - rect.w) / 2), y: Math.round(rect.y - (h - rect.h) / 2), width: w, height: h };
  const vp = page.viewportSize();
  if (clip.x < 0 || clip.y < 0 || clip.x + w > vp.width || clip.y + h > vp.height) fail(`${file}: 크롭이 화면 ${vp.width}×${vp.height} 밖으로 넘칩니다`);
  await checkEdgeClipping(page, file, clip);
  const out = path.join(DECK_DIR, file);
  await page.screenshot({ path: out, clip, ...(file.endsWith(".jpg") ? { type: "jpeg", quality: 90 } : {}) });
  console.log(`wrote ${path.relative(ROOT, out)} (crop ${w}x${h} css px, 내용 ${Math.round(rect.w)}x${Math.round(rect.h)})`);
}

async function openPage(ctx, url, waitText, timeout = 60_000, viewport = null) {
  const page = await ctx.newPage();
  if (viewport) await page.setViewportSize(viewport); // 같은 컨텍스트(학습한 모델)를 쓰면서 이 화면만 폭을 바꿀 때
  await page.goto(`${BASE_URL}${url}`, { waitUntil: "networkidle" });
  await hideDevIndicator(page);
  if (waitText) await page.waitForFunction((t) => document.body.innerText.includes(t), waitText, { timeout });
  await ready(page);
  return page;
}

async function main() {
  await preflight();
  const browser = await chromium.launch();

  // ── cap-room.png — 방 선택 화면 (방 미배정) ──
  if (want("cap-room")) {
    const ctx = await newCtx(browser, { width: 1440, height: 900 });
    const page = await openPage(ctx, "/control", "스티커");
    const r = await page.evaluate(() => {
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      // 안내문은 가운데 정렬이라 블록 폭이 아니라 글자 범위를 잰다
      const textRect = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const b = range.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const room7 = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "7");
      const grid = document.querySelector(".grid.grid-cols-5");
      const entrySub = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("스티커"));
      const heading = document.querySelector("h1");
      return { room7: rect(room7), grid: rect(grid), entrySub: rect(entrySub), entrySubText: textRect(entrySub), heading: rect(heading) };
    });
    // ① 7번 버튼 왼쪽 위 모서리 바깥 · ② 안내문 글자 바로 왼쪽
    await shoot(page, "cap-room.png", [r.grid, r.entrySub, r.heading], [
      { x: r.room7.x - 6, y: r.room7.y - 6, n: 1 },
      { x: r.entrySubText.x - 24, y: r.entrySubText.y + r.entrySubText.h / 2, n: 2 },
    ]);
    await ctx.close();
  }

  // ── cap-hub-top / cap-hub-progress / cap-hub-bottom — 허브 4/4 ──
  if (want("cap-hub")) {
    const ctx = await newCtx(browser, { width: 1440, height: 1000 });
    await seedRoom(ctx); // 4/4 (R07-W1Y1S1A1)
    const page = await openPage(ctx, "/control", "AI 성능 대결까지");

    // cap-hub-top: 헤더 버튼 줄(선생님 확인 · 마무리 퀴즈 · 언어 토글). 왼쪽 방 배지와 오른쪽 로고는 뺀다.
    //   헤더가 낮아 버튼 위아래에 배지 자리가 없으므로 캔버스 위쪽을 흰 여백으로 늘려 거기에 놓는다.
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const teacherBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("선생님 확인"));
        const langToggle = [...document.querySelectorAll("header button")].find((b) => /전환|English/.test(b.getAttribute("aria-label") || ""));
        const roomBadge = [...document.querySelectorAll("header span")].find((s) => s.textContent.includes("번 방") && s.textContent.includes("esp32"));
        const logo = document.querySelector("header img");
        const header = document.querySelector("header");
        return { teacherBtn: rect(teacherBtn), langToggle: rect(langToggle), roomBadge: rect(roomBadge), logo: rect(logo), header: rect(header) };
      });
      if (!r.teacherBtn || !r.langToggle || !r.roomBadge || !r.logo || !r.header) fail("cap-hub-top: 필요한 요소를 찾지 못했습니다");
      const padLeft = Math.max(2, r.teacherBtn.x - (r.roomBadge.x + r.roomBadge.w) - 3);
      const padRight = Math.max(2, r.logo.x - (r.langToggle.x + r.langToggle.w) - 3);
      const padBottom = Math.max(2, r.header.y + r.header.h - r.teacherBtn.y - r.teacherBtn.h - 2);
      const coreRect = {
        x: r.teacherBtn.x - padLeft,
        y: 0,
        width: r.langToggle.x + r.langToggle.w + padRight - (r.teacherBtn.x - padLeft),
        height: r.teacherBtn.y + r.teacherBtn.h + padBottom,
      };
      await shootWithCanvas(page, "cap-hub-top.png", coreRect, { top: 32, right: 0, bottom: 0, left: 0 }, "#ffffff", [
        { x: r.teacherBtn.x + r.teacherBtn.w / 2, y: -14, n: 3 },
        { x: r.langToggle.x + r.langToggle.w / 2, y: -14, n: 4 },
      ]);
    }

    // cap-hub-progress: 「AI 성능 대결까지 4 / 4」 막대(4/4 여도 허브에는 대결 버튼이 없다, 2026-10-22 운영자)
    {
      const r = await page.evaluate(() => {
        const label = [...document.querySelectorAll("span")].find((s) => s.textContent.trim() === "AI 성능 대결까지");
        const block = label?.parentElement?.parentElement;
        if (!block) return null;
        const b = block.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      });
      if (!r) fail("cap-hub-progress: 필요한 요소를 찾지 못했습니다");
      await shoot(page, "cap-hub-progress.png", [r], [{ ...besideLeft({ x: r.x, y: r.y, w: 0, h: 24 }), n: 1 }]);
    }

    // cap-hub-bottom: 이 방 초기화 · 방별 리더보드 링크(바로 위 데이터베이스 표 네 장 아래에서 자른다)
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const resetBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("이 방 초기화"));
        const leaderboardLink = [...document.querySelectorAll("a")].find((a) => a.textContent.includes("방별 리더보드"));
        const panelsBottom = [...document.querySelectorAll("div")]
          .filter((d) => /STEP\s*\d (끝)?에서/.test(d.textContent) && d.getBoundingClientRect().width < 400)
          .reduce((max, d) => Math.max(max, d.getBoundingClientRect().bottom), 0);
        return { resetBtn: rect(resetBtn), leaderboardLink: rect(leaderboardLink), panelsBottom };
      });
      if (!r.resetBtn || !r.leaderboardLink || !r.panelsBottom) fail("cap-hub-bottom: 필요한 요소를 찾지 못했습니다");
      await shoot(
        page,
        "cap-hub-bottom.png",
        [r.resetBtn, r.leaderboardLink],
        [
          { ...besideLeft(r.resetBtn), n: 5 },
          { x: r.leaderboardLink.x + r.leaderboardLink.w + 16, y: r.leaderboardLink.y + r.leaderboardLink.h / 2, n: 6 },
        ],
        { minY: r.panelsBottom + 6 }
      );
    }
    await ctx.close();
  }

  // ── cap-hub-steps.png — STEP 카드 넷(2×2, 776px). STEP 1~3 연결됨 · STEP 4 다음 ──
  if (want("cap-hub-steps")) {
    const ctx = await newCtx(browser, { width: 776, height: 1400 });
    await seedRoom(ctx, { active: { weather: true, yolo: true, sensor: true } });
    const page = await openPage(ctx, "/control", "AI 성능 대결까지");
    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      // 위 「STEP 4 시작 →」 주 버튼도 같은 주소라, 배지(span.rounded-full)가 있는 카드만 고른다
      const cardOf = (href) => [...document.querySelectorAll(`a[href="${href}"]`)].find((a) => a.querySelector("span.rounded-full"));
      const cards = ["/control/weather", "/control/yolo", "/control/sensor", "/control/auto"].map(cardOf);
      return { cards: cards.map(rect), sensorPill: rect(cards[2]?.querySelector("span.rounded-full")), autoPill: rect(cards[3]?.querySelector("span.rounded-full")) };
    });
    if (r.cards.some((c) => !c) || !r.sensorPill || !r.autoPill) fail("cap-hub-steps: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-hub-steps.png", r.cards, [
      { ...above(r.sensorPill), n: 2 },
      { ...above(r.autoPill), n: 2 },
    ]);
    await ctx.close();
  }

  // ── deck-hub: 덱 4장 허브 4/4(1280px 화면, 위 카드와 STEP 카드 넷) ──
  if (wantDeck("deck-hub")) {
    const ctx = await newCtx(browser, { width: 1280, height: 1000 });
    await seedRoom(ctx); // 4/4 (R07-W1Y1S1A1)
    const page = await openPage(ctx, "/control", "AI 성능 대결까지");
    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const label = [...document.querySelectorAll("span")].find((s) => s.textContent.trim() === "AI 성능 대결까지");
      const top = label?.closest(".rounded-3xl");
      const cardOf = (href) => [...document.querySelectorAll(`a[href="${href}"]`)].find((a) => a.querySelector("span.rounded-full"));
      const cards = ["/control/weather", "/control/yolo", "/control/sensor", "/control/auto"].map((h) => rect(cardOf(h)));
      return { top: rect(top), cards, battleLink: !!document.querySelector('main a[href^="/control/battle"]') };
    });
    if (!r.top || r.cards.some((c) => !c)) fail("deck-hub: 위 카드나 STEP 카드를 찾지 못했습니다");
    if (r.battleLink) fail("deck-hub: 허브에 대결 링크가 보입니다(앱이 바뀌었는지 확인)");
    await shootDeck(page, "app-hub-44.png", unionRects([r.top, ...r.cards]), 1160, 470);
    await ctx.close();
  }

  // ── cap-check-room / cap-check-code — 「선생님 확인」 전체화면(4/4, R07-W1Y1S1A1) ──
  if (want("cap-check")) {
    const ctx = await newCtx(browser, { width: 1440, height: 1000 });
    await seedRoom(ctx);
    const page = await openPage(ctx, "/control", "AI 성능 대결까지");
    await page.click('button:has-text("선생님 확인")');
    await page.waitForSelector('[role="dialog"]');
    await ready(page);
    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const textRect = (el) => {
        if (!el) return null;
        const range = document.createRange();
        range.selectNodeContents(el);
        const b = range.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const heading = [...document.querySelectorAll("p")].find((p) => p.textContent.trim() === "선생님 확인 화면");
      const roomNum = [...document.querySelectorAll("p")].find((p) => /\d+번$/.test(p.textContent.trim()) && p.className.includes("leading-none"));
      const progressCode = [...document.querySelectorAll("p")].find((p) => /^R\d{2}-/.test(p.textContent.trim()));
      // 진행 코드 바로 위 「깊이」 배지 줄(AI 실험 · 퀴즈) — 폭이 넓어 진행 코드 크롭이 이 줄 아래에서 시작하게 잰다
      const depthRow = [...document.querySelectorAll("div")]
        .filter((d) => d.textContent.includes("AI 실험") && d.textContent.includes("퀴즈"))
        .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0];
      const stationCard = document.querySelector('[role="dialog"] .rounded-3xl.min-w-\\[110px\\]');
      return { heading: textRect(heading), roomNumText: textRect(roomNum), progressCode: rect(progressCode), depthRow: rect(depthRow), stationCard: rect(stationCard) };
    });
    if (!r.heading || !r.roomNumText || !r.progressCode || !r.depthRow || !r.stationCard) fail("cap-check: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-check-room.png", [r.heading, r.roomNumText], [{ x: r.roomNumText.x - 30, y: r.roomNumText.y + r.roomNumText.h / 2, n: 1 }], {
      pad: 24,
      maxY: r.stationCard.y - 6,
    });
    await shoot(page, "cap-check-code.png", [r.progressCode], [{ x: r.progressCode.x - 30, y: r.progressCode.y + r.progressCode.h / 2, n: 2 }], {
      pad: 24,
      minY: r.depthRow.y + r.depthRow.h + 6,
    });
    await ctx.close();
  }

  // ── cap-wizard.png — STEP 위저드(센서, 체험 모드, 전원 단계가 잠긴 채) ──
  if (want("cap-wizard")) {
    // 774px: 단계 표시줄과 다음 버튼을 한 크롭(760px)에 담는다(데스크톱 배치 그대로인 sm 이상)
    const ctx = await newCtx(browser, { width: 774, height: 1100 });
    await seedRoom(ctx, { active: { weather: true, yolo: true }, sensorMode: "virtual" });
    const page = await openPage(ctx, "/control/sensor", "체험 모드로 진행 중");
    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const stepList = document.querySelector('nav[aria-label="세부 단계"] ol');
      const nextBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("다음"));
      const readyHint = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("전원을 켜면"));
      const banner = [...document.querySelectorAll("div")].find((d) => d.className.includes("FFF8E7"));
      const subTitle = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("실시간으로 전송해요"));
      return { stepList: rect(stepList), nextBtn: rect(nextBtn), readyHint: rect(readyHint), banner: rect(banner), subTitle: rect(subTitle) };
    });
    if (!r.stepList || !r.nextBtn || !r.readyHint || !r.banner || !r.subTitle) fail("cap-wizard: 필요한 요소를 찾지 못했습니다");
    const nextCluster = unionRects([r.nextBtn, r.readyHint]);
    await shoot(
      page,
      "cap-wizard.png",
      [r.banner, r.stepList, r.nextBtn, r.readyHint],
      [
        { ...above(r.stepList), n: 1 },
        { x: nextCluster.x - 4, y: nextCluster.y - 16, n: 2 },
        { x: r.banner.x + r.banner.w - 30, y: r.banner.y, n: 3 }, // 배너 왼쪽 위에는 아이콘이 있다
      ],
      { pad: 16, minY: r.subTitle.y + r.subTitle.h + 4 }
    );
    await ctx.close();
  }

  // ── cap-sensor-sql.png — STEP 3 SQL 칸에 SELECT 세 줄 + 결과 표(체험 모드 ④, 로컬 실행) ──
  if (want("cap-sensor-sql")) {
    const ctx = await newCtx(browser, { width: 784, height: 2000 });
    const readings = [58, 61, 63, 60, 59, 62].map((hum, i) => ({
      id: i + 1,
      created_at: ago(60 - i * 10),
      device_id: "esp32-07",
      temp: 24.1 + i * 0.1,
      hum,
      soil: 44 - i,
    }));
    await seedRoom(ctx, {
      active: { weather: true, yolo: true, sensor: true },
      sensorMode: "virtual",
      extra: { sensor_readings: readings },
      keys: { "dg_wizard:sensor:7:virtual": JSON.stringify({ i: 3, done: ["power", "measure", "detective"] }) },
    });
    const page = await openPage(ctx, "/control/sensor", "내 데이터 SQL로 조회하기");
    const SQL = "SELECT hum, soil, created_at\nFROM public.sensor_readings WHERE device_id = 'esp32-07'\nORDER BY created_at DESC LIMIT 5;";
    await page.locator("#select-sql-input").fill(SQL);
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes("개 행을 찾았어요"));
    await ready(page);
    const r = await page.evaluate(() => {
      const ta = document.getElementById("select-sql-input");
      const card = ta?.closest(".bg-bg-card");
      const table = card?.nextElementSibling;
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      return card && table ? { card: rect(card), table: rect(table) } : null;
    });
    if (!r) fail("cap-sensor-sql: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-sensor-sql.png", [r.card, r.table], [], { pad: 12 });
    await ctx.close();
  }

  // ── cap-yolo-modes / cap-yolo-camera / cap-battle — 견본으로 학습한 두 모델로 한 컨텍스트에서 이어 간다 ──
  //   3/4(STEP 2만 아직)에서 시작 → 잎 ⑩ 카메라 판정(잎 모델) → 딸기 ⑥ 카메라 판정(딸기 모델)으로 STEP 2 완료(4/4) → AI 성능 대결
  if (want("cap-yolo") || want("cap-battle") || want("cap-tune") || wantDeck("deck-battle") || wantDeck("deck-modes") || wantDeck("deck-camera")) {
    const ctx = await newCtx(browser, { width: 784, height: 2200 });
    await seedRoom(ctx, {
      active: { weather: true, sensor: true, auto: true },
      keep: true,
      keys: {
        "dg_yolo_task:7": "leaf",
        "dg_wizard:yolo:7": JSON.stringify({ i: 9, done: [] }), // 잎 ⑩ 카메라 판정
        "dg_wizard:yolo:7:ripeness": JSON.stringify({ i: 5, done: [] }), // 딸기 ⑥ 카메라 판정
        dg_room_tokens: JSON.stringify({ [ROOM]: `v1.${ROOM}.${today()}.capture-not-signed` }),
      },
    });
    const { camSample } = await trainModels(ctx);
    await fakeWebcam(ctx, camSample.leaf); // 이 뒤에 여는 화면부터 적용된다
    console.log(`[make_guide_captures] 웹캠 대역 사진: 잎 ${camSample.leaf} · 딸기 ${camSample.ripeness}`);

    const page = await openPage(ctx, "/control/yolo", "웹캠 한 장을 잎 모델이 판정해요", 120_000);
    page.on("dialog", (d) => d.accept());
    await page.waitForFunction(
      () => ["leaf", "ripeness"].every((m) => /^모델 [\d.]+%$/.test(document.getElementById(`model-status-${m}`)?.textContent ?? "")),
      null,
      { timeout: 60_000 }
    );
    const modesLoc = page.locator('[role="group"][aria-label="학습 모드"]');
    if (want("cap-yolo")) await shoot(page, "cap-yolo-modes.png", [await rectOf(modesLoc)], [], { pad: 12 });
    if (wantDeck("deck-modes")) {
      await page.setViewportSize({ width: 1280, height: 1400 });
      await ready(page);
      const r = await rectOf(modesLoc);
      await shootDeck(page, "app-mode-buttons.png", r, 1136, Math.max(51, Math.ceil(r.h))); // 덱 그림 2272×102
      await page.setViewportSize({ width: 784, height: 2200 });
    }
    /** 지금 모드의 카메라 판정 한 번 — doneText 가 뜰 때까지 기다린다 */
    const judge = async (doneText) => {
      const camOn = page.getByRole("button", { name: "웹캠 켜기" });
      if (await camOn.count()) await camOn.click();
      const shootBtn = page.getByRole("button", { name: "촬영 · 판정" });
      await shootBtn.waitFor();
      await page.waitForFunction(() => {
        const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("촬영 · 판정"));
        return b && !b.disabled;
      }, null, { timeout: 60_000 });
      await page.waitForTimeout(500); // 바꾼 웹캠 사진이 화면에 그려진 뒤
      await shootBtn.click();
      await page.waitForFunction((t) => document.body.innerText.includes(t), doneText, { timeout: 60_000 });
    };
    await judge("잎 질병 모드를 마쳤어요.");
    await page.getByRole("button", { name: "딸기 익음 모드도 해 보기(선택)" }).click();
    await page.waitForFunction(() => document.body.innerText.includes("웹캠 한 장을 딸기 모델이 판정해요"), null, { timeout: 60_000 });
    await page.evaluate((src) => (window.__camSrc = src), camSample.ripeness);
    await judge("딸기 익음 모드를 마쳤어요.");
    await page.waitForTimeout(800);
    await ready(page);
    if (want("cap-yolo")) {
      // 판정 결과 카드(딸기 모델)와 camera_frames 표 — 오른쪽 단(좁은 화면에서는 아래)
      const r = await page.evaluate(() => {
        const col = document.querySelector('dl[aria-live="polite"]')?.closest(".bg-bg-card")?.parentElement;
        if (!col) return null;
        const b = col.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      });
      if (!r) fail("cap-yolo-camera: 필요한 요소를 찾지 못했습니다");
      await shoot(page, "cap-yolo-camera.png", [r], [], { pad: 12 });
    }

    // deck-camera: 같은 화면을 1280px 로 넓혀 단계 제목 · 웹캠 · 결과 · camera_frames · 「STEP 2를 마쳤어요.」 를 1200×625 에 담는다
    //   (단계 표시줄과 완료 상자 사이가 625 보다 좁아, 완료 상자를 통째로 넣고 남는 높이는 위아래로 나눈다)
    if (wantDeck("deck-camera")) {
      await page.setViewportSize({ width: 1280, height: 1400 });
      await page.waitForTimeout(400);
      await ready(page);
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const h2 = [...document.querySelectorAll("section h2")].find((h) => h.textContent.trim() === "카메라로 판정하기");
        const head = h2?.parentElement;
        const grid = document.querySelector('dl[aria-live="polite"]')?.closest(".grid");
        const done = [...document.querySelectorAll('p[role="status"]')].find((p) => p.textContent.includes("STEP 2를 마쳤어요."));
        const nav = document.querySelector('nav[aria-label="세부 단계"]');
        return { head: rect(head), grid: rect(grid), done: rect(done), nav: rect(nav) };
      });
      if (!r.head || !r.grid || !r.done || !r.nav) fail("deck-camera: 단계 제목·판정 칸·완료 상자를 찾지 못했습니다");
      const W = 1200, H = 625;
      const u = unionRects([r.head, r.grid, r.done]);
      const clip = { x: Math.round(u.x - (W - u.w) / 2), y: Math.round(u.y - (H - u.h) / 2), width: W, height: H };
      if (u.h > H - 4 || clip.y < r.nav.y + r.nav.h) fail(`deck-camera: 내용 높이 ${Math.round(u.h)} 이 ${H} 에 들지 않습니다`);
      await checkEdgeClipping(page, "app-camera-judge.jpg", clip);
      await page.screenshot({ path: path.join(DECK_DIR, "app-camera-judge.jpg"), clip, type: "jpeg", quality: 90 });
      console.log(`wrote deck/assets/img/app-camera-judge.jpg (crop ${W}x${H} css px, 내용 ${Math.round(u.w)}x${Math.round(u.h)})`);
      await page.setViewportSize({ width: 784, height: 2200 });
    }

    if (want("cap-battle")) {
      const bp = await openPage(ctx, "/control/battle", "딸기 모델 · 준비됨", 60_000);
      await bp.waitForFunction(() => document.body.innerText.includes("잎 모델 · 준비됨"));
      await bp.getByRole("button", { name: "대결 시작" }).click();
      await bp.waitForFunction(() => [...document.querySelectorAll('[role="status"]')].some((s) => /점 \/ 100점/.test(s.textContent)), null, { timeout: 180_000 });
      await bp.waitForFunction(() => /우리 방 최고/.test(document.body.innerText), null, { timeout: 30_000 });
      await bp.waitForTimeout(800);
      await ready(bp);
      const r = await bp.evaluate(() => {
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const start = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("다시 도전"));
        const bar = start?.closest(".rounded-2xl");
        const status = [...document.querySelectorAll('[role="status"]')].find((s) => /점 \/ 100점/.test(s.textContent));
        const h2 = [...document.querySelectorAll("h2")].find((h) => h.textContent.trim() === "잎 시험지");
        const items = h2 ? [...h2.parentElement.querySelectorAll("li")] : [];
        const firstTop = items[0]?.getBoundingClientRect().top;
        const row1 = items.filter((li) => Math.abs(li.getBoundingClientRect().top - firstTop) < 2);
        const row2 = items.find((li) => li.getBoundingClientRect().top > firstTop + 2);
        return bar && status && h2 && row1.length
          ? { bar: rect(bar), status: rect(status), h2: rect(h2), row1: row1.map(rect), row2Top: row2 ? row2.getBoundingClientRect().top : null }
          : null;
      });
      if (!r) fail("cap-battle: 필요한 요소를 찾지 못했습니다");
      await shoot(bp, "cap-battle.png", [r.bar, r.status, r.h2, ...r.row1], [], {
        pad: 16,
        ...(r.row2Top ? { maxY: r.row2Top - 4 } : {}),
      });
    }

    // deck-battle: 같은 모델로 1280px 화면에서 한 번 더 채점(채점은 화면 예시 응답, 같은 모델이라 같은 점수)
    if (wantDeck("deck-battle")) {
      const bp = await openPage(ctx, "/control/battle", "딸기 모델 · 준비됨", 60_000, { width: 1280, height: 1600 });
      await bp.waitForFunction(() => document.body.innerText.includes("잎 모델 · 준비됨"));
      await bp.getByRole("button", { name: "대결 시작" }).click();
      await bp.waitForFunction(() => [...document.querySelectorAll('[role="status"]')].some((s) => /점 \/ 100점/.test(s.textContent)), null, { timeout: 180_000 });
      await bp.waitForFunction(() => /우리 방 최고/.test(document.body.innerText), null, { timeout: 30_000 });
      await bp.waitForTimeout(800);
      await ready(bp);
      const r = await bp.evaluate(() => {
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const status = [...document.querySelectorAll('[role="status"]')].find((s) => /점 \/ 100점/.test(s.textContent));
        const h2 = [...document.querySelectorAll("h2")].find((h) => h.textContent.trim() === "잎 시험지");
        const items = h2 ? [...h2.parentElement.querySelectorAll("li")] : [];
        const top = items[0]?.getBoundingClientRect().top;
        const row1 = items.filter((li) => Math.abs(li.getBoundingClientRect().top - top) < 2);
        const section = status?.closest("section");
        return status && row1.length === 5 && section ? { status: rect(status), row1: row1.map(rect), section: rect(section), text: status.innerText.replace(/\s+/g, " ") } : null;
      });
      if (!r) fail("deck-battle: 점수 카드나 잎 시험지 첫 줄 다섯 장을 찾지 못했습니다");
      console.log(`[make_guide_captures] deck-battle: ${r.text}`);
      // 가로는 대결 칸(section) 양옆 32px까지(1136 + 64 = 1200), 세로는 점수 카드 위 ~ 첫 줄 아래
      const u = unionRects([r.status, ...r.row1]);
      await shootDeck(bp, "app-battle.jpg", { x: r.section.x, y: u.y, w: r.section.w, h: u.h }, 1200, 600);
    }

    // cap-tune: 들어오면 저장된 STEP 2 모델을 평가 사진으로 채점해 1회차로 남긴다(학습·채점은 브라우저 안, 서버 쓰기 없음).
    //   1024px 두 단(설정 · 결과)으로 찍는다. 잎 탭(처음 탭)
    if (want("cap-tune")) {
      const tp = await openPage(ctx, "/control/battle/tune", "판단보류 기준 신뢰도", 60_000, { width: 1024, height: 2000 });
      await tp.waitForFunction(() => /검토 기록/.test(document.body.innerText) && /STEP 2 모델/.test(document.body.innerText), null, { timeout: 180_000 });
      await tp.waitForTimeout(800);
      await ready(tp);
      const r = await tp.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const textRect = (el) => {
          if (!el) return null;
          const range = document.createRange();
          range.selectNodeContents(el);
          const b = range.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const shown = (el) => el.checkVisibility();
        const h1 = [...document.querySelectorAll("h1")].find((h) => h.textContent.includes("내 AI 성능 검토하기"));
        const settings = [...document.querySelectorAll("h2")].find((h) => h.textContent.trim() === "설정" && shown(h));
        const lab = settings?.closest("section")?.parentElement;
        const trainBtn = lab && [...lab.querySelectorAll("button")].find((b) => b.textContent.includes("다시 학습하고 평가하기"));
        const score = lab && [...lab.querySelectorAll("p")].find((p) => /점 \/ 100점$/.test(p.textContent.trim()));
        const logH2 = lab && [...lab.querySelectorAll("h2")].find((h) => h.textContent.trim() === "검토 기록");
        return {
          head: rect(h1?.closest(".rounded-3xl")),
          timer: rect(document.querySelector('[role="timer"]')),
          tabs: rect(document.querySelector('[role="tablist"]')),
          lab: rect(lab),
          trainBtn: rect(trainBtn),
          score: textRect(score),
          logH2: textRect(logH2),
          scoreText: score?.textContent.trim(),
          rows: lab ? lab.querySelectorAll("tbody tr").length : 0,
        };
      });
      if (!r.head || !r.timer || !r.tabs || !r.lab || !r.trainBtn || !r.score || !r.logH2) fail("cap-tune: 필요한 요소를 찾지 못했습니다");
      console.log(`[make_guide_captures] cap-tune: 대결에 쓰는 모델 ${r.scoreText} · 검토 기록 ${r.rows}줄`);
      await shoot(tp, "cap-tune.png", [r.head, r.tabs, r.lab], [
        { ...above(r.timer), n: 1 },
        { x: r.tabs.x + r.tabs.w + 22, y: r.tabs.y + r.tabs.h / 2, n: 2 },
        { ...above(r.trainBtn), n: 3 },
        { x: r.score.x + r.score.w + 22, y: r.score.y + r.score.h / 2, n: 4 },
        { x: r.logH2.x + r.logH2.w + 22, y: r.logH2.y + r.logH2.h / 2, n: 5 },
      ]);
    }
    await ctx.close();
  }

  // ── cap-yolo-steps(③ 세 묶음 · ⑤ 지표) · deck-exp4 · deck-lr01 — 앱 화면을 실제로 눌러 잎 ①~⑤, 딸기 ①~⑤ 를 지난다 ──
  //   잎: 견본 200장 → 내 사진(건강한 잎 4장, 웹캠 대역은 견본) → ③ → ④ epochs 15 · 30 · 5 · 15 → ⑤
  //   딸기: 견본 300장 → 내 사진(단계마다 2장) → ③ → ④ learningRate 0.1 → 0.001 → ⑤
  //   ⑤ 의 리더보드 올리기(POST /api/score)는 guard 가 끊는다
  if (want("cap-yolo-steps") || wantDeck("deck-exp4") || wantDeck("deck-lr01")) {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "public/train-samples/manifest.json"), "utf8"));
    const sample = (key) => `/train-samples/${key}/${manifest[key][0]}`;
    const ctx = await newCtx(browser, { width: 784, height: 3400 });
    await seedRoom(ctx, { active: { weather: true, sensor: true, auto: true }, keys: { "dg_yolo_task:7": "leaf" } });
    await fakeWebcam(ctx, sample("healthy"));
    const page = await openPage(ctx, "/control/yolo", "AI 준비 완료", 120_000);
    page.on("dialog", (d) => d.accept());
    const next = page.getByRole("button", { name: "다음 ›" });
    const heading = (t) => page.getByRole("heading", { name: t, exact: true }).waitFor({ timeout: 60_000 });
    const textGone = (t, timeout = 300_000) => page.waitForFunction((t) => !document.body.innerText.includes(t), t, { timeout });
    const loadAll = async (names) => {
      for (const name of names) {
        const btn = page.getByRole("button", { name: `${name} 견본 불러오기`, exact: true });
        await page.waitForFunction((n) => !document.querySelector(`button[aria-label="${n} 견본 불러오기"]`)?.disabled, name, { timeout: 120_000 });
        await btn.click();
        await page.waitForFunction(
          (n) => {
            const id = document.querySelector(`button[aria-label="${n} 견본 불러오기"]`)?.getAttribute("aria-describedby");
            return !!id && (document.getElementById(id)?.textContent ?? "").includes("견본 불러오기 완료");
          },
          name,
          { timeout: 600_000 }
        );
      }
      await next.click();
    };
    const shots = async (plan) => {
      await heading("웹캠으로 내 데이터 만들기");
      await page.getByRole("button", { name: "웹캠 켜기" }).click();
      for (const [name, key, n] of plan) {
        await page.evaluate((src) => (window.__camSrc = src), sample(key));
        await page.waitForTimeout(400);
        const btn = page.getByRole("button", { name: new RegExp(`${name}으로 캡처$`) });
        for (let i = 1; i <= n; i++) {
          await page.waitForFunction((n) => [...document.querySelectorAll("button")].some((b) => b.textContent.endsWith(`${n}으로 캡처`) && !b.disabled), name, { timeout: 60_000 });
          await btn.click();
          await page.waitForFunction((t) => document.body.innerText.includes(t), `${name} ${i}/${n}`, { timeout: 60_000 });
        }
      }
      await next.click();
    };
    /** ④ 코드 셀로 한 번 학습 — 「학습 중…」이 떴다 사라질 때까지 */
    const trainOnce = async (epochs, learningRate) => {
      await page.locator("#yolo-config-cell").fill(`config = {"epochs": ${epochs}, "learning_rate": ${learningRate}}`);
      await page.locator("#yolo-config-cell").blur();
      await page.getByRole("button", { name: /^(다시 )?실행$/ }).click();
      await page.waitForFunction(() => document.body.innerText.includes("학습 중…"), null, { timeout: 60_000 });
      await textGone("학습 중…");
      await page.waitForTimeout(600);
    };
    const grade = async () => {
      await next.click();
      await heading("시험 평가(홀드아웃)");
      await page.getByRole("button", { name: "시험 채점 시작" }).click();
      await page.getByRole("button", { name: "다시 채점하기" }).waitFor({ timeout: 120_000 });
      await page.waitForTimeout(600);
      await ready(page);
    };
    /** ⑤ 시험 정확도 줄부터 지표 줄 아래 설명까지 */
    const shootEval = async (file) => {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const acc = [...document.querySelectorAll("p")].find((p) => /^시험 정확도 [\d.]+%$/.test(p.textContent.trim()));
        const row = [...document.querySelectorAll("span")].find((s) => s.textContent.trim().startsWith("재현율"))?.parentElement;
        const last = row?.nextElementSibling;
        return acc && row && last ? { top: rect(acc.parentElement), last: rect(last), text: `${acc.textContent.trim()} · ${row.innerText.replace(/\s+/g, " ")}` } : null;
      });
      if (!r) fail(`${file}: 시험 정확도 줄이나 지표 줄을 찾지 못했습니다`);
      console.log(`[make_guide_captures] ${file}: ${r.text}`);
      await shoot(page, file, [r.top, r.last], [], { pad: 12 });
    };

    // 잎
    await loadAll(["건강한 잎", "병해 잎"]);
    await shots([["건강한 잎", "healthy", 4]]);
    await heading("시험 문제 고르기");
    await ready(page);
    if (want("cap-yolo-steps")) {
      const r = await page.evaluate(() => {
        const card = [...document.querySelectorAll("p")].find((p) => p.textContent.startsWith("학습 사진으로 공부하고"))?.closest(".bg-bg-card");
        if (!card) return null;
        const b = card.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height, text: card.innerText.split("\n").slice(0, 3).join(" · ") };
      });
      if (!r) fail("cap-yolo-split: 세 묶음 띠를 찾지 못했습니다");
      console.log(`[make_guide_captures] cap-yolo-split: ${r.text}`);
      await shoot(page, "cap-yolo-split.png", [r], [], { pad: 12 });
    }
    await next.click();
    await heading("학습");
    // 덱 15-a 노트가 짚는 판(훈련 loss 최저 배지와 검증 정확도 최고 배지가 다른 줄)이 나올 때까지 기록을 지우고 다시(최대 5번)
    for (let t = 1; t <= 5; t++) {
      for (const ep of [15, 30, 5]) await trainOnce(ep, 0.001);
      if (!wantDeck("deck-exp4") || (await page.getByText("훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높지는 않았어요.", { exact: false }).count())) {
        console.log(`[make_guide_captures] 실험 ④ 기록표: ${t}번째 세 판`);
        break;
      }
      if (t === 5) console.warn("[make_guide_captures] 실험 ④: 5번 모두 최저 loss 판이 검증 최고였습니다. 마지막 판을 찍습니다");
      else await page.getByRole("button", { name: "기록 지우기" }).click(); // 확인창은 dialog 처리기가 받는다
    }
    if (wantDeck("deck-exp4")) {
      await page.setViewportSize({ width: 1280, height: 3000 });
      await page.waitForTimeout(400);
      await ready(page);
      const r = await page.evaluate(() => {
        const card = [...document.querySelectorAll("h3")].find((h) => h.textContent.trim() === "실험 ④ · 설정 바꿔 보기")?.closest(".bg-bg-card");
        if (!card) return null;
        const b = card.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height, text: card.innerText.replace(/\s+/g, " ") };
      });
      if (!r) fail("deck-exp4: 실험 ④ 카드를 찾지 못했습니다");
      console.log(`[make_guide_captures] deck-exp4: ${r.text}`);
      await shootDeck(page, "demo-15a-exp4-table.png", r, Math.ceil(r.w), Math.ceil(r.h));
      await page.setViewportSize({ width: 784, height: 3400 });
    }
    await trainOnce(15, 0.001); // ⑤ 는 기본 설정 모델로
    await grade();
    if (want("cap-yolo-steps")) await shootEval("cap-yolo-eval.png");

    // 딸기
    await page.getByRole("button", { name: "딸기 익음 (3단계)", exact: true }).click();
    await heading("견본 데이터 불러오기");
    await loadAll(["덜 익음", "반쯤 익음", "다 익음"]);
    await shots([["덜 익음", "unripe", 2], ["반쯤 익음", "half", 2], ["다 익음", "ripe", 2]]);
    await heading("시험 문제 고르기");
    await next.click();
    await heading("학습");
    await trainOnce(15, 0.1);
    if (wantDeck("deck-lr01")) {
      await page.setViewportSize({ width: 1280, height: 3000 });
      await page.waitForTimeout(400);
      await ready(page);
      const r = await page.evaluate(() => {
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const stats = [...document.querySelectorAll("p")].find((p) => p.className.includes("text-4xl"))?.parentElement?.parentElement;
        const charts = stats?.nextElementSibling?.nextElementSibling?.nextElementSibling;
        const log = charts?.nextElementSibling; // epoch 기록 — 크롭 아래 여백이 이 줄에 걸리지 않게
        // 기록 칸은 맨 아래로 스크롤돼 있어 위로 밀려 가려진 줄이 곡선 바로 아래 걸친다 — 맨 위로 돌려 가려진 줄을 칸 아래로 보낸다
        if (log) for (const el of [log, ...log.querySelectorAll("*")]) if (el.scrollHeight > el.clientHeight + 1) el.scrollTop = 0;
        return stats && charts && log ? { stats: rect(stats), charts: rect(charts), gap: log.getBoundingClientRect().top - charts.getBoundingClientRect().bottom, text: stats.innerText.replace(/\s+/g, " ") } : null;
      });
      if (!r) fail("deck-lr01: 학습 숫자 줄이나 곡선을 찾지 못했습니다");
      console.log(`[make_guide_captures] deck-lr01: ${r.text}`);
      const u = unionRects([r.stats, r.charts]);
      const m = Math.max(0, Math.min(16, Math.floor(r.gap) - 1));
      await shootDeck(page, "demo-40c-lr01.png", u, Math.ceil(u.w) + 32, Math.ceil(u.h) + 2 * m);
      await page.setViewportSize({ width: 784, height: 3400 });
    }
    await trainOnce(15, 0.001);
    await grade();
    if (want("cap-yolo-steps")) await shootEval("cap-yolo-eval-ripe.png");
    await ctx.close();
  }

  // ── deck-step2: 덱 02장 STEP 2 카드 그림 — 12번 방 STEP 2 ① 첫 화면(1160×790, DPR 1.5 → 1740×1185) ──
  if (wantDeck("deck-step2")) {
    const ctx = await newCtx(browser, { width: 1160, height: 790 }, { dsf: 1.5 });
    await seedRoom(ctx, { room: "12", active: {} });
    const page = await openPage(ctx, "/control/yolo", "AI 준비 완료", 120_000);
    await page.screenshot({ path: path.join(DECK_DIR, "app-step2.png") });
    console.log("wrote deck/assets/img/app-step2.png (1160x790 css px, DPR 1.5)");
    await ctx.close();
  }

  // ── cap-room-code.png — AI 성능 대결 위 자리 코드 칸(숫자만 넣고 누르지 않는다) ──
  if (want("cap-room-code")) {
    const ctx = await newCtx(browser, { width: 776, height: 1400 });
    await seedRoom(ctx);
    const page = await openPage(ctx, "/control/battle", "자리 코드");
    await page.locator("#cap-code input").fill(CODES[Number(ROOM) - 1]);
    await page.locator("#cap-code input").blur();
    await page.waitForFunction(() => !document.querySelector("#cap-code button[type=submit]")?.disabled);
    await page.waitForTimeout(400); // 버튼 색 전환이 끝난 뒤
    await ready(page);
    await shoot(page, "cap-room-code.png", [await rectOf(page.locator("#cap-code"))], [], { pad: 16 });
    await ctx.close();
  }

  // ── cap-battle-intro.png: STEP 4 「AI 성능 대결 →」이 여는 규칙 화면(4/4, 제한 시간은 예시 5분) ──
  if (want("cap-battle-intro")) {
    const ctx = await newCtx(browser, { width: 776, height: 1400 });
    await seedRoom(ctx);
    const page = await openPage(ctx, "/control/battle/intro", "대결 시작하기");
    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const card = document.querySelector("h1")?.closest(".rounded-3xl");
      const link = (href) => document.querySelector(`main a[href="${href}"]`);
      return { card: rect(card), rules: rect(card?.querySelector("dl")), tune: rect(link("/control/battle/tune")), battle: rect(link("/control/battle")) };
    });
    if (!r.card || !r.rules || !r.tune || !r.battle) fail("cap-battle-intro: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-battle-intro.png", [r.card], [
      { ...besideLeft({ ...r.rules, h: 40 }), x: r.rules.x - 16, n: 1 },
      { ...above(r.tune), n: 2 },
      { ...above(r.battle), n: 3 },
    ]);
    await ctx.close();
  }

  // ── cap-auto.png — STEP 4 미니 캡스톤 자동화(실물 모드 화면 예시: 교실 불 끈 뒤, 흙 수분 기준을 50으로 옮긴 채 저장 전) ──
  if (want("cap-auto")) {
    const ctx = await newCtx(browser, { width: 800, height: 1600 });
    await seedRoom(ctx, { active: { weather: true, yolo: true, sensor: true } });
    const page = await openPage(ctx, "/control/auto", "보드: 자동화 켜짐");
    await page.locator('input[type="range"][aria-label="흙 수분 기준값"]').fill("50");
    await page.waitForFunction(() => document.body.innerText.includes("흙 수분이 50%보다 낮으면"));
    await page.locator('input[type="range"][aria-label="흙 수분 기준값"]').blur();
    await page.waitForTimeout(2500); // 2초마다 다시 읽는 값이 한 번 더 들어온 뒤
    await ready(page);
    const r = await page.evaluate(() => {
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const rules = document.querySelector('section[aria-label="자동화 규칙"]');
      const sw = document.querySelector('button[role="switch"]')?.parentElement;
      return rules && sw ? { rules: rect(rules), sw: rect(sw) } : null;
    });
    if (!r) fail("cap-auto: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-auto.png", [r.rules, r.sw], [], { pad: 12 });
    await ctx.close();
  }

  // ── cap-teacher-*.png — /teacher (776px: 칸들이 한 단으로 쌓여 760px 안에 든다) ──
  if (want("cap-teacher")) {
    const ctx = await newCtx(browser, { width: 776, height: 4200 });
    const page = await openPage(ctx, "/teacher", "방이 기록을 올렸어요", 30_000);
    await page.waitForFunction(() => /보드 응답 \d+대/.test(document.body.innerText));
    await page.waitForTimeout(600);
    const sectionOf = (title) =>
      page.evaluate((title) => {
        const h = [...document.querySelectorAll("h2")].find((x) => x.textContent.trim() === title);
        const s = h?.closest("section");
        if (!s) return null;
        const b = s.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      }, title);

    const boards = await sectionOf("보드 현황");
    if (!boards) fail("cap-teacher-boards: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-teacher-boards.png", [boards], [], { pad: 12 });

    // 리더보드: ① 표 ② 「N개 방이 기록을 올렸어요」 줄
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const textRect = (el) => {
          if (!el) return null;
          const range = document.createRange();
          range.selectNodeContents(el);
          const b = range.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const table = document.querySelector("table");
        const roomsPosted = [...document.querySelectorAll("p")].find((e) => /^\d+개 방 중 \d+개 방이 기록을 올렸어요/.test(e.textContent.trim()));
        const lastUpdated = [...document.querySelectorAll("p")].find((e) => /^마지막 갱신/.test(e.textContent.trim()));
        const outer = table?.closest("section");
        return { table: rect(table), roomsPosted: textRect(roomsPosted), lastUpdated: textRect(lastUpdated), outer: rect(outer) };
      });
      if (!r.table || !r.roomsPosted || !r.lastUpdated || !r.outer) fail("cap-teacher-table: 필요한 요소를 찾지 못했습니다");
      await shoot(
        page,
        "cap-teacher-table.png",
        [r.table, r.roomsPosted, r.lastUpdated],
        [
          { x: r.table.x - 18, y: r.table.y + 20, n: 1 },
          { ...besideLeft(r.roomsPosted), n: 2 },
        ],
        { pad: { left: 40, right: 16, top: 16, bottom: 16 }, minY: r.outer.y + 2 }
      );
    }

    // 칸 위쪽(제목 · 설명 · 두 버튼)만. 같은 칸 아래 검토 제한 시간은 cap-teacher-tune-limit 이 따로 찍는다
    //   (칸 안쪽만 잘라 둥근 모서리는 걸리지 않는다)
    const battle = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const h2 = [...document.querySelectorAll("h2")].find((x) => x.textContent.trim() === "AI 성능 대결");
      const s = h2?.closest("section");
      const links = s?.querySelector('a[href="/teacher/codes"]')?.parentElement;
      return h2 && links ? [rect(h2), rect(h2.nextElementSibling), rect(links)] : null;
    });
    if (!battle) fail("cap-teacher-battle: 필요한 요소를 찾지 못했습니다");
    await shoot(page, "cap-teacher-battle.png", battle, [], { pad: 12 });

    // 「내 AI 성능 검토하기 제한 시간」(AI 성능 대결 칸 안). 비밀번호는 넣지 않고 저장도 누르지 않는다
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const h3 = [...document.querySelectorAll("h3")].find((h) => h.textContent.includes("내 AI 성능 검토하기 제한 시간"));
        const panel = h3?.closest(".rounded-2xl");
        const save = panel && [...panel.querySelectorAll("button[type=submit]")][0];
        return { panel: rect(panel), radios: rect(panel?.querySelector('[role="group"]')), pin: rect(panel?.querySelector('input[type="password"]')), save: rect(save) };
      });
      if (!r.panel || !r.radios || !r.pin || !r.save) fail("cap-teacher-tune-limit: 필요한 요소를 찾지 못했습니다");
      await shoot(page, "cap-teacher-tune-limit.png", [r.panel], [
        { x: r.radios.x + r.radios.w / 2, y: r.radios.y + r.radios.h + 18, n: 1 },
        { x: r.pin.x + r.pin.w / 2, y: r.pin.y + r.pin.h + 18, n: 2 },
        { x: r.save.x + r.save.w / 2, y: r.save.y + r.save.h + 18, n: 3 },
      ], { pad: 12 });
    }

    const measure = () =>
      page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const textRect = (el) => {
          if (!el) return null;
          const range = document.createRange();
          range.selectNodeContents(el);
          const b = range.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const smallestWith = (needles) =>
          [...document.querySelectorAll("section, div")]
            .filter((d) => needles.every((s) => d.textContent.includes(s)))
            .sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height)[0] ?? null;
        const resetHeading = [...document.querySelectorAll("h2,h3")].find((h) => h.textContent.includes("실습 데이터 초기화"));
        const localHeading = [...document.querySelectorAll("h2,h3")].find((h) => h.textContent.includes("이 PC 정리"));
        return {
          resetWrap: rect(smallestWith(["실습 데이터 초기화", "초기화 실행"])),
          localWrap: rect(smallestWith(["이 PC 정리", "방 배정 다시 하기"])),
          resetHeading: textRect(resetHeading),
          localHeading: textRect(localHeading),
        };
      });
    {
      const r = await measure();
      if (!r.resetWrap || !r.resetHeading) fail("cap-teacher-reset: 필요한 요소를 찾지 못했습니다");
      await shoot(page, "cap-teacher-reset.png", [r.resetWrap], [{ ...besideLeft(r.resetHeading), n: 3 }]);
    }
    {
      const r = await measure();
      if (!r.localWrap || !r.localHeading) fail("cap-teacher-local: 필요한 요소를 찾지 못했습니다");
      await shoot(page, "cap-teacher-local.png", [r.localWrap], [{ ...besideLeft(r.localHeading), n: 4 }]);
    }
    await ctx.close();
  }

  // ── cap-teacher-codes.png — 자리 코드표(비밀번호는 넣지 않고 폼을 바로 낸다. 코드는 화면 예시 응답) ──
  if (want("cap-teacher-codes")) {
    const ctx = await newCtx(browser, { width: 776, height: 1600 });
    const page = await openPage(ctx, "/teacher/codes", "자리 코드표");
    await page.locator("form").first().evaluate((f) => f.requestSubmit());
    await page.getByText("15번 방").waitFor();
    await ready(page);
    const r = await page.evaluate(() => {
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const items = [...document.querySelectorAll("main li")];
      const top = items[0].getBoundingClientRect().top;
      const row1 = items.filter((li) => Math.abs(li.getBoundingClientRect().top - top) < 2);
      const row2 = items.find((li) => li.getBoundingClientRect().top > top + 2);
      return { h1: rect(document.querySelector("main h1")), row1: row1.map(rect), row2Top: row2.getBoundingClientRect().top };
    });
    await shoot(page, "cap-teacher-codes.png", [r.h1, ...r.row1], [], { pad: 16, maxY: r.row2Top - 4 });
    await ctx.close();
  }

  // ── cap-board-battle.png — 전자칠판 AI 성능 대결 순위판(1280×720 프로젝터 화면, 문서용 1.2배) ──
  if (want("cap-board-battle")) {
    if (!battleRows.some((r) => r.room === Number(ROOM)))
      battleRows.push({ room: Number(ROOM), score: 161, leaf_score: 90, ripe_score: 71, correct: 0, held: 0, wrong: 0, updated_at: ago(30) });
    const ctx = await newCtx(browser, { width: 1280, height: 720 }, { dsf: 1.2 });
    const page = await openPage(ctx, "/teacher/board", "개 방이 도전했어요");
    await page.screenshot({ path: path.join(OUT_DIR, "cap-board-battle.png") });
    console.log("wrote docs/guide-img/cap/cap-board-battle.png (1280x720 css px)");
    await ctx.close();
  }

  // ── cap-quiz.png — 마무리 골든벨 문제 카드 한 장(앱이 번호 원·라디오를 그려 배지는 두지 않는다) ──
  if (want("cap-quiz")) {
    const ctx = await newCtx(browser, { width: 1440, height: 900 });
    await seedRoom(ctx);
    const page = await openPage(ctx, "/control/quiz");
    await page.waitForSelector("fieldset");
    await ready(page);
    const r = await rectOf(page.locator("fieldset").first().locator(".."));
    await shoot(page, "cap-quiz.png", [r], []);
    await ctx.close();
  }

  await browser.close();
  console.log("done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
