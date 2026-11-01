// scripts/make_docpdf.mjs
//
// 마크다운 문서 하나를 「사용설명서」와 같은 디자인 언어의 A4 PDF 로 렌더링한다.
//
// 실행법 (저장소 루트에서):
//   node scripts/make_docpdf.mjs <입력.md> <출력.pdf> ["문서 제목"]
//
// 예:
//   node scripts/make_docpdf.mjs "/path/00_먼저 읽어주세요.md" "/path/00_먼저 읽어주세요.pdf"
//   node scripts/make_docpdf.mjs docs/x.md docs/x.pdf "수업 대본"
//
// 제목을 생략하면 문서의 첫 번째 H1(`# ...`) 을 문서 제목으로 쓰고, 그 H1 은
// 본문에서 빼서 첫 장 맨 위 제목 블록으로 올린다. (표지 페이지는 만들지 않는다.)
//
// 동작:
//   1. 마크다운을 자체 파서로 블록 단위로 읽는다.
//      지원: h1~h4 / 문단 / 굵게 / 이탤릭 / 인라인 코드 / 코드블록(```) /
//            순서·비순서 목록(중첩 포함) / 표(셀 안 굵게·코드 포함) /
//            인용구(>, 중첩 블록 포함) / 링크 / 수평선(---)
//      (node_modules 에 마크다운 파서가 없으므로 의존성 없이 이 파일 안에서 처리한다.)
//   2. 사용설명서(docs/manual/사용설명서.html)의 CSS 토큰·서체(Paperlogy)를 그대로 쓴
//      HTML 을 만들어 임시 파일로 쓴다. 서체는 절대경로 file:// 로 건다.
//   3. Playwright chromium 으로 열고, 브라우저 안에서 블록을 한 개씩 A4 페이지에
//      담아 가며 직접 페이지를 나눈다(제목만 남는 것 방지, 표는 행 단위로 나누고
//      머리행을 반복). 각 페이지 하단에 「문서 제목 · N / 총쪽수」 풋터를 넣는다.
//   4. 페이지 넘침·표 폭 초과를 검사해 콘솔에 보고한 뒤,
//      printBackground: true, preferCSSPageSize: true 로 A4 PDF 를 저장한다.
//
// 의존성: 저장소 node_modules 의 playwright 패키지. (make_manual.mjs 와 동일)
// 환경변수: DOCPDF_KEEP_HTML=1 이면 중간 HTML 을 지우지 않고 경로를 출력한다.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.SMARTFARM_NODE_MODULES ? `${process.env.SMARTFARM_NODE_MODULES}/playwright` : "playwright");
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const fontDir = path.join(repoRoot, "deck", "assets", "fonts");

/* ============================================================
   1. 마크다운 → 블록 트리
   ============================================================ */

const RE_HEADING = /^(#{1,6})\s+(.*)$/;
const RE_HR = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const RE_FENCE = /^\s{0,3}```+\s*([A-Za-z0-9_+-]*)\s*$/;
const RE_ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;
const RE_QUOTE = /^\s{0,3}>\s?(.*)$/;
const RE_TABLE_ROW = /^\s{0,3}\|(.*)$/;
const RE_TABLE_SEP = /^\s{0,3}\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** 마크다운 텍스트를 블록 배열로 파싱한다. */
function parseBlocks(src) {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  return parseLines(lines);
}

function parseLines(lines) {
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 빈 줄
    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // 코드블록
    const fence = line.match(RE_FENCE);
    if (fence) {
      const lang = fence[1] || "";
      const body = [];
      i += 1;
      while (i < lines.length && !RE_FENCE.test(lines[i])) {
        body.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // 닫는 ```
      blocks.push({ type: "code", lang, text: body.join("\n") });
      continue;
    }

    // 수평선 (표 구분선보다 먼저 걸리지 않도록 | 로 시작하지 않는 줄만)
    if (RE_HR.test(line) && !line.trim().startsWith("|")) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // 제목
    const h = line.match(RE_HEADING);
    if (h) {
      blocks.push({ type: "heading", level: h[1].length, text: h[2].trim() });
      i += 1;
      continue;
    }

    // 표
    if (RE_TABLE_ROW.test(line) && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1])) {
      const rows = [];
      while (i < lines.length && RE_TABLE_ROW.test(lines[i])) {
        rows.push(lines[i]);
        i += 1;
      }
      blocks.push(buildTable(rows));
      continue;
    }

    // 인용구
    if (RE_QUOTE.test(line)) {
      const inner = [];
      while (i < lines.length && (RE_QUOTE.test(lines[i]) || lines[i].trim() === ">")) {
        inner.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "quote", blocks: parseLines(inner) });
      continue;
    }

    // 목록
    if (RE_ITEM.test(line)) {
      const res = parseList(lines, i);
      blocks.push(res.block);
      i = res.next;
      continue;
    }

    // 문단
    const para = [];
    while (i < lines.length) {
      const l = lines[i];
      if (l.trim() === "") break;
      if (RE_HEADING.test(l)) break;
      if (RE_FENCE.test(l)) break;
      if (RE_QUOTE.test(l)) break;
      if (RE_ITEM.test(l)) break;
      if (RE_HR.test(l) && !l.trim().startsWith("|")) break;
      if (RE_TABLE_ROW.test(l) && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1])) break;
      para.push(l.trim());
      i += 1;
    }
    if (para.length) blocks.push({ type: "para", text: para.join(" ") });
  }

  return blocks;
}

/** `| a | b |` 줄들을 표 블록으로. */
function buildTable(rowLines) {
  const cut = (l) => {
    let s = l.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    return s.split("|").map((c) => c.trim());
  };
  const head = cut(rowLines[0]);
  const sep = rowLines[1] ? cut(rowLines[1]) : [];
  const align = sep.map((s) => {
    const l = s.startsWith(":");
    const r = s.endsWith(":");
    if (l && r) return "center";
    if (r) return "right";
    return "left";
  });
  const body = rowLines.slice(2).map(cut);
  const cols = Math.max(head.length, ...body.map((r) => r.length), 1);
  const pad = (r) => {
    const out = r.slice(0, cols);
    while (out.length < cols) out.push("");
    return out;
  };
  return { type: "table", head: pad(head), align, rows: body.map(pad) };
}

/** 목록(중첩 포함)을 파싱한다. lines[start] 는 반드시 목록 항목. */
function parseList(lines, start) {
  const first = lines[start].match(RE_ITEM);
  const baseIndent = first[1].length;
  const ordered = first[3] !== undefined;
  const items = [];
  let buf = null;
  let contentIndent = 0;
  let i = start;

  const flush = () => {
    if (buf) items.push(buf);
    buf = null;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      // 빈 줄 뒤가 이 목록의 연장인지 본다.
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === "") j += 1;
      if (j >= lines.length) break;
      const nxt = lines[j];
      const nxtIndent = nxt.length - nxt.trimStart().length;
      const nxtItem = nxt.match(RE_ITEM);
      const continues =
        (nxtItem && nxtItem[1].length === baseIndent) || nxtIndent > baseIndent;
      if (!continues) break;
      if (buf) buf.lines.push("");
      i = j;
      continue;
    }

    const m = line.match(RE_ITEM);
    const indent = line.length - line.trimStart().length;

    if (m && m[1].length === baseIndent) {
      flush();
      contentIndent = line.length - m[4].length - (m[4].length ? 0 : 0);
      // 마커 뒤 본문이 시작하는 칸 수
      contentIndent = line.indexOf(m[4], m[1].length);
      if (contentIndent < 0) contentIndent = baseIndent + 2;
      buf = { lines: [m[4]], contentIndent };
      i += 1;
      continue;
    }

    if (buf && indent > baseIndent) {
      const strip = Math.min(indent, buf.contentIndent);
      buf.lines.push(line.slice(strip));
      i += 1;
      continue;
    }

    if (buf && indent <= baseIndent && !m) {
      // lazy continuation (같은 항목의 이어지는 줄)
      buf.lines.push(line.trim());
      i += 1;
      continue;
    }

    break;
  }
  flush();

  return {
    block: { type: "list", ordered, items: items.map((it) => parseLines(it.lines)) },
    next: i,
  };
}

/* ============================================================
   2. 인라인 마크업 → HTML
   ============================================================ */

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

/** 굵게·이탤릭·인라인 코드·링크를 HTML 로. */
function inline(text) {
  const codes = [];
  let s = String(text).replace(/`([^`]+)`/g, (_m, c) => {
    codes.push(c);
    return "\u0000C" + (codes.length - 1) + "\u0000";
  });

  s = escapeHtml(s);

  // 링크 [텍스트](주소)
  s = s.replace(
    /\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_m, t, u) => `<a href="${escapeAttr(u)}">${t}</a>`
  );

  // 굵게
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // 이탤릭 (별표 하나. 앞뒤가 공백/별표가 아닌 경우만)
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, "$1<em>$2</em>");

  // 코드 복원
  s = s.replace(
    /\u0000C(\d+)\u0000/g,
    (_m, i) => `<code class="chip-code">${escapeHtml(codes[Number(i)])}</code>`
  );
  return s;
}

/* ============================================================
   3. 블록 → HTML
   ============================================================ */

const QUOTE_CHARS = ['"', "“", "”", "«", "'"];
const TAG_RE = /^\s*【([^】]{1,24})】\s*(.*)$/s;

function isSpeech(t) {
  const s = String(t).trim();
  return QUOTE_CHARS.some((q) => s.startsWith(q));
}

/** 인용구가 「그대로 읽는 멘트」인지 판별한다. */
function quoteIsSpeech(blocks) {
  const first = blocks.find((b) => b.type === "para" || b.type === "list");
  if (!first) return false;
  if (first.type !== "para") return false;
  return isSpeech(first.text);
}

function renderBlocks(blocks, opts = {}) {
  return blocks.map((b) => renderBlock(b, opts)).join("\n");
}

function renderBlock(b, opts = {}) {
  switch (b.type) {
    case "heading": {
      const lvl = Math.min(b.level, 4);
      if (lvl === 1) {
        return `<h1 class="part" data-keep="1"><span class="part-txt">${inline(b.text)}</span></h1>`;
      }
      if (lvl === 2) {
        return `<h2 data-keep="1"><span class="h2-bar"></span><span class="h2-txt">${inline(
          b.text
        )}</span></h2>`;
      }
      if (lvl === 3) return `<h3 data-keep="1">${inline(b.text)}</h3>`;
      return `<h4 data-keep="1">${inline(b.text)}</h4>`;
    }

    case "para": {
      const tag = b.text.match(TAG_RE);
      if (tag) {
        // 【 】 은 원문 그대로 살린다(부호를 바꾸지 않는다).
        const label = `<span class="ment-tag">【${inline(tag[1])}】</span>`;
        const rest = tag[2] ? ` ${inline(tag[2])}` : "";
        const keep = tag[2] ? "" : ' data-keep="1"';
        return `<p class="tagline"${keep}>${label}${rest}</p>`;
      }
      if (isSpeech(b.text)) {
        return `<div class="card speech"><p>${inline(b.text)}</p></div>`;
      }
      return `<p>${inline(b.text)}</p>`;
    }

    case "quote": {
      const speech = quoteIsSpeech(b.blocks);
      const warn = b.blocks.some(
        (x) => x.type === "para" && /^\s*(⚠️|주의|경고)/.test(x.text)
      );
      const cls = `card${speech ? " speech" : ""}${warn ? " warn" : ""}`;
      return `<div class="${cls}">${renderBlocks(b.blocks, opts)}</div>`;
    }

    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      const cls = b.ordered ? "num-list" : "dot-list";
      const items = b.items
        .map((blocks) => {
          if (blocks.length === 1 && blocks[0].type === "para") {
            return `<li>${inline(blocks[0].text)}</li>`;
          }
          const parts = blocks.map((sub, idx) => {
            if (idx === 0 && sub.type === "para") return `<p class="li-lead">${inline(sub.text)}</p>`;
            return renderBlock(sub, opts);
          });
          return `<li>${parts.join("\n")}</li>`;
        })
        .join("\n");
      return `<${tag} class="${cls}">${items}</${tag}>`;
    }

    case "table": {
      const th = b.head
        .map((c, i) => `<th style="text-align:${b.align[i] || "left"}">${inline(c)}</th>`)
        .join("");
      const trs = b.rows
        .map(
          (r) =>
            `<tr>${r
              .map((c, i) => `<td style="text-align:${b.align[i] || "left"}">${inline(c)}</td>`)
              .join("")}</tr>`
        )
        .join("\n");
      const empty = b.head.every((c) => c === "") ? " headless" : "";
      const cols = ` cols-${b.head.length}`;
      return `<table class="doc-table${empty}${cols}"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`;
    }

    case "code":
      return `<pre class="code-block"><code>${escapeHtml(b.text)}</code></pre>`;

    case "hr":
      return `<div class="rule"></div>`;

    default:
      return "";
  }
}

/* ============================================================
   4. HTML 문서 조립
   ============================================================ */

function fontFace(file, weight) {
  const url = pathToFileURL(path.join(fontDir, file)).href;
  return `  @font-face { font-family: 'Paperlogy'; src: url('${url}') format('truetype');
    font-weight: ${weight}; font-style: normal; font-display: block; }`;
}

function buildHtml({ title, subtitle, bodyHtml }) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
${fontFace("Paperlogy-4Regular.ttf", 400)}
${fontFace("Paperlogy-6SemiBold.ttf", 600)}
${fontFace("Paperlogy-7Bold.ttf", 700)}
${fontFace("Paperlogy-8ExtraBold.ttf", 800)}

  :root {
    --ink: #1A1A1A;
    --ink2: #555555;
    --ink3: #666666;
    --g1: #0F4636;
    --g2: #2D7A5F;
    --g3: #4ECAA0;
    --g4: #A8E6C7;
    --g5: #E8F8F0;
    --paper: #FAFAF7;
    --warn: #B45309;
    --warn-bg: #FFF8E7;
    --border: #E5E5E5;
  }

  @page { size: A4; margin: 0; }

  * { box-sizing: border-box; }

  html, body {
    margin: 0; padding: 0;
    background: #d9d9d9;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: 'Paperlogy', -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif;
    color: var(--ink);
    word-break: keep-all;
    overflow-wrap: break-word;
    letter-spacing: 0.01em;
  }
  h1, h2, h3, h4, p, ul, ol, li, table, pre { margin: 0; padding: 0; }
  /* 한글이 섞인 코드 칩은 Paperlogy 로 떨어지게 해 본문과 어긋나지 않게 한다. */
  code, pre { font-family: 'SFMono-Regular', Menlo, Consolas, 'Paperlogy', monospace; letter-spacing: 0; }

  @media screen {
    body { padding: 24px 0; }
    .page { margin: 0 auto 24px; box-shadow: 0 6px 28px rgba(0,0,0,0.22); }
  }
  @media print {
    body { background: var(--paper); }
    .page { box-shadow: none; margin: 0; }
  }

  /* ---------- 페이지 틀 ---------- */
  .page {
    width: 210mm; height: 297mm;
    background: var(--paper);
    position: relative; overflow: hidden;
    display: flex; flex-direction: column;
    page-break-after: always; break-after: page;
  }
  .page:last-child { page-break-after: auto; break-after: auto; }

  .page-inner {
    flex: 1 1 auto; min-height: 0;
    padding: 15mm 16mm 4mm 16mm;
    overflow: hidden;
  }
  .page-inner > *:first-child { margin-top: 0 !important; }

  .footer {
    flex: 0 0 auto;
    display: flex; justify-content: space-between; align-items: center;
    padding: 3mm 16mm 8mm 16mm;
    border-top: 1px solid var(--border);
    font-size: 8.3pt; color: var(--ink3);
  }
  .footer .right { font-variant-numeric: tabular-nums; }

  /* ---------- 문서 제목 블록 ---------- */
  .doc-head { margin-bottom: 9mm; }
  .brand-row { display: flex; align-items: center; gap: 8px; margin-bottom: 5mm; }
  .brand-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--g3); }
  .brand-word { font-size: 10pt; font-weight: 700; color: var(--g1); letter-spacing: 0.02em; }
  .doc-title { font-size: 25pt; font-weight: 800; color: var(--g1); line-height: 1.3; margin-bottom: 4mm; }
  .doc-sub { font-size: 10pt; color: var(--ink2); font-weight: 600; margin-bottom: 4mm; }
  .hairline { height: 2px; background: var(--g2); border-radius: 2px; opacity: 0.85; }

  /* ---------- 본문 ---------- */
  p { font-size: 10.2pt; line-height: 1.78; margin: 2.6mm 0; }
  strong { color: var(--g1); font-weight: 700; }
  em { font-style: normal; font-weight: 600; color: var(--g2); }
  a { color: var(--g2); text-decoration: none; font-weight: 600; }

  h1.part {
    margin: 10mm 0 5mm; padding: 3.2mm 6mm;
    background: var(--g1); border-radius: 8px;
    font-size: 14pt; font-weight: 800; color: #fff; line-height: 1.4;
    break-after: avoid; page-break-after: avoid;
  }
  h1.part .chip-code, h1.part code { background: rgba(255,255,255,0.18); color: #fff; }

  h2 {
    display: flex; align-items: flex-start; gap: 8px;
    margin: 8mm 0 3.5mm; padding: 2.8mm 5mm 2.8mm 0;
    background: var(--g5); border-radius: 0 8px 8px 0;
    font-size: 12.6pt; font-weight: 800; color: var(--g1); line-height: 1.45;
    break-after: avoid; page-break-after: avoid;
  }
  h2 .h2-bar { flex: 0 0 auto; width: 5px; align-self: stretch; background: var(--g2); border-radius: 3px; }
  h2 .h2-txt { flex: 1 1 auto; padding-left: 3mm; }
  h2 .chip-code, h2 code { background: #fff; }

  h3 {
    margin: 6.5mm 0 2.5mm;
    font-size: 11.4pt; font-weight: 700; color: var(--ink); line-height: 1.5;
    break-after: avoid; page-break-after: avoid;
  }
  h3::before {
    content: ""; display: inline-block; width: 9px; height: 2px;
    background: var(--g3); vertical-align: middle; margin-right: 6px; margin-bottom: 2px;
  }
  h4 {
    margin: 5mm 0 2mm;
    font-size: 10.4pt; font-weight: 700; color: var(--g2); line-height: 1.5;
    break-after: avoid; page-break-after: avoid;
  }

  /* ---------- 코드 칩 / 코드블록 ---------- */
  .chip-code {
    display: inline; background: var(--g5); color: var(--g1);
    font-size: 0.87em; padding: 1px 5px; border-radius: 4px;
    /* 파일명·코드는 줄바꿈으로 쪼개지면 읽기 어려워 통째로 둔다.
       (넘치면 아래 검사에서 잡히므로 그대로 두어도 안전하다.) */
    white-space: nowrap;
  }
  pre.code-block {
    background: var(--g5); border-left: 4px solid var(--g2); border-radius: 6px;
    padding: 3mm 4mm; margin: 3mm 0;
    font-size: 9pt; line-height: 1.6; color: var(--g1);
    white-space: pre-wrap; word-break: break-all;
  }

  /* ---------- 카드(인용구·멘트) ---------- */
  .card {
    background: var(--g5); border-radius: 10px;
    padding: 3.4mm 5mm; margin: 3mm 0;
  }
  .card > *:first-child { margin-top: 0; }
  .card > *:last-child { margin-bottom: 0; }
  .card p { font-size: 9.8pt; line-height: 1.72; margin: 1.8mm 0; }
  .card.speech {
    border-left: 4px solid var(--g2);
    border-radius: 0 10px 10px 0;
    background: linear-gradient(0deg, var(--g5), var(--g5));
  }
  .card.speech p { font-size: 10.4pt; line-height: 1.85; color: var(--ink); }
  .card.warn { background: var(--warn-bg); border-left-color: var(--warn); }
  .card.warn strong { color: var(--warn); }
  .card .dot-list li, .card .num-list li { font-size: 9.6pt; }

  /* 【멘트】 같은 표지 */
  p.tagline { margin: 4mm 0 1.5mm; break-after: avoid; page-break-after: avoid; }
  .ment-tag {
    display: inline-block; background: var(--g1); color: #fff;
    font-size: 8.8pt; font-weight: 700; border-radius: 999px;
    padding: 1.4px 10px; margin-right: 5px; letter-spacing: 0.02em;
  }

  /* ---------- 목록 ---------- */
  ul.dot-list, ol.num-list { margin: 2.6mm 0; display: flex; flex-direction: column; gap: 1.6mm; }
  ul.dot-list { list-style: none; }
  ul.dot-list > li {
    position: relative; padding-left: 12px;
    font-size: 10pt; line-height: 1.74; color: var(--ink);
  }
  ul.dot-list > li::before {
    content: "·"; position: absolute; left: 1px; top: 0; color: var(--g2); font-weight: 700;
  }
  ol.num-list { list-style: none; counter-reset: numlist; }
  ol.num-list > li {
    position: relative; padding-left: 7.5mm; counter-increment: numlist;
    font-size: 10pt; line-height: 1.74; color: var(--ink);
  }
  ol.num-list > li::before {
    content: counter(numlist); position: absolute; left: 0; top: 0.5mm;
    width: 5mm; height: 5mm; border-radius: 5px;
    background: var(--g5); color: var(--g1); font-weight: 700; font-size: 8.6pt;
    display: flex; align-items: center; justify-content: center;
  }
  li > p { margin: 1.6mm 0; font-size: 10pt; }
  li > p.li-lead { margin-top: 0; }
  li > .card { margin: 2mm 0; }
  li ul.dot-list, li ol.num-list { margin: 1.6mm 0 0.5mm; }
  li ul.dot-list > li, li ol.num-list > li { font-size: 9.6pt; line-height: 1.68; }

  /* ---------- 표 ---------- */
  table.doc-table {
    width: 100%; max-width: 100%; table-layout: auto;
    border-collapse: collapse; font-size: 9.4pt; margin: 3mm 0;
  }
  table.doc-table th {
    background: var(--g5); color: var(--g1); text-align: left; font-weight: 700;
    padding: 2mm 2.6mm; border-bottom: 1.5px solid var(--g4);
    line-height: 1.5; vertical-align: bottom;
  }
  table.doc-table td {
    padding: 2.2mm 2.6mm; border-bottom: 1px solid #EDEDE8;
    vertical-align: top; line-height: 1.62;
  }
  table.doc-table tbody tr:last-child td { border-bottom: 1px solid #EDEDE8; }
  table.doc-table tr { break-inside: avoid; page-break-inside: avoid; }
  table.doc-table td .chip-code, table.doc-table th .chip-code { background: #fff; }
  table.doc-table.headless thead { display: none; }
  /* anywhere 로 두면 auto 레이아웃이 첫 칸을 한 글자 폭까지 줄여 버린다. */
  table.doc-table td, table.doc-table th { overflow-wrap: break-word; }
  /* 두 칸 표(증상/조치 형태)는 첫 칸이 너무 좁아지지 않게 폭을 잡아 준다. */
  table.doc-table.cols-2 th:first-child,
  table.doc-table.cols-2 td:first-child { width: 30%; }

  /* ---------- 수평선 ---------- */
  .rule {
    height: 1px; background: var(--border); margin: 7mm 0 6mm;
    position: relative;
  }
  .rule::after {
    content: ""; position: absolute; left: 0; top: -0.5px;
    width: 18mm; height: 2px; background: var(--g4); border-radius: 2px;
  }
</style>
</head>
<body>
<div id="source" style="position:absolute; left:-99999px; top:0; width:178mm;">
${bodyHtml}
</div>
<div id="pages"></div>

<script>
(async function () {
  // 실제 서체가 준비된 뒤 페이지를 나눠 인쇄 시 줄 수가 바뀌지 않게 한다.
  await document.fonts.ready;
  var DOC_TITLE = ${JSON.stringify(title)};
  var HEAD_HTML = ${JSON.stringify(headHtml({ title, subtitle }))};

  var source = document.getElementById('source');
  var pagesRoot = document.getElementById('pages');
  var blocks = Array.prototype.slice.call(source.children);
  source.parentNode.removeChild(source);

  var pages = [];
  var cur = null;
  var inner = null;

  function newPage(withHead) {
    var page = document.createElement('div');
    page.className = 'page';
    var pi = document.createElement('div');
    pi.className = 'page-inner';
    var ft = document.createElement('div');
    ft.className = 'footer';
    ft.innerHTML = '<span class="left"></span><span class="right"><span class="page-num"></span> / <span class="page-total"></span></span>';
    ft.querySelector('.left').textContent = DOC_TITLE;
    page.appendChild(pi);
    page.appendChild(ft);
    pagesRoot.appendChild(page);
    if (withHead) {
      var head = document.createElement('div');
      head.className = 'doc-head';
      head.innerHTML = HEAD_HTML;
      pi.appendChild(head);
    }
    pages.push(page);
    cur = page;
    inner = pi;
    return page;
  }

  function overflows() {
    return inner.scrollHeight - inner.clientHeight > 1;
  }

  // 페이지 끝에 「다음과 붙어 있어야 하는」 요소(제목·표지)만 남았으면 떼어 온다.
  function pullKeepers() {
    var moved = [];
    while (inner.lastElementChild) {
      var last = inner.lastElementChild;
      if (last.getAttribute('data-keep') !== '1') break;
      if (inner.children.length <= 1) break;
      inner.removeChild(last);
      moved.unshift(last);
    }
    return moved;
  }

  // 제목 등 「다음과 붙어 있어야 하는」 요소를 데리고 다음 페이지로 넘어간다.
  function advancePage() {
    var keepers = pullKeepers();
    newPage(false);
    for (var k = 0; k < keepers.length; k++) inner.appendChild(keepers[k]);
  }

  // 표를 행 단위로 나눠 담는다(지금 페이지의 남은 자리부터). 머리행은 페이지마다 반복.
  function splitTable(table) {
    var thead = table.querySelector('thead');
    var rows = Array.prototype.slice.call(table.querySelectorAll('tbody > tr'));
    var made = null;
    var tbody = null;

    function startFragment() {
      made = table.cloneNode(false);
      if (thead) made.appendChild(thead.cloneNode(true));
      tbody = document.createElement('tbody');
      made.appendChild(tbody);
      inner.appendChild(made);
    }

    startFragment();
    for (var i = 0; i < rows.length; i++) {
      tbody.appendChild(rows[i]);
      if (!overflows()) continue;
      tbody.removeChild(rows[i]);

      if (tbody.children.length === 0 && inner.children.length === 1) {
        // 빈 페이지에 머리행 + 이 행 하나도 안 들어간다 — 그대로 두고 검사에서 보고한다.
        tbody.appendChild(rows[i]);
        continue;
      }
      if (tbody.children.length === 0) {
        inner.removeChild(made);
        advancePage();
      } else {
        newPage(false);
      }
      startFragment();
      tbody.appendChild(rows[i]);
    }
    if (tbody.children.length === 0) inner.removeChild(made);
  }

  // 목록을 항목 단위로 나눠 담는다(지금 페이지의 남은 자리부터).
  function splitList(list) {
    var items = Array.prototype.slice.call(list.children);
    var made = null;

    function startFragment() {
      made = list.cloneNode(false);
      inner.appendChild(made);
    }

    startFragment();
    for (var i = 0; i < items.length; i++) {
      made.appendChild(items[i]);
      if (!overflows()) continue;
      made.removeChild(items[i]);

      if (made.children.length === 0 && inner.children.length === 1) {
        made.appendChild(items[i]);
        continue;
      }
      if (made.children.length === 0) {
        inner.removeChild(made);
        advancePage();
      } else {
        newPage(false);
      }
      startFragment();
      made.appendChild(items[i]);
    }
    if (made.children.length === 0) inner.removeChild(made);
  }

  newPage(true);

  for (var b = 0; b < blocks.length; b++) {
    var el = blocks[b];
    inner.appendChild(el);
    if (!overflows()) continue;

    inner.removeChild(el);

    // 표·목록은 나눌 수 있으므로 지금 페이지의 남은 자리부터 채운다.
    if (el.tagName === 'TABLE') { splitTable(el); continue; }
    if (el.tagName === 'UL' || el.tagName === 'OL') { splitList(el); continue; }

    // 나눌 수 없는 덩어리 — 다음 페이지로 넘긴다.
    if (inner.children.length === 0) {
      // 빈 페이지에도 안 들어간다: 그대로 담고 검사에서 보고한다.
      inner.appendChild(el);
      continue;
    }
    advancePage();
    // 페이지 첫 줄에 오는 수평선은 버린다(위가 비어 보이는 것 방지).
    if (el.classList && el.classList.contains('rule')) continue;
    inner.appendChild(el);
  }

  // 마지막 페이지가 비었으면 제거
  if (pages.length > 1) {
    var lastPage = pages[pages.length - 1];
    var lastInner = lastPage.querySelector('.page-inner');
    if (lastInner.children.length === 0) {
      lastPage.parentNode.removeChild(lastPage);
      pages.pop();
    }
  }

  var total = pages.length;
  pages.forEach(function (p, i) {
    p.querySelector('.page-num').textContent = String(i + 1);
    p.querySelector('.page-total').textContent = String(total);
  });

  document.documentElement.setAttribute('data-docpdf-ready', 'true');
})();
</script>
</body>
</html>`;
}

function headHtml({ title, subtitle }) {
  return `<div class="brand-row"><span class="brand-dot"></span><span class="brand-word">스마트팜 실습실</span></div>
<h1 class="doc-title">${inline(title)}</h1>${
    subtitle ? `\n<p class="doc-sub">${inline(subtitle)}</p>` : ""
  }
<div class="hairline"></div>`;
}

/* ============================================================
   5. 실행
   ============================================================ */

async function main() {
  const [inputArg, outputArg, titleArg] = process.argv.slice(2);
  if (!inputArg || !outputArg) {
    console.error('사용법: node scripts/make_docpdf.mjs <입력.md> <출력.pdf> ["문서 제목"]');
    process.exitCode = 2;
    return;
  }

  const mdPath = path.resolve(inputArg);
  const pdfPath = path.resolve(outputArg);
  const src = fs.readFileSync(mdPath, "utf8");

  let blocks = parseBlocks(src);

  // 첫 H1 을 문서 제목으로 올린다.
  let title = titleArg || "";
  const firstH1 = blocks.findIndex((b) => b.type === "heading" && b.level === 1);
  if (!title && firstH1 !== -1) {
    title = blocks[firstH1].text.replace(/`/g, "");
    blocks.splice(firstH1, 1);
  } else if (title && firstH1 === 0) {
    blocks.splice(firstH1, 1);
  }
  if (!title) title = path.basename(mdPath, ".md");

  // 제목 블록 바로 뒤의 수평선은 지운다.
  while (blocks.length && blocks[0].type === "hr") blocks.shift();

  const bodyHtml = renderBlocks(blocks);
  const html = buildHtml({ title, subtitle: "", bodyHtml });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "docpdf-"));
  const htmlPath = path.join(tmpDir, "doc.html");
  fs.writeFileSync(htmlPath, html, "utf8");

  const browser = await chromium.launch(process.env.SMARTFARM_CHROMIUM ? { executablePath: process.env.SMARTFARM_CHROMIUM } : {});
  const page = await browser.newPage();
  await page.emulateMedia({ media: "print" });
  const fileUrl = pathToFileURL(htmlPath).href;
  console.log(`[make_docpdf] ${path.basename(mdPath)} → ${path.basename(pdfPath)}`);
  await page.goto(fileUrl, { waitUntil: "networkidle" });

  // 서체가 실제로 붙었는지 먼저 확인한 뒤 페이지를 나눈다.
  await page.evaluate(() => document.fonts && document.fonts.ready);
  const fontOk = await page.evaluate(() => document.fonts.check('700 12pt Paperlogy'));
  if (!fontOk) console.warn("[make_docpdf] 경고: Paperlogy 서체가 로드되지 않았습니다.");

  await page.waitForFunction(
    () => document.documentElement.getAttribute("data-docpdf-ready") === "true",
    null,
    { timeout: 120000 }
  );
  await page.evaluate(() => document.fonts && document.fonts.ready);

  // ---- 검사: 페이지 넘침 · 요소 잘림 · 표 폭 ----
  const report = await page.evaluate(() => {
    const pages = Array.from(document.querySelectorAll(".page"));
    const overflow = [];
    const clipped = [];
    const wideTables = [];
    pages.forEach((p, i) => {
      const inner = p.querySelector(".page-inner");
      const over = inner.scrollHeight - inner.clientHeight;
      if (over > 1) overflow.push({ page: i + 1, over });

      const box = inner.getBoundingClientRect();
      const cs = getComputedStyle(inner);
      const top = box.top + parseFloat(cs.paddingTop);
      const bottom = box.bottom - parseFloat(cs.paddingBottom);
      const left = box.left + parseFloat(cs.paddingLeft);
      const right = box.right - parseFloat(cs.paddingRight);

      Array.from(inner.children).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.height === 0) return;
        if (r.bottom > bottom + 1 || r.top < top - 1) {
          clipped.push({
            page: i + 1,
            tag: el.tagName.toLowerCase(),
            text: (el.textContent || "").trim().slice(0, 44),
            over: Math.round(Math.max(r.bottom - bottom, top - r.top)),
          });
        }
        if (r.right > right + 1 || r.left < left - 1) {
          clipped.push({
            page: i + 1,
            tag: el.tagName.toLowerCase() + "(가로)",
            text: (el.textContent || "").trim().slice(0, 44),
            over: Math.round(Math.max(r.right - right, left - r.left)),
          });
        }
      });

      // 줄바꿈 없는 코드 칩 등이 칸 밖으로 흘러나오는지 (블록 안쪽 가로 넘침)
      inner.querySelectorAll("p, li, td, th, div.card, pre").forEach((el) => {
        if (el.scrollWidth - el.clientWidth > 1) {
          clipped.push({
            page: i + 1,
            tag: el.tagName.toLowerCase() + "(칸 밖으로)",
            text: (el.textContent || "").trim().slice(0, 44),
            over: el.scrollWidth - el.clientWidth,
          });
        }
      });

      inner.querySelectorAll("table").forEach((t) => {
        const tr = t.getBoundingClientRect();
        if (tr.width > right - left + 1) {
          wideTables.push({ page: i + 1, width: Math.round(tr.width), max: Math.round(right - left) });
        }
      });
    });
    return { total: pages.length, overflow, clipped, wideTables };
  });

  await page.pdf({
    path: pdfPath,
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: "0mm", bottom: "0mm", left: "0mm", right: "0mm" },
  });

  await browser.close();

  console.log(`[make_docpdf] ${report.total}쪽 저장: ${pdfPath}`);
  if (report.overflow.length) {
    console.warn("[make_docpdf] 넘치는 페이지:");
    report.overflow.forEach((o) => console.warn(`  - ${o.page}쪽 +${o.over}px`));
  }
  if (report.clipped.length) {
    console.warn("[make_docpdf] 페이지 경계를 넘는 요소:");
    report.clipped.forEach((c) =>
      console.warn(`  - ${c.page}쪽 <${c.tag}> +${c.over}px  "${c.text}"`)
    );
  }
  if (report.wideTables.length) {
    console.warn("[make_docpdf] A4 폭을 넘는 표:");
    report.wideTables.forEach((t) => console.warn(`  - ${t.page}쪽 ${t.width}px > ${t.max}px`));
  }
  if (!report.overflow.length && !report.clipped.length && !report.wideTables.length) {
    console.log("[make_docpdf] 검사 통과 — 잘림·넘침·표 폭 초과 없음.");
  }

  if (process.env.DOCPDF_KEEP_HTML === "1") {
    console.log(`[make_docpdf] 중간 HTML: ${htmlPath}`);
  } else {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (report.overflow.length || report.clipped.length || report.wideTables.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[make_docpdf] 실패:", err);
  process.exitCode = 1;
});
