#!/usr/bin/env python3
"""교사용 교안 「스마트팜 실습실 — 수업 가이드라인」을 생성한다.

  python3 scripts/make_guideline.py           # docx 만 docs/ 에 씀
  python3 scripts/make_guideline.py --pdf     # LibreOffice 로 PDF 까지 (목차 쪽수 채움)

이 문서의 성격
  · 읽고 진행하는 멘트는 `docs/스마트팜실습실_수업대본.md` 가 맡는다. 교안은 준비·구조·
    문제 해결의 기준표다 — 같은 멘트를 두 문서에 두면 반드시 어긋난다.
  · 그래서 본문은 표와 한 줄 항목으로만 쓴다. 두 줄이 넘는 문단이 생기면 그건
    표로 쪼갤 신호다.
  · 수업 시간은 적지 않는다(선생님마다 다름). 시간 배분은 4절 비중표(%)로만 보이고,
    컷 리스트는 순서만, 점검은 시각 대신 이정표로 쓴다(대본과 같은 비중).

부록 C(방배정표)는 한 쪽이다. `스마트팜실습실_방배정표_인쇄용.pdf` 는 scripts/make_roomsheet.py 가
같은 본문(room_sheet_body)으로 따로 만든다. 부록 C 를 고치면 그 스크립트도 다시 돌린다.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import unicodedata
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image as PILImage

import tighten_tails   # 아주 조금 넘친 꼬리 줄을 자간으로 끌어올리는 공통 조판 규칙(활동지와 같은 모듈)

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT = DOCS / "스마트팜실습실_수업_가이드라인.docx"
IMG = DOCS / "guide-img"   # scripts/make_guide_figs.mjs 가 만드는 공유 그림 (FIG 담당)

# ───────────────────────────────────────────────── 디자인 토큰
# 색·치수는 `docs/manual/사용설명서.html` 의 :root 를 그대로 옮긴 것이다.
# 그 문서가 조판 기준이고, 여기서는 docx 가 표현할 수 있는 범위에서 따라간다.
INK = RGBColor(0x1A, 0x1A, 0x1A)      # --ink   본문
INK2 = RGBColor(0x55, 0x55, 0x55)     # --ink2  부제·안내문
INK3 = RGBColor(0x66, 0x66, 0x66)     # --ink3  머리글·바닥글
G1 = RGBColor(0x0F, 0x46, 0x36)       # --g1    절 제목 칩·표 머리글 글자
G2 = RGBColor(0x2D, 0x7A, 0x5F)       # --g2    헤어라인·질문 글자
WARN = RGBColor(0xB4, 0x53, 0x09)     # --warn  경고 콜아웃 제목

GREEN = G1              # 옛 이름 — callout(color=GREEN) 호출부가 kind 판정에 쓴다
GREY = INK2             # 옛 이름 — 안내문 색

# 음영·테두리는 hex 문자열이다 (w:shd · w:pBdr 는 RGBColor 를 못 받는다)
G1_HEX = "0F4636"
G2_HEX = "2D7A5F"
G3_HEX = "4ECAA0"       # --g3  소제목 왼쪽 세로 막대
G5_HEX = "E8F8F0"       # --g5  표 머리글 틴트·팁 상자·목차 번호 칩
WARN_BG = "F2DEAC"      # --warn-bg  흑백 휘도 222.3 — 팁 상자(E8F8F0, 244.0)와 21.7 차이로 복사기에서 갈린다
WARN_HEX = "8A3D06"     # 새 배경에서 5.66:1 (옛 B45309 은 3.72:1 로 본문 기준 미달)
BORDER = "E5E5E5"       # --border  머리글 아래 선·표 머리글 아래 선
ROW_RULE = "EFEFEF"     # td border-bottom  행 사이 옅은 가로선
BAND_BG = "F7FAF8"      # 매트릭스 줄무늬·표 안 구분줄 (G5 를 절반 농도로)
CODE_BG = "EEF5F0"      # chip-code 의 --g5 를 블록용으로 반 톤 낮춘 값
FORM_RULE = "C9C9C0"    # 부록 C 기입용 격자 — 이 문서에서 격자를 남기는 유일한 표
DOT_RULE = "D8D8D0"     # 목차 행 아래 점선

FONT = "Paperlogy"   # 덱·활동지와 같은 서체 (~/Library/Fonts 설치본을 LibreOffice 가 PDF 에 싣는다)
MONO = "Menlo"
BODY_PT = 10.5          # 워드 A4 본문
LINE = 18.5             # 본문 10.5pt의 176%, 고정 행간(pt)
TABLE_LINE = 17.0       # 표 10pt의 170%, 고정 행간(pt)
TABLE_PT = 10.0          # 표 안 글자 — 본문보다 한 단계만 작게
SMALL_PT = 9.0          # 소제목 아래 안내문·캡션
META_PT = 8.0           # 머리글·바닥글
IMG_LEFT_FIX = Cm(-0.316)  # LibreOffice 인라인 그림의 왼쪽 오프셋 보정
WIDE = 17.0             # A4 21cm - 좌우 여백 각 2cm

DOC_DATE = date.today().isoformat()   # --date 로 덮어쓴다

# w:pPr · w:tblPr · w:tcPr 안의 자식 순서는 스키마가 정한다 — 삽입 자리를 이 목록으로 잡는다
PPR_ORDER = (
    "w:pStyle", "w:keepNext", "w:keepLines", "w:pageBreakBefore", "w:framePr", "w:widowControl",
    "w:numPr", "w:suppressLineNumbers", "w:pBdr", "w:shd", "w:tabs", "w:suppressAutoHyphens",
    "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE",
    "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind",
    "w:contextualSpacing", "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection",
    "w:textAlignment", "w:textboxTightWrap", "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr",
    "w:sectPr", "w:pPrChange",
)
TBLPR_ORDER = (
    "w:tblStyle", "w:tblpPr", "w:tblOverlap", "w:bidiVisual", "w:tblStyleRowBandSize",
    "w:tblStyleColBandSize", "w:tblW", "w:jc", "w:tblCellSpacing", "w:tblInd", "w:tblBorders",
    "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook", "w:tblCaption", "w:tblDescription",
    "w:tblPrChange",
)
TCPR_ORDER = (
    "w:cnfStyle", "w:tcW", "w:gridSpan", "w:hMerge", "w:vMerge", "w:tcBorders", "w:shd",
    "w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText", "w:vAlign", "w:hideMark",
)
EDGE_ORDER = ("w:top", "w:left", "w:bottom", "w:right", "w:insideH", "w:insideV")


# ───────────────────────────────────────────────── XML 도우미
def _put(parent, order, tag, **attrs):
    """스키마가 정한 자리에 자식을 넣는다 (이미 있으면 그것을 고친다)."""
    el = parent.find(qn(tag))
    if el is None:
        el = OxmlElement(tag)
        parent.insert_element_before(el, *order[order.index(tag) + 1:])
    for k, v in attrs.items():
        el.set(qn(k), v)
    return el


def _pPr_put(pPr, tag: str, **attrs):
    return _put(pPr, PPR_ORDER, tag, **attrs)


def _tblPr_put(tblPr, tag: str, **attrs):
    return _put(tblPr, TBLPR_ORDER, tag, **attrs)


def _tcPr_put(tcPr, tag: str, **attrs):
    return _put(tcPr, TCPR_ORDER, tag, **attrs)


def _shade_pPr(pPr, fill: str):
    _pPr_put(pPr, "w:shd", **{"w:val": "clear", "w:color": "auto", "w:fill": fill})


def _edge_put(bdr, tag: str, val: str, sz: str, color: str, space: str = "0"):
    """w:pBdr · w:tblBorders 의 자식도 top→left→bottom→right→insideH→insideV 순서가 강제다.
    OxmlElement 로 만든 pBdr 는 python-docx 의 삽입 도우미가 없어 자리를 직접 찾는다."""
    old = bdr.find(qn(tag))
    if old is not None:
        bdr.remove(old)
    e = OxmlElement(tag)
    e.set(qn("w:val"), val)
    e.set(qn("w:sz"), sz)
    e.set(qn("w:space"), space)
    e.set(qn("w:color"), color)
    later = {qn(s) for s in EDGE_ORDER[EDGE_ORDER.index(tag) + 1:]}
    pos = len(bdr)
    for idx, child in enumerate(bdr):
        if child.tag in later:
            pos = idx
            break
    bdr.insert(pos, e)
    return e


def _left_bar(pPr, color: str, sz: str = "18", space: str = "8"):
    """왼쪽 세로 굵은 선 — 콜아웃과 소제목이 이걸로 본문에서 떨어져 나온다."""
    _edge_put(_pPr_put(pPr, "w:pBdr"), "w:left", "single", sz, color, space)


def _bottom_rule(pPr, color: str = BORDER, sz: str = "6", val: str = "single"):
    _edge_put(_pPr_put(pPr, "w:pBdr"), "w:bottom", val, sz, color, "4")


def _fonts(style, name: str):
    rf = style.element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"):
        rf.set(qn(attr), name)


def _run_font(run, name: str = FONT):
    """한글은 w:eastAsia까지 네 속성을 다 찍어야 폰트가 바뀐다."""
    rf = run._element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"):
        rf.set(qn(attr), name)
    return run


def _rPr_shade(run, fill: str):
    """글자 배경(문자 음영) — 칩 모양을 내는 유일한 docx 수단이다."""
    el = OxmlElement("w:shd")
    el.set(qn("w:val"), "clear")
    el.set(qn("w:color"), "auto")
    el.set(qn("w:fill"), fill)
    run._element.get_or_add_rPr().append(el)
    return run


def _shade(cell, hex_fill: str):
    _tcPr_put(cell._tc.get_or_add_tcPr(), "w:shd",
              **{"w:val": "clear", "w:color": "auto", "w:fill": hex_fill})


def _field(run, instr: str, *, dirty: bool = False):
    """begin → instrText → separate → (자리표시) → end. separate가 없으면 워드가 결과 자리를 못 잡는다."""
    _run_font(run)  # 필드 명령·구분자도 결과와 같은 서체를 명시한다.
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
    _run_font(run)  # 결과와 end 를 함께 담은 run 도 포함한다.
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(end)


def _disp(s: str) -> int:
    """한글 2칸·영문 1칸 — 매달린 들여쓰기를 쓸지 두 문단으로 펼지 고르는 데 쓴다."""
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in s)


def _fixed_layout(t, widths):
    """지정한 칸 너비를 그대로 쓰게 한다 — w:tblLayout fixed가 없으면 균등 분할된다."""
    tblPr = t._tbl.tblPr
    _tblPr_put(tblPr, "w:tblLayout", **{"w:type": "fixed"})
    # add_table 이 w:tblW 를 이미 하나 넣어 둔다 — 새로 넣으면 중복이다
    _tblPr_put(tblPr, "w:tblW",
               **{"w:w": str(int(sum(widths) * 567)), "w:type": "dxa"})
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


def _scale(widths, total: float = WIDE):
    """호출부에 적힌 cm 값을 비율로만 읽어 지금 본문 폭에 맞춘다 — 호출부를 안 고쳐도 된다."""
    s = sum(widths)
    return [w * total / s for w in widths]


# ───────────────────────────────────────────────── 문서·스타일
def new_doc() -> Document:
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.top_margin = Cm(2.5)
    sec.bottom_margin = Cm(3.0)
    sec.left_margin = sec.right_margin = Cm(2.0)
    sec.header_distance = Cm(1.2)
    sec.footer_distance = Cm(1.5)
    sec.different_first_page_header_footer = True   # 표지에는 머리글·바닥글을 걸지 않는다

    # python-docx 기본 템플릿의 <w:zoom w:val="bestFit"/> 는 스키마 검사에서 걸린다
    zoom = doc.settings.element.find(qn("w:zoom"))
    if zoom is not None:
        zoom.attrib.clear()
        zoom.set(qn("w:percent"), "100")
    compat = doc.settings.element.find(qn("w:compat"))
    if compat is None:
        compat = OxmlElement("w:compat")
        doc.settings.element.append(compat)
    for tag in ("w:suppressSpacingAtTopOfPage", "w:suppressSpBfAfterPgBrk"):
        el = OxmlElement(tag)
        el.set(qn("w:val"), "1")
        compat.append(el)
    setup_styles(doc)
    return doc


def _para_style(doc, name, base="Normal"):
    st = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    st.base_style = doc.styles[base]
    st.quick_style = True
    return st


def setup_styles(doc):
    """크기·색·간격은 전부 이름 있는 스타일로 둔다 — 교사가 워드 스타일 창에서 한 번에 고칠 수 있게."""
    n = doc.styles["Normal"]
    n.font.name = FONT
    n.font.size = Pt(BODY_PT)
    n.font.color.rgb = INK
    _fonts(n, FONT)
    # 언어 태그가 없으면 LibreOffice 가 한글을 중국어·일본어처럼 글자 단위로 줄바꿈한다 —
    # 어절 중간에서 낱말이 쪼개진다. eastAsia 를 ko-KR 로 못 박아 한국어 규칙(공백 단위)을 태운다.
    # 라틴 문자 쪽(w:val)까지 ko-KR 로 두면 안 된다 — 그러면 숫자·영문에도 한국어 규칙이 걸려
    # 「38」이 「3」/「8」로, 「WSD」가 「W」/「SD」로 줄 끝에서 갈린다(실측). w:val 은 en-US 로
    # 둬야 라틴 토큰이 통째로 다음 줄로 넘어간다. w:wordWrap 만으로는 막히지 않는다.
    rpr = n.element.get_or_add_rPr()
    lang = rpr.find(qn("w:lang"))
    if lang is None:
        lang = OxmlElement("w:lang")
        rpr.append(lang)
    lang.set(qn("w:val"), "en-US")
    lang.set(qn("w:eastAsia"), "ko-KR")
    pf = n.paragraph_format
    pf.space_before, pf.space_after = Pt(0), Pt(8)
    pf.line_spacing = Pt(LINE)
    pf.alignment = WD_ALIGN_PARAGRAPH.LEFT      # 양쪽 정렬 금지 — keep-all 과 겹치면 어절 사이가 벌어진다
    npr = n.element.get_or_add_pPr()
    for tag in ("w:kinsoku", "w:overflowPunct", "w:autoSpaceDE", "w:autoSpaceDN",
                "w:widowControl"):
        _pPr_put(npr, tag, **{"w:val": "1"})
    _pPr_put(npr, "w:wordWrap", **{"w:val": "0"})     # 낱말 중간에서 자르지 않는다
    _pPr_put(npr, "w:snapToGrid", **{"w:val": "0"})

    # 굵기·색이 같은 밑줄이 위아래로 잇달으면 워드가 한 덩이로 묶어 사이 선을 안 그린다.
    # 절 제목은 sz 16·G2, 목차 행은 sz 4·DOT_RULE 로 서로 다르게 둔다.
    def head(name, size, color, before, after, *, rule=None, bar=None, indent=None):
        st = doc.styles[name]
        st.font.name = FONT
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.italic = False
        st.font.color.rgb = color
        _fonts(st, FONT)
        p = st.paragraph_format
        p.space_before, p.space_after = Pt(before), Pt(after)
        p.line_spacing = Pt(size * 1.4)
        p.keep_with_next = True
        p.keep_together = True
        p.page_break_before = False
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        if indent is not None:
            p.left_indent = Cm(indent)
        spr = st.element.get_or_add_pPr()
        if rule:
            _bottom_rule(spr, *rule)
        if bar:
            _left_bar(spr, *bar)
        return st

    head("Title", 30, G1, 0, 6, rule=(G2_HEX, "12"))
    head("Heading 1", 17, INK, 16, 7, rule=(G2_HEX, "16"))             # 절 제목 — 2pt 초록 헤어라인
    head("Heading 2", 12.5, INK, 22, 8, bar=(G3_HEX, "18", "6"), indent=0.32)
    head("Heading 3", 11, G1, 20, 6)

    def sty(name, *, size=BODY_PT, color=None, bold=False, mono=False,
            left=None, right=None, first=None, before=0, after=8, line=None,
            keep_next=False, keep_together=False, contextual=False,
            shade=None, bar=None, tabs=()):
        st = _para_style(doc, name)
        st.font.name = MONO if mono else FONT
        st.font.size = Pt(size)
        st.font.bold = bold
        if color is not None:
            st.font.color.rgb = color
        _fonts(st, MONO if mono else FONT)
        p = st.paragraph_format
        p.space_before, p.space_after = Pt(before), Pt(after)
        if line is not None:
            p.line_spacing = line
        if left is not None:
            p.left_indent = Cm(left)
        if right is not None:
            p.right_indent = Cm(right)
        if first is not None:
            p.first_line_indent = Cm(first)
        p.keep_with_next = keep_next
        p.keep_together = keep_together
        for pos, align, leader in tabs:
            p.tab_stops.add_tab_stop(Cm(pos), align, leader)
        spr = st.element.get_or_add_pPr()
        if contextual:
            _pPr_put(spr, "w:contextualSpacing", **{"w:val": "1"})
        if shade:
            _shade_pPr(spr, shade)
        if bar:
            _left_bar(spr, *bar)
        return st

    sty("여백", size=4, before=0, after=0, line=Pt(1))   # 빈 문단 = 간격 장치. 높이만 줄인다
    sty("소제목 안내", size=SMALL_PT, color=INK2, after=6, keep_next=True)
    sty("불릿", left=0.42, first=-0.42, after=5, keep_together=True)
    sty("정의 용어", bold=True, color=G1, before=6, after=0, keep_next=True)
    sty("정의 본문", left=0.4, after=8)
    sty("정의 항목", left=3.9, first=-3.9, after=5, keep_together=True,
        tabs=((3.9, WD_TAB_ALIGNMENT.LEFT, None),))
    sty("질문", bold=True, color=G2, before=7, after=1, keep_next=True)
    sty("답", left=0.45, after=8)
    sty("코드 블록", size=10, color=INK, mono=True, left=0.4, right=0.2,
        before=14, after=14, line=Pt(17), keep_together=True, shade=CODE_BG, contextual=True)
    # 색면 상자는 keep_together 로 통째로 묶는다 — 쪽 경계에서 잘리면 아래 테두리 없이
    # 끊긴 상자가 남아 「여기서 끝인가」로 읽힌다.
    sty("팁 상자", left=0.5, right=0.25, before=14, after=14, line=Pt(LINE),
        shade=G5_HEX, bar=(G1_HEX, "24"), keep_together=True)
    sty("주의 상자", left=0.5, right=0.25, before=14, after=14, line=Pt(LINE),
        shade=WARN_BG, bar=(WARN_HEX, "24"), keep_together=True)
    sty("카드 용어", bold=True, color=G1, left=0.5, right=0.25, before=3, after=0,
        line=Pt(LINE), keep_next=True, shade=G5_HEX, bar=(G1_HEX, "24"),
        keep_together=True)
    sty("카드 본문", left=4.3, right=0.25, first=-3.8, before=0, after=5, line=Pt(LINE),
        shade=G5_HEX, bar=(G1_HEX, "24"), keep_together=True,
        tabs=((4.3, WD_TAB_ALIGNMENT.LEFT, None),))
    sty("표 머리글", size=TABLE_PT, bold=True, color=G1, before=0, after=0, line=Pt(TABLE_LINE), keep_next=True)
    sty("표 본문", size=TABLE_PT, color=INK, before=0, after=0, line=Pt(TABLE_LINE))
    sty("표 구분줄", size=TABLE_PT, bold=True, color=G1, before=0, after=0, line=Pt(TABLE_LINE), keep_next=True)
    sty("목차 행", before=0, after=0, line=1.3)
    sty("머리글", size=META_PT, color=INK3, after=0)
    sty("바닥글", size=META_PT, color=INK3, after=0)

    # 색면 바깥은 본문 경계, 글자는 좌우 같은 8pt 안쪽에 둔다.
    for name, fill in (("팁 상자", G5_HEX), ("주의 상자", WARN_BG),
                       ("코드 블록", CODE_BG), ("카드 용어", G5_HEX),
                       ("카드 본문", G5_HEX)):
        st = doc.styles[name]
        pf = st.paragraph_format
        pf.left_indent = Pt(8)
        pf.right_indent = Pt(8)
        if name == "카드 본문":
            pf.left_indent = Cm(3.8) + Pt(8)
        bdr = _pPr_put(st.element.get_or_add_pPr(), "w:pBdr")
        for edge in ("w:left", "w:right"):
            if edge == "w:left" and name != "코드 블록":
                continue
            _edge_put(bdr, edge, "single", "0", fill, "8")

    ch = doc.styles.add_style("인라인 코드", WD_STYLE_TYPE.CHARACTER)   # 사용설명서 .chip-code
    ch.font.name = MONO
    ch.font.size = Pt(10)
    ch.font.color.rgb = G1
    _fonts(ch, MONO)
    ch.quick_style = True
    return doc


# ───────────────────────────────────────────────── 머리글·바닥글
def _styleref_field(p, style_name, size_pt):
    """머리글에 STYLEREF 필드를 넣는다. 그 쪽에 있는 style_name 문단의 글자를 따온다.
    LibreOffice 가 PDF 로 뽑을 때 필드를 못 풀면 빈칸이 되므로, 생성 뒤 PDF 에서 확인할 것."""
    from docx.text.run import Run
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), ' STYLEREF "%s" \\* MERGEFORMAT ' % style_name)
    inner = OxmlElement("w:r")
    fld.append(inner)
    p._p.append(fld)
    result = Run(inner, p)
    _run_font(result)
    result.font.size, result.font.color.rgb = Pt(size_pt), INK3
    result.add_text("")


def build_header(doc: Document):
    sec = doc.sections[0]
    p = sec.header.paragraphs[0]
    p.style = doc.styles["머리글"]
    r = p.add_run("스마트팜 실습실 · 수업 교안")
    r.font.size, r.font.color.rgb = Pt(META_PT), INK3
    _run_font(r)
    # 지금 몇 절인지 쪽마다 알려준다 — 상호참조가 § 번호라 이게 없으면 목차를 왕복해야 한다.
    # STYLEREF 는 Heading 1 문단(h1 이 쓰는 스타일)의 글자를 그 쪽 기준으로 따온다.
    # 절 이름은 왼쪽 탭(약 5.5cm)에, 판 날짜는 본문 폭(17.2cm) 오른쪽 정렬 탭에 세운다 — §2-GUIDE-7.
    p.paragraph_format.tab_stops.add_tab_stop(Cm(5.5), WD_TAB_ALIGNMENT.LEFT)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(WIDE), WD_TAB_ALIGNMENT.RIGHT)
    tabr = p.add_run("\t")
    _run_font(tabr)
    _styleref_field(p, "Heading 1", META_PT)
    dr = p.add_run("\t" + DOC_DATE)      # 판 날짜 — 낱장만 남아도 어느 판인지 판별된다
    dr.font.size, dr.font.color.rgb = Pt(META_PT), INK3
    _run_font(dr)
    _bottom_rule(p._p.get_or_add_pPr(), BORDER, sz="4")


def build_footer(doc: Document):
    sec = doc.sections[0]
    p = sec.footer.paragraphs[0]
    p.style = doc.styles["바닥글"]
    usable = sec.page_width - sec.left_margin - sec.right_margin
    p.paragraph_format.tab_stops.add_tab_stop(int(usable), WD_TAB_ALIGNMENT.RIGHT)
    tail = p.add_run("\t")
    _field(tail, " PAGE ")
    n1 = p.add_run("1")
    _field_end(n1)
    p.add_run(" / ")
    r2 = p.add_run("")
    _field(r2, " NUMPAGES ")
    n2 = p.add_run("1")
    _field_end(n2)
    for r in p.runs:
        r.font.size, r.font.color.rgb = Pt(META_PT), INK3
        _run_font(r)


# ───────────────────────────────────────────────── 문단 도우미
def para(doc, text="", *, size=None, bold=False, color=None, before=None, after=None,
         align=None, indent=None, style=None):
    """크기·색을 안 주면 스타일에 맡긴다. 준 경우에만 run에 얹는다."""
    p = doc.add_paragraph(style=style or ("Normal" if text else "여백"))
    if before is not None:
        p.paragraph_format.space_before = Pt(before)
    if after is not None:
        p.paragraph_format.space_after = Pt(after)
    if align is not None:
        p.alignment = align
    if indent is not None:
        p.paragraph_format.left_indent = Cm(indent)
    if text:
        r = p.add_run(text)
        if size is not None:
            r.font.size = Pt(size)
        if bold:
            r.font.bold = True
        if color is not None:
            r.font.color.rgb = color
        _run_font(r)
    return p


def note(doc, text):
    """소제목 아래 안내문·코드 캡션 — 뒤에 오는 것과 떨어지지 않는다."""
    p = doc.add_paragraph(style="소제목 안내")
    _run_font(p.add_run(text))
    return p


def _last_is_text_para(doc) -> bool:
    kids = [c for c in doc.element.body.iterchildren()
            if c.tag in (qn("w:p"), qn("w:tbl"))]
    if not kids or kids[-1].tag == qn("w:tbl"):
        return False
    return bool("".join(kids[-1].itertext()).strip())


def h1(doc, num, text):
    """절 제목. 번호는 색 칩, 제목은 먹, 아래는 2pt 초록 헤어라인.
    큰 장 제목은 언제나 새 쪽에서 시작한다(page_break_before). 그래서 앞 절과의
    숨돌림 빈 문단은 두지 않는다 — 쪽 바꿈과 겹치면 앞 쪽 맨 아래 빈 줄로 남거나
    넘쳐서 완전히 빈 쪽을 만든다."""
    p = doc.add_paragraph(style="Heading 1")
    p.paragraph_format.page_break_before = True
    p.paragraph_format.space_before = Pt(0)
    # 표 뒤 여백 빈 문단도 같은 이유로 지운다. 표가 쪽 끝까지 차면 이 문단만 다음 쪽으로 넘쳐 빈 쪽이 생겼다(7절 끝).
    prev = p._p.getprevious()
    if prev is not None and prev.tag == qn("w:p") and not prev.xpath(".//w:t | .//w:drawing | .//w:br | .//w:sectPr"):
        prev.getparent().remove(prev)
    chip = p.add_run(f" {num}. ")                  # 글자는 반드시 "N." 을 유지한다 (목차 2패스)
    chip.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    chip.font.bold = True
    _run_font(chip)
    _rPr_shade(chip, G1_HEX)
    _run_font(p.add_run(" "))                   # 칩 뒤 빈칸도 Paperlogy (안 주면 Carlito 로 찍힌다)
    t = p.add_run(text)
    t.font.bold = True
    _run_font(t)
    return p


def h2(doc, text, hint=None):
    p = doc.add_paragraph(style="Heading 2")
    _run_font(p.add_run(text))
    if hint:
        note(doc, hint)
    return p


def h3(doc, text):
    """표에서 푼 소제목."""
    p = doc.add_paragraph(style="Heading 3")
    _run_font(p.add_run(text))
    return p


def bullet(doc, text, *, indent=None, size=None):
    p = doc.add_paragraph(style="불릿")
    r = p.add_run(f"· {text}")
    if size is not None:
        r.font.size = Pt(size)
    _run_font(r)
    return p


def code(doc, text, *, indent=0.32):
    """학생이 그대로 타이핑하는 문장 — 판서와 글자가 같아야 한다."""
    lines = text.split("\n")
    out = None
    for i, line in enumerate(lines):
        p = doc.add_paragraph(style="코드 블록")
        p.paragraph_format.space_before = Pt(14 if i == 0 else 0)
        p.paragraph_format.space_after = Pt(14 if i == len(lines) - 1 else 0)
        p.paragraph_format.keep_with_next = i < len(lines) - 1
        r = p.add_run(line)
        _run_font(r, MONO)
        out = out or p
    return out


# 공유 그림 안 굵은 제목을 뺀 만큼(§1-1), 문서마다 다는 작은 그림 이름표.
# 「그림 N · 이름」— N 은 이 문서 안에서 매기는 순번, 이름은 지휘자가 정한 고정 문구다.
FIG_LABELS = {
    "journey": "오늘 수업의 흐름",
    "dataflow": "데이터가 흐르는 길",
    "desk": "책상 위 구성",
    "room": "방 번호와 보드 스티커",
    "ai-flow": "AI를 가르치는 다섯 단계",
    "transfer": "적은 사진으로도 배우는 까닭",
    "overfit": "외우기와 실력은 다르다",
    "confusion": "AI 성적표 네 칸",
    "hold": "확신이 낮으면 판정 미루기",
    "prep": "준비 시간표",
    "trouble": "막혔을 때",
    "sql": "SQL 문장 읽는 법",
    "rule": "STEP 4 자동화 규칙",
}
_FIG_N = [0]   # build() 시작마다 리셋 — 문서 안 그림 번호 순번

CAP_MAX_CM = 17.0   # 캡처 인쇄 폭 상한 — scratchpad/capsize.py 와 같은 기준


def _cap_min_width_cm(src: Path) -> float:
    """캡처(cap/*.png, DPR 2 로 찍는다)가 인쇄물에서 앱의 13px 글자를 읽을 수 있는
    최소 폭(cm). capsize.py 와 같은 산식: 인쇄 폭 mm >= CSS 폭 px(=PNG 폭÷2) x 0.21
    (13px 글자가 약 7.7pt 로 인쇄되는 선). 캡처 파일이 다시 잘리면 이 폭도 따라 바뀐다 —
    폭을 호출부에 하드코딩하지 않는 이유."""
    px_w, _ = PILImage.open(src).size
    css_w = px_w / 2
    return (css_w * 0.21) / 10


def figure(doc, name, *, width=WIDE, caption=None, label=None, optional=False):
    """docs/guide-img 의 공유 그림 한 장 (FIG 담당의 make_guide_figs.mjs 산출물, cap/ 은 CAPS 담당).
    이름표 「그림 N · 이름」을 그림 바로 위에 단다(그림 안에는 굵은 제목이 없다 — §1-1).
    label 을 안 주면 FIG_LABELS 에서 찾는다(공유 그림). 앱 캡처(cap/*.png)는 이름이 고정 목록에
    없으니 호출부가 label 을 직접 준다.
    caption 을 주면 그림 아래 두세 줄 풀이를 붙인다 — 그림에 없는 정보(몇 번 슬라이드와 짝인지 등)만 적는다.
    optional=True 면 파일이 없을 때 자리 표시 없이 통째로 건너뛴다(아직 안 찍은 새 캡처)."""
    src = IMG / name
    if optional and not src.exists():
        return None
    stem = Path(name).stem
    label = label or FIG_LABELS.get(stem)
    if label:
        _FIG_N[0] += 1
        tag = doc.add_paragraph()
        tag.paragraph_format.space_before = Pt(14)
        tag.paragraph_format.space_after = Pt(4)
        tag.paragraph_format.keep_with_next = True
        r = tag.add_run(f"그림 {_FIG_N[0]} · {label}")
        r.font.size, r.font.bold, r.font.color.rgb = Pt(SMALL_PT), True, G1
        _run_font(r)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0) if label else Pt(14)
    p.paragraph_format.line_spacing = 1.0
    p.paragraph_format.space_after = Pt(4) if caption else Pt(14)
    p.paragraph_format.keep_with_next = bool(caption)
    if src.exists():
        display_width = min(width, WIDE)
        if str(name).replace("\\", "/").startswith("cap/"):
            # 지정 폭과 캡처가 요구하는 최소 폭 중 큰 쪽 — 상한은 본문 폭
            display_width = min(max(width, _cap_min_width_cm(src)), CAP_MAX_CM, WIDE)
        if name == "hold.png":
            display_width = WIDE
        p.paragraph_format.left_indent = IMG_LEFT_FIX + Cm((WIDE - display_width) / 2)
        p.add_run().add_picture(str(src), width=Cm(display_width))
    else:
        # CAPS/FIG 아직 작업 중 — 자리만 비워 두고 계속 진행한다(§3 그림 대기, 최종 빌드 전엔 없어야 한다)
        miss = p.add_run(f"[[ 그림 대기 중: {name} ]]")
        miss.font.color.rgb = WARN
        _run_font(miss)
    if caption:
        cap = note(doc, "\n".join(line.rstrip(".") for line in caption.split("\n")))
        cap.paragraph_format.keep_together = True
        cap.paragraph_format.keep_with_next = False
        cap.paragraph_format.space_after = Pt(14)
    return p


def callout(doc, label, text, *, color=None, kind=None):
    """kind: 'warn'(주의·안전) | 'tip'(교사 참고·연출 원리). 옛 호출부는 color로 고른다."""
    if kind is None:
        kind = "tip" if color is GREEN else "warn"
    if doc.paragraphs and doc.paragraphs[-1].style.name in ("팁 상자", "주의 상자"):
        gap = para(doc, "", before=0, after=0)
        gap.paragraph_format.line_spacing = Pt(14)
        gap.paragraph_format.keep_with_next = True
    p = doc.add_paragraph(style="주의 상자" if kind == "warn" else "팁 상자")
    lab = p.add_run(label)
    lab.font.bold = True
    lab.font.color.rgb = WARN if kind == "warn" else G1
    _run_font(lab)
    p.add_run("\n")                       # 같은 문단이라 음영이 한 덩이가 된다
    _run_font(p.add_run(text))
    return p


# ───────────────────────────────────────────────── 표 대신 쓰는 조판
def deflist(doc, rows, *, tint=False, term_max=12, mono=()):
    """[[용어, 설명], ...]을 표 대신 정의 목록으로 편다. 글자는 그대로 둔다."""
    block = []
    for term, body in rows:
        if _disp(term) <= term_max * 2:
            p = doc.add_paragraph(style="카드 본문" if tint else "정의 항목")
            t = p.add_run(term)
            t.font.bold = True
            t.font.color.rgb = G1
            _run_font(t)
            p.add_run("\t")
            r = p.add_run(body)
            if term in mono:
                r.style = doc.styles["인라인 코드"]
                _run_font(r, MONO)
            else:
                _run_font(r)
        else:
            tp = doc.add_paragraph(style="카드 용어" if tint else "정의 용어")
            _run_font(tp.add_run(term))
            bp = doc.add_paragraph(style="카드 본문" if tint else "정의 본문")
            if tint:
                bp.paragraph_format.first_line_indent = Cm(0)
                bp.paragraph_format.left_indent = Cm(0.9)
            _run_font(bp.add_run(body))
        if tint:
            # 항목 내부와 용어·설명 쌍은 붙이고, 항목 사이는 쪽 나눔을 허용한다.
            block.append(p if _disp(term) <= term_max * 2 else tp)
            if _disp(term) > term_max * 2:
                block.append(bp)
    if tint and block:
        # 긴 요약은 항목 사이에서 나눠 앞쪽 지면이 과하게 비지 않게 한다.
        block[0].paragraph_format.space_before = Pt(14)
        block[-1].paragraph_format.space_after = Pt(14)
    else:
        para(doc, "", after=5)


def unpack(doc, rows, *, box=None):
    """[[라벨, 해설], ...] 을 소제목 + 문단으로 푼다 — 각주 같은 긴 해설이 본문 폭을 다 쓴다.
    예전엔 colhead 로 「영역 / 예시 문구」같은 열 이름을 위에 얹었지만, 소제목+문단은
    실제로 옆으로 나란한 두 칸이 아니라 그 열 위치를 가리킬 자리가 없었다(안 쓰이는 열 표시)."""
    for label, body in rows:
        h3(doc, label)
        para(doc, body, style=box)
    para(doc, "", after=4)


def glossary(doc, rows, *, hang=3.9):
    """부록 A — 그룹 문자열은 소제목으로 올리고 각 항목은 매달린 들여쓰기 한 문단으로."""
    for row in rows:
        if isinstance(row, str):
            h3(doc, row)
            continue
        term, mean = row
        p = doc.add_paragraph(style="정의 항목")
        p.paragraph_format.space_after = Pt(3.5)  # 부록 A만 항목 아래 여백을 5pt에서 축소
        p.paragraph_format.left_indent = Cm(hang)
        p.paragraph_format.first_line_indent = Cm(-hang)
        p.paragraph_format.tab_stops.add_tab_stop(Cm(hang), WD_TAB_ALIGNMENT.LEFT)
        t = p.add_run(term)
        t.font.bold = True
        t.font.color.rgb = G1
        _run_font(t)
        p.add_run("\t")
        _run_font(p.add_run(mean))
    para(doc, "", after=5)


def unfold(doc, text, sep=" · ", *, check=False):
    """한 칸 안에 나열된 것을 줄바꿈으로 편다. 구분자만 지우고 글자는 보존한다.

    check=True 는 체크리스트다 — §3 의 체크리스트와 같은 성격이므로 같은 그릇(표의
    체크 열)에 담는다. 인쇄한 뒤 손으로 표시할 때 칸이 있는 쪽이 낫다."""
    pieces = [s.strip() for s in text.split(sep) if s.strip()]
    if check:
        rows: list[list[str]] = []

        def flush():
            if rows:
                table(doc, None, [list(r) for r in rows], [0.8, 17.0], check_col=0, keep_together=True)   # 쪽 사이로 갈리지 않게
                rows.clear()

        for piece in pieces:
            if not piece.startswith("□"):          # 나열 앞에 붙은 라벨은 소제목이 된다
                flush()
                h3(doc, piece)
                continue
            rows.append(["□", piece[1:].lstrip()])
        flush()
        return
    for piece in pieces:
        p = doc.add_paragraph(style="불릿")
        _run_font(p.add_run(piece))
    para(doc, "", after=4)


# ───────────────────────────────────────────────── 표
def _borders(t, *, grid=False):
    b = _tblPr_put(t._tbl.tblPr, "w:tblBorders")
    for old in list(b):
        b.remove(old)

    if grid:                                    # 부록 C 기입표도 가로선만 사용한다
        for tag in EDGE_ORDER:
            _edge_put(b, tag, "none" if tag in ("w:left", "w:right", "w:insideV") else "single", "4", FORM_RULE)
    else:                                       # 나머지 전부: 가로선만
        for tag in ("w:top", "w:left", "w:bottom", "w:right", "w:insideV"):
            _edge_put(b, tag, "none", "0", "auto")
        _edge_put(b, "w:insideH", "single", "4", ROW_RULE)   # td border-bottom


def _cell_margins(t, dxa=("113", "142", "113", "142")):
    """표 칸 안 여백: 상하 2mm, 좌우 2.5mm."""
    mar = _tblPr_put(t._tbl.tblPr, "w:tblCellMar")
    for old in list(mar):
        mar.remove(old)
    for tag, w in zip(("w:top", "w:left", "w:bottom", "w:right"), dxa):
        e = OxmlElement(tag)
        e.set(qn("w:w"), w)
        e.set(qn("w:type"), "dxa")
        mar.append(e)


def _tight_cell(cell, vertical="113"):
    """좁은 칸에도 같은 안쪽 여백을 적용한다."""
    mar = _tcPr_put(cell._tc.get_or_add_tcPr(), "w:tcMar")
    for old in list(mar):
        mar.remove(old)
    for tag, w in (("w:top", vertical), ("w:left", "142"), ("w:bottom", vertical), ("w:right", "142")):
        e = OxmlElement(tag)
        e.set(qn("w:w"), w)
        e.set(qn("w:type"), "dxa")
        mar.append(e)


def _valign(cell, val="top"):
    _tcPr_put(cell._tc.get_or_add_tcPr(), "w:vAlign", **{"w:val": val})


def _head_rule(cell):
    """사용설명서 th { border-bottom: 1px solid var(--border) } 대응.
    다만 색은 --border 대신 G3 을 쓴다. 교안은 흑백 레이저로 인쇄되는 일이 흔한데
    E5E5E5 는 흑백에서 거의 안 보여 머리글과 본문이 붙어 버린다 (G3 은 회색 180 쯤)."""
    tb = _tcPr_put(cell._tc.get_or_add_tcPr(), "w:tcBorders")
    for old in list(tb):
        tb.remove(old)
    e = OxmlElement("w:bottom")
    e.set(qn("w:val"), "single")
    e.set(qn("w:sz"), "8")
    e.set(qn("w:space"), "0")
    e.set(qn("w:color"), G3_HEX)
    tb.append(e)


def table(doc, headers, rows, widths, *, bold_first=False, size=None, min_h=None,
          grid=False, band=False, check_col=None, num_cols=(),
          keep_together=False, roomy=False):
    """headers=None 이면 머리글 없는 표. rows 의 문자열 항목은 구분줄이 된다.

    keep_together 는 한 쪽보다 짧은 표에만 사용한다. 제목·안내문은 기존
    keepNext 로 연결되고, 표의 마지막 행에서 연결을 끝낸다.
    roomy 는 긴 설명이 있는 표의 행간과 상하 여백을 넓힌다.
    """
    w = _scale(widths)
    if check_col is not None:                    # 체크 열은 폭을 못 박고 나머지에서 뺀다
        rest = WIDE - 1.05
        s = sum(x for j, x in enumerate(w) if j != check_col)
        w = [1.05 if j == check_col else x * rest / s for j, x in enumerate(w)]
        if min_h is None:
            min_h = 0.78                         # 펜이 들어갈 자리
    # 축소 비율 적용 뒤에도 머리글 및 두 자리 숫자와 셀 여백이 들어가게 한다.
    rows = list(rows)
    floors = [0.0] * len(w)
    for j in range(len(w)):
        values = [str(row[j]) for row in rows if not isinstance(row, str) and str(row[j])]
        if values and all(re.fullmatch(r"\d+(?:\.\d+)?", value) for value in values):
            floors[j] = 1.25
    if headers:
        for j, title in enumerate(headers):
            if title == "슬라이드":
                floors[j] = 2.1
            elif title == "분" or j in num_cols:
                floors[j] = 1.25
    deficit = sum(max(0, floor - width) for floor, width in zip(floors, w))
    donors = [j for j in range(len(w)) if w[j] > max(floors[j], 3.0)]
    spare = sum(w[j] - max(floors[j], 3.0) for j in donors)
    if deficit and spare >= deficit:
        w = [max(width, floors[j]) - (deficit * (width - max(floors[j], 3.0)) / spare
             if j in donors else 0) for j, width in enumerate(w)]
    body = list(rows)
    cols = len(w)
    # 잇따른 표는 앞 표의 뒤 여백을 공유한다. 14pt 두 개가 겹치지 않게 한다.
    previous = doc.element.body.getchildren()[-2] if len(doc.element.body) > 1 else None
    from docx.text.paragraph import Paragraph
    if (previous is not None and previous.tag == qn("w:p")
            and Paragraph(previous, doc).style.name == "여백"
            and not Paragraph(previous, doc).text
            and Paragraph(previous, doc).paragraph_format.line_spacing == Pt(14)):
        gap = Paragraph(previous, doc)
    elif (previous is not None and previous.tag == qn("w:p")
          and Paragraph(previous, doc).style.name in (*HEAD_STYLES, "소제목 안내")):
        gap = None  # 제목 자체의 아래 간격만 쓴다.
    else:
        gap = para(doc, "", before=0, after=0)
    if gap is not None:
        gap.paragraph_format.line_spacing = Pt(14)
        gap.paragraph_format.keep_with_next = True
    t = doc.add_table(rows=(1 if headers else 0) + len(body), cols=cols)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    _borders(t, grid=grid)
    vertical = "160" if roomy else "113"
    _cell_margins(t, (vertical, "142", vertical, "142"))

    def fill(cell, text, style, *, j=None, first_col=False):
        p = cell.paragraphs[0]
        p.style = doc.styles[style]
        if roomy:
            p.paragraph_format.line_spacing = Pt(max(19, (size or TABLE_PT) * 1.7))
        if j is not None and j == check_col:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.line_spacing = Pt(21.5)   # 13pt 체크 표시도 165% 이상
        elif j is not None and j in num_cols:
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if text:
            r = p.add_run(text)
            if size is not None:
                r.font.size = Pt(size)
            if j is not None and j == check_col:
                r.font.size = Pt(13)
                r.font.color.rgb = G2
            if first_col:
                r.font.bold = True
                r.font.color.rgb = G1
            _run_font(r)
        return p

    i = 0
    if headers:
        for j, htxt in enumerate(headers):
            c = t.rows[0].cells[j]
            _shade(c, G5_HEX)
            _head_rule(c)
            fill(c, htxt, "표 머리글", j=j)
        i = 1

    for k, row in enumerate(body):
        cells = t.rows[i].cells
        if isinstance(row, str):                 # 구분줄 — 머리글과 다른 색으로 위계를 만든다
            merged = cells[0]
            for m in range(1, cols):
                merged = merged.merge(cells[m])
            _shade(merged, BAND_BG)
            fill(merged, row, "표 구분줄")
        else:
            if band and k % 2 == 1:
                for c in cells:
                    _shade(c, BAND_BG)
            for j, v in enumerate(row):
                fill(cells[j], v, "표 본문", j=j, first_col=bold_first and j == 0)
        i += 1

    for ri, row in enumerate(t.rows):
        pr = row._tr.get_or_add_trPr()
        pr.append(OxmlElement("w:cantSplit"))
        if min_h and not (headers and ri == 0):
            trh = OxmlElement("w:trHeight")
            trh.set(qn("w:val"), str(int(min_h * 567)))
            trh.set(qn("w:hRule"), "atLeast")
            pr.append(trh)
        for j, c in enumerate(row.cells):
            c.width = Cm(w[j])
            # 마지막 본문 한두 행만 다음 쪽으로 떨어지는 것을 막는다.
            # 표 전체를 묶지 않아 긴 표의 정상적인 쪽 나눔은 유지한다.
            if keep_together:
                for p in c.paragraphs:
                    p.paragraph_format.keep_with_next = ri < len(t.rows) - 1
            elif len(body) >= 2 and max(0, len(t.rows) - 3) <= ri < len(t.rows) - 1:
                for p in c.paragraphs:
                    p.paragraph_format.keep_with_next = True
            # 체크 열도 위쪽 정렬이다 — 가운데로 두면 두 줄짜리 행에서 □ 가 항목보다
            # 반 줄 아래로 내려가 어느 줄의 체크인지 헷갈린다
            _valign(c, "center" if j in num_cols else "top")
            if w[j] < 1.7 or j == check_col:
                _tight_cell(c, vertical)
            if j in num_cols:
                _tcPr_put(c._tc.get_or_add_tcPr(), "w:noWrap")
    if headers:
        t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
    _fixed_layout(t, w)
    gap = para(doc, "", before=0, after=0)
    gap.paragraph_format.line_spacing = Pt(14)  # 표 사이 분리와 뒤 여백
    return t


def page_break(doc):
    doc.add_page_break()


# 제목과 다음 블록 사이에 낄 수 있는 것들 — 안내문·캡션·코드·간격용 빈 문단.
# 이것들까지 이어 묶어야 「제목만 쪽 끝에 남고 표는 다음 쪽」이 안 생긴다.
LEAD_STYLES = ("소제목 안내", "여백", "Normal", "코드 블록")
HEAD_STYLES = ("Heading 1", "Heading 2", "Heading 3")
LEAD_MAX = 5


def bind_leads(doc):
    """제목 + 안내문 + 다음 블록의 첫 줄이 함께 움직이게 한다.

    제목 스타일에 이미 keepNext 가 있지만, 제목과 표 사이에 안내문·캡션이 끼면
    거기서 사슬이 끊긴다 — 제목은 keepNext 로 안내문을 붙들 뿐이고 안내문은
    표를 안 붙든다. 그래서 사이에 낀 문단에도 keepNext 를 이어 건다.
    표를 만나면 사슬이 완성된 것이니 멈추고, 본문 블록(불릿·정의·상자)을
    만나도 멈춘다 — 그 첫 줄까지만 함께 오면 된다.

    다음이 또 제목이면 걸지 않는다. 「소제목 + 문단」이 잇달으는 목록(unpack)에서
    사슬이 항목을 타고 끝없이 이어져, 절 하나가 통째로 다음 쪽으로 밀려간다."""
    from docx.text.paragraph import Paragraph

    kids = [c for c in doc.element.body.iterchildren()
            if c.tag in (qn("w:p"), qn("w:tbl"))]

    def name(el):
        return Paragraph(el, doc).style.name if el.tag == qn("w:p") else None

    for i, el in enumerate(kids):
        if name(el) not in HEAD_STYLES:
            continue
        for j in range(i + 1, min(i + 1 + LEAD_MAX, len(kids))):
            if name(kids[j]) not in LEAD_STYLES:      # 표(None)·본문 블록에서 멈춘다
                break
            # 그림 자체가 본문 블록이다. 캡션 뒤의 다른 블록까지 묶지 않는다.
            if kids[j].xpath(".//w:drawing"):
                break
            if j + 1 < len(kids) and name(kids[j + 1]) in HEAD_STYLES:
                break                                 # 사슬이 다음 항목으로 번지지 않게
            _pPr_put(kids[j].get_or_add_pPr(), "w:keepNext", **{"w:val": "1"})


def balance_section_pages(doc):
    """짧은 끝 쪽을 앞의 관련 소절과 함께 배치한다.

    쪽 번호 대신 절 번호와 기존 소제목을 기준으로 잡아 목차 갱신과 독립시킨다.
    본문 행간과 칸 여백을 줄이지 않고, 기존 순서에서 소절 시작만 옮긴다.
    실제 점유율과 총 쪽수는 다음 LibreOffice 렌더에서 확인한다.
    """
    starts = {
        2: {"2022 개정 교육과정 연계 (참고)"},
        # 쪽 끝에 머리와 한 행만 남지 않게 기술 담당자 표는 새 쪽에서 시작한다.
        3: {"기술 담당자가 할 일"},
        # 안전·GPIO 운영 뒤, 급수 대기와 문제 해결 표를 같은 쪽에 둔다.
        8: {"급수 대기 숫자가 셋인 이유"},
        11: {"기술 담당자에게 넘길 것"},
    }
    section = None
    for p in doc.paragraphs:
        if p.style.name == "Heading 1":
            match = re.match(r"\s*(\d+)\.", p.text)
            section = int(match.group(1)) if match else None
        elif p.style.name in ("Heading 2", "Heading 3"):
            if p.text in starts.get(section, set()):
                p.paragraph_format.page_break_before = True
                p.paragraph_format.space_before = Pt(0)


def protect_wraps(doc):
    """본문 텍스트 노드에만 적용해 경로·그림 호출·목차 키를 보존한다."""
    phrases = (
        "③ SQL.", "저장된 값", "「한 걸음 더」", "전원·WiFi", "?room=번호",
        "migration-003-explore.sql", "「체험 모드로 진행」", "「선생님 준비 후 열려요」",
        "다시(내 사진 재촬영)", "안 보임", "ROBOT-SCIENCE",
        "cd firmware && ./scripts/flash_edu.sh N N", "cd firmware && ./scripts/flash_edu.sh 1 15", "migration-010 · 필수", "migration-011 · 필수", "migration-012 · 필수", "migration-013 · 선택", "⑥·⑦ 실험",
    )
    for node in doc.element.body.iter(qn("w:t")):
        if not node.text:
            continue
        for phrase in phrases:
            glued = "\u2060".join(phrase.replace(" ", "\u00a0"))
            node.text = node.text.replace(phrase, glued)


# ───────────────────────────────────────────────── 목차 골격
SECTIONS = [
    (1, "수업 한눈에"),
    (2, "학습 목표 · 교육과정 연계"),
    (3, "사전 준비 체크리스트"),
    (4, "수업 타임라인"),
    (5, "도입 · 접속·방 선택"),
    (6, "STEP 1: 공공데이터 날씨 연결"),
    (7, "STEP 2: AI 비전 학습(잎 질병 · 딸기 익음 · 카메라 판정)"),   # 본문 제목 그대로 — 목차가 본문을 따른다
    (8, "STEP 3: IoT 센서 연결 · 실물 보드"),
    (9, "STEP 4: 미니 캡스톤 자동화"),
    (10, "AI 성능 대결 · 마무리"),
    (11, "트러블슈팅: 증상으로 찾기"),
    (12, "부록 A: 용어 사전"),
    (13, "부록 B: 함께 쓰는 인쇄물"),
    (14, "부록 C: 좌석·방(=보드) 배정표"),
    (15, "부록 D: 심화 사다리 (전원 공통)"),
]


def _brand_block(doc, word):
    """표지 맨 위 브랜드 색면 — 테두리 없는 1칸 표라 순수 색면으로 보인다."""
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    _borders(t)
    c = t.rows[0].cells[0]
    c.width = Cm(WIDE)
    _shade(c, G1_HEX)
    _valign(c, "center")
    mar = _tcPr_put(c._tc.get_or_add_tcPr(), "w:tcMar")
    for tag, dxa in (("w:top", "160"), ("w:left", "340"), ("w:bottom", "160"), ("w:right", "340")):
        e = OxmlElement(tag)
        e.set(qn("w:w"), dxa)
        e.set(qn("w:type"), "dxa")
        mar.append(e)
    p = c.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(word)
    r.font.size, r.font.bold = Pt(13), True
    r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    _run_font(r)
    trh = OxmlElement("w:trHeight")
    trh.set(qn("w:val"), str(int(2.4 * 567)))
    trh.set(qn("w:hRule"), "atLeast")
    t.rows[0]._tr.get_or_add_trPr().append(trh)
    _fixed_layout(t, [WIDE])
    return t


def _date_pill(doc, s, width_cm=4.7):
    """표지 판 표시. 글자 음영은 LibreOffice 가 숫자·한글 경계마다 배경을 끊어 칠해 틈이 보여서 한 칸 표 배경으로 칠한다."""
    t = doc.add_table(rows=1, cols=1)
    _fixed_layout(t, [width_cm])
    b = _tblPr_put(t._tbl.tblPr, "w:tblBorders")
    for tag in EDGE_ORDER:
        _edge_put(b, tag, "none", "0", "auto")
    cell = t.cell(0, 0)
    _shade(cell, G1_HEX)
    _tight_cell(cell, "40")
    p = cell.paragraphs[0]
    p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(0), Pt(0)
    r = p.add_run(s)
    r.font.size, r.font.bold = Pt(9.5), True
    r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    _run_font(r)
    return t


def cover(doc):
    para(doc, "", after=58)          # 표지 윗숨 (빈 문단 = 간격 장치)
    _brand_block(doc, "스마트팜 실습실")
    para(doc, "", after=0)
    p = doc.add_paragraph(style="Title")
    _run_font(p.add_run("수업 교안"))   # 꾸러미 「02 수업교안」과 같은 이름
    para(doc, "교사용 운영 매뉴얼 · 고등학생 · 서울로봇인공지능과학관",
         size=12, color=INK2, bold=True, after=10)
    _date_pill(doc, "2026년 10월 판 · 제작 이주원")   # 쪽마다 머리글에는 판 날짜(DOC_DATE)가 그대로 있다

    page_break(doc)          # 표지는 한 쪽을 통째로 쓴다 — 목차가 걸치면 둘 다 어중간해진다
    p = doc.add_paragraph(style="Heading 1")
    _run_font(p.add_run("목차"))
    return doc


def toc(doc, pages):
    for num, name in SECTIONS:
        p = doc.add_paragraph(style="목차 행")
        pf = p.paragraph_format
        pf.tab_stops.add_tab_stop(Cm(1.15), WD_TAB_ALIGNMENT.LEFT)
        pf.tab_stops.add_tab_stop(Cm(WIDE), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
        chip = p.add_run(f" {num} ")
        chip.font.bold = True
        chip.font.color.rgb = G1
        _rPr_shade(chip, G5_HEX)
        p.add_run("\t")
        p.add_run(name).font.bold = True
        p.add_run("\t")
        pg = p.add_run(str(pages.get(num, "")))
        pg.font.bold = True
        pg.font.color.rgb = G1
        for r in p.runs:
            _run_font(r)
        _bottom_rule(p._p.get_or_add_pPr(), DOT_RULE, sz="4", val="dotted")


def reading_guide(doc):
    """표지·목차 다음, 1절 앞의 한 쪽. 절 번호를 매기지 않는다(목차 1~18 과 별개) —
    「이 문서를 처음 여는 사람이 어디부터 읽어야 하는지」만 알려주는 안내판이다."""
    p = doc.add_paragraph(style="Heading 1")
    _run_font(p.add_run(" 이 문서 읽는 법"))    # 머리글 STYLEREF 가 앞 글자를 그대로 따오므로 칩 있는 절 제목과 같은 여백을 앞에 둔다
    para(doc, "내 역할에 맞는 절만 읽습니다.")
    table(doc, ["내 역할", "읽는 곳"], [
        ["수업 진행 교사", "1~11절 · 부록 A~D (3절은 선생님 몫만)"],
        ["기술 담당자", "3절 「기술 담당자가 할 일」 · 11절 「기술 담당자에게 넘길 것」"],
    ], [5.6, 11.6], bold_first=True)
    table(doc, ["표기", "뜻"], [
        ["3절", "이 문서의 목차 번호(사전 준비 체크리스트)"],
        ["38장", "수업 슬라이드 번호"],
        ["앱 · 활동지 · 발문", "학생이 앱 칸에서 직접 / 활동지에 적기 / 교사가 묻고 말로 답하기"],
    ], [5.6, 11.6], bold_first=True)
    note(doc, "낱말 뜻은 부록 A에 있습니다.")


# ───────────────────────────────────────────────── 본문
def sec1(doc):
    h1(doc, 1, "수업 한눈에")
    deflist(doc, [
        ["수업명", "스마트팜 실습실: 나만의 스마트팜 앱으로 진짜 보드까지 움직이기"],
        ["대상·인원", "고등학생 최대 15명 · 1인 1PC + 1인 1보드"],
        ["장소", "컴퓨터실(학생 PC 15대 + 교사 PC 1대 + 프로젝터)"],
        ["책상마다", "보드(esp32-01~15) · USB 웹캠 · 펌프 호스와 물통 · 딸기 모종"],
        ["실습 URL", "https://doctor-green-edu.vercel.app"],
        ["앱 아이콘", "바탕화면 「스마트팜 실습실」(전날 설치)"],
        ["네트워크", "과학관 WiFi ROBOT-SCIENCE (2.4GHz) · 인터넷 필수"],
        ["브라우저", "크롬 최신 버전 · 시크릿 모드 금지"],
        ["기기", "PC 전용 · 웹캠은 USB 연결"],
        ["제작", "서울로봇인공지능과학관 이주원"],
    ], mono=("실습 URL",))

    h2(doc, "수업 구조")
    table(doc, None, [
        ["방 번호", "책상 위 보드 스티커 번호와 같음"],
        ["진행도", "STEP을 마칠 때마다 허브 카드가 「연결됨」(n/4). 「AI 성능 대결 →」은 STEP 4 화면에"],
        ["단계 수", "STEP 1 = 3 · STEP 2 = 잎 10 · 딸기 6(선택, 마지막 카메라 판정은 그 모드의 모델로) · STEP 3 = 실물 6 / 체험 4 · STEP 4 = 한 화면"],
        ["이어 하기", "새로고침해도 하던 단계에서 이어짐"],
        ["체험 모드", "실물이 응답하지 않으면 STEP마다 자동 전환"],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "journey.png", caption="구간과 비중은 4절 표와 같습니다.")
    figure(doc, "cap/cap-hub-progress.png", width=11, label="허브 진행도",
           caption="① 진행도(x/4)와 다음 STEP 시작 버튼.")
    figure(doc, "cap/cap-hub-top.png", width=13, label="허브 화면 위쪽",
           caption="③ 「선생님 확인」 버튼\n④ 언어 바꾸기.")
    figure(doc, "cap/cap-hub-steps.png", width=13, label="허브 STEP 카드",
           caption="② STEP 카드. 연결됨은 초록, 다음 할 STEP은 테두리와 「다음」.")
    figure(doc, "cap/cap-hub-bottom.png", width=11, label="허브 화면 아래쪽",
           caption="⑤ 「이 방 초기화 (처음부터 다시)」\n⑥ 「방별 리더보드 (선생님용)」 링크(7절).")

    h2(doc, "데이터가 오가는 길")
    figure(doc, "dataflow.png", caption="STEP 3에서 학생은 「가는 길」로 측정값을 보고, 「오는 길」로 버튼 명령을 보냅니다.")

    h2(doc, "책상 위 구성")
    figure(doc, "desk.png", caption="방 번호 = 보드 스티커 번호. 자리 배치는 부록 C.")


def sec2(doc):
    h1(doc, 2, "학습 목표 · 교육과정 연계")
    table(doc, ["영역", "도달 목표"], [
        ["공공데이터 API", "인증키로 기상청 실제 날씨 받기"],
        ["AI 비전", "사진 모으기 · 학습 · 평가를 브라우저에서 직접, 학습 곡선 읽기"],
        ["정직한 평가", "학습 · 검증 · 시험 세 묶음, 실력은 시험 점수로 판단. 데이터 · 정답표 · 기준을 바꿔 비교"],
        ["IoT 센서", "입김 · 급수로 실제 센서 값이 변하는 것 관찰"],
        ["SQL · 데이터베이스", "UPDATE · SELECT를 직접 쓰고 오류를 스스로 고치기"],
        ["피지컬 컴퓨팅", "GPIO 신호로 배선 추리. 버튼 → 데이터베이스 → 보드 경로 설명"],
        ["카메라 + AI", "잎 질병 모델(딸기 익음은 선택)이 모드마다 웹캠 한 장 판정"],
        ["자동화", "기준값으로 보드가 스스로 판단(센서 → 판단 → 구동)"],
        ["보안 기초", "인증키 보관과 원격 제어 권한이 왜 필요한지 이해"],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "2022 개정 교육과정 연계 (참고)", "성취기준 코드는 NCIC 최신 고시로 확인합니다.")
    table(doc, ["과목 · 영역", "연계 요소"], [
        ["정보: 인공지능", "STEP 2 학습 · 평가 · 과적합 · 판단보류"],
        ["인공지능 기초", "STEP 2 두 모델 · 학습 범위"],
        ["정보: 디지털 문화", "인증키 보안 · 원격 제어 권한"],
        ["정보: 컴퓨팅 시스템", "STEP 3 센서 · 액추에이터 · GPIO"],
        ["정보: 데이터", "STEP 3 SQL · 클라우드 데이터베이스"],
        ["정보: 알고리즘과 프로그래밍", "STEP 4 기준값 · 자동화 규칙"],
        ["수학: 확률과 통계", "혼동행렬 · 정밀도 · 오차 범위"],
        ["데이터 과학 (진로 선택)", "시계열 그래프 · 혼동행렬"],
        ["기술·가정: 미래를 여는 공학 혁신", "센서 · 급수 자동화"],
        ["진로와 직업", "슬라이드 36 · 37"],
    ], [5.4, 12.4], bold_first=True)


def sec3(doc):
    h1(doc, 3, "사전 준비 체크리스트")
    figure(doc, "prep.png")
    h2(doc, "수업 전날 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "보드 15대 배치·전원", "학생용 esp32-01~15. LCD에 「RAIM Smart Farm」과 온습도가 뜨면 정상"],
        ["□", "펌프 급수 라인", "호스는 물통에, 출수는 화분에. 기판 위로 지나지 않게. 물통은 STEP 3 · 4 급수에 넉넉히"],
        ["□", "토양수분 프로브 · 흙 수분", "두 날을 흙에 꽂기. 빠지면 0%로 읽혀 STEP 4 자동화가 물을 줌\n/teacher/care에서 40% 아래면 「물 필요」, 물 주기 버튼은 테스트 모드 PC\u2060에만. 딸기 기준은 08 카드 맨 끝"],
        ["□", "웹캠 · 카메라 권한", "PC마다 USB 연결. 앱 창엔 주소창이 없어 크롬 탭에서 허용(권한은 사이트 단위라 앱 창에도 적용)\n① 크롬 탭에서 doctor-green-edu.vercel.app 열기\n② 주소창 왼쪽 사이트 정보(자물쇠) → 카메라 「허용」\n③ 앱 화면에 모종이 보이는지. 카메라가 둘인 PC는 크롬 설정 → 사이트 설정 → 카메라에서 USB 웹캠 선택"],
        ["□", "브라우저 저장", "시크릿 모드 금지, 쿠키·사이트 데이터 허용"],
        ["□", "위치 권한", "허용 권장(거부해도 지역 버튼으로 진행)"],
        ["□", "앱 설치 · 접속", "모든 PC에서 크롬 주소창 오른쪽 설치 아이콘. 인터넷 필요"],
        ["□", "교실 조명 스위치", "32장에서 교실 불을 한 번에 끄고 켬. 스위치 위치와 불을 꺼도 밝은 창가 자리 확인"],
        ["□", "자리 모종 딸기 열매", "딸기 익음(부가 활동, 선택)용. 자리마다 익음 단계(덜 · 반쯤 · 다 익음) 확인. 모종에 없는 단계는 09 딸기 익음 사진으로 찍음"],
        ["□", "배정표 작성", "부록 C"],
        ["□", "인쇄물", "활동지(학생 수) · 답지 · 배정표 · 09 딸기 익음 사진(예비, 컬러 인쇄)"],
        ["□", "2-a 영상 구간 정하기", "영상을 보고 짧은 구간을 골라 대본 2장 여백에 시작 · 끝 지점 적기"],
        ["□", "테스트 모드 익히기", "/teacher 「이 PC 정리」 → 「테스트 모드 켜기」. 위쪽에 노란 띠가 뜸. 12시간 뒤 저절로 꺼지니 리허설하는 날 켭니다. 끌 때는 띠의 「테스트 모드 끄기」"],
    ], [0.8, 4.6, 12.4], check_col=0, keep_together=True)   # 머리글과 첫 행만 쪽 끝에 남지 않게

    h2(doc, "기술 담당자가 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "(전날) Supabase 깨우기", "1주 쓰지 않으면 일시정지. 접속 뒤 보드 1대로 저장 확인"],
        ["□", "(전날) migration-003 · 필수", "없으면 LCD 이름 · GPIO · 리더보드가 잠김"],
        ["□", "(전날) migration-007 · 필수", "측정값 저장 간격 제한. 없으면 도배로 무료 용량이 찰 수 있음"],
        ["□", "(전날) migration-004 · 권장", "값 안전장치 · 리더보드 트리거. 서비스 키가 없으면 /teacher 초기화가 리더보드를 못 비움"],
        ["□", "(전날) migration-006 · 권장", "리더보드 쓰기 잠금(개발자도구로 점수를 직접 올리지 못함). 순서는 바로 아래 005와 같음"],
        ["□", "(전날) migration-005 · 선택", "남의 방 보드 조작 차단. 순서: 서비스 키 등록 → 재배포 → SQL. 어기면 제어 버튼이 조용히 멈춤"],
        ["□", "(배포 전) migration-010 · 필수", "남은 물 주기 명령 2분 뒤 자동 취소 · 측정값 정리. 「pg_cron 켜짐」 true 확인. 없으면 STEP 3에 「자동 취소가 되지 않았어요. 선생님께 알려 주세요.」"],
        ["□", "(배포 전) migration-011 · 필수", "STEP 4 자동화 칸(기준값 · 자동화 스위치 · 밝기). 결과 4 · 4 · 0 확인. 없으면 STEP 4에 「자동화가 아직 데이터베이스에 없어요. 선생님께 알려 주세요.」"],
        ["□", "(배포 뒤) migration-012 · 필수", "AI 성능 대결 순위표. SQL Editor에서 실행. 없으면 대결 화면에 「순위표가 아직 없어 점수만 보여요.」"],
        ["□", "(배포 뒤) migration-013 · 선택", "내 AI 성능 검토하기 제한 시간 표(class_settings). SQL Editor에서 실행하고 SELECT tune_minutes FROM class_settings; 로 확인. 없으면 5분으로 돌고 /teacher에 「설정 표가 아직 없어 5분으로 돌아요(migration-013).」"],
        ["□", "(전날) 펌웨어 STEP 4판 · 15대", "STEP 4 자동화가 든 펌웨어로 15대 업로드\ncd firmware && ./scripts/flash_edu.sh 1 15"],
        ["□", "(전날) 조도센서 15대 장착 확인", "/control/auto에서 센서(GPIO 35)를 손으로 가리면 밝기가 20% 아래로 떨어지는지"],
        ["□", "(전날) 종합 점검", "npm run preflight"],
        ["□", "(전날) 테스트 모드 비밀값", "배포 환경변수 EDU_TEST_SECRET 필수. 없으면 /teacher에 「서버에 EDU_TEST_SECRET(테스트 모드 서명 비밀)이 등록되지 않아 켤 수 없습니다.」 → 등록 뒤 재배포"],
        ["□", "(전날) 비밀번호 전달", "테스트 모드 · 초기화 비밀번호를 교사에게. 문서에 적지 않음"],
    ], [0.8, 5.6, 11.4], check_col=0)

    h2(doc, "수업 직전 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "실습 데이터 초기화", "/teacher 「실습 데이터 초기화」. 리더보드 · AI 성능 대결 순위 · 측정값 · 보드 상태를 지우고 자동화를 끄며 기준값을 40 · 70 · 40으로 되돌림"],
        ["□", "자리 코드표 인쇄", "/teacher 「자리 코드표」 → 「비밀번호」 → 「코드표 보기」 → 「인쇄」. 잘라 자리마다(34장 대결). 코드는 날마다 바뀜\n프린터가 없으면 /teacher/codes를 띄워 자리마다 불러 줌"],
        ["□", "검토 제한 시간 정하기", "기본 5분. /teacher 「내 AI 성능 검토하기 제한 시간」에서 −·+ (3~15분) → 「비밀번호」 → 「저장」"],
        ["□", "칠판에 견본 인증키", "RAIMSMARTFARM2026. 값만 적고, 이름 KMA_SERVICE_KEY는 학생이 침"],
        ["□", "물통 · 호스", "수위와 호스 방향(STEP 3 · 4 급수)"],
        ["□", "판서 슬라이드 점검", "14 · 28 · 29 · 30장 글자가 뒷자리에서 읽히는지"],
        ["□", "학생 초기화 안내", "도입에서 각자 「이 방 초기화」"],
    ], [0.8, 4.6, 12.4], check_col=0, keep_together=True)   # 머리와 첫 행만 쪽 끝에 남지 않게
    h3(doc, "테스트 모드: 정답 채우기로 리허설하기")
    bullet(doc, "노란 띠의 「정답 채우기」는 코드 칸만 채웁니다.")
    bullet(doc, "실행 · 확인 · 저장 버튼은 직접 누릅니다.")
    bullet(doc, "「채운 정답 지우기」는 채운 칸만 지우고, 직접 친 코드는 남깁니다.")
    callout(doc, "주의: 채운 칸도 실물 보드를 움직입니다", kind="warn",
            text="· LCD 칸은 TEST를 띄우고, GPIO 칸은 18번 LED를 깜빡입니다.\n"
                 "· TEST는 STEP 3 「이름 지우기 (버튼)」로 지웁니다.\n"
                 "· STEP 4에서 자동화를 켜 저장하면 보드가 10초 안팎에 기준값대로 움직입니다.\n"
                 "· 흙에 꽂지 않은 토양수분 센서는 0%라 자동화를 켜면 바로 물을 줍니다.")
    # 주의 상자는 테스트 모드 글 바로 아래에 둔다(그림과 묶으면 다음 쪽으로 같이 넘어가 앞쪽이 비었다).
    # 「알아둘 것」 표를 그림보다 먼저 둔다(수업 직전 표가 길어져 그림이 다음 쪽으로 넘어가며 앞쪽이 비었다).
    h2(doc, "알아둘 것")
    table(doc, None, [
        ["진행 확인", "학생 진행은 각 PC에만 저장. 허브 「선생님 확인」을 띄우면 방 번호와 진행 코드가 보임"],
        ["진행 코드 읽기", "R07-W1Y1S0A0 = 7번 방 · 날씨(W) · AI(Y) 완료 · 센서(S) · 자동화(A) 미완"],
        ["교사용 방", "(선택) /teacher 「교사용 방 열기」. 보드 없이 화면 시연용이고 리더보드 · 자리 코드 · 대결 순위에 오르지 않음. 테스트 모드 PC에서는 대결 채점과 내 AI 성능 검토도 해 볼 수 있음(「타이머 다시 시작」). 시연은 슬라이드 화면으로도 끝남"],
        ["영어 수업", "언어 바꾸기 버튼 또는 주소 뒤 ?lang=en"],
        ["위치 개인정보", "위경도는 저장하지 않음(지역명 · 기온만 저장). 학부모 문의 때 이렇게 안내"],
    ], [3.4, 14.4], bold_first=True)

    figure(doc, "cap/cap-wizard.png", width=15.5, label="STEP 화면 위쪽 (체험 모드)",
           caption="① 단계 표시줄\n② 다음 버튼과 잠긴 이유\n③ 체험 모드 배너.")
    figure(doc, "cap/cap-check-room.png", width=8, label="선생님 확인 화면 · 방 번호",
           caption="① 방 번호.")
    figure(doc, "cap/cap-check-code.png", width=8, label="선생님 확인 화면 · 진행 코드",
           caption="② 진행 코드.")


def sec4(doc):
    h1(doc, 4, "수업 타임라인")
    para(doc, "수업 시간은 선생님마다 다릅니다. 시간은 아래 비중대로 나누고, 밀리면 아래 자르는 순서를 씁니다.")
    table(doc, ["구간", "슬라이드", "비중"], [
        ["도입 · 접속", "1~5", "약 5%"],
        ["STEP 1: 공공데이터 날씨", "6~10", "약 5%"],
        ["STEP 2: 잎 모델", "11~22", "약 30%"],
        ["STEP 2: 딸기 모델(선택) · 카메라 판정", "23~25", "약 10%"],
        ["STEP 3: 실물 보드", "26~30", "약 20%"],
        ["STEP 4: 자동화", "31~33", "약 10%"],
        ["AI 성능 대결 · 검토", "34 · 34-a", "약 10%"],
        ["골든벨 · 마무리", "35~38", "약 5%"],
        ["휴식 · 여유", "", "약 5%"],
    ], [10.0, 3.4, 3.4], bold_first=True, num_cols=(1, 2), keep_together=True)
    note(doc, "휴식은 잎 모델(22장)을 마친 뒤 짧게 두고, 앱 창은 닫지 않습니다. 여유 시간이 남으면 기다리지 않고 다음 구간을 바로 시작합니다. STEP 1 「한 걸음 더」는 하지 않습니다.")
    note(doc, "보강 장(2-a · 2-b · 2-c · 3-a · 3-b · 3-c · 4-a · 7-a · 12-a · 13-a · 13-b · 17-a · 18-a · 18-b · 34-a)도 덱에 순서대로 나옵니다. 대본에 멘트가 없는 보강 장은 → 키로 넘기고, 2-a 영상은 도입 때 짧은 구간만 틉니다.").paragraph_format.keep_with_next = False   # 표 밑에 남게(다음 소제목 사슬에 끌려 다음 쪽 맨 위로 갔음)

    h2(doc, "「한 걸음 더」 슬롯 (세 곳)",
       "각 STEP 끝 슬라이드에서 전원이 합니다. 자르지 않고, 못 한 칸은 비워 둔 채 넘어갑니다.")
    table(doc, ["슬라이드", "앱에서", "활동지 · 발문", "활동지"], [
        ["21", "지표 코드 셀 3개 · 곡선 다섯 점\n학습률 과대 실험", "비용으로 기준 고르기\n오차 범위 · 오탐과 놓침", "활동 1"],
        ["30", "「한 걸음 더」 칸\nCOUNT(*) 두 번", "실측이 느린 이유\n(블로킹)", "활동 3"],
        ["33", "없음", "보드가 판단하는 까닭\n급수 뒤 3분 쉼", "활동 4"],
    ], [2.1, 5.6, 5.8, 3.5], bold_first=True, num_cols=(0,))   # 칸 안 줄은 직접 나눈다(짧은 꼬리 줄 방지)

    # 소제목·안내·표 여섯 행을 한 쪽에(표가 두 쪽으로 갈렸음)
    h2(doc, "밀릴 때 자르는 순서")
    for line in ("밀린 구간 안에서만 자릅니다. 설명 · 「한 걸음 더」 · 22장 편향 찾기 · 24장 카메라 판정은 자르지 않습니다. 23장 딸기 익음 모델은 부가 활동(선택)이라, 잎 ⑩까지 마친 학생은 바로 STEP 3로 가도 됩니다.",
                 "선생님은 아래 이정표에서 진도를 네 번 점검합니다. 이때 수업 시간이 괄호 속 비중보다 많이 지났으면 밀린 것입니다. 앞에서 밀린 시간을 뒤에서 만회하려 하지 않습니다."):
        bullet(doc, line).paragraph_format.keep_with_next = True
    table(doc, ["순서", "무엇을", "구간", "점검 이정표 (누적 비중)"], [
        ["1", "실험 ①-B는 19장 화면으로 설명(앱은 ①-A만)", "STEP 2 잎", "16장 실험 ④를 시작할 때(수업 시간의 약 27%)"],
        ["2", "(크게 밀렸을 때만) 실험 ④는 값을 한 번만 바꿔 학습, 나머지는 16장 「시연 기록표」로 설명", "STEP 2 잎", "16장 실험 ④를 시작할 때(수업 시간의 약 27%)"],
        ["3", "휴식을 더 짧게", "휴식", "잎 모델을 마치고 쉬기 전(약 40%)"],
        ["4", "GPIO 23번(펌프)은 실행 없이 29장 화면으로 설명, 학생은 앱에 기록만", "STEP 3", "STEP 3를 시작할 때(약 55%)"],
        ["5", "대결 재도전 생략, 전자칠판 순위는 짧게", "AI 성능 대결", "STEP 4를 마칠 때(약 85%)"],
        ["6", "(최후) 36 · 37장 생략, 38장 인사 한 문장", "마무리", "STEP 4를 마칠 때(약 85%)"],
    ], [1.2, 7.6, 2.6, 5.8], keep_together=True)


def sec5(doc):
    h1(doc, 5, "도입 · 접속·방 선택")
    h2(doc, "도입 (슬라이드 1~4)")
    table(doc, ["무엇을", "요점"], [
        ["동기 유발", "2-a 영상의 짧은 구간(전날 대본 2장 여백에 적은 곳). 보드는 아직 만지지 않음"],
        ["수업 구조", "4개 STEP을 연결하면 AI 성능 대결이 열림. STEP 4에서는 학생이 정한 기준값으로 보드가 스스로 움직임"],
        ["활동지 배부", "활동 1~5(활동 2는 선택)"],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "접속·방 선택 (슬라이드 5)")
    table(doc, None, [
        ["접속", "바탕화면 「스마트팜 실습실」(없으면 크롬에서 doctor-green-edu.vercel.app)"],
        ["방 선택", "내 방 번호를 한 번 누름(PC에 고정)"],
        ["꼭 확인", "방 번호 = 보드 스티커 번호"],
        ["초기화", "「이 방 초기화 (처음부터 다시)」 1회 → 방 번호 다시 선택"],
        ["잘못 골랐을 때", "11절 「방 번호를 잘못 고름」"],
        ["건드리지 말 것", "/teacher의 「(선생님용)」 버튼"],
        ["인증키", "발급은 반영까지 최대 1시간이라 오늘은 칠판의 견본 키를 씀"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "room.png", caption="슬라이드 5에서 학생이 직접 대조합니다.")
    figure(doc, "cap/cap-room.png", width=9, label="첫 진입 방 선택 화면",
           caption="① 방 번호 버튼\n② 보드 스티커 번호와 같다는 안내.")


def sec6(doc):
    h1(doc, 6, "STEP 1: 공공데이터 날씨 연결")
    deflist(doc, [
        ["슬라이드", "6~10 (끝에 여유)"],
        ["목표", ".env.local 한 줄로 잠긴 날씨 기능을 열고 실제 날씨 받기"],
        ["세부 단계", "① 인증키 발급\n② .env.local 만들기\n③ 진짜 날씨 받기"],
        ["다음 버튼 잠금", "②를 저장해야 ③이 열림"],
        ["완료", "날씨 카드 표시 → 진행도 1/4"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 6~10장.")
    table(doc, ["슬라이드", "무엇을"], [
        ["6", "표지"],
        ["7", "인증키 개념"],
        ["7-a", "보강. 발급 화면 따라가기(반영까지 최대 1시간이라 오늘은 견본 키를 씀)"],
        ["8", ".env.local 한 줄 타이핑 · 저장"],
        ["9", "「내 위치 날씨 가져오기」 → 날씨 카드"],
        ["10", "기온 비교(창밖 · 휴대폰 · 다섯 지역 버튼). 「한 걸음 더」는 하지 않음"],
    ], [2.4, 15.4], num_cols=(0,))

    h2(doc, "학생이 치는 것")
    note(doc, "읽기만 하는 줄 (weather.js, 고칠 수 없음)")
    code(doc, "const serviceKey = process.env.KMA_SERVICE_KEY;")
    note(doc, "학생이 .env.local 창에 만드는 한 줄. 이름은 직접 치고 값은 붙여 넣습니다. 대문자 · 밑줄 · 공백까지 검사합니다.")
    code(doc, "KMA_SERVICE_KEY=<인증키>")

    callout(doc, "오류는 학생이 읽고 고친다 (모든 STEP 공통)",
            "① 오류 문구를 소리 내어 읽게 합니다.\n② 스스로 고칠 때까지 기다립니다.\n"
            "③ 오류가 두 번 연속 뜨면 손을 들게 하고, 위치만 가리킵니다.", kind="tip")

    h3(doc, "교사만 알아둘 것")
    bullet(doc, "실제 기상청 호출은 서버 키가 합니다.")
    bullet(doc, "학생 키는 형식만 맞으면 잠금을 엽니다(발급 지연 · 오타로 수업이 막히지 않게).")
    bullet(doc, "학생이 물으면 위 두 줄을 그대로 알려 줍니다.")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["③에 오류와 「체험 모드로 진행」 버튼", "학생 잘못 아님. 체험 모드로 계속하고 기술 담당자에게 알림"],
        ["저장했는데 잠금이 안 풀림", "키를 공백 없이 다시 붙여 넣기"],
        ["계속 체험 모드로만 나옴", "서버 키 호출 한도 초과 가능. 기술 담당자에게 알림"],
    ], [5.9, 11.1], bold_first=True, keep_together=True)   # 증상 칸 「…버튼」이 한 줄에 들게


def sec7(doc):
    h1(doc, 7, "STEP 2: AI 비전 학습(잎 질병 · 딸기 익음 · 카메라 판정)")
    deflist(doc, [
        ["슬라이드", "11~25 (잎 11~22 · 휴식 뒤 딸기 23(선택) · 카메라 판정 24~25)"],
        ["목표", "사진 모으기 · 학습 · 평가 · 실험을 브라우저에서 직접. 잎 질병(2가지) 모델. 부가 활동(선택)으로 딸기 익음(3단계) 모델"],
        ["세 묶음", "견본은 클래스마다 100장 = 학습 60 · 검증 15 · 시험 25(찍은 ② 내 사진은 학습 쪽)\n잎 학습 120(내 사진을 찍으면 클래스마다 4장까지 더) · 검증 30 · 시험 50, 딸기 학습 180(찍으면 클래스마다 2장까지 더) · 검증 45 · 시험 75\n학습 사진으로 공부하고, 검증 사진으로 설정을 고르고, 시험 사진은 마지막에 한 번만 봄"],
        ["잎 단계 · 다음 버튼 조건", "① 견본: 클래스당 5장\n② 내 사진: 잠금 없음(선택, 건강한 잎 · 병해 잎을 골라 클래스마다 4장까지)\n③ 시험 문제: 클래스마다 시험 1 · 검증 1 · 학습 3장 이상\n④ 학습: 끝까지\n⑤ 시험 평가: 끝까지\n⑥ 데이터 실험: 실험 ①-A 1회\n⑦ 판단보류: 기준 슬라이더 한 번\n⑧ 진단\n⑨ 편향 찾기\n⑩ 카메라 판정(잎 모델)"],
        ["딸기 단계(선택)", "① 견본 ② 내 딸기(선택, 단계마다 2장까지) ③ 시험 문제 ④ 학습 ⑤ 시험 평가 ⑥ 카메라 판정(딸기 모델)\n그 모드의 모델을 저장하면 앞 단계(잎 ⑨ · 딸기 ⑤) 버튼이 「카메라 판정하기 ›」"],
        ["⑤ 참고 수치", "잎 「참고: 같은 견본·설정(epoch 15·learning_rate 0.001)으로 90번 재면 시험 정확도가 평균 93%예요(84~100%).」 · 딸기 92%(82.7~100%). 바로 아래 줄이 「이 범위 안」 · 「이 범위보다 낮아요」 · 조건이 달라 비교 어려움을 알려 줌"],
        ["완료", "잎 ⑩ 또는 딸기 ⑥ 카메라 판정을 한 모드라도 마치면 → 진행도 2/4(모드 버튼에 「· 마침」)"],
        ["대표 숫자", "④ 큰 숫자는 검증 정확도(검증 사진), ⑤는 시험 정확도(시험 사진, 잎만 리더보드에 오름). ④ 훈련 정확도는 공부한 사진을 외워도 100%가 됨(90번 중 잎 90번 · 딸기 88번). 실력은 검증 · 시험 정확도로 봄"],
        ["⑤는 한 번만", "⑤는 다시 학습하면 같은 시험 사진으로 몇 번이고 다시 채점할 수 있고, 리더보드는 그중 가장 높은 값을 남김. 여러 번 채점해 가장 높은 값을 고르면 시험 사진에 맞춘 몫이 섞여 한 번 채점한 값보다 높게 나오기 쉬움(대결 재도전과 같은 이유). 설정은 ④에서 검증 정확도로 고르고 ⑤는 한 번만 누르게 함"],
    ], tint=True)

    figure(doc, "ai-flow.png",
           caption="앱 단계로는 ①② 사진 모으기 · ③ 학습 · 검증 · 시험 나누기 · ④ 공부 · ⑤ 시험(그림의 홀드아웃 정확도 = 시험 정확도) · ⑥~⑨ 성적표.")
    figure(doc, "transfer.png", caption="12장 전이학습 설명에 씁니다.")

    h2(doc, "진행", "멘트는 수업대본 11~25장.")
    table(doc, ["슬라이드", "무엇을"], [
        ["11", "표지"],
        ["12", "전이학습 개념"],
        ["13", "견본 · 내 모종 사진(선택, 건강한 잎 · 병해 잎을 골라 클래스마다 4장까지) · 세 묶음(학습 · 검증 · 시험)"],
        ["14", "판서: 학습 설정 코드"],
        ["15", "학습"],
        ["16", "실험 ④ · 설정 바꿔 보기(3회 이상)"],
        ["17", "곡선 해석"],
        ["18", "⑤ 시험 평가 → 시험 정확도 · 혼동행렬 · 판단보류 짚기"],
        ["18-b", "보강(참고) 「내 AI가 저장되는 곳」. 브라우저 안 TensorFlow.js(사진 특징 뽑기)와 파이썬 train.py(판별기 학습, 크롬 안 Pyodide), IndexedDB(내가 학습한 판별기만 저장, MobileNet은 앱 파일), 사진 속 물체를 찾는 YOLO(Ultralytics)의 best.pt · last.pt"],
        ["19", "⑥ 실험 ①-A · ①-B"],
        ["20", "⑦ 판단보류"],
        ["21", "한 걸음 더"],
        ["22 앞", "⑧ 진단(⑥ · ⑦을 마쳐야 열림)"],
        ["22", "⑨ 편향 찾기"],
        ["휴식", "잎 모델(22장)을 마친 뒤 짧게. 앱 창은 그대로 둠(저장이 막힌 PC는 창을 닫으면 모델이 사라짐)"],
        ["23", "딸기 익음 ①~⑤(부가 활동, 선택)"],
        ["24", "카메라 판정: 딸기 ⑥은 딸기 모델로, 잎 ⑩은 잎 모델로 한 장씩 · camera_frames 확인"],
        ["25", "익음 점수와 신뢰도 · 학습 범위 밖 발문 · 활동지 활동 2(선택)"],
    ], [2.4, 15.4], num_cols=(0,))
    callout(doc, "21장 「한 걸음 더」는 자르지 않습니다",
            "학습률 과대 실험(learning_rate 0.1)은 ⑤ 채점 뒤의 실험 학습입니다.\n"
            "⑤ 결과 · 기준 슬라이더 · ⑨ · 저장 모델은 그대로 남습니다.", kind="tip")

    h2(doc, "학생이 치는 것: 학습 설정 코드 (세부 ④)")
    note(doc, "train_config.py 칸에서 epochs만 고칩니다(권장 15). 범위 밖 값은 자동으로 맞춰집니다.")
    code(doc, 'config = {"epochs": 15, "learning_rate": 0.001}')
    bullet(doc, "파이썬 딕셔너리입니다. STEP 1의 weather.js(자바스크립트)와 달리 const와 세미콜론을 쓰지 않고, 이름표(키)는 따옴표로 감쌉니다. "
                "콜론 · 쉼표 뒤 한 칸, 중괄호 안쪽은 붙여 씁니다. 설명 멘트와 질문 대비는 대본 14장에 있습니다.")
    bullet(doc, "④ 아래 「학습 코드 보기 · train.py」에 판별기를 학습하는 실제 파이썬 코드(읽기만)가 있습니다. "
                "train.py는 NumPy로 크롬 안(Pyodide)에서 돌아 PC에 파이썬을 설치하지 않고, 사진과 모델은 PC 밖으로 나가지 않습니다.")

    h2(doc, "실험 ④ 「설정 바꿔 보기」 (전원)", "다음 버튼이 잠기지 않으니 학생마다 3회 이상 시킵니다.")
    bullet(doc, "학생이 곡선 아래 표에서 「최저」(loss)와 「최고」(검증) 배지가 붙은 줄을 비교합니다.")
    bullet(doc, "두 배지가 다른 줄이면 훈련 loss만으로는 실력을 알 수 없습니다. 차이가 한두 장(잎 검증 30장이라 한 장이 약 3.3%p)이면 검증 사진이 적어 생긴 흔들림일 수 있습니다. 검증 정확도는 epoch를 바꿔도 거의 그대로입니다(90번 평균 잎 epoch 5 92.9% · 15 93.5% · 30 93.7%).")
    figure(doc, "overfit.png", width=12, caption="개념 그림입니다. 지나치게 오래 학습하면 훈련 loss는 계속 내려가도 검증 정확도가 떨어질 수 있습니다(과적합).")

    h2(doc, "⑤ 시험 평가 · ⑦ 판단보류")
    bullet(doc, "⑤ 시험 정확도 · 혼동행렬 · 정밀도 · 재현율은 판단보류한 사진도 AI가 가장 높게 본 칸으로 셉니다. ⑦ 「판정한 것 중 정확도(판단보류한 사진은 빼고)」는 검증 사진 가운데 판정한 것만 매긴 점수라 두 숫자가 다릅니다.")
    bullet(doc, "한 장의 무게: 잎 시험 50장은 한 장 2%p(화면 「시험이 50장뿐이라 한 장 차이가 2.0%p예요.」), 딸기 시험 75장은 약 1.33%p, 검증은 잎 30장 약 3.3%p · 딸기 45장 약 2.2%p.")
    figure(doc, "confusion.png", caption="잎 ⑤ 화면의 네 칸과 같습니다. 지표 줄은 정밀도 · 재현율 · 오탐(FP) · 놓침(FN). 딸기는 3×3 표에 「다 익음」 기준 지표.")
    figure(doc, "hold.png", width=11, caption="⑦에서 학생이 검증 사진 판정의 기준선을 0.1% 단위로 직접 움직입니다(슬라이더 · −/+ 버튼, 코드 칸은 0.755처럼 소수 셋째 자리까지, 기본 0.75). 검증 사진은 견본이라 학습 범위 검사를 하지 않아, 기준 50%에서는 보류가 0장입니다.")

    h2(doc, "딸기 익음 모델 (슬라이드 23, 선택)")
    table(doc, None, [
        ["모드", "부가 활동(선택): 잎 ⑩까지 마친 학생은 바로 STEP 3로 가도 됨. 위저드 위 「딸기 익음 (3단계)」, 모드를 바꿔도 잎 모델과 기록은 그대로"],
        ["흐름", "① 견본 3종(단계마다 100장) → ② 내 딸기(선택, 단계마다 2장까지) → ③ 세 묶음 기본 선택 그대로(학습 180 · 검증 45 · 시험 75) → ④ epochs 15 → ⑤ 시험 평가"],
        ["단계 기준", "다 익음은 전체가 빨강(꼭지 둘레만 흰 것 포함), 반쯤 익음은 빨강과 흰 부분이 함께 넓게, 덜 익음은 초록이나 흰빛(① · ② 화면에 표시)"],
        ["내 딸기", "선택. 모종의 진짜 열매를 거리 · 각도를 바꿔 찍음. 모종에 없는 단계는 09 딸기 익음 사진(예비)"],
        ["잎에만 있는 것", "실험 ④ 기록표 · ⑥ 데이터 실험 · ⑦ 판단보류 슬라이더 · ⑧ 진단 · ⑨ 편향 찾기"],
        ["⑤ 참고", "시험 정확도 90번 평균 92%(82.7~100%). 혼동행렬은 3×3, 틀린 것은 대부분 반쯤 익음 ↔ 다 익음(덜 익음 ↔ 다 익음은 0장). 정밀도 · 재현율은 「다 익음」 기준"],
        ["발문", "우연 수준: 두 가지 중 고르면 찍기만 해도 50%, 세 가지 중 고르면 33%"],
    ], [3.4, 14.4], bold_first=True, keep_together=True)
    figure(doc, "cap/cap-yolo-modes.png", width=15.5, label="STEP 2 모드 버튼", optional=True,
           caption="두 모델의 ⑤ 시험 정확도가 나란히 보입니다. 34-a 검토로 바뀐 모델이면 「검토 모델 n점」이 뜹니다.")

    h2(doc, "카메라 판정 (슬라이드 24~25)")
    table(doc, None, [
        ["모델", "그 모드의 모델만 판정(잎 ⑩ 「웹캠 한 장을 잎 모델이 판정해요」, 딸기 ⑥ 「웹캠 한 장을 딸기 모델이 판정해요」). 모델이 없으면 「잎 질병 모델을 ⑤ 평가까지 마치면 판정할 수 있어요.」처럼 그 모드 이름으로 알려 줌"],
        ["조작", "「웹캠 켜기」 → 「촬영 · 판정」 → camera_frames 표에 한 줄(지금 모드의 줄만 보임). 한 모드만 마쳐도 「딸기 익음 모드를 마쳤어요. STEP 2를 마쳤어요.」와 함께 「잎 질병 모드로 가기」가 뜸(잎을 마치면 「딸기 익음 모드도 해 보기(선택)」)"],
        ["완료", "잎이나 딸기 카메라 판정을 한 모드라도 마치면 → 진행도 2/4 · 「… 모드를 마쳤어요. STEP 2를 마쳤어요.」 남은 모드는 하고 싶은 학생만 단추로 이동. 마지막 단추 「STEP 2 끝 · STEP 3로 ›」는 허브가 아니라 STEP 3 화면으로 바로 감"],
        ["질문 대비", "영상 전체가 저장되나요 → 아니요, 판정 기록만. 손을 찍으면 → 학습 범위 밖 판단보류로 걸러지는 일이 많음(리허설 때 한 번 확인)"],
    ], [3.4, 14.4], bold_first=True, keep_together=True)
    bullet(doc, "익음 점수(0~100점) = 덜 익음 확률 × 0 + 반쯤 익음 × 50 + 다 익음 × 100. 색이 몇 % 빨간지를 잰 값이 아니고 신뢰도와도 다른 숫자이며, 판단보류면 나오지 않습니다. 식으로만 보면 덜 익음과 다 익음이 반반이어도 50점이라 점수 하나로 단계를 단정하면 안 됩니다. 앱은 이런 사진을 판단보류로 두고 점수를 보이지 않습니다. 50점 근처가 뜨는 것은 반쯤 익음 확률이 높거나 반쯤 익음을 포함한 구간 판정일 때입니다.")
    bullet(doc, "구간 판정: 신뢰도 75% 미만이어도 이웃한 두 단계 확률의 합이 0.9 이상이면 판단보류 대신 「반쯤 익음~다 익음 사이 · 익음 점수 n점」으로 답합니다. 점수 · 장수는 판단보류로 셉니다.")
    figure(doc, "cap/cap-yolo-camera.png", width=15.5, label="STEP 2 카메라 판정 화면", optional=True,
           caption="딸기 모드에서 딸기 한 장을 찍은 결과. 딸기 모델의 단계 · 신뢰도 · 익음 점수와 그 풀이.\ncamera_frames 표에 판정마다 한 줄이 쌓입니다.")

    h2(doc, "방별 리더보드 (교사용)")
    table(doc, None, [
        ["여는 법", "doctor-green-edu.vercel.app/teacher 또는 허브 맨 아래 「방별 리더보드 (선생님용)」"],
        ["보이는 것", "방별 잎 모델 최고 시험 정확도(여러 번 채점하면 최고값, 10초마다 갱신) · 초기화 패널"],
        ["활용", "기록이 없는 방부터 순회"],
        ["과열될 때", "점수는 실험 기록이라고 안내. 방마다 시험 사진이 달라 등수로 비교할 수 없음"],
    ], [2.6, 14.4], bold_first=True, keep_together=True)   # 제목과 첫 행만 쪽 끝에 남지 않게(여는 법이 한 줄에 들게 폭도 조정)
    figure(doc, "cap/cap-teacher-table.png", width=13, label="/teacher 방별 리더보드 표",
           caption="① 방별 리더보드 표\n② 「15개 방 중 N개 방이 기록을 올렸어요」 줄.")
    figure(doc, "cap/cap-teacher-reset.png", width=13, label="/teacher 서버 초기화 패널",
           caption="③ 서버 초기화 패널(비밀번호는 기술 담당자에게).")
    figure(doc, "cap/cap-teacher-local.png", width=13, label="/teacher 이 PC 정리",
           caption="④ 이 PC 정리 · 방 배정 다시 하기(이 PC 기록만 지움).")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠이 안 잡힘", "USB 확인. 안 되면 ②는 견본만으로, ⑧은 「시험 사진 한 장 진단하기」로, 카메라 판정은 「견본 사진으로 판정」"],
        ["「카메라 권한이 막혀 웹캠을 열 수 없어요.」", "앱 창엔 주소창이 없어 크롬 탭에서 고침(권한은 사이트 단위라 앱 창에도 적용)\n① 크롬 탭에서 doctor-green-edu.vercel.app 열기\n② 주소창 왼쪽 사이트 정보(자물쇠) → 카메라 「허용」\n③ 앱 창으로 돌아가 「웹캠 다시 켜기」"],
        ["「웹캠을 쓸 수 없어요. 견본 사진으로 판정하고 선생님께 알려 주세요.」", "「견본 사진으로 판정」으로 계속. USB · 권한은 휴식 때 확인"],
        ["① 「n장은 견본과 너무 달라…」", "딸기 · 잎이 화면을 채우게 잘라 다시 올림(올리기는 필수 아님)"],
        ["② 「잎(딸기)이 화면을 채우게 다시 찍어요.」", "가까이 · 밝게 다시. 5번 연속 막히면 「견본 사진으로 이어서 하고, 선생님께 알려 주세요.」가 뜨고 견본으로 계속"],
        ["견본 불러오기가 오래 걸림", "기기 시간이라 기다림(보통 PC 잎 약 30초 · 딸기 약 1분, 느린 PC 잎 약 2분 · 딸기 약 4분). 「사진 특징(임베딩) 뽑는 중… n/m」이 오르면 정상"],
        ["견본이 일부만 로드됨", "「다시 눌러 이어받기」"],
        ["「훈련 정확도가 100%」", "정상. 공부한 사진을 외워도 오르는 값(기본 설정 90번 중 잎 90번). 실력은 검증 · 시험 정확도로 봄"],
        ["카메라 판정 버튼이 안 눌림", "지금 모드의 모델을 ⑤ 평가까지 마쳐야 함(잎 ⑩은 잎 모델, 딸기 ⑥은 딸기 모델)"],
        ["「…창을 닫지 말고 카메라 판정까지 마쳐요.」", "브라우저 저장이 막힌 PC. 그 창 그대로 진행(닫으면 모델이 사라짐)"],
        ["진행도가 2/4로 안 감", "잎이나 딸기 중 한 모드라도 카메라 판정을 마쳐야 함. 모델이 없으면 그 모드 ⑤ 평가부터"],
        ["⑧에서 내 모종이 병해로 나옴", "⑨ 전이라 생길 수 있음(예전 학습 묶음(학습 75장)으로 만든 모델 10개는 따로 모은 건강한 잎 9,720장 중 6.6%를 병해로 판정). ②에서 건강한 잎으로 찍은 사진이 있는 내 모종은 그 사진이 건강한 잎으로 학습에 들어가 있어 병해 오판이 드묾(약 1%는 다른 농장 사진을 웹캠처럼 흐리게 만든 흉내 측정, 견본 50장 때). 안 찍었거나 병해 잎으로만 찍었으면 병해로 나올 수 있음. 22장에서 이유를 찾음"],
    ], [5.8, 11.2], bold_first=True)


def sec8(doc):
    h1(doc, 8, "STEP 3: IoT 센서 연결 · 실물 보드")
    deflist(doc, [
        ["슬라이드", "26~30"],
        ["목표", "실제 측정값 관찰 · SQL로 LCD 바꾸기 · GPIO 배선 추리 · 원격 제어 · 조회"],
        ["세부 단계 (실물)", "① 내 보드\n② LCD 이름\n③ GPIO 탐구\n④ 센서 실험\n⑤ 원격 제어\n⑥ SQL 조회"],
        ["세부 단계 (체험)", "① 전원\n② 측정 실험\n③ 이상치 탐정\n④ SQL 조회"],
        ["다음 버튼 잠금", "① 첫 측정값\n② LCD SQL 1회\n③ 다섯 핀 채점"],
        ["완료", "첫 측정값 도착 → 진행도 3/4"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 26~30장.")
    table(doc, ["슬라이드", "무엇을"], [
        ["26", "표지"],
        ["27", "보드 번호 대조 · 「마지막 수신 N초 전」 · 진행도 3/4"],
        ["28", "판서: LCD 이름(읽기 · 타이핑)"],
        ["29", "판서: GPIO 다섯 핀 시험 · 채점"],
        ["", "센서 실험(입김 · 물 주기) · 원격 제어"],
        ["30", "판서: SELECT 조회"],
        ["30", "한 걸음 더: COUNT(*) 두 번 세기"],
    ], [2.4, 15.4], num_cols=(0,))

    h2(doc, "학생이 치는 것: 회색 안내를 따라 문장 전체 타이핑")
    note(doc, "학생 화면 SQL 칸에 아래 문장이 연한 회색으로 깔리고, 방 번호 · 이름 · 핀 · LIMIT 자리만 ___로 비어 있습니다. 학생은 그 위에 따라 치고 ___ 자리에 자기 값을 넣습니다. 오타가 난 줄은 회색 안내가 사라집니다.")
    note(doc, "② LCD 이름(영문 · 숫자 16자, id는 내 방 번호)")
    code(doc, "UPDATE public.devices SET lcd_name = 'RAIM' WHERE id = 'esp32-07';")
    note(doc, "③ GPIO(핀 번호만 바꿔 다섯 번)")
    code(doc, "UPDATE public.devices SET probe_pin = 18 WHERE id = 'esp32-07';")
    note(doc, "⑥ 내 데이터 조회(판서처럼 세 줄)")
    code(doc, "SELECT hum, soil, created_at\nFROM public.sensor_readings WHERE device_id = 'esp32-07'\nORDER BY created_at DESC LIMIT 5;")
    figure(doc, "sql.png", caption="⑥ SELECT 문장을 조각마다 읽는 법입니다.")

    table(doc, None, [
        ["성공하면", "「UPDATE 1: 1개 행이 바뀌었어요」. LCD는 10초쯤 뒤 바뀜"],
        ["검사 기준", "오늘의 표기 약속: 한 줄 안 띄어쓰기 한 칸(SQL 자체는 빈칸 수를 가리지 않음) · 세미콜론은 맨 끝에 한 번. SQL 단어는 대문자 · 소문자 모두 통과, 따옴표 안의 값은 한 글자도 다르면 다른 값. 여러 줄로 나눠 쳐도 통과(Enter는 줄바꿈, 실행은 버튼 또는 Ctrl/⌘+Enter)"],
        ["SELECT 변형", "컬럼 조합 · LIMIT 1~20 허용, 내 보드만"],
        ["칸 이름 주의", "devices는 WHERE id, sensor_readings는 WHERE device_id"],
        ["구제 경로", "「이름 지우기 (버튼)」: LCD 이름을 비우는 구제 버튼(NULL 문장은 치지 않음)"],
    ], [3.4, 14.4], bold_first=True)

    callout(doc, "주의 · 안전: 물과 전기",
            "· 호스를 고정해 기판에 물이 튀지 않게 합니다.\n"
            "· 물은 앱으로만 주고, 젖은 손으로 보드를 만지지 않습니다.\n"
            "· GPIO 23번 시험 때도 물이 나옵니다.\n"
            "· 물 주기는 1회 4초(1 · 6 · 9 · 14번 보드는 물을 끌어오는 힘이 약해 10초)입니다. STEP 4 자동 급수는 한 번 마를 때 모두 3번까지, 사이에 3분 쉽니다.")

    h2(doc, "GPIO 탐구 운영")
    table(doc, None, [
        ["실행 뒤", "10~16초(최대 30초) 잠김. 정상"],
        ["기록", "핀마다 드롭다운(앱이 채점). 활동지 활동 3은 26 · 27번 핀 개념 문항"],
        ["채점", "다섯 칸을 채우면 「채점하기」 → 정답 공개"],
    ], [3.4, 14.4], bold_first=True)
    h3(doc, "GPIO 정답: 학생에게 미리 공개 금지")
    bullet(doc, "18 = LED · 19 = 환기팬 · 23 = 물 펌프 · 26 · 27 = 연결 안 됨")
    bullet(doc, "예외: 자르는 순서 4번은 실행하지 않는 23번만 29장을 띄운 채 말로 알려 줍니다(4절).")
    bullet(doc, "23번은 물이 나옵니다(호스 방향 확인).")
    bullet(doc, "직전에 급수했으면 앱이 남은 초를 알려 줍니다.")
    h3(doc, "급수 대기 숫자가 셋인 이유")
    bullet(doc, "55초: 보드의 물넘침 방지")
    bullet(doc, "95초: STEP 3 GPIO의 여유")
    bullet(doc, "180초: STEP 4 자동 급수 쉼")
    bullet(doc, "화면이 알려 주는 초만 지키면 됩니다.")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「체험 모드로 진행 중」 배너", "전원 · WiFi 확인 → 「실물 보드 다시 찾기」"],
        ["「선생님 준비 후 열려요」", "기술 담당자에게 migration 요청(11절)"],
        ["신선도 배지가 주황", "50초 넘게 새 값 없음. 전원 · WiFi 확인"],
        ["LED · 환기팬이 늦게 켜짐", "10초쯤은 정상. 20초가 넘으면 전원 · WiFi 확인"],
        ["GPIO 버튼이 잠김", "정상. 풀리면 다음 핀"],
        ["23번인데 반응 없음", "보드가 쉬는 중. 화면의 초만큼 기다려 재시험(「아무 일 없음」으로 적지 않기)"],
        ["「펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요.」", "LED · 환기팬으로 계속, 기술 담당자에게 알림"],
    ], [5.0, 12.8], bold_first=True, keep_together=True)


def sec9(doc):
    h1(doc, 9, "STEP 4: 미니 캡스톤 자동화")
    deflist(doc, [
        ["슬라이드", "31~33"],
        ["목표", "기준값 세 개만 정하면 보드가 재고, 판단하고, 움직이는 것을 실물로 확인"],
        ["학생이 바꾸는 것", "기준값 세 개(슬라이더) · 「자동화」 스위치 · 「보드에 저장」. 치는 코드는 없음"],
        ["완료", "자동화를 켜고 기준값을 바꿔 저장 → 진행도 4/4 · 「자동화를 켜고 기준값을 바꿔 저장했어요.」"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 31~33장.")
    table(doc, ["슬라이드", "무엇을"], [
        ["31", "표지"],
        ["32", "개념: 센서가 재고, 보드가 판단하고, 기계가 움직임"],
        ["", "「보드에 저장」(진행도 4/4 · 「AI 성능 대결 →」 생김) → 교실 불 끄기 → 입김 → 흙 수분 기준 올려 저장"],
        ["33", "한 걸음 더 · 활동지 활동 4"],
    ], [2.4, 15.4], num_cols=(0,))

    h2(doc, "규칙과 숫자", "보드가 측정할 때마다(보통 3초 안팎, 설정 2초, 와이파이가 나쁘면 더 길어짐) 판단합니다. 앱 숫자는 그 뒤 몇 초 늦게 바뀝니다.")
    table(doc, ["센서", "켜는 조건 (기본값)", "끄는 조건", "움직이는 것"], [
        ["밝기", "기준보다 어두우면 (40%)", "기준 + 3%p 이상 (43%)", "LED"],
        ["습도", "기준보다 높으면 (70%)", "기준 − 3%p 이하 (67%)", "환기팬"],
        ["흙 수분", "기준보다 낮으면 (40%)", "4초(1 · 6 · 9 · 14번 10초) 뒤 스스로 멈춤. 다음 급수까지 3분 쉼", "펌프"],
    ], [2.6, 5.0, 6.8, 3.4], bold_first=True, keep_together=True)
    bullet(doc, "펌프는 한 번 마를 때 모두 3번까지 줍니다. 3번을 채워 멈춘 보드는 자동화를 껐다 켜서 저장하면 다시 셉니다.")
    bullet(doc, "STEP 3 급수 뒤 3분 안이면 「쉬는 중 n초」로 기다립니다. 보드 전원을 켠 직후 3분도 자동 급수를 쉽니다.")
    bullet(doc, "기본값 밝기 40 · 습도 70 · 흙 수분 40은 STEP 4 규칙 조건의 기준값입니다.\n딸기에 알맞은 값은 08 카드 맨 끝 「딸기 기준」에 있습니다.")
    figure(doc, "rule.png", caption="32장과 앱 화면의 규칙 세 줄과 같습니다.")
    figure(doc, "cap/cap-auto.png", width=15.5, label="STEP 4 자동화 화면", optional=True,
           caption="흙 수분 기준을 50으로 올리고 저장하기 전. 펌프는 물을 준 뒤 「쉬는 중 n초」.")

    h2(doc, "교실 소등 · 급수 운영")
    table(doc, None, [
        ["교실 불", "선생님이 한 번에 끄고, 학생들이 15대 LED가 켜지는 것을 확인하면 다시 켬"],
        ["기다림", "보드가 다음에 잴 때(보통 3초 안팎) 반응"],
        ["창가 자리", "불을 꺼도 밝으면 손으로 조도센서를 가림"],
        ["물통 · 호스", "수위와 호스 방향 확인"],
        ["수업 뒤까지", "자동화는 켠 채로 둠. 흙 수분 기준을 높인 자리는 한 번 마를 때 모두 3번까지(사이 3분) 급수할 수 있음. 수업 뒤 「실습 데이터 초기화」가 자동화를 끔"],
        ["체험 모드", "보드에서 측정값이 오지 않으면 가짜 값으로 움직임. 보드가 살아나면 「실물 보드 다시 찾기」"],
    ], [3.4, 14.4], bold_first=True)

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「보드에서 측정값이 2분 넘게 오지 않아 자동화를 켜지 않았어요…」", "보드 전원 · WiFi 확인. 체험 모드로 계속"],
        ["「자동화가 아직 데이터베이스에 없어요. 선생님께 알려 주세요.」", "migration-011 미실행. 체험 모드로 계속, 기술 담당자에게(11절)"],
        ["「이 보드는 예전 펌웨어라 자동화가 돌지 않아요. 선생님께 알려요.」", "그 보드는 예전 펌웨어. 기술 담당자가 같은 번호로 다시 굽기(flash_edu.sh N N, 약 1분)"],
        ["「보드에 저장」이 흐림", "바꾼 칸이 없거나 측정값이 2분 넘게 끊김"],
        ["불을 꺼도 LED가 안 켜짐", "몇 초 기다림. 창가는 손으로 조도센서 가리기"],
        ["흙 기준을 올렸는데 물이 안 나옴", "「쉬는 중 n초」(3분), STEP 3 급수 뒤 3분 안, 보드 전원을 켠 직후 3분, 또는 3번 한도(자동화를 껐다 켜서 저장하면 다시 셈)"],
        ["STEP 3의 LED · 환기팬 버튼이 안 먹음", "자동화가 켜져 있으면 보드가 기준값을 따름. 물 주기 · GPIO 탐구는 그대로"],
        ["「잠시 뒤 다시 저장해 주세요.」", "저장이 잦음. 잠시 뒤 다시"],
    ], [6.2, 11.6], bold_first=True)


def sec10(doc):
    h1(doc, 10, "AI 성능 대결 · 마무리")
    deflist(doc, [
        ["슬라이드", "34 · 34-a (앞에 여유: 허브 4/4 확인)"],
        ["검토", "34-a. 「AI 성능 대결 →」 다음의 규칙 화면에서 「내 AI 성능 검토하기」. 대결 전에 판별기를 새로 만들어 처음부터 다시 학습하고, 평가 사진(잎 21장 · 딸기 16장, 잎·딸기가 아닌 사진 1장씩 포함, 대결 시험지와 다른 사진. STEP 2의 검증 사진과 같은 역할로 ⑤ 시험 평가와 다름)을 대결과 같은 규칙(10 · 7 · 0, 100점 환산)으로 채점. 최고 점수를 넘는 모델만 기준과 함께 대결용으로 저장(best.pt와 같은 생각, 학습 한 번 안의 epoch 고르기는 없음, 18-b장). 제한 시간은 선생님이 3~15분으로 설정(기본 5분)"],
        ["여는 조건", "「AI 성능 대결 →」은 STEP 4 화면 제목 아래에, 자동화를 켜고 기준값을 바꿔 저장하면 생김. 대결 화면은 STEP 1~4 모두 연결(4/4)이어야 열리고, 아니면 「STEP 1~4를 모두 마치면 열려요. 지금 n/4」"],
        ["시험지", "학습에 쓰지 않은 잎 11장 · 딸기 10장. 모든 방이 같은 사진, 시험지마다 잎·딸기가 아닌 사진(학습 범위 밖) 1장 포함"],
        ["점수", "맞힘 10 · 판단보류 7 · 틀림 0, 210점 만점(잎 110 · 딸기 100)을 100점 만점으로 환산해 소수 둘째 자리까지. 범위 밖 사진은 판단보류해야 7점이라 최고 204 / 210점(97.14점). 방마다 최고 점수가 순위표에(순위는 환산 전 점수로)"],
        ["활동지", "활동 5"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 34장.")
    table(doc, ["슬라이드", "무엇을"], [
        ["34", "설명: 시험지 · 점수 규칙"],
        ["34-a", "규칙 화면 → 「내 AI 성능 검토하기」: 설정을 바꿔 「다시 학습하고 평가하기」(제한 시간 안)"],
        ["34", "「대결 시작하기」 → 자리 코드 4자리 → 「코드 확인」"],
        ["", "「대결 시작」 첫 도전"],
        ["", "결과 · 발문 · 활동지 활동 5"],
        ["", "재도전(선택)"],
        ["", "전자칠판 순위"],
    ], [2.4, 15.4], num_cols=(0,), keep_together=True)

    h2(doc, "선생님이 할 일")
    table(doc, ["순서", "언제", "무엇을"], [
        ["1", "수업 직전", "/teacher 「자리 코드표」 → 「비밀번호」 → 「코드표 보기」 → 「인쇄」. 잘라 자리마다. 시험 내기 · 마감은 없음"],
        ["2", "수업 직전", "/teacher 「AI 성능 대결」 칸 「내 AI 성능 검토하기 제한 시간」에서 −·+ 로 3~15분 → 「비밀번호」(「실습 데이터 초기화」와 같음) → 「저장」 → 「n분으로 저장했어요.」. 안 정하면 5분. migration-013이 없으면 정한 값과 관계없이 5분"],
        ["3", "STEP 4 끝", "허브 4/4 확인. 「미연결」 카드가 있는 학생은 그 STEP을 마침"],
        ["4", "34장", "전자칠판: /teacher/board(「전자칠판 보기」). 조작은 교사 PC의 /teacher"],
    ], [1.4, 3.0, 13.4], num_cols=(0,), roomy=True, keep_together=True)
    figure(doc, "cap/cap-teacher-battle.png", width=15.5, label="/teacher AI 성능 대결 칸", optional=True,
           caption="「전자칠판 보기」 · 「자리 코드표」.")

    h2(doc, "학생 화면")
    table(doc, None, [
        ["자리 코드", "맨 위 칸에 자리의 4자리 → 「코드 확인」 → 「n번 방으로 확인됐어요.」 그날 그 PC에서 한 번"],
        ["대결", "「대결 시작」 → 「판정 중 n / N」 → 「채점 중…」 → 「n점 / 100점」"],
        ["결과", "사진마다 내 모델의 판정과 ○ 맞힘 · △ 판단보류 · × 틀림. 정답 칸은 없음(정답은 서버만 앎)"],
        ["다시 도전", "모델을 바꾼 학생만(선택). 규칙 화면 → 「내 AI 성능 검토하기」에서 다시 학습 · 평가(제한 시간 안) → 「대결 시작하기」. 같은 모델이면 같은 점수, 방마다 최고 점수만 남음. 시험지가 21장이라 한두 장 차이는 운이 섞이고, 여러 번 도전한 최고 점수에는 시험지에 맞춘 점수도 섞임"],
        ["규칙 화면", "「AI 성능 대결 →」을 누르면 먼저 열림. 시험지 · 채점 · 판단보류 기준 · 순위를 읽고 아래 「내 AI 성능 검토하기」 또는 「대결 시작하기」"],
        ["검토", "「남은 시간 m:ss」 · 「제한 시간 n분」. 들어오면 저장된 STEP 2 모델부터 채점(1회차). 「잎 모델」「딸기 모델」 탭에서 「판단보류 기준 신뢰도」(50~95%, 0.1% 단위) · 「반복 횟수 (epoch)」(5~30) · 「학습률 (learning_rate)」(0.0001~0.5) · 「예비 사진 더하기」(클래스마다 0~150장) · 「카메라로 더 찍기」를 바꿔 「다시 학습하고 평가하기」(기준만 바꾸면 「기준만 바꿔 다시 평가하기」). 카드 「대결에 쓰는 모델」의 「n점 / 100점」과 「검토 기록」. 최고 점수를 넘을 때만 대결 모델이 바뀜"],
        ["검토 뒤 주의", "STEP 2로 돌아가 다시 학습하지 않음. STEP 2 ⑤가 같은 자리에 저장해 검토한 모델이 바뀜"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "cap/cap-room-code.png", width=15.5, label="대결 화면 자리 코드 칸", optional=True,
           caption="자리의 4자리를 넣고 「코드 확인」.")

    h2(doc, "발문")
    bullet(doc, "판단보류(7점)가 왜 틀림(0점)보다 높을까? → 확신이 낮을 때 보류하면 사람이 다시 확인할 수 있음")
    bullet(doc, "시험지를 학습에 쓰지 않은 사진으로 만든 까닭은? → 외운 사진으로 시험하면 점수가 실력보다 높게 나옴")
    bullet(doc, "100점이 안 나오는 까닭은? → 시험지마다 키트 사진(학습 범위 밖) 1장이 있고, 판정하면 틀림 · 판단보류하면 7점. 고장이 아니고 「AI는 배우지 않은 것도 만난다, 모르면 판단보류가 낫다」와 이어 말할 수 있음")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「AI 성능 대결 →」이 안 보임", "STEP 4 화면에서 자동화를 켜고 기준값을 바꿔 저장(버튼은 제목 아래)"],
        ["「AI 성능 대결은 아직 잠겨 있어요」", "허브의 「미연결」 카드를 마침(지금 n/4)"],
        ["「STEP 2에서 잎 모델이나 딸기 모델을 학습해요.」", "STEP 2에서 ⑤ 평가까지 마친 뒤 다시"],
        ["「위 「자리 코드」를 넣으면 시작할 수 있어요.」 · 「자리 코드를 다시 넣어요.」", "맨 위 칸에 자리 코드 → 「코드 확인」"],
        ["「코드가 맞지 않아요.」", "방 번호와 종이가 맞는지, 오늘 코드표인지 확인. 여러 번 틀리면 1분 뒤 다시"],
        ["「잠시 뒤 다시 도전해요.」 · 「채점하지 못했어요…」 · 「시험 사진을 불러오지 못했어요…」", "너무 자주 눌렀거나 인터넷이 끊김. 인터넷 확인 뒤 잠시 있다 다시"],
        ["「채점 서버에 닿지 못했어요. 선생님께 알려요.」", "서버 쪽 문제. 반 전체가 같으면 기술 담당자(서버 키 설정)"],
        ["「순위표가 아직 없어 점수만 보여요.」", "migration-012 미실행. 대결은 계속, 기술 담당자에게(11절)"],
        ["같은 점수만 나옴", "정상. 모델이 그대로면 점수도 같음"],
        ["「교사용 방에서는 대결하지 않아요.」", "테스트 모드가 아닌 PC. 테스트 모드를 켜면 교사용 방도 자리 코드 없이 채점되고 순위에는 남지 않음"],
        ["「평가 사진을 불러오지 못했어요. 새로고침해요.」", "인터넷 확인 뒤 새로고침"],
        ["「학습이 중단됐어요. 다시 눌러요.」", "「다시 학습하고 평가하기」를 다시 누름"],
        ["「카메라를 켜지 못했어요. 브라우저의 카메라 권한을 확인해요.」", "주소창 자물쇠에서 카메라를 허용"],
        ["「견본 사진과 너무 달라 넣지 않았어요…」", "잎이나 딸기를 화면 가운데에 크게 다시 찍음"],
        ["「이 PC에 모델을 저장하지 못했어요. 이 탭에서 바로 대결을 시작해요.」", "그 탭을 닫거나 새로고침하지 말고 바로 「대결 시작하기」"],
        ["「제한 시간이 지났어요. 대결을 시작해요.」", "검토가 끝남. 「대결 시작하기」만 남음"],
        ["「교사용 방에서는 검토하지 않아요…」", "테스트 모드가 아닌 PC. 테스트 모드를 켜면 시연할 수 있음"],
        ["「설정 표가 아직 없어 5분으로 돌아요(migration-013).」", "/teacher 문구. migration-013 미실행이라 5분으로 계속, 기술 담당자에게(11절)"],
    ], [6.2, 11.6], bold_first=True)
    # 대결 결과 캡처(cap-battle, 큰 정사각)는 싣지 않는다. 어디에 두어도 앞쪽이 절반 비었다. 화면은 01 설명서에 있다.

    h2(doc, "마무리 (슬라이드 35~38)", "문항과 멘트는 수업대본 35~38장. 못 끝낸 활동지 칸은 비워 둡니다(집으로 미루지 않음).")
    table(doc, None, [
        ["골든벨", "허브 「마무리 퀴즈」(화면 제목 「마무리 골든벨」) 앱 10문항 → 「채점하기」. 해설은 틀린 문항만 읽음"],
        ["골든벨 범위", "인증키 · epoch · 과적합 · 오탐 · ESP32 · SQL · GPIO · 판단보류 · 데이터 편향 · 기준값"],
        ["진로 · 인사", "대학 연계 · 진로 · 인사(36~38장)"],
    ], [3.4, 14.4], bold_first=True, keep_together=True)

    # 수업 후 정리 목록은 정리하는 시점의 절에 둔다. 부록 C(방배정표) 뒤에 있을 때는
    # 쪽 상단 1/7 만 쓰고 나머지가 백지였고, 정리 시점에 아무도 그 쪽을 펴지 않았다.
    unfold(doc,
           "수업 후 체크    □ /teacher 「실습 데이터 초기화」(자동화도 끔)    □ 각 PC에서 「모든 방 초기화」    "
           "□ 기술 담당자에게 데이터베이스 정리 요청    □ 보드 전원 · 물통 정리    □ 활동지 수합",
           sep="    ", check=True)

def sec11(doc):
    h1(doc, 11, "트러블슈팅: 증상으로 찾기")
    para(doc, "STEP 안의 증상은 6~9절, AI 성능 대결은 10절 「안 될 때」에 있습니다.")
    figure(doc, "trouble.png")
    table(doc, ["증상", "대처"], [
        "화면 · 진행",
        ["화면이 멈춤", "F5. 단, STEP 2 ①~④는 평가 전이라 새로고침하면 처음부터(재시도 버튼 먼저)"],
        ["처음부터 다시", "허브 「이 방 초기화」(인증키도 지워짐)"],
        ["진행도가 안 오름", "완료 조건: 날씨 카드 · 잎이나 딸기 카메라 판정 한 모드 · 첫 측정값 · 자동화 켜고 기준값 저장"],
        ["다음 버튼이 계속 잠김", "기본은 학생 PC에서 테스트 모드를 켜지 않음\n① 잠금 이유를 확인하고 견본 인증키(STEP 1) · 견본(STEP 2 ②) · 체험 모드(STEP 3 · 4)로 넘김\n② 그래도 넘길 길이 없는 고장일 때만 선생님이 직접 켜서 그 단계만 넘기고, 그 자리에서 노란 띠 「테스트 모드 끄기」\n③ 비밀번호는 학생이 보지 않게 치고, 「정답 채우기」는 누르지 않음"],
        ["학생 진행이 교사 화면에 없음", "정상. 「선생님 확인」 화면으로 순회 점검"],
        "방 배정",
        ["방 번호를 잘못 고름", "/teacher 「방 배정 다시 하기」 또는 주소 뒤 ?room=번호"],
        ["옆 친구와 같은 번호", "배정표대로 다시 배정"],
        "실물 보드 · 네트워크",
        ["보드 고장", "체험 모드로 계속, 기술 담당자에게 재플래시 요청"],
        ["WiFi가 끊김", "앱은 체험 모드. 복구 뒤 「실물 보드 다시 찾기」"],
        ["인터넷이 끊김", "STEP 2는 계속 동작, STEP 1은 복구 뒤, STEP 3은 체험 모드. STEP 4는 보드가 마지막 기준값으로 계속 판단하고 앱은 체험 모드. 와이파이가 5분 넘게 끊기면 보드가 스스로 다시 켜지고, 그때부터는 인터넷이 돌아올 때까지 자동화가 멈춤"],
        "교사 화면",
        ["리더보드가 비어 있음", "아직 평가한 방이 없을 수 있음. 계속 비면 기술 담당자에게"],
        ["비밀번호가 안 먹음(초기화 · 테스트 모드 · 자리 코드표)", "값 재확인. 1분에 8번 넘게 틀리면 그 1분은 맞는 값도 거절, 1분 뒤 다시\n문구는 화면마다 다름: /teacher 「시도가 너무 잦아요…」 · /teacher/test 「여러 번 틀렸습니다…」 · 자리 코드표 「여러 번 틀렸어요…」"],
        ["대결 화면 「순위표가 아직 없어 점수만 보여요.」", "기술 담당자에게 migration-012 요청. 학생 대결은 계속 진행"],
        ["/teacher 「설정 표가 아직 없어 5분으로 돌아요(migration-013).」", "기술 담당자에게 migration-013 요청. 학생 검토는 5분으로 계속 진행"],
    ], [5.4, 12.4], bold_first=True)

    h2(doc, "기술 담당자에게 넘길 것")
    table(doc, ["증상", "기술 담당자가 할 일"], [
        ["「선생님 준비 후 열려요」 · 리더보드 빔", "migration-003 실행 뒤 새로고침"],
        ["「펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요.」", "migration-002 실행"],
        ["보드 고장", "고장 난 보드를 같은 번호로 다시 플래시(시작 · 끝 번호를 같게, 약 1분)\n그래도 안 되면 그 방은 체험 모드로 계속\ncd firmware && ./scripts/flash_edu.sh N N"],
        ["초기화 비밀번호가 안 먹음", "배포 환경변수 EDU_RESET_PIN 확인"],
        ["테스트 모드가 안 켜짐: 「서버에 EDU_TEST_SECRET…이 등록되지 않아 켤 수 없습니다.」", "배포 환경변수 EDU_TEST_SECRET 등록 뒤 재배포"],
        ["「자동화가 아직 데이터베이스에 없어요. 선생님께 알려 주세요.」", "migration-011 실행 뒤 새로고침"],
        ["「이 보드는 예전 펌웨어라 자동화가 돌지 않아요. 선생님께 알려요.」", "그 보드를 같은 번호로 다시 굽기(시작 · 끝 번호를 같게, 약 1분)\ncd firmware && ./scripts/flash_edu.sh N N"],
        ["「순위표가 아직 없어 점수만 보여요.」", "migration-012 실행(배포 뒤 SQL Editor) 뒤 새로고침"],
        ["/teacher 「설정 표가 아직 없어요. Supabase SQL Editor에서 migration-013을 실행해 주세요. 그 전에는 5분이에요.」", "migration-013 실행(배포 뒤 SQL Editor) 뒤 다시 저장. 그 전에는 검토 제한 시간이 5분"],
        ["초기화에 「서비스 키가 설정돼 있지 않아 일부 항목은 지우지 못했을 수 있어요.」", "배포 환경변수 EDU_SUPABASE_SERVICE_KEY 등록 뒤 재배포"],
        ["자리 코드표에 「서버에 비밀값…이 없어 쓸 수 없어요.」", "배포 환경변수 EDU_SUPABASE_SERVICE_KEY 또는 EDU_ROOM_SECRET 등록 뒤 재배포"],
        ["수업 후 정리", "TRUNCATE sensor_readings; · devices 값 초기화"],
    ], [6.0, 11.8], bold_first=True)


GLOSSARY = [
    "수업 운영",
    ["허브", "실습실 첫 화면(STEP 카드 4개)"],
    ["AI 성능 대결", "4/4 뒤 모든 방의 잎 · 딸기 모델이 학습에 안 쓴 같은 사진(잎 11 · 딸기 10장, 시험지마다 잎·딸기가 아닌 사진 1장 포함)을 판정하는 대결(맞힘 10 · 판단보류 7 · 틀림 0, 100점 만점 환산)"],
    ["자리 코드", "방마다 4자리. AI 성능 대결 점수를 그 방으로 올리기 전에 한 번 넣음. 날마다 바뀜"],
    ["슬롯", "「한 걸음 더」에 배정한 시간 칸"],
    ["내 AI 성능 검토하기", "대결 전에 모델을 다시 학습하고 평가 사진으로 채점하는 화면. 최고 점수를 넘는 모델만 대결에 씀. 제한 시간은 선생님이 3~15분으로 설정"],
    ["체험 모드", "실물이 응답하지 않을 때 자동으로 바뀌는 화면"],
    [".env.local", "비밀 값을 코드와 따로 적는 설정 파일"],
    ["migration", "데이터베이스 표를 만들거나 바꾸는 설정 파일"],
    ["프로브", "흙에 꽂는 금속 막대 센서"],
    ["펌웨어", "보드 안에 심어 둔 프로그램"],
    ["/teacher", "선생님 화면 주소"],
    "공공데이터 · 웹",
    ["API", "프로그램끼리 데이터를 주고받는 창구"],
    ["REST API", "URL로 요청하고 데이터로 답받는 웹 방식"],
    ["인증키", "API 사용 자격을 증명하는 문자열(data.go.kr 발급)"],
    ["초단기실황", "기상청의 매시간 현재 날씨 관측값"],
    ["격자 좌표(nx, ny)", "위경도를 예보 지도 칸 번호로 바꾼 좌표"],
    "AI 학습",
    ["라벨링", "학습 데이터에 사람이 정답을 다는 작업"],
    ["전이학습", "미리 학습한 모델의 능력을 다른 과제에 옮겨 쓰는 방법. 오늘은 특징 추출기를 고정하고 판별기만 학습하는 방식"],
    ["MobileNet", "약 128만 장으로 공부한 가벼운 이미지 인식 AI(이 수업의 특징 추출기, 고정)"],
    ["epoch", "학습 사진을 한 번씩 다 보면 1 epoch(epoch 15면 학습 사진 전체를 15번)"],
    ["loss", "정답과 다른 정도(학습은 이 값을 줄임)"],
    ["accuracy(정확도)", "정답을 맞힌 비율"],
    ["learning_rate", "한 번에 가중치를 얼마나 크게 고칠지(보폭). 오늘 0.001, 학습률 과대 실험 0.1"],
    ["과적합", "학습 데이터를 외워 새 데이터에 약해지는 현상"],
    ["라벨 오염", "잘못 붙은 정답(실험 ①-B)"],
    ["도메인 시프트", "학습 사진과 실제로 판정할 사진의 찍는 조건이 달라지는 것. 그러면 성능이 떨어지기 쉬움"],
    ["TensorFlow.js", "브라우저 안에서 AI를 실행하는 자바스크립트 라이브러리(STEP 2에서 MobileNet으로 사진 특징을 뽑음)"],
    ["train.py · Pyodide", "STEP 2 판별기를 학습하는 파이썬 코드(NumPy). Pyodide는 파이썬을 크롬 안에서 돌리는 도구로, 앱 파일에 들어 있어 PC에 설치하지 않음"],
    ["가중치", "학습으로 정해지는 모델 속 숫자(내 판별기는 약 8만 2천 개)"],
    ["model.json · .bin", "TensorFlow.js 모델 파일 한 벌. model.json은 구조와 가중치 목록, .bin은 가중치 숫자"],
    [".pt", "PyTorch 모델 파일에 흔히 붙이는 확장자(.pth도 씀). model.pt는 관례적 이름"],
    ["best.pt · last.pt", "YOLO(Ultralytics) 학습이 weights 폴더에 남기는 파일. best는 검증 점수가 가장 좋았던 판, last는 마지막 epoch 판"],
    "평가 · 판단",
    ["검증 사진", "학습에 쓰지 않고 epoch마다 점수만 매기는 사진(클래스마다 15%). 이 점수로 설정 · 기준을 고름"],
    ["시험 사진(홀드아웃)", "학습에도 설정 고르기에도 쓰지 않고 ⑤에서 한 번 채점하는 사진(클래스마다 25%)"],
    ["훈련 정확도", "공부한 사진(학습 사진)으로 매긴 점수. 외우기만 해도 100%가 될 수 있음"],
    ["검증 정확도", "④ 학습 중 epoch마다 검증 사진으로 매기는 점수"],
    ["시험 정확도", "⑤에서 시험 사진으로 매긴 점수(판단보류도 가장 높은 칸으로 채점). 실력에 가장 가까운 숫자지만, 같은 농장 · 같은 날 사진이 학습과 나뉘어 들어가 새 농장 사진보다 높게 나오기 쉽고 찍은 모양 같은 편향도 못 잡음(22장)"],
    ["혼동행렬", "실제 정답(행)과 AI 판정(열)으로 장수를 센 표. 잎은 네 칸(TP/FP/FN/TN), 딸기는 3×3"],
    ["정밀도(precision)", "병해 판정 중 실제 병해 비율 = TP/(TP+FP)"],
    ["재현율(recall)", "실제 병해 중 잡아낸 비율 = TP/(TP+FN)"],
    ["F1 점수", "2×정밀도×재현율 ÷ (정밀도+재현율)"],
    ["오탐(FP)", "병이 아닌데 병이라고 한 것(놓친 것은 FN)"],
    ["신뢰도", "AI가 가장 높게 준 확률(%). 실제로 맞을 확률과 꼭 같지는 않음"],
    ["익음 점수", "딸기 세 단계 확률로 만든 0~100점(덜 익음 0 · 반쯤 익음 50 · 다 익음 100을 확률만큼 더함). 색이 몇 % 빨간지를 잰 값이 아니고, 신뢰도와도 다른 숫자"],
    ["판단보류", "확신이 75% 미만이거나 학습 범위 밖이면 답하지 않는 것. 익음 모드는 이웃 두 단계 합이 90% 이상이면 「…~… 사이」 구간으로 답함"],
    ["학습 범위", "학습 사진의 클래스 평균과 닮은 정도의 경계(울타리: 판정 2배, ② 촬영 거르기 1.5배). 벗어나면 신뢰도와 상관없이 「판단보류 · 학습 범위 밖」"],
    ["ROC 곡선", "판단 기준을 바꿔 가며 재현율과 오탐률(실제 건강 중 병해로 판정한 비율)을 이은 곡선. 오늘 그린 판정 비율 · 정확도 곡선과는 축이 다름"],
    "데이터베이스 · SQL",
    ["데이터베이스(DB)", "데이터를 표(테이블)로 저장하는 시스템"],
    ["Supabase", "클라우드 데이터베이스(STEP 3)"],
    ["SQL", "데이터베이스에 명령을 내리는 언어"],
    ["SQL 명령 세 가지", "INSERT 새 행 추가 · UPDATE 값 바꾸기 · SELECT 읽기"],
    ["IndexedDB", "브라우저 안의 작은 데이터베이스. STEP 2에서 내가 학습한 판별기(가중치 약 8만 2천 개)를 이 PC에 저장. MobileNet은 앱 파일에 들어 있음"],
    "보드 · IoT",
    ["ESP32", "WiFi 내장 소형 컴퓨터(보드의 두뇌)"],
    ["토양수분", "흙 속 물기 비율(%). 공기 습도와 다름"],
    ["GPIO", "General Purpose Input/Output. 프로그램으로 신호를 받거나 내보내게 정해 쓰는 핀. 하는 일은 배선과 프로그램이 정함(35번처럼 읽기만 되는 핀도 있음)"],
    ["조도센서", "주변 밝기를 재는 센서(GPIO 35). STEP 4 LED 규칙에 씀"],
    ["액추에이터", "전기 신호로 움직이는 장치(LED · 환기팬 · 펌프)"],
    ["폴링", "주기적으로 새 값을 묻는 방식(보드는 약 3초마다 묻고, 실제 반응은 5~16초)"],
    "코드 · 설계",
    ["const", "이름에 다른 값을 다시 넣지 못하게 막는 자바스크립트 문법(안의 값은 바꿀 수 있음)"],
    ["기준값", "센서 값과 비교해 켤지 말지 가르는 값(STEP 4 기본 밝기 40 · 습도 70 · 흙 수분 40)"],
    ["자동화 규칙", "센서 값을 기준값과 비교해 「~이면 ~한다」로 묶은 조건과 행동"],
    ["쿨다운", "같은 동작 사이의 최소 대기 시간(STEP 4 자동 급수 3분 쉼)"],
    ["fail-safe", "실패해도 안전한 쪽으로 멈추는 설계"],
]


def sec12(doc):
    h1(doc, 12, "부록 A: 용어 사전")
    glossary(doc, GLOSSARY)


def sec13(doc):
    h1(doc, 13, "부록 B: 함께 쓰는 인쇄물")
    note(doc, "이름은 배포 꾸러미의 파일 번호입니다.")
    table(doc, ["문서", "누구에게", "쓰는 법"], [
        ["03 활동지", "학생 전원", "도입 때 배부. 활동 1~5(활동 2는 선택)"],
        ["04 활동지 답지", "교사", "▶ 줄(붉은 글씨)이 정답. 배부 금지"],
        ["05 방배정표", "교사", "부록 C와 같은 표(1쪽)"],
        ["06 수업슬라이드", "프로젝터", "슬라이드 53장(시간표 안 38장 · 보강 15장). index.html을 더블클릭하면 인터넷 없이도 열림"],
        ["07 수업대본", "교사", "슬라이드별 멘트 · 발문"],
        ["08 1분 문제해결 카드", "교사", "수업 중 급할 때 보는 증상별 조치"],
        ["09 딸기 익음 사진", "예비 · 자리마다", "A4 한 장 · 컬러 인쇄. 모종에 없는 익음 단계만 이 사진으로 찍음(23장 ② 내 딸기)"],
    ], [4.6, 3.0, 10.2], bold_first=True)


def sec15(doc):
    h1(doc, 15, "부록 D: 심화 사다리 (전원 공통)")
    deflist(doc, [
        ["전원 공통", "모든 학생이 같은 내용을 함. 학생마다 속도만 다름"],
        ["어디서", "앱: 앱 칸에서 직접 · 활동지: 「한 걸음 더」 칸에 적기 · 발문: 교사가 묻고 말로 답하기"],
        ["정답 처리", "처음 어긋난 곳만 짚고, 두세 번 고친 뒤 공개(전문은 답지)"],
        ["가장 오래 걸리는 곳", "21장 지표 코드 셀 3개(구제 버튼 없음)"],
    ])
    heads = ["활동", "어디서", "정답 요지"]
    widths = [4.0, 1.8, 12.0]

    h2(doc, "D-1. STEP 2: 점수를 의심하기", "슬라이드 21 · 활동지 활동 1 · 연계: 기계학습 · 확률과 통계")
    table(doc, heads, [
        ["지표 코드 셀 3개", "앱", "precision = tp / (tp + fp)\nrecall = tp / (tp + fn)\nf1 = 2 * precision * recall / (precision + recall)\n(tp가 0이면 이 식은 0÷0이지만 F1은 0%로 봄)"],
        ["오탐과 놓침", "발문", "근거가 서면 정답(오탐 = 농약 낭비, 놓침 = 병 확산)"],
        ["왜 평균이 아닐까", "발문", "정밀도 100% · 재현율 20%면 평균 60%여도 F1은 낮은 쪽에 끌려 약 33%"],
        ["곡선 다섯 점", "앱", "기준을 올리면 판정 비율은 줄고 정확도는 대체로 오름(울퉁불퉁해도 정상)"],
        ["비용으로 기준 고르기", "활동지", "내 표에서 비용이 가장 작은 기준"],
        ["학습률 과대 실험", "앱", "0.1이면 모든 사진을 한 부류로 답하는 자리로 튀기 쉬움(잎 90번 중 89번). 확률이 0에 너무 가까워지면 train.py는 로그 0을 피하려고 0.0000001에서 잘라 계산합니다(Keras와 같은 방식). 잘린 사진은 고칠 방향이 0이라 멈춥니다. 그래서 한 장 loss가 약 16.1을 넘지 않고(교차엔트로피 자체엔 상한 없음) 틀린 사진 loss가 그 근처에 붙어 평균 8 안팎, 검증 50% 근처. 곡선만으로 기울기 소실을 단정하지 않음. 로짓 계산을 흉내 낸 시뮬레이션은 20번 중 19번 다시 내려감(1번은 ReLU가 다 꺼짐). 다른 이유로도 불안정할 수 있음"],
        ["점수의 오차 범위", "활동지", "검증 30장: ± 1 ÷ √30 ≈ ± 18%p(100번 중 95번쯤 맞도록 잡은 폭). 96.7% → 78~100%, 93.3% → 75~100%. 밖이면 「떨어졌을 가능성이 크다(어림. 제대로 견주려면 한쪽만 맞힌 사진을 짝지어 세거나 여러 번 다시 잼)」, 안이면 「단정할 수 없다」. 1.96√(p(1−p) ÷ n)은 근사식이라 30장엔 너무 좁음(93.3%는 윌슨 구간 약 79~98%). ①-A는 학습 4장도 무작위라 더 흔들림. 시험 50장 ± 약 14%p"],
    ], widths, bold_first=True, roomy=True)

    h2(doc, "D-2. STEP 3: 데이터베이스와 보드의 속사정", "슬라이드 30 · 활동지 활동 3 · 연계: 데이터베이스 · 임베디드")
    note(doc, "앱 「한 걸음 더」 칸의 예시 문장")
    code(doc, "SELECT COUNT(*) FROM public.sensor_readings WHERE device_id = 'esp32-07';")
    table(doc, heads, [
        ["저장 속도 재기", "앱", "위 문장을 30초 간격으로 두 번 → 늘어난 수 ÷ 30. 예) 300 → 310이면 30초에 10줄, 약 0.3/초(보통 3초 안팎에 한 줄). 수업 직전 초기화가 측정값을 지워 수는 수백~천대. 설정(2초)보다 느린 이유: 답을 기다리는 방식(블로킹) · 보낼 때마다 새 연결(1초 넘게)"],
    ], widths, bold_first=True, roomy=True)

    h2(doc, "D-3. STEP 4: 보드가 판단하는 설계", "슬라이드 33 · 활동지 활동 4 · 연계: 제어시스템 · 임베디드")
    table(doc, heads, [
        ["보드가 판단하는 까닭", "활동지", "앱 창을 닫아도, 인터넷이 잠깐 끊겨도 마지막으로 받은 기준값으로 계속 판단. 기준값은 메모리에만 있어 전원이 꺼졌다 켜지면 다시 받아야 돎"],
        ["급수 뒤 3분 쉼", "활동지", "물이 흙에 스며 센서 값이 오르기까지 시간이 걸림(되먹임 지연). 쉬지 않으면 아직 마른 값을 읽고 또 줌"],
        ["fail-safe", "발문", "펌프는 정해진 시간 뒤 스스로 멈추고, 한 번 마를 때 3번까지만 줌"],
    ], widths, bold_first=True, roomy=True)
    doc.paragraphs[-1].paragraph_format.line_spacing = Pt(1)   # 표 뒤 간격 문단만 넘쳐 빈 마지막 쪽이 생겼다


def room_sheet_title(doc):
    """배부용 방배정표(scripts/make_roomsheet.py)의 제목. 장 번호 없이 문서 이름을 칩에 둔다."""
    p = doc.add_paragraph(style="Heading 1")
    p.paragraph_format.space_before = Pt(0)
    chip = p.add_run(" 스마트팜 실습실 ")
    chip.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    _run_font(chip)
    _rPr_shade(chip, G1_HEX)
    _run_font(p.add_run(" "))
    _run_font(p.add_run("좌석·방(=보드) 배정표"))
    return p


def room_sheet_body(doc):
    """부록 C 와 배부용 방배정표가 함께 쓰는 본문. 15행을 한 쪽에 싣는다."""
    intro = para(doc, "학생 이름을 미리 채워 인쇄합니다. 접속 때 「보드 스티커 번호 = 화면의 방 번호」를 이 표로 대조합니다.",
         size=9, after=5)
    intro.paragraph_format.line_spacing = Pt(15.5)
    table(doc, ["방 번호 (= 보드)", "학생 이름", "PC 좌석", "비고 (보충 · 초기화 확인)"],
          [[f"{n:02d}", "", "", ""] for n in range(1, 16)],
          [4.2, 4.0, 2.8, 6.0], bold_first=True, min_h=0.7, grid=True)   # LibreOffice 가 위아래 칸 여백 0.4cm 를 더해 실제 행은 약 1.1cm
    table(doc, None, [
        ["견본 인증키 (칠판 게시용)", "RAIMSMARTFARM2026  (칠판에는 값만 적고, 이름은 학생이 침)"],
    ], [4.4, 13.4], bold_first=True)


def sec17_room_sheet(doc):
    """부록 C 는 한 쪽이다. 배부용 PDF 는 make_roomsheet.py 가 같은 본문(room_sheet_body)으로 따로 만든다.
    앞쪽 쪽 바꿈은 h1() 이, 뒤쪽은 다음 부록 D 의 h1() 이 연다(수동 page_break 를 두면 빈 쪽)."""
    h1(doc, 14, "부록 C: 좌석·방(=보드) 배정표")
    room_sheet_body(doc)


# ───────────────────────────────────────────────── 조립
def build(doc, pages):
    _FIG_N[0] = 0            # 그림 번호를 문서 처음부터 다시 매긴다 (emit() 가 두 번 부른다)
    build_header(doc)
    build_footer(doc)
    cover(doc)
    toc(doc, pages)
    page_break(doc)
    reading_guide(doc)
    # 여기 있던 강제 page_break() 를 없앴다 — 「이 문서 읽는 법」 내용이 길어질 때마다
    # 그 뒤 빈 문단이 다음 쪽 맨 위로 혼자 넘어가고, 이 break 가 다시 한 쪽을 더 넘겨
    # 완전히 빈 4쪽이 생겼다. 다른 절 전환처럼 h1() 의 keepWithNext 로만 자연스럽게 넘어가게 둔다.
    for fn in (sec1, sec2, sec3, sec4, sec5, sec6, sec7, sec8, sec9,
               sec10, sec11, sec12, sec13):
        fn(doc)
    sec17_room_sheet(doc)
    sec15(doc)
    bind_leads(doc)          # 제목·안내문·다음 블록 첫 줄을 한 쪽에 묶는다 (조립이 끝난 뒤에)
    balance_section_pages(doc)
    protect_wraps(doc)
    return doc


SOFFICE_CANDIDATES = [
    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    "soffice",
]


def _soffice():
    for c in SOFFICE_CANDIDATES:
        if c == "soffice" or Path(c).exists():
            return c
    return None


def to_pdf(path: Path, outdir: Path) -> Path | None:
    exe = _soffice()
    if exe is None:
        return None
    # 무손실 옵션 없이는 LibreOffice 가 PNG 그림까지 JPEG 로 재압축한다(품질 저하) —
    # 목표 필터로 무손실·원본 해상도 유지를 명시한다. pdfimages -list 로 png 유지 확인.
    filt = ('pdf:writer_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},'
            '"ReduceImageResolution":{"type":"boolean","value":"false"}}')
    subprocess.run([exe, "--headless", "--convert-to", filt, "--outdir", str(outdir), str(path)],
                   check=True, capture_output=True)
    return outdir / (path.stem + ".pdf")


def page_map(pdf: Path) -> dict[int, str]:
    """목차용 — 각 절 제목이 실제로 몇 쪽에 앉았는지 PDF에서 읽는다."""
    txt = subprocess.run(["pdftotext", "-layout", str(pdf), "-"],
                         check=True, capture_output=True, text=True).stdout
    pages = [re.sub(r"\s+", "", b) for b in txt.split("\f")]
    start = next((i for i, b in enumerate(pages) if "목차" in b), 0) + 1   # 목차 쪽 다음부터
    found: dict[int, str] = {}
    for num, name in SECTIONS:
        needle = re.sub(r"\s+", "", f"{num}. {name.split(' — ')[0].split(' (')[0]}")
        for idx, body in enumerate(pages[start:], start=start + 1):
            if needle in body:
                found[num] = str(idx)
                break
    return found


def rel(p: Path) -> str:
    try:
        return str(p.relative_to(ROOT))
    except ValueError:
        return str(p)


def emit(pages: dict[int, str], path: Path, tight: dict[str, int] | None = None) -> Path:
    doc = new_doc()
    build(doc, pages)
    tighten_tails.glue_number_units(doc)     # 숫자와 단위(16초·18번)가 줄 끝에서 갈리지 않게
    tighten_tails.condense(doc, tight or {})   # 렌더해서 찾은 꼬리 문단만 자간을 살짝 좁힌다
    doc.save(str(path))
    return path


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", action="store_true", help="LibreOffice로 PDF까지 만든다")
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--date", default=None,
                    help="표지 생성일 (YYYY-MM-DD). 안 주면 오늘 — 재현이 필요할 때 못 박는다")
    args = ap.parse_args()
    out = Path(args.out)
    if args.date:
        global DOC_DATE
        DOC_DATE = args.date

    scratch = out.parent
    emit({}, out)
    print(f"  wrote {rel(out)}")

    pdf = to_pdf(out, scratch)
    if pdf is None:
        print("경고: LibreOffice가 없어 목차 쪽수를 비워 둡니다.", file=sys.stderr)
        return 0

    pages = page_map(pdf)
    missing = [n for n, _ in SECTIONS if n not in pages]
    if missing:
        print(f"경고: 쪽수를 못 찾은 절 {missing}", file=sys.stderr)
    emit(pages, out)                                  # 쪽수를 채워 다시 쓴다
    print(f"  목차 쪽수 채움 {json.dumps(pages, ensure_ascii=False)}")

    # 꼬리 줄 끌어올리기(공통 조판 규칙). 줄이 줄면 쪽이 당겨질 수 있으니 끝나고 목차 쪽수를 다시 잰다.
    tight = tighten_tails.tighten_loop(lambda t: emit(pages, out, t), lambda d: to_pdf(d, scratch))
    pages2 = page_map(to_pdf(out, scratch))
    if pages2 != pages:
        pages = pages2
        emit(pages, out, tight)
        print(f"  목차 쪽수 다시 채움 {json.dumps(pages, ensure_ascii=False)}")

    if args.pdf:
        pdf = to_pdf(out, scratch)
        print(f"  wrote {rel(pdf)}")
    else:
        pdf.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
