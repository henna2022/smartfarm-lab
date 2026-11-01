#!/usr/bin/env python3
"""수업 대본 마크다운(`docs/스마트팜실습실_수업대본.md`)을 선생님이 워드에서 고칠 .docx 로 바꾼다.

  python3 scripts/make_daebon_docx.py --out 어디.docx          # docx 를 쓰고 낱말 대조
  python3 scripts/make_daebon_docx.py --out 어디.docx --pdf    # LibreOffice 로 PDF 까지 (검수용)
  python3 scripts/make_daebon_docx.py --out 어디.docx --check  # 만들지 않고 대조만 다시 돌린다

--out 은 꼭 준다(기본 경로 없음). 배포 꾸러미의 `07_수업대본.docx` 는 `scripts/make_bundle.sh` 가
이 스크립트에 --out 을 넘겨 만든다. 여기서 만드는 것은 docx 하나뿐이다.

이 문서의 성격
  · 원문을 한 글자도 바꾸지 않는다. 마크다운 기호(`#` `**` `>` `|` 백틱)만 서식이 된다.
    오탈자가 보여도 여기서 고치지 않는다 — 고칠 곳은 원본 마크다운이다.
  · 선생님이 워드에서 손대는 문서라 서식을 직접 입히지 않고 **스타일에 연결**한다.
    제목 1~3·본문·인용·목록은 워드 기본 스타일이라 스타일 창에서 일괄로 바뀐다.
  · 맨 앞에 제목 기반 클릭 목차를 둔다. 워드와 PDF에서 해당 절로 바로 이동한다.

`make_guideline.py` 의 관례(서체·여백·표 스타일·바닥글 쪽번호·`w:tblLayout fixed`)를 따르되
대본은 구조가 달라 스크립트를 따로 둔다. 두 스크립트를 import 로 엮지 않는다.

주의(스키마)
  · `w:pBdr`·`w:shd`·`w:kinsoku` … 는 `w:pPr` 안에서 자리가 정해져 있다. 아무 데나 append
    하면 워드가 파일을 못 연다. 아래 `PPR_ORDER` 로 자리를 잡아 넣는다.
  · `add_table` 이 `w:tblW` 를 이미 하나 넣어 둔다. 새로 만들면 중복이라 그 자리를 찾아 고친다.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path
from document_runtime import document_environment

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SRC = DOCS / "스마트팜실습실_수업대본.md"

FONT = "Paperlogy"
MONO = "Menlo"
GREEN = RGBColor(0x2C, 0x5F, 0x2D)
DEEP = RGBColor(0x1F, 0x45, 0x20)
GREY = RGBColor(0x66, 0x66, 0x66)
INK = RGBColor(0x1A, 0x1A, 0x1A)
CODE_INK = RGBColor(0x33, 0x33, 0x33)

QUOTE_BG = "F3F6F2"     # 교사가 읽는 멘트 블록
QUOTE_BAR = "6E9B6F"    # 그 블록의 왼쪽 세로선
CLOCK_BG = "FBF6E9"     # ⏱ 시각 표기
CLOCK_BAR = "C8A24A"
CODE_BG = "F2F2F0"      # 코드블록
HEAD_BG = "EAF1EA"      # 표 머리글
RULE = "C7D8C7"         # 수평선

BODY_PT = 10.5          # 본문 크기 — 진행 중에 읽는 글씨다
LINE = 1.45             # 행간
WIDE = 17.4             # A4 - 좌우 여백 1.8cm

# w:pPr 안 자식 순서는 스키마가 정한다 — 삽입 자리를 이 목록으로 잡는다
PPR_ORDER = (
    "w:pStyle", "w:keepNext", "w:keepLines", "w:pageBreakBefore", "w:framePr", "w:widowControl",
    "w:numPr", "w:suppressLineNumbers", "w:pBdr", "w:shd", "w:tabs", "w:suppressAutoHyphens",
    "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE",
    "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind",
    "w:contextualSpacing", "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection",
    "w:textAlignment", "w:textboxTightWrap", "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr",
    "w:sectPr", "w:pPrChange",
)
TBLPR_AFTER_TBLW = (
    "w:jc", "w:tblCellSpacing", "w:tblInd", "w:tblBorders", "w:shd", "w:tblLayout",
    "w:tblCellMar", "w:tblLook", "w:tblCaption", "w:tblDescription", "w:tblPrChange",
)


# ───────────────────────────────────────────────── XML 도우미
def _pPr_put(pPr, tag: str, **attrs):
    """w:pPr 자식을 스키마가 정한 자리에 넣는다(이미 있으면 그것을 고친다)."""
    el = pPr.find(qn(tag))
    if el is None:
        el = OxmlElement(tag)
        pPr.insert_element_before(el, *PPR_ORDER[PPR_ORDER.index(tag) + 1:])
    for k, v in attrs.items():
        el.set(qn(k), v)
    return el


def _shade_pPr(pPr, fill: str):
    _pPr_put(pPr, "w:shd", **{"w:val": "clear", "w:color": "auto", "w:fill": fill})


def _left_bar(pPr, color: str, sz: str = "18", space: str = "8"):
    """왼쪽 세로선 — 인용·시각 표기를 본문에서 떼어 놓는다."""
    bdr = pPr.find(qn("w:pBdr"))
    if bdr is None:
        bdr = OxmlElement("w:pBdr")
        pPr.insert_element_before(bdr, *PPR_ORDER[PPR_ORDER.index("w:pBdr") + 1:])
    left = OxmlElement("w:left")
    left.set(qn("w:val"), "single")
    left.set(qn("w:sz"), sz)
    left.set(qn("w:space"), space)
    left.set(qn("w:color"), color)
    bdr.append(left)


def _bottom_rule(pPr, color: str = RULE, sz: str = "6"):
    bdr = pPr.find(qn("w:pBdr"))
    if bdr is None:
        bdr = OxmlElement("w:pBdr")
        pPr.insert_element_before(bdr, *PPR_ORDER[PPR_ORDER.index("w:pBdr") + 1:])
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), sz)
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)
    bdr.append(bottom)


def _fonts(style, name: str):
    rf = style.element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"):
        rf.set(qn(attr), name)


def _run_font(run, name: str):
    rf = run._element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"):
        rf.set(qn(attr), name)


def _shade_cell(cell, fill: str):
    el = OxmlElement("w:shd")
    el.set(qn("w:val"), "clear")
    el.set(qn("w:color"), "auto")
    el.set(qn("w:fill"), fill)
    cell._tc.get_or_add_tcPr().append(el)


def _field(run, instr: str, *, dirty: bool = False):
    """begin → instrText → separate → (자리표시) → end 로 필드 하나를 만든다."""
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    if dirty:
        begin.set(qn("w:dirty"), "true")
    run._r.append(begin)
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = instr
    run._r.append(it)
    sep = OxmlElement("w:fldChar")
    sep.set(qn("w:fldCharType"), "separate")
    run._r.append(sep)


def _field_end(run):
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(end)


def _fixed_layout(t, widths):
    """지정한 칸 너비를 워드·LibreOffice 가 그대로 쓰게 한다 — 없으면 균등 분할된다."""
    tblPr = t._tbl.tblPr
    tblPr.get_or_add_tblLayout().set(qn("w:type"), "fixed")
    w = tblPr.find(qn("w:tblW"))       # add_table 이 이미 하나 넣어 둔다 — 또 넣으면 중복이다
    if w is None:
        w = OxmlElement("w:tblW")
        tblPr.insert_element_before(w, *TBLPR_AFTER_TBLW)
    w.set(qn("w:w"), str(int(sum(widths) * 567)))
    w.set(qn("w:type"), "dxa")
    grid = OxmlElement("w:tblGrid")
    for cm in widths:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(int(cm * 567)))
        grid.append(gc)
    old = t._tbl.find(qn("w:tblGrid"))
    if old is not None:
        t._tbl.replace(old, grid)
    else:
        t._tbl.insert(1, grid)


# ───────────────────────────────────────────────── 문서·스타일
def new_doc() -> Document:
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.top_margin = Cm(1.7)
    sec.bottom_margin = Cm(1.6)
    sec.left_margin = sec.right_margin = Cm(1.8)
    sec.footer_distance = Cm(0.9)

    # python-docx 기본 템플릿의 <w:zoom w:val="bestFit"/> 는 스키마 검사에서 걸린다
    zoom = doc.settings.element.find(qn("w:zoom"))
    if zoom is not None:
        zoom.attrib.clear()
        zoom.set(qn("w:percent"), "100")
    # 워드가 열 때 목차 필드를 갱신할지 물어본다
    upd = OxmlElement("w:updateFields")
    upd.set(qn("w:val"), "true")
    doc.settings.element.append(upd)
    return doc


def _para_style(doc, name, base="Normal"):
    st = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    st.base_style = doc.styles[base]
    st.quick_style = True
    return st


def setup_styles(doc):
    """워드 기본 스타일에 연결한다 — 선생님이 스타일 창에서 한 번에 고칠 수 있게."""
    n = doc.styles["Normal"]
    n.font.name = FONT
    n.font.size = Pt(BODY_PT)
    n.font.color.rgb = INK
    _fonts(n, FONT)
    # 언어 태그가 없으면 LibreOffice 가 한글을 글자 단위로 줄바꿈한다(어절이 쪼개진다).
    # ko-KR 로 못 박아 한국어 규칙(공백 단위 줄바꿈)을 태운다.
    rpr = n.element.get_or_add_rPr()
    lang = rpr.find(qn("w:lang"))
    if lang is None:
        lang = OxmlElement("w:lang")
        rpr.append(lang)
    lang.set(qn("w:val"), "ko-KR")
    lang.set(qn("w:eastAsia"), "ko-KR")
    n.paragraph_format.space_before = Pt(0)
    n.paragraph_format.space_after = Pt(6)
    n.paragraph_format.line_spacing = LINE
    npr = n.element.get_or_add_pPr()
    _pPr_put(npr, "w:kinsoku", **{"w:val": "1"})        # 한국어 금칙 처리
    _pPr_put(npr, "w:wordWrap", **{"w:val": "0"})       # 낱말 중간에서 자르지 않는다
    _pPr_put(npr, "w:overflowPunct", **{"w:val": "1"})
    _pPr_put(npr, "w:autoSpaceDE", **{"w:val": "1"})
    _pPr_put(npr, "w:autoSpaceDN", **{"w:val": "1"})
    _pPr_put(npr, "w:snapToGrid", **{"w:val": "0"})

    # 아래위로 잇달아 놓이는 밑줄은 굵기·색이 같으면 워드가 한 덩이로 묶어 **사이 선을 그리지
    # 않는다**(구분선 → 1부 제목 → 슬라이드 제목이 줄줄이 붙는 자리가 그렇다). 굵기와 색을
    # 서로 다르게 두어 각자 자기 선을 그리게 한다.
    def head(name, size, color, before, after, *, bold=True, rule=None):
        st = doc.styles[name]
        st.font.name = FONT
        st.font.size = Pt(size)
        st.font.bold = bold
        st.font.italic = False
        st.font.color.rgb = color
        _fonts(st, FONT)
        pf = st.paragraph_format
        pf.space_before, pf.space_after = Pt(before), Pt(after)
        pf.line_spacing = 1.25
        pf.keep_with_next = True
        pf.page_break_before = False
        if rule:
            _bottom_rule(st.element.get_or_add_pPr(), *rule)
        return st

    head("Title", 24, GREEN, 0, 6)
    head("Heading 1", 18, GREEN, 26, 10, rule=("9CBB9E", "12"))    # 「N부」
    head("Heading 2", 15, DEEP, 22, 8, rule=(RULE, "6"))           # 「슬라이드 N …」 — 눈으로 찾는 자리
    head("Heading 3", 12.5, DEEP, 14, 5)
    head("Heading 4", 11, INK, 10, 4)

    q = doc.styles["Quote"]                              # 교사가 읽는 멘트·주의 블록
    q.font.name = FONT
    q.font.size = Pt(BODY_PT)
    q.font.italic = False
    q.font.color.rgb = INK
    _fonts(q, FONT)
    qpf = q.paragraph_format
    qpf.left_indent, qpf.right_indent = Cm(0.55), Cm(0.2)
    qpf.space_before, qpf.space_after = Pt(2), Pt(2)
    qpf.line_spacing = LINE
    qpr = q.element.get_or_add_pPr()
    _left_bar(qpr, QUOTE_BAR)
    _shade_pPr(qpr, QUOTE_BG)
    _pPr_put(qpr, "w:contextualSpacing", **{"w:val": "1"})

    clock = _para_style(doc, "시각 표기")                  # ⏱ 로 시작하는 줄
    cpf = clock.paragraph_format
    cpf.left_indent = Cm(0.35)
    cpf.space_before, cpf.space_after = Pt(6), Pt(6)
    cpr = clock.element.get_or_add_pPr()
    _left_bar(cpr, CLOCK_BAR, sz="24")
    _shade_pPr(cpr, CLOCK_BG)

    cb = _para_style(doc, "코드 블록")
    cb.font.name = MONO
    cb.font.size = Pt(9.5)
    cb.font.color.rgb = CODE_INK
    _fonts(cb, MONO)
    bpf = cb.paragraph_format
    bpf.left_indent = Cm(0.5)
    bpf.space_before, bpf.space_after = Pt(1), Pt(1)
    bpf.line_spacing = 1.2
    bpf.keep_together = True
    _shade_pPr(cb.element.get_or_add_pPr(), CODE_BG)
    _pPr_put(cb.element.get_or_add_pPr(), "w:contextualSpacing", **{"w:val": "1"})

    ic = doc.styles.add_style("인라인 코드", WD_STYLE_TYPE.CHARACTER)
    ic.base_style = doc.styles["Default Paragraph Font"]
    ic.font.name = MONO
    ic.font.size = Pt(9.5)
    ic.font.color.rgb = CODE_INK
    _fonts(ic, MONO)
    ic.quick_style = True

    note = _para_style(doc, "편집 안내")                   # 원문에 없는, 이 파일에만 있는 안내 줄
    note.font.size = Pt(9)
    note.font.color.rgb = GREY
    note.paragraph_format.space_after = Pt(3)

    rule = _para_style(doc, "구분선")
    rule.paragraph_format.space_before = Pt(8)
    rule.paragraph_format.space_after = Pt(10)
    _bottom_rule(rule.element.get_or_add_pPr(), "DCE4DC", "4")

    tb = _para_style(doc, "표 본문")
    tb.font.size = Pt(9.5)
    tpf = tb.paragraph_format
    tpf.space_before, tpf.space_after = Pt(1.5), Pt(1.5)
    tpf.line_spacing = 1.25
    th = _para_style(doc, "표 머리글", base="표 본문")
    th.font.bold = True
    th.font.color.rgb = GREEN

    for name, left in (("List Bullet", 0.65), ("List Bullet 2", 1.25)):
        st = doc.styles[name]
        st.font.name = FONT
        st.font.size = Pt(BODY_PT)
        _fonts(st, FONT)
        pf = st.paragraph_format
        pf.left_indent = Cm(left)
        pf.space_before, pf.space_after = Pt(1), Pt(3)
        pf.line_spacing = LINE
    for name, left in (("List Paragraph", 0.65),):        # 번호 목록 — 원문 번호를 그대로 둔다
        st = doc.styles[name]
        st.font.name = FONT
        st.font.size = Pt(BODY_PT)
        _fonts(st, FONT)
        pf = st.paragraph_format
        pf.left_indent = Cm(left + 0.35)
        pf.first_line_indent = Cm(-0.35)
        pf.space_before, pf.space_after = Pt(1), Pt(3)
        pf.line_spacing = LINE


def build_footer(doc):
    sec = doc.sections[0]
    p = sec.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    usable = sec.page_width - sec.left_margin - sec.right_margin
    # 탭 하나로 쪽 번호를 한가운데 세운다. Footer 기본 스타일에도 탭이 있어서, 여기서
    # 가운데 탭을 직접 잡아 두지 않으면 워드·LibreOffice 가 서로 다른 자리에 세운다.
    p.paragraph_format.tab_stops.add_tab_stop(int(usable / 2), WD_TAB_ALIGNMENT.CENTER)
    head = p.add_run("스마트팜 실습실 · 수업 대본")
    head.font.size, head.font.color.rgb = Pt(7.5), GREY
    _run_font(head, FONT)
    tail = p.add_run("\t")
    tail.font.size, tail.font.color.rgb = Pt(8.5), GREY
    _run_font(tail, FONT)
    _field(tail, " PAGE ")
    num = p.add_run("1")
    num.font.size, num.font.color.rgb = Pt(8.5), GREY
    _field_end(num)


# ───────────────────────────────────────────────── 마크다운 → 블록
FENCE = re.compile(r"^\s*```")
HEADING = re.compile(r"^(#{1,6})\s+(.*)$")
HR = re.compile(r"^\s*(-{3,}|\*{3,}|_{3,})\s*$")
QUOTE = re.compile(r"^(\s*)>\s?(.*)$")
ULI = re.compile(r"^(\s*)[-*+]\s+(.*)$")
OLI = re.compile(r"^(\s*)(\d+[.)])\s+(.*)$")
TABLE_SEP = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def parse_blocks(text: str) -> list[tuple]:
    """줄 단위 대본이라 한 줄이 곧 한 블록이다. 인용·표·코드블록만 여러 줄을 묶는다."""
    lines = text.split("\n")
    blocks: list[tuple] = []
    i, n = 0, len(lines)
    while i < n:
        ln = lines[i]
        if not ln.strip():
            i += 1
            continue

        if FENCE.match(ln):                                   # 코드블록
            i += 1
            body = []
            while i < n and not FENCE.match(lines[i]):
                body.append(lines[i])
                i += 1
            i += 1
            blocks.append(("code", body))
            continue

        if HR.match(ln):
            blocks.append(("hr",))
            i += 1
            continue

        m = HEADING.match(ln)
        if m:
            blocks.append(("h", len(m.group(1)), m.group(2).strip()))
            i += 1
            continue

        if ln.lstrip().startswith("|") and i + 1 < n and TABLE_SEP.match(lines[i + 1]):
            rows = []
            while i < n and lines[i].lstrip().startswith("|"):
                rows.append(lines[i])
                i += 1
            blocks.append(("table", rows))
            continue

        m = QUOTE.match(ln)
        if m:                                                 # 인용 — 이어지는 줄을 한 덩이로
            depth = len(m.group(1))
            items = []
            while i < n:
                mm = QUOTE.match(lines[i])
                if not mm:
                    break
                items.append((len(mm.group(1)), mm.group(2)))
                i += 1
            blocks.append(("quote", depth, items))
            continue

        m = OLI.match(ln)
        if m:
            blocks.append(("oli", len(m.group(1)), m.group(2), m.group(3).strip()))
            i += 1
            continue

        m = ULI.match(ln)
        if m:
            blocks.append(("uli", len(m.group(1)), m.group(2).strip()))
            i += 1
            continue

        blocks.append(("p", len(ln) - len(ln.lstrip()), ln.strip()))
        i += 1
    return blocks


# ───────────────────────────────────────────────── 인라인
INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))", re.S)
BOLD = re.compile(r"^\*\*(.+?)\*\*$", re.S)
CODE = re.compile(r"^`([^`]+)`$")
LINK = re.compile(r"^\[([^\]]+)\]\(([^)\s]+)\)$")


def add_inline(doc, p, text: str, *, bold: bool = False, size: float | None = None):
    """마크다운 인라인 기호만 서식으로 바꾼다. 글자는 그대로 둔다."""
    for tok in INLINE.split(text):
        if not tok:
            continue
        m = BOLD.match(tok)
        if m:
            add_inline(doc, p, m.group(1), bold=True, size=size)
            continue
        m = CODE.match(tok)
        if m:
            r = p.add_run(m.group(1))
            r.style = doc.styles["인라인 코드"]
            if bold:
                r.bold = True
            if size:
                r.font.size = Pt(size)
            continue
        m = LINK.match(tok)
        if m:                                     # 링크는 글자를 남기고 주소를 괄호로 (원문에는 없다)
            add_inline(doc, p, m.group(1), bold=bold, size=size)
            r = p.add_run(f" ({m.group(2)})")
            r.font.color.rgb = GREY
            _run_font(r, FONT)
            if size:
                r.font.size = Pt(size)
            continue
        r = p.add_run(tok)
        _run_font(r, FONT)
        if bold:
            r.bold = True
        if size:
            r.font.size = Pt(size)


# ───────────────────────────────────────────────── 표
def _cells(row: str) -> list[str]:
    s = row.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def _disp(s: str) -> int:
    """한글은 두 칸으로 세어 칸 너비를 잡는다."""
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in s)


def _widths(grid: list[list[str]], total: float = WIDE, minw: float = 1.5) -> list[float]:
    cols = len(grid[0])
    # 글자 수에 그대로 비례시키면 짧은 칸이 지나치게 눌린다(대본의 표는 한쪽 칸만 길다).
    # 0.7 제곱으로 눌러 긴 칸은 넉넉히, 짧은 칸은 읽을 만큼 준다.
    score = [max(4, max(_disp(r[j]) for r in grid)) ** 0.7 for j in range(cols)]
    w = [total * s / sum(score) for s in score]
    # 좁은 칸은 최소 너비를 주고, 모자란 만큼을 넓은 칸에서 비례로 뺀다
    short = [j for j in range(cols) if w[j] < minw]
    if short:
        debt = sum(minw - w[j] for j in short)
        rest = [j for j in range(cols) if j not in short]
        pool = sum(w[j] for j in rest)
        for j in short:
            w[j] = minw
        for j in rest:
            w[j] -= debt * w[j] / pool
    # 짧은 칸은 가장 긴 글이 한 줄에 들어갈 만큼(표 폭의 30%까지) 넓혀 어절 중간·꼬리 줄바꿈을 막는다
    # (「47 → 3/8」「.env.local / 이 저장이 안 / 된다」「활동지 / 칸」). 모자란 폭은 자기 몫보다 넓은 칸들의
    # 남는 폭에서 비례로 빼고, 다 못 채우면 몫이 작은 칸부터 채운다.
    want = [max(minw, min(0.3 * total, max(_disp(re.sub(r"[*`]", "", r[j])) for r in grid) * 0.17 + 0.6))
            for j in range(cols)]
    spare = sum(max(0.0, w[j] - want[j]) for j in range(cols))
    give, left = {}, spare
    for j in sorted((j for j in range(cols) if w[j] < want[j]), key=lambda j: want[j]):
        give[j] = min(want[j] - w[j], left)
        left -= give[j]
    if spare - left > 0:
        taken = spare - left
        w = [x - taken * (x - want[j]) / spare if x > want[j] else x for j, x in enumerate(w)]
        for j, g in give.items():
            w[j] += g
    assert abs(sum(w) - total) < 0.01, (w, total)
    if sum(want) <= total:   # 다 들어갈 수 있는 표는 모든 칸이 한 줄 몫 이상이어야 한다
        assert all(w[j] >= want[j] - 0.01 for j in range(cols)), (w, want)
    return [round(x, 2) for x in w]


def add_table(doc, rows: list[str]):
    head = _cells(rows[0])
    aligns = [c.strip() for c in _cells(rows[1])]
    body = [_cells(r) for r in rows[2:]]
    cols = len(head)
    body = [(r + [""] * cols)[:cols] for r in body]
    widths = _widths([head] + body)

    t = doc.add_table(rows=1 + len(body), cols=cols)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False

    for j, htxt in enumerate(head):
        c = t.rows[0].cells[j]
        _shade_cell(c, HEAD_BG)
        p = c.paragraphs[0]
        p.style = doc.styles["표 머리글"]
        add_inline(doc, p, htxt)
    for i, row in enumerate(body, start=1):
        for j, v in enumerate(row):
            p = t.rows[i].cells[j].paragraphs[0]
            p.style = doc.styles["표 본문"]
            if aligns[j].startswith(":") and aligns[j].endswith(":"):
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            elif aligns[j].endswith(":"):
                p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            add_inline(doc, p, v)

    for row in t.rows:
        row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
        for j, c in enumerate(row.cells):
            c.width = Cm(widths[j])
    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))   # 쪽이 넘어가면 머리글 반복
    _fixed_layout(t, widths)
    doc.add_paragraph()                                                  # 표 뒤 숨돌림
    return t


# ───────────────────────────────────────────────── 앞머리(제목·안내·목차)
LEAD_NOTE = "이 대본은 수업 환경에 맞게 고쳐 쓸 수 있습니다. 차례의 제목을 누르면 해당 절로 이동합니다."


def _heading_anchor(index: int) -> str:
    return f"daebon_heading_{index}"


def _bookmark(p, index: int):
    start = OxmlElement("w:bookmarkStart")
    start.set(qn("w:id"), str(index + 1))
    start.set(qn("w:name"), _heading_anchor(index))
    end = OxmlElement("w:bookmarkEnd")
    end.set(qn("w:id"), str(index + 1))
    p._p.append(start)
    p._p.append(end)


def front_matter(doc, title: str, blocks: list[tuple]):
    p = doc.add_paragraph(style="Title")
    add_inline(doc, p, title)
    note = doc.add_paragraph(style="편집 안내")
    r = note.add_run(LEAD_NOTE)
    _run_font(r, FONT)
    doc.add_paragraph(style="편집 안내")

    toc_title = doc.add_paragraph()
    add_inline(doc, toc_title, "차례", bold=True, size=14)
    toc_title.paragraph_format.keep_with_next = True
    for idx, block in enumerate(blocks):
        if block[0] != "h" or block[1] > 2:
            continue
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Cm(0 if block[1] == 1 else 0.45)
        p.paragraph_format.space_before = Pt(5 if block[1] == 1 else 0)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.keep_with_next = block[1] == 1
        add_inline(doc, p, block[2], bold=block[1] == 1, size=10)
        link = OxmlElement("w:hyperlink")
        link.set(qn("w:anchor"), _heading_anchor(idx))
        link.set(qn("w:history"), "1")
        for run in list(p._p.findall(qn("w:r"))):
            link.append(run)
        p._p.append(link)


# ───────────────────────────────────────────────── 조립
def _tiny(p, half_pt: str = "12"):
    """빈 문단의 키를 줄인다 — 문단 기호 크기를 직접 잡아야 줄어든다."""
    rpr = _pPr_put(p._p.get_or_add_pPr(), "w:rPr")
    for tag in ("w:sz", "w:szCs"):
        sz = rpr.find(qn(tag))
        if sz is None:
            sz = OxmlElement(tag)
            rpr.append(sz)
        sz.set(qn("w:val"), half_pt)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    return p


def render(doc, blocks: list[tuple]):
    for idx, b in enumerate(blocks):
        kind = b[0]
        nxt = blocks[idx + 1][0] if idx + 1 < len(blocks) else None

        if kind == "hr":
            doc.add_paragraph(style="구분선")

        elif kind == "h":
            level = min(b[1], 4)
            p = doc.add_paragraph(style=f"Heading {level}")
            add_inline(doc, p, b[2])
            _bookmark(p, idx)

        elif kind == "quote":
            for indent, text in b[2]:
                p = doc.add_paragraph(style="Quote")
                if indent:                                   # 목록 안에 들어간 인용
                    p.paragraph_format.left_indent = Cm(0.55 + 0.6 * (indent // 2))
                if text.strip():
                    m = ULI.match(text)
                    if m:                                    # 인용 안 목록 — 글머리 기호만 붙인다
                        p.paragraph_format.left_indent = Cm(1.0)
                        p.paragraph_format.first_line_indent = Cm(-0.35)
                        r = p.add_run("· ")
                        _run_font(r, FONT)
                        add_inline(doc, p, m.group(2).strip())
                    else:
                        add_inline(doc, p, text.strip())
                else:
                    _tiny(p)                                 # 인용 안 빈 줄 — 음영을 잇는다
            if nxt == "quote":
                # 인용 덩이가 잇달아 오면 붙어 버린다(같은 스타일끼리는 간격이 접힌다).
                # 사이에 작은 빈 줄을 하나 세워 서로 다른 덩이로 보이게 한다.
                _tiny(doc.add_paragraph(), "16")

        elif kind == "code":
            for line in b[1]:
                p = doc.add_paragraph(style="코드 블록")
                r = p.add_run(line)
                _run_font(r, MONO)

        elif kind == "table":
            add_table(doc, b[1])

        elif kind == "uli":
            level = 2 if b[1] >= 2 else 1
            p = doc.add_paragraph(style="List Bullet" if level == 1 else "List Bullet 2")
            add_inline(doc, p, b[2])

        elif kind == "oli":
            p = doc.add_paragraph(style="List Paragraph")
            if b[1] >= 2:
                p.paragraph_format.left_indent = Cm(1.6)
            r = p.add_run(f"{b[2]} ")                        # 원문 번호를 글자 그대로 둔다
            _run_font(r, FONT)
            add_inline(doc, p, b[3])

        else:                                                # 문단
            indent, text = b[1], b[2]
            style = "시각 표기" if text.startswith("⏱") else "Normal"
            p = doc.add_paragraph(style=style)
            if indent:                                       # 목록에 딸린 이어지는 문단
                p.paragraph_format.left_indent = Cm(0.65 + 0.6 * (indent // 2))
            if text.startswith("【"):
                p.paragraph_format.keep_with_next = True     # 【멘트】와 그 뒤 인용을 붙여 둔다
            add_inline(doc, p, text)


def build(src: Path, out: Path) -> Path:
    blocks = parse_blocks(src.read_text(encoding="utf-8"))
    title = blocks[0][2] if blocks and blocks[0][0] == "h" and blocks[0][1] == 1 else src.stem
    doc = new_doc()
    setup_styles(doc)
    build_footer(doc)
    front_matter(doc, title, blocks[1:])
    first_body_paragraph = len(doc.paragraphs)
    render(doc, blocks[1:])
    # A standalone page-break paragraph can overflow the full table of contents
    # and create an empty page. Start the first body paragraph on a new page.
    doc.paragraphs[first_body_paragraph].paragraph_format.page_break_before = True
    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    return out


# ───────────────────────────────────────────────── 검증
def _strip_md(text: str) -> list[str]:
    """마크다운 기호를 걷어내고 낱말만 남긴다 — 내용 보존 대조용."""
    words: list[str] = []
    in_code = False
    for ln in text.split("\n"):
        if FENCE.match(ln):
            in_code = not in_code
            continue
        if not in_code:
            if HR.match(ln) or TABLE_SEP.match(ln) and ln.lstrip().startswith("|"):
                continue
            ln = HEADING.sub(r"\2", ln)
            ln = re.sub(r"^\s*>\s?", " ", ln)
            ln = re.sub(r"^\s*([-*+]|\d+[.)])\s+", " ", ln)
            ln = ln.replace("|", " ").replace("**", "").replace("`", "")
        words += ln.split()
    return words


def _docx_text(path: Path) -> tuple[str, int, int]:
    """본문 문단 + 표 셀의 글자를 모두 긁는다."""
    doc = Document(str(path))
    chunks: list[str] = []
    npara = ntable = 0

    for p in doc.paragraphs:
        npara += 1
        chunks.append(p.text)
    for t in doc.tables:
        ntable += 1
        for row in t.rows:
            for c in row.cells:
                for p in c.paragraphs:
                    chunks.append(p.text)
    return "\n".join(chunks), npara, ntable


def check(src: Path, out: Path) -> int:
    """원문 낱말이 하나도 빠지지 않았는지, 표 수·행 수가 맞는지 본다."""
    text_md = src.read_text(encoding="utf-8")
    words = _strip_md(text_md)
    text, npara, ntable = _docx_text(out)
    hay = re.sub(r"\s+", "", text)
    missing = [w for w in words if re.sub(r"\s+", "", w) not in hay]

    md = [b for b in parse_blocks(text_md) if b[0] == "table"]
    md_tables = len(md)
    md_rows = sum(len(b[1]) - 1 for b in md)              # 정렬행은 표가 아니라 기호다
    doc = Document(str(out))
    doc_rows = sum(len(t.rows) for t in doc.tables)

    print(f"  문단 {npara} · 표 {len(doc.tables)}(원문 {md_tables}) · "
          f"표 행 {doc_rows}(원문 {md_rows})")
    print(f"  낱말 대조 {len(words)}개 중 빠진 낱말 {len(missing)}개")
    for w in missing[:40]:
        print(f"    빠짐: {w}")
    ok = not missing and len(doc.tables) == md_tables and doc_rows == md_rows
    return 0 if ok else 1


BUNDLED_SOFFICE = Path("/Users/henna/.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/override/soffice")


def to_pdf(path: Path) -> Path | None:
    """검수용 PDF. 산출 폴더에는 다른 사람이 만든 같은 이름의 PDF 가 있을 수 있어
    임시 폴더에만 쓴다 — 이 스크립트가 만드는 것은 docx 하나뿐이다."""
    exe = Path(os.environ.get("SMARTFARM_SOFFICE", str(BUNDLED_SOFFICE))).expanduser()
    if exe.absolute() != BUNDLED_SOFFICE:
        raise ValueError("SMARTFARM_SOFFICE는 번들 LibreOffice 경로만 사용할 수 있습니다.")
    if not exe.is_file():
        return None
    outdir = Path(tempfile.mkdtemp(prefix="daebon-pdf-"))
    with document_environment() as font_env:
        subprocess.run([str(exe), "--headless", "--convert-to", "pdf", "--outdir", str(outdir),
                    str(path)], check=True, capture_output=True, env=font_env)
    return outdir / (path.stem + ".pdf")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=str(SRC))
    ap.add_argument("--out", required=True, help="쓸 docx 경로 (꾸러미는 make_bundle.sh 가 넘김)")
    ap.add_argument("--pdf", action="store_true", help="LibreOffice 로 PDF 까지 (검수용)")
    ap.add_argument("--check", action="store_true", help="만들지 않고 대조만 다시 돌린다")
    args = ap.parse_args()
    src, out = Path(args.src), Path(args.out)

    if not args.check:
        build(src, out)
        print(f"  wrote {out}")
    rc = check(src, out)

    if args.pdf:
        pdf = to_pdf(out)
        print(f"  wrote {pdf}" if pdf else "  경고: LibreOffice 가 없어 PDF 는 건너뜁니다.",
              file=sys.stderr if pdf is None else sys.stdout)
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
