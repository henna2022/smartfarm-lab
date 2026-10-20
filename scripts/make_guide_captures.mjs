// scripts/make_guide_captures.mjs
//
// ─────────────────────────────────────────────────────────────────────────
// 실행법
//   npm run dev 로 dev 서버를 먼저 띄운 뒤(기본 http://localhost:3000):
//     node scripts/make_guide_captures.mjs
//   E2E_BASE_URL 환경변수로 주소를 바꿀 수 있다(playwright.config.ts와 같은 규약).
//   이 스크립트는 서버를 직접 띄우지 않는다 — /control 이 200을 주지 않으면
//   그대로 멈추고 오류를 출력한다.
//
// 무엇을 만드는가 — docs/guide-img/cap/*.png
//   실제 앱 화면(Playwright chromium)을 CSS 760px 이하 너비로 "부분 확대"해 자르고,
//   그 위에 g1(#0F4636) 동그라미·흰 숫자 번호 주석을 얹는다. 전체 화면을 그대로 축소
//   인쇄하면 앱의 12px 글자가 17cm 폭에서 7.5pt 밑으로 떨어져 읽을 수 없어진다 —
//   그래서 필요한 요소만 잘라 낸다(FIX-SPEC-r2.md §1-2·§CAPS).
//
// 시드하는 로컬 상태 (앱 코드는 건드리지 않는다 — lib/sim.ts 의 저장 형식을 그대로 흉내)
//   dg_sim_room = "7"                 방 번호 잠금. 보드 스티커 esp32-07과 맞춘다.
//   dg_sim_state:7                    허브 진행도 — weather·yolo만 연결(진행 코드
//                                      R07-W1Y1S0C0. 캡스톤 발표 자료에서 이미 쓰는
//                                      예시 코드와 맞춰 문서 간 화면 예시를 통일한다).
//   dg_sensormode:7 = "virtual"       센서 스테이션이 실물 보드 탐색 없이 곧장 체험 모드로.
//   방 선택 화면(cap-room)만 빈 컨텍스트(방 미배정)로 따로 찍는다.
//   테스트 모드는 서버 비밀번호가 있어야 켜지므로 켜지 않는다 — 버튼만 보여준다.
//   비밀번호는 어디에도 읽거나 입력하지 않는다.
//
// 만드는 파일과 번호 주석 (FIX-SPEC-r2.md §1-2 cap-hub·cap-room·cap-wizard·cap-check·
//   cap-teacher 행과 같은 번호를 쓴다. 폭 예산 때문에 표 한 줄을 여러 PNG로 나눴다 —
//   같은 표의 "두 조각으로 나눠도 된다" 허용 범위 안)
//   cap-room.png          방 선택 화면      ① 방 번호 버튼(7)  ② 보드 스티커 번호와 같다는 안내
//   cap-hub-top.png       허브 헤더 버튼 줄  ③ 선생님 확인 버튼  ④ 언어 토글
//   cap-hub-progress.png  허브 진행도 카드   ① 진행도(x/4)
//                          (헤더와 진행도 카드 사이에 빈 연녹색 sticky 띠가 끼어 있어
//                          cap-hub-top 에서 분리했다. GUIDE·MANUAL 참조명 보존을 위해
//                          기존 세 파일 이름은 그대로 두고 이 파일만 새로 추가했다)
//   cap-hub-steps.png     허브 STEP 카드    ② STEP 카드(연결됨·미연결 대비)
//   cap-hub-bottom.png    허브 하단         ⑤ 이 방 초기화  ⑥ 방별 리더보드 링크
//   cap-capstone-vars.png  캡스톤 farm_data.py 변수 칸  ① 변수 이름 칸  ② 확인 버튼
//   cap-capstone-rule.png  캡스톤 farm_rules.py 규칙 칸  ① 규칙 칸  ② 추가 버튼
//                          ③ 추가된 규칙 카드
//   cap-quiz.png           마무리 퀴즈 문제 카드 한 장(번호 배지 없음 — 앱이 이미
//                          문제 번호 원을 그리고 보기는 라디오라 배지를 놓을 자리가
//                          없다. 문서 쪽 캡션으로 "위 숫자=문제, 아래 두 줄=보기"를
//                          설명한다)
//   cap-wizard.png        STEP 위저드(센서·체험 모드)
//                          ① 단계 표시줄(테스트 모드 스위치는 2026-10-16부터 /teacher 「이 PC 정리」)
//                          ② 다음 버튼과 잠긴 이유 한 줄  ③ 체험 모드 배너
//   cap-check-room.png     "선생님 확인" 전체화면 방 번호  ① 방 번호
//   cap-check-code.png     "선생님 확인" 전체화면 진행 코드  ② 진행 코드
//                          (방 번호·코드 사이의 스테이션·깊이 배지 줄이 760px보다 넓어
//                          한 장에 못 담는다 — 둘로 나눴다)
//   cap-teacher-table.png  /teacher 리더보드 표 + "N개 방이 기록을 올렸어요" 줄
//   cap-teacher-reset.png  /teacher 서버 초기화 패널(PIN 입력칸 — 값은 넣지 않는다)
//   cap-teacher-local.png  /teacher "이 PC 정리" 구역(모든 방 초기화·방 배정 다시 하기)
//
// 재현성: 고정 시드·고정 뷰포트·애니메이션 의존 없이 짠다. 다만 /teacher 리더보드는
//   실제 교육용 Supabase의 실측 기록을 그대로 그린다(지어낸 화면을 만들지 않기 위해) —
//   그 표 안의 숫자 자체는 이후 실제 수업 기록이 쌓이면 달라질 수 있다.
// ─────────────────────────────────────────────────────────────────────────

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "docs/guide-img/cap");
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const DSF = 2;
const ROOM = "7";
// R07-W1Y1S0C0 — 덱 캡스톤 발표(scripts/make_capstone_deck.mjs)가 이미 쓰는 예시 진행
// 코드와 같은 상태로 맞춰, 여러 문서에 흩어진 화면 예시가 서로 다른 방 상태를 보여주지
// 않게 한다.
const CANON_ACTIVE = { weather: true, yolo: true, sensor: false, camera: false };

fs.mkdirSync(OUT_DIR, { recursive: true });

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

function stationsStateJSON(active) {
  const stations = {
    weather: { active: false, payload: {} },
    yolo: { active: false, payload: {} },
    sensor: { active: false, payload: {} },
    camera: { active: false, payload: {} },
  };
  for (const k of Object.keys(active)) stations[k].active = !!active[k];
  return JSON.stringify({ stations });
}

/** 방 상태 시드 — lib/sim.ts 의 키 형식을 그대로 흉내(앱 코드는 읽기만 했다) */
async function seedRoom(ctx, { room = ROOM, active = CANON_ACTIVE, sensorMode = null } = {}) {
  await ctx.addInitScript(
    ([room, stateJSON, sensorMode]) => {
      localStorage.setItem("dg_sim_room", room);
      localStorage.setItem(`dg_sim_state:${room}`, stateJSON);
      if (sensorMode) localStorage.setItem(`dg_sensormode:${room}`, sensorMode);
    },
    [room, stationsStateJSON(active), sensorMode]
  );
}

async function newCtx(browser, viewport) {
  return browser.newContext({ viewport, deviceScaleFactor: DSF, locale: "ko-KR" });
}

/** Next.js 개발 표시(왼쪽 아래 배지)를 숨긴다 — 앱 코드는 건드리지 않고 뷰어 쪽 CSS만 */
async function hideDevIndicator(page) {
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}

async function ready(page) {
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

// 인자로 그림 이름을 주면 그 묶음만 다시 찍는다(예: node scripts/make_guide_captures.mjs cap-wizard)
const ONLY = process.argv.slice(2);
const want = (name) => ONLY.length === 0 || ONLY.includes(name);

async function main() {
  await preflight();
  const browser = await chromium.launch();

  // ── cap-room.png — 방 선택 화면 (빈 컨텍스트, 방 미배정) ──
  if (want("cap-room")) {
    const ctx = await newCtx(browser, { width: 1440, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForFunction(() => /스티커/.test(document.body.innerText));
    await ready(page);

    const r = await page.evaluate(() => {
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      // entrySub는 부모(text-center)때문에 실제 글자가 672px 블록 한가운데서 시작한다 —
      // getBoundingClientRect()는 그 672px 블록을 통째로 주므로, ②를 "글자 옆"에 놓으려면
      // 글자 자체의 범위(Range)를 따로 재야 한다.
      const textRect = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const b = range.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const room7 = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "7");
      const room6 = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "6");
      const room2 = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "2");
      const grid = document.querySelector(".grid.grid-cols-5");
      const entrySub = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("스티커"));
      const heading = document.querySelector("h1");
      return {
        room7: rect(room7),
        room6: rect(room6),
        room2: rect(room2),
        grid: rect(grid),
        entrySub: rect(entrySub),
        entrySubText: textRect(entrySub),
        heading: rect(heading),
      };
    });
    if (!r.room7 || !r.grid || !r.entrySub || !r.heading) fail("cap-room: 필요한 요소를 찾지 못했습니다");

    // ① 7번 버튼의 왼쪽 위 모서리 바깥 대각선 쪽 — 6·7 사이(가로 12px)·2·7 사이(세로
    // 12px) 틈에 24px 배지가 걸치지 않을 만큼만 살짝 바깥으로(각 6px), 버튼들의
    // rounded-2xl 모서리가 접히는 자리라 배지 흰 테두리(2px)까지 더하면 실제 버튼 칠과는
    // 닿지 않는다.
    const room7Mark = { x: r.room7.x - 6, y: r.room7.y - 6, n: 1 };
    // ② 안내문 "내" 글자 바로 왼쪽 12px 안쪽 — entrySubText(실제 글자 범위) 기준.
    const entrySubMark = { x: r.entrySubText.x - 12 - 12, y: r.entrySubText.y + r.entrySubText.h / 2, n: 2 };

    await shoot(
      page,
      "cap-room.png",
      // heading을 통째로 포함해 위쪽이 잘린 글자 조각처럼 보이지 않게 한다
      [r.grid, r.entrySub, r.heading],
      [room7Mark, entrySubMark]
    );
    await ctx.close();
  }

  // ── cap-hub-top / cap-hub-steps / cap-hub-bottom — 허브 /control ──
  if (want("cap-hub")) {
    const ctx = await newCtx(browser, { width: 1440, height: 1000 });
    await seedRoom(ctx); // weather+yolo 연결(R07-W1Y1S0C0)
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForFunction(() => /캡스톤까지/.test(document.body.innerText));
    await ready(page);

    // cap-hub-top: 헤더 버튼 줄만 — 선생님 확인 · 마무리 퀴즈 · 언어 토글.
    //   왼쪽의 방 배지(RoomBadge, 진한 초록 알약)와 오른쪽의 과학관 로고는 통째로 뺀다
    //   (여백이 좁아 어설프게 자르면 조각만 남는다). 헤더가 65px로 낮아 버튼 위/아래에
    //   24px 배지가 들어갈 자리가 없으므로(위는 화면 밖, 아래는 곧장 진행도 띠) 각
    //   버튼 안쪽(아이콘 옆)에 얹는다.
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const teacherBtn = [...document.querySelectorAll("button")].find((b) =>
          b.textContent.includes("선생님 확인")
        );
        const langToggle = [...document.querySelectorAll("header button")].find((b) =>
          /전환|English/.test(b.getAttribute("aria-label") || "")
        );
        const quizLink = [...document.querySelectorAll("a")].find((a) => a.textContent.includes("마무리 퀴즈"));
        const roomBadge = [...document.querySelectorAll("header span")].find(
          (s) => s.textContent.includes("번 방") && s.textContent.includes("esp32")
        );
        const logo = document.querySelector("header img");
        const header = document.querySelector("header");
        return {
          teacherBtn: rect(teacherBtn),
          langToggle: rect(langToggle),
          quizLink: rect(quizLink),
          roomBadge: rect(roomBadge),
          logo: rect(logo),
          header: rect(header),
        };
      });
      if (!r.teacherBtn || !r.langToggle || !r.quizLink || !r.roomBadge || !r.logo || !r.header)
        fail("cap-hub-top: 필요한 요소를 찾지 못했습니다");

      // 왼쪽 여백: 방 배지 오른쪽 끝과 선생님 확인 버튼 사이(실측 10px 안팎)를 절대
      // 넘지 않는 만큼만 — 3px는 항상 남긴다. 오른쪽 여백도 같은 방식으로 로고 앞에서 멈춘다.
      const padLeft = Math.max(2, r.teacherBtn.x - (r.roomBadge.x + r.roomBadge.w) - 3);
      const padRight = Math.max(2, r.logo.x - (r.langToggle.x + r.langToggle.w) - 3);
      // 아래 여백: 헤더 바닥(진행도 띠가 시작하는 자리) 전에서 멈춘다.
      const padBottom = Math.max(2, r.header.y + r.header.h - r.teacherBtn.y - r.teacherBtn.h - 2);

      // ③④를 버튼 안쪽(아이콘 옆)에 두면 클립보드·번역 아이콘을 덮는다(기계 검사가
      // 잡아낸 실제 위반). 버튼 위·아래 모두 여유가 없으므로(위는 화면 밖, 아래는 곧장
      // 진행도 띠) 캔버스 위쪽을 흰 배경으로 늘려 그 여백에 배지를 놓는다.
      const coreRect = {
        x: r.teacherBtn.x - padLeft,
        y: 0,
        width: r.langToggle.x + r.langToggle.w + padRight - (r.teacherBtn.x - padLeft),
        height: r.teacherBtn.y + r.teacherBtn.h + padBottom,
      };
      const TOP_MARGIN = 32; // 배지 반지름12+흰테두리2+그림자여유 를 넉넉히
      await shootWithCanvas(
        page,
        "cap-hub-top.png",
        coreRect,
        { top: TOP_MARGIN, right: 0, bottom: 0, left: 0 },
        "#ffffff",
        [
          { x: r.teacherBtn.x + r.teacherBtn.w / 2, y: -14, n: 3 },
          { x: r.langToggle.x + r.langToggle.w / 2, y: -14, n: 4 },
        ]
      );
    }

    // cap-hub-progress.png (새 파일) — 진행도 x/4 카드만. 위 헤더 버튼 줄과 이 카드
    // 사이에는 허브 상단 sticky 진행 배지(방 07·날씨✓AI✓…)의 빈 연녹색 띠가 끼어
    // 있어서, 한 크롭에 같이 담으면 그 띠만큼 의미 없는 높이가 낭비된다 — 따로 찍는다.
    // (GUIDE·MANUAL은 cap-hub-top.png·cap-hub-steps.png·cap-hub-bottom.png 이름을
    // 그대로 참조하므로 그 세 파일 이름은 유지하고, 이 파일만 새로 추가한다.)
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const doneLabel = [...document.querySelectorAll("span")].find((s) =>
          s.textContent.includes("캡스톤까지")
        );
        // JSX: <div w-280><div flex>label·fraction</div><progressbar/>...</div>
        const progressBlock = doneLabel?.parentElement?.parentElement ?? null;
        return { progressBlock: rect(progressBlock) };
      });
      if (!r.progressBlock) fail("cap-hub-progress: 필요한 요소를 찾지 못했습니다");

      await shoot(
        page,
        "cap-hub-progress.png",
        [r.progressBlock],
        [{ ...besideLeft({ x: r.progressBlock.x, y: r.progressBlock.y, w: 0, h: 24 }), n: 1 }]
      );
    }

    // cap-hub-steps: STEP 카드 — STEP2(연결됨)·STEP3(미연결) 나란히
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        // 위 「STEP n 시작 →」 주 버튼도 같은 주소라, 배지(span.rounded-full)가 있는 카드만 고른다
        const cardOf = (href) => [...document.querySelectorAll(`a[href="${href}"]`)].find((a) => a.querySelector("span.rounded-full"));
        const pillOf = (card) => card?.querySelector("span.rounded-full");
        const yolo = cardOf("/control/yolo");
        const sensor = cardOf("/control/sensor");
        return {
          yolo: rect(yolo),
          sensor: rect(sensor),
          yoloPill: rect(pillOf(yolo)),
          sensorPill: rect(pillOf(sensor)),
        };
      });
      if (!r.yolo || !r.sensor || !r.yoloPill || !r.sensorPill)
        fail("cap-hub-steps: 필요한 요소를 찾지 못했습니다");

      await shoot(
        page,
        "cap-hub-steps.png",
        [r.yolo, r.sensor],
        [
          { ...above(r.yoloPill), n: 2 },
          { ...above(r.sensorPill), n: 2 },
        ]
      );
    }

    // cap-hub-bottom: 이 방 초기화 · 방별 리더보드 링크
    //   바로 위에 SupabasePanel 카드 4장(rows: 0 · 실시간 반영됨)이 있다 — above()로
    //   배지를 위에 놓으면 그 카드들의 아래 끝이 크롭에 걸쳐 들어온다. ⑤는 왼쪽(열린
    //   공간). ⑥은 ⑤와 8px밖에 안 떨어져 있어 왼쪽에 두면 "방"자를 가리거나(글자
    //   위반) ⑤ 버튼과 겹친다(기계 검사가 잡아낸 실제 위반) — 링크 오른쪽 끝
    //   뒤(열린 공간)에 둔다.
    {
      const r = await page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        const resetBtn = [...document.querySelectorAll("button")].find((b) =>
          b.textContent.includes("이 방 초기화")
        );
        const leaderboardLink = [...document.querySelectorAll("a")].find((a) =>
          a.textContent.includes("방별 리더보드")
        );
        // 바로 위 SupabasePanel 카드 4장의 가장 낮은 아래 끝 — 크롭이 이 아래로만
        // 오게 만드는 안전판.
        const panelsBottom = [...document.querySelectorAll("div")]
          .filter((d) => /STEP\s*\d에서/.test(d.textContent) && d.getBoundingClientRect().width < 400)
          .reduce((max, d) => {
            const b = d.getBoundingClientRect();
            return Math.max(max, b.y + b.height);
          }, 0);
        return { resetBtn: rect(resetBtn), leaderboardLink: rect(leaderboardLink), panelsBottom };
      });
      if (!r.resetBtn || !r.leaderboardLink || !r.panelsBottom)
        fail("cap-hub-bottom: 필요한 요소를 찾지 못했습니다");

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

  // ── cap-wizard.png — STEP 위저드(센서, 체험 모드) ──
  if (want("cap-wizard")) {
    // 780px 뷰포트: 단계 표시줄(왼쪽)과 테스트 모드 버튼(ml-auto로 맨 오른쪽)이
    // 1440px 전체 폭 컨테이너에서는 760px 크롭 예산 안에 함께 들어오지 않는다 —
    // 컨테이너 자체를 좁혀 둘을 한 크롭에 담는다(문구 줄바꿈은 그대로, 모바일 전용
    // max-sm: 분기점(640px) 위라 레이아웃은 데스크톱 그대로다).
    const ctx = await newCtx(browser, { width: 774, height: 1100 });
    await seedRoom(ctx, { sensorMode: "virtual" }); // sensor는 CANON_ACTIVE에서 미연결 → 전원 단계가 잠긴 채 시작
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control/sensor`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForFunction(() => /체험 모드로 진행 중/.test(document.body.innerText), null, {
      timeout: 10000,
    });
    await ready(page);

    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const stepList = document.querySelector(
        'nav[aria-label="세부 단계"] ol, nav[aria-label="Sub-steps"] ol'
      );
      const testModeBtn = [...document.querySelectorAll("button")].find((b) =>
        b.textContent.includes("테스트 모드")
      );
      const nextBtn = [...document.querySelectorAll("button")].find((b) =>
        b.textContent.trim().startsWith("다음")
      );
      const readyHint = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("전원을 켜면"));
      const banner = [...document.querySelectorAll("div")].find((d) => d.className.includes("FFF8E7"));
      // StationTitle의 부제 줄(배너 바로 위) — 크롭 위쪽이 여기 아래로만 오게 막는
      // 안전판(안 막으면 배지④의 상자가 이 줄을 살짝 걸친다).
      const subTitle = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("실시간으로 전송해요"));
      return {
        stepList: rect(stepList),
        testModeBtn: rect(testModeBtn),
        nextBtn: rect(nextBtn),
        readyHint: rect(readyHint),
        banner: rect(banner),
        subTitle: rect(subTitle),
      };
    });
    if (!r.stepList || !r.nextBtn || !r.readyHint || !r.banner || !r.subTitle)
      fail("cap-wizard: 필요한 요소를 찾지 못했습니다");

    const nextCluster = unionRects([r.nextBtn, r.readyHint]);
    await shoot(
      page,
      "cap-wizard.png",
      [r.banner, r.stepList, r.nextBtn, r.readyHint],
      [
        { ...above(r.stepList), n: 1 },
        { x: nextCluster.x - 4, y: nextCluster.y - 16, n: 2 },
        // 배너 왼쪽 위 모서리는 아이콘(FlaskConical)이 바로 거기 있어 겹친다(기계
        // 검사가 잡아낸 실제 위반). 오른쪽 위 — 안내 문단도 버튼("실물 보드 다시
        // 찾기")도 거기까지 안 닿는 빈 자리 — 로 옮긴다.
        { x: r.banner.x + r.banner.w - 30, y: r.banner.y, n: 3 },
      ],
      // minY: 배지④ 상자(배너 위 테두리 기준, ±12)가 부제 줄 아래로만 오게 막는다
      // (안 막으면 그 줄이 살짝 걸친다 — 네 변 잘림 기계 검사로 확인됨).
      { pad: 16, minY: r.subTitle.y + r.subTitle.h + 4 }
    );
    // 이 크롭은 y=0(헤더)부터 시작해야 화면 맥락이 보인다 — union이 이미 banner(y 최상단
    // 후보)를 포함해 자연히 위쪽 여백이 생기므로 별도 처리 없이 그대로 둔다.
    await ctx.close();
  }

  // ── cap-check.png — "선생님 확인" 전체화면 ──
  if (want("cap-check")) {
    const ctx = await newCtx(browser, { width: 1440, height: 1000 });
    await seedRoom(ctx); // R07-W1Y1S0C0
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForFunction(() => /캡스톤까지/.test(document.body.innerText));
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
      const roomNum = [...document.querySelectorAll("p")].find(
        (p) => /\d+번$/.test(p.textContent.trim()) && p.className.includes("leading-none")
      );
      const progressCode = [...document.querySelectorAll("p")].find((p) => /^R\d{2}-/.test(p.textContent.trim()));
      // "깊이" 요약 배지 줄(자동화 규칙·데이터·AI 실험·카메라 요약·퀴즈) — 진행 코드 바로
      // 위에 있고 폭이 넓다. 이 줄의 아랫변까지는 진행 코드 크롭이 올라가지 않게 잰다.
      const depthRow = [...document.querySelectorAll("div")]
        .filter((d) => d.textContent.includes("AI 실험") && d.textContent.includes("퀴즈"))
        .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0];
      // 방 번호 아래 스테이션 카드 4개(날씨✓·AI✓·센서–·카메라–) — 이 카드들의 위쪽
      // 끝보다 아래로는 cap-check-room 크롭이 내려가지 않게 막는 안전판(안 막으면
      // roomNumText가 커서 카드 위쪽이 살짝 걸쳐 들어온다).
      const stationCard = document.querySelector('[role="dialog"] .rounded-3xl.min-w-\\[110px\\]');
      return {
        heading: textRect(heading),
        roomNum: rect(roomNum),
        roomNumText: textRect(roomNum), // 아래 참고: 실제 글자 높이가 요소 박스보다 크다
        progressCode: rect(progressCode),
        depthRow: rect(depthRow),
        stationCard: rect(stationCard),
      };
    });
    if (!r.heading || !r.roomNum || !r.progressCode || !r.depthRow || !r.stationCard)
      fail("cap-check: 필요한 요소를 찾지 못했습니다");

    // 방 번호(큰 숫자)와 진행 코드 사이에는 스테이션 카드 4개 + "깊이" 배지 5개가 있는데,
    // 둘 다 폭이 1100px대라 760px 예산 안에 같이 담을 수 없다 — 그 넓은 줄들이 잘린 채
    // 섞여 보이지 않도록 방 번호와 진행 코드를 아예 별도 PNG 두 장으로 나눈다.
    // ① 배지: clamp(64px,16vw,160px) 큰 글자라 실제 글자 Range 높이(roomNumText)가
    // 요소 박스(roomNum)보다 위아래로 더 크다(실측: 박스 y290-450, 글자 y276-464).
    // 위에 놓으면 "선생님 확인 화면" 제목과 글자 사이 틈이 20px뿐이라(32px 필요)
    // 위든 아래든 어느 한쪽과 겹친다(기계 검사 위반 확인) — 글자 왼쪽(빈 배경)에 둔다.
    await shoot(
      page,
      "cap-check-room.png",
      [r.heading, r.roomNumText],
      [{ x: r.roomNumText.x - 30, y: r.roomNumText.y + r.roomNumText.h / 2, n: 1 }],
      // maxY: roomNumText 아래 여백(pad 24)이 그 아래 스테이션 카드 4개의 위쪽 끝을
      // 살짝 걸치는 것을 막는다(실측: 카드 위 y482, roomNumText 아래+pad로는 y488).
      { pad: 24, maxY: r.stationCard.y - 6 }
    );
    await shoot(
      page,
      "cap-check-code.png",
      [r.progressCode],
      // 위쪽 배지 줄(depthRow)과 너무 가까워 above()로 위에 놓으면 그 줄이 잘려 섞인다.
      // 상자 안쪽 왼쪽 위 모서리는 "R07-…" 글자 자체와 겹친다(기계 검사 위반, 상자
      // 좌우 패딩이 25px뿐이라 글자를 피할 만큼 안쪽으로 못 들어간다) — 상자 왼쪽
      // 바깥(빈 배경)에 둔다.
      [{ x: r.progressCode.x - 30, y: r.progressCode.y + r.progressCode.h / 2, n: 2 }],
      { pad: 24, minY: r.depthRow.y + r.depthRow.h + 6 }
    );
    await ctx.close();
  }

  // ── cap-teacher-*.png — /teacher ──
  if (want("cap-teacher")) {
    // "이 PC 정리" 구역이 리더보드 15행 아래 y~1560까지 내려간다 — page.screenshot({clip})는
    // 클립이 현재 뷰포트 높이를 넘으면 뷰포트 경계에서 그냥 잘라 버리므로(스크롤해 주지
    //않는다), 뷰포트를 그 구역 아래까지 넉넉히 잡아야 한다.
    const ctx = await newCtx(browser, { width: 1440, height: 2800 });
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/teacher`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    try {
      await page.waitForFunction(() => /방이 기록을 올렸어요/.test(document.body.innerText), null, {
        timeout: 15000,
      });
    } catch {
      console.warn(
        "[make_guide_captures] /teacher 리더보드가 15초 안에 뜨지 않았습니다 — 지금 상태로 계속 찍습니다."
      );
    }
    await ready(page);

    // 리더보드는 10초마다 스스로 새로 고친다(교사 화면이 그대로 떠 있는 용도라서) — 세
    // 캡처 사이에 시간이 흐르면 아래쪽 요소들의 y좌표가 살짝 밀릴 수 있다. 그래서 한
    // 번에 다 재지 않고, 캡처 직전마다 다시 잰다(찍기 직전 위치를 반영하라는 지시와도 맞다).
    const measure = () =>
      page.evaluate(() => {
        const rect = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        };
        // heading/roomsPosted는 폭 100%짜리 블록이라 getBoundingClientRect가 실제 글자
        // 폭이 아니라 컨테이너 폭(1136px)을 준다 — 안에 든 글자만큼만 잰다.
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
            .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0] ?? null;

        const table = document.querySelector("table");
        const roomsPosted = [...document.querySelectorAll("p,span,div")].find((e) =>
          /^\d+개 방 중 \d+개 방이 기록을 올렸어요$/.test(e.textContent.trim())
        );
        // "마지막 갱신 …" 줄 — roomsPosted 바로 아래 줄인데 content 배열에서 빠져 있으면
        // 크롭 bottom이 roomsPosted 기준으로만 정해져 이 줄이 반만 걸친다(실제 위반 원인).
        const lastUpdated = [...document.querySelectorAll("p,span,div")].find((e) =>
          /^마지막 갱신/.test(e.textContent.trim())
        );
        const resetWrap = smallestWith(["실습 데이터 초기화", "초기화 실행"]);
        const localWrap = smallestWith(["이 PC 정리", "방 배정 다시 하기"]);
        const resetHeading = [...document.querySelectorAll("h1,h2,h3")].find((h) =>
          h.textContent.includes("실습 데이터 초기화")
        );
        const localHeading = [...document.querySelectorAll("h1,h2,h3")].find((h) =>
          h.textContent.includes("이 PC 정리")
        );
        // 표를 감싸는 카드(bg-bg-card rounded-2xl) — 배지①을 카드 위 테두리보다 위로
        // 올리지 않기 위한 기준(올리면 카드 왼쪽 위 둥근 모서리가 걸린다).
        const outerCard = [...document.querySelectorAll("div, section")]
          .filter((d) => d.className.includes("bg-bg-card") && d.className.includes("rounded-2xl") && d.contains(table))
          .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0];
        return {
          table: rect(table),
          roomsPosted: textRect(roomsPosted),
          lastUpdated: textRect(lastUpdated),
          outerCard: rect(outerCard),
          resetWrap: rect(resetWrap),
          localWrap: rect(localWrap),
          resetHeading: textRect(resetHeading),
          localHeading: textRect(localHeading),
        };
      });

    // heading(제목 글자)은 뺀다 — 그 위 안내 문단이 폭 1136px 한 줄이라 표(672px)와
    // 함께 못 담는다. ①은 헤딩 글자가 아니라 스펙이 말하는 "리더보드 표" 자체를 가리킨다.
    {
      const r = await measure();
      if (!r.table || !r.roomsPosted || !r.lastUpdated || !r.outerCard)
        fail("cap-teacher-table: 필요한 요소를 찾지 못했습니다");
      // ① 배지: 표 위 왼쪽 바깥(순위 머리글을 가리지 않게)에 두되, 감싸는 카드의
      // 위쪽 테두리보다 위로는 못 올라가게 막는다(올리면 카드 왼쪽 위 둥근 모서리가
      // 걸린다 — 네 변 잘림 기계 검사로 확인된 실제 위반). 배지 자체(반지름+흰테두리
      // 14px)가 카드 위 테두리보다 아래에 있도록 +18 여유를 준다. 리더보드는 10초마다
      // 새로고쳐 표 폭이 살짝 흔들릴 수 있어 오른쪽 여백을 넉넉히 둔다(16 → 40).
      // 표 위 안내 문장(과열 안내)이 표에 바짝 붙어 있어 위쪽 배지는 글자와 겹친다 → 표 머리 줄 왼쪽 바깥.
      const badge1Y = r.table.y + 20;
      await shoot(
        page,
        "cap-teacher-table.png",
        // "마지막 갱신" 줄을 반드시 포함 — 빠지면 크롭 bottom이 roomsPosted 기준으로만
        // 정해져 이 줄이 반만 걸린다(실제 위반으로 확인됨).
        [r.table, r.roomsPosted, r.lastUpdated],
        [
          { x: r.table.x - 18, y: badge1Y, n: 1 },
          { ...besideLeft(r.roomsPosted), n: 2 },
        ],
        // minY: 크롭 위쪽이 카드 실제 위 테두리보다 위로 못 올라가게(=카드 왼쪽 위
        // 둥근 모서리가 걸리지 않게) 하는 안전판.
        { pad: { left: 40, right: 40, top: 16, bottom: 16 }, minY: r.outerCard.y + 2 }
      );
    }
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

  // ── cap-capstone-vars.png / cap-capstone-rule.png / cap-quiz.png ──
  //   사용설명서 13쪽(화면 구성: 캡스톤·마무리 퀴즈)이 아직 1440px 전체 화면 스크린샷이라
  //   인쇄하면 글자가 4pt쯤으로 나온다 — 부분 확대로 다시 찍는다.
  //   방 "9"를 쓴다 — 방 "7"(R07-W1Y1S0C0, 위 캡처들이 쓰는 진행 코드)과 섞이지 않게
  //   완전히 다른 컨텍스트·다른 방 번호로 분리한다.
  const CAPSTONE_ROOM = "9";

  // ── cap-capstone-vars.png — farm_data.py 변수 이름 칸 ──
  if (want("cap-capstone-vars")) {
    const ctx = await newCtx(browser, { width: 1440, height: 1400 });
    // 캡스톤(/control/app)은 4/4 연결이 있어야 잠금이 풀린다(테스트 모드 PIN은 쓰지
    // 않는다 — 대신 이 방만 4개 스테이션을 실제로 "연결됨" 상태로 시드한다).
    await seedRoom(ctx, {
      room: CAPSTONE_ROOM,
      active: { weather: true, yolo: true, sensor: true, camera: true },
    });
    await ctx.addInitScript(
      ([room, farmvars]) => localStorage.setItem(`dg_farmvars:${room}`, farmvars),
      [CAPSTONE_ROOM, JSON.stringify({ soil: true, hum: true, temp: true, outside_temp: true })]
    );
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control/app`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForFunction(() => document.body.innerText.includes("farm_data.py"));
    await ready(page);

    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      // farm_data.py 셀은 코드 칼럼 전체 폭(1072px)짜리 박스라 통째로는 못 담는다 —
      // 통과한 줄(3·4번) 두 개와 아직 안 채운 줄(5·6번) 두 개가 보이는 네 줄만 자른다.
      // ▸ 줄들은 서로 빈틈없이 붙어 있다(각 줄 div 아래변 = 다음 줄 div 위변, 실측
      //   확인됨) — pad를 조금이라도 주면 위아래 이웃 줄이 반만 걸쳐 들어온다. 그래서
      //   위/아래는 pad 0으로 줄 div의 실제 경계에 정확히 맞춘다(3번 줄 위변 ~ 6번 줄
      //   아래변). 그 경계에서 딱 끊기니 2번·7번 줄은 한 픽셀도 안 보인다.
      // 이 querySelectorAll은 맨 위 제목줄(farm_data.py, 신호등 점 3개도 aria-hidden
      // span)도 함께 걸려 index 0이 된다 — 그래서 실제 줄 번호 n과 배열 인덱스 n이
      // 그대로 맞는다(1-based처럼 보이지만 우연이 아니라 제목줄이 0번을 차지해서다).
      const rowsAll = [...document.querySelectorAll("div.px-3\\.5")].filter((d) =>
        d.querySelector("span[aria-hidden=true]")
      );
      const rowOf = (n) => rowsAll[n];
      const inputOf = (name) => document.getElementById(`farmvar-${name}`);
      const btnOfInput = (input) =>
        input
          ? [...document.querySelectorAll("button")].find((b) => b.closest("div.px-3\\.5") === input.closest("div.px-3\\.5"))
          : null;
      const rainInput = inputOf("rain_forecast");
      const diseaseInput = inputOf("disease");
      const diseaseBtn = btnOfInput(diseaseInput);
      return {
        row3: rect(rowOf(3)), // temp (통과) — 위쪽 경계
        row6: rect(rowOf(6)), // disease (미완) — 아래쪽 경계
        rainInput: rect(rainInput),
        diseaseBtn: rect(diseaseBtn),
      };
    });
    if (!r.row3 || !r.row6 || !r.rainInput || !r.diseaseBtn)
      fail("cap-capstone-vars: 필요한 요소를 찾지 못했습니다");

    // 위/아래 폭 1px 핀으로 줄 경계에 정확히 맞추고(pad 0), 좌우만 여유를 준다.
    const topPin = { x: r.row3.x, y: r.row3.y, w: 1, h: 1 };
    const bottomPin = { x: r.row6.x, y: r.row6.y + r.row6.h, w: 1, h: 1 };
    await shoot(
      page,
      "cap-capstone-vars.png",
      [topPin, bottomPin, r.rainInput, r.diseaseBtn],
      [
        // ① 변수 이름 칸 — 아직 안 채운 줄(rain_forecast)의 입력칸 오른쪽 안쪽(입력칸
        // 자체는 자유입력칸이라 실제 글자("이름" 자리표시자, 칸 왼쪽 끝) 폭만
        // 보호되므로 오른쪽 빈 자리는 안전하다)
        { x: r.rainInput.x + r.rainInput.w - 14, y: r.rainInput.y + r.rainInput.h / 2, n: 1 },
        // ② 확인 버튼 — 오른쪽 빈 배경 쪽에 둔다(바로 옆 줄과 위아래 간격이 없어
        // 버튼을 덮지 않으려면 이 방향뿐이다). 버튼 가장자리와 최소 4px는 띄운다.
        { x: r.diseaseBtn.x + r.diseaseBtn.w + 20, y: r.diseaseBtn.y + r.diseaseBtn.h / 2, n: 2 },
      ],
      // 왼쪽 pad 0 — 조금이라도 주면 박스의 실제 왼쪽 테두리선(줄 div 시작 x=185
      // 바로 바깥)이 1px 걸쳐 보인다(실측 확인). 줄 div 시작점에서 정확히 끊는다.
      { pad: { left: 0, right: 16, top: 0, bottom: 0 } }
    );
    await ctx.close();
  }

  // ── cap-capstone-rule.png — farm_rules.py 규칙 칸 + 추가된 규칙 카드 ──
  if (want("cap-capstone-rule")) {
    // wizard와 같은 요령: 뷰포트를 좁혀 코드 칼럼 자체를 760px 예산 안으로 줄인다.
    // 1440px에서는 이 칼럼이 1072px라 "왼쪽 끝만 고정하고 오른쪽은 자른다"는 편법을
    // 썼는데, 그러면 박스 오른쪽 테두리가 크롭 밖에서 잘려 "네 변 잘림 금지"를 어긴다.
    // 800px 뷰포트에서는 칼럼이 688px로 줄어 박스 두 개를 완전한 채로 담을 수 있다.
    // 높이는 넉넉히 — farm_data 주석이 길어지면(4f8dfd8) 규칙 칸이 1400px 아래로 밀려
    // 화면 밖이 잘린 띠만 찍혔다(0364867, 1504×38). shoot() 의 화면 밖 검사가 막는다.
    const ctx = await newCtx(browser, { width: 800, height: 2600 });
    await seedRoom(ctx, {
      room: CAPSTONE_ROOM,
      active: { weather: true, yolo: true, sensor: true, camera: true },
    });
    await ctx.addInitScript(
      ([room, farmvars, rulesJSON]) => {
        localStorage.setItem(`dg_farmvars:${room}`, farmvars);
        const key = `dg_sim_state:${room}`;
        const state = JSON.parse(localStorage.getItem(key));
        state.automation_rules = JSON.parse(rulesJSON);
        localStorage.setItem(key, JSON.stringify(state));
      },
      [
        CAPSTONE_ROOM,
        // 규칙 칸을 열려면(varsDone) 9개 변수를 전부 통과해야 한다.
        JSON.stringify({
          soil: true,
          hum: true,
          temp: true,
          outside_temp: true,
          rain_forecast: true,
          disease: true,
          pest: true,
          fruit: true,
          wilting: true,
        }),
        // 실제 CONDITIONS/ACTIONS 목록(app/control/app/ruleDefs.ts)에 있는 문자열 그대로 —
        // 지어낸 조건·행동이 아니다.
        JSON.stringify([
          { id: 1, source: "sensor", condition: "토양수분이 40% 아래로 내려가면(마름)", action: "물을 준다" },
        ]),
      ]
    );
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control/app`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForFunction(() => document.body.innerText.includes("farm_rules.py"));
    await page.waitForFunction(() => document.body.innerText.includes("물을 준다"));
    await ready(page);

    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const ta = document.getElementById("rule-code-cell");
      const cellBox = ta ? ta.closest("div.rounded-xl") : null;
      const addBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "추가");
      const ruleCard = [...document.querySelectorAll("div")].find(
        (d) => d.className.includes("bg-bg-card") && d.className.includes("rounded-2xl") && d.textContent.includes("물을 준다")
      );
      // 규칙 문장(만약 …→ 물을 준다)의 실제 글자 폭만 — <p>가 flex-1이라
      // getBoundingClientRect는 칸 전체 폭을 준다.
      const ruleTextEl = ruleCard ? [...ruleCard.querySelectorAll("p")].find((p) => p.textContent.includes("물을 준다")) : null;
      const textRect = (el) => {
        if (!el) return null;
        const range = document.createRange();
        range.selectNodeContents(el);
        const b = range.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      return {
        cellBox: rect(cellBox),
        ta: rect(ta),
        addBtn: rect(addBtn),
        ruleCard: rect(ruleCard),
        ruleText: textRect(ruleTextEl),
      };
    });
    if (!r.cellBox || !r.ta || !r.addBtn || !r.ruleCard || !r.ruleText)
      fail("cap-capstone-rule: 필요한 요소를 찾지 못했습니다");

    // 800px 뷰포트에서는 박스·카드 둘 다 688px — 두 개를 완전한 채로 담는다(왼쪽·
    // 오른쪽 테두리·둥근 모서리 전부 포함). 둘 사이(접힌 <details> 요약 한 줄)는
    // 테두리 없는 평범한 텍스트라 걸치는 요소가 없다.
    // ① 규칙 칸 — placeholder 문장("if soil < 40: give_water()") 글자를 가리지 않게
    // 그 문장이 끝난 뒤 빈 배경 쪽에 둔다.
    // 글자 크기가 바뀌면(0bb6de2 코드 14px) 문장 끝 위치도 바뀌므로, 고정 거리 대신 칸 오른쪽 끝 빈 곳에.
    const mark1 = { x: r.ta.x + r.ta.w - 28, y: r.ta.y + r.ta.h / 2, n: 1 };
    const mark2 = { x: r.addBtn.x + r.addBtn.w / 2, y: r.addBtn.y - 14, n: 2 };
    // ③ 추가된 규칙 카드 — "센서" 칩(카드 왼쪽 위)을 덮지 않게 카드 왼쪽 바깥
    // 여백(감싸는 section의 안쪽 패딩, 빈 배경)에 둔다.
    const mark3 = { x: r.ruleCard.x - 20, y: r.ruleCard.y + 20, n: 3 };
    await shoot(
      page,
      "cap-capstone-rule.png",
      [r.cellBox, r.ruleCard],
      [mark1, mark2, mark3],
      // 위: 0 — 박스 바로 위에 안내 문단("판서의 예: … temp > 30: fan_on()")이 있어
      // pad를 조금이라도 주면 그 줄 일부가 걸쳐 들어온다(네 변 잘림 금지 위반, 실측 확인).
      { pad: { left: 16, right: 16, top: 0, bottom: 16 } }
    );
    await ctx.close();
  }

  // ── cap-quiz.png — 마무리 퀴즈 문제 카드 한 장 ──
  if (want("cap-quiz")) {
    const ctx = await newCtx(browser, { width: 1440, height: 900 });
    await seedRoom(ctx, { room: CAPSTONE_ROOM, active: {} });
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/control/quiz`, { waitUntil: "networkidle" });
    await hideDevIndicator(page);
    await page.waitForSelector("fieldset");
    await ready(page);

    const r = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      };
      const fieldset = document.querySelector("fieldset");
      const card = fieldset?.parentElement ?? null;
      return { card: rect(card) };
    });
    if (!r.card) fail("cap-quiz: 필요한 요소를 찾지 못했습니다");

    // 번호 배지를 전부 뺀다 — 이 카드는 앱이 이미 자기 번호 원(짙은 초록 "1")을
    // 그리고, 보기는 라디오 버튼이라 어디에 배지를 놓아도 그 원 또는 라디오와
    // 겹친다(기계 검사가 실제로 잡아낸 위반). 문서 쪽 캡션으로 "① 문제 ② 보기"를
    // 설명한다 — 카드 자체가 완전한 하나의 요소라 번호 없이도 무엇을 보여주는지 분명하다.
    await shoot(page, "cap-quiz.png", [r.card], []);
    await ctx.close();
  }

  await browser.close();
  console.log("done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
