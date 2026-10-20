#!/usr/bin/env python3
"""교사용 교안 「스마트팜 실습실 — 수업 가이드라인」을 생성한다.

  python3 scripts/make_guideline.py           # docx 만 docs/ 에 씀
  python3 scripts/make_guideline.py --pdf     # LibreOffice 로 PDF 까지 (목차 쪽수 채움)

이 문서의 성격
  · 읽고 진행하는 멘트는 `docs/스마트팜실습실_수업대본.md` 가 맡는다. 교안은 준비·구조·
    문제 해결의 기준표다 — 같은 멘트를 두 문서에 두면 반드시 어긋난다.
  · 그래서 본문은 표와 한 줄 항목으로만 쓴다. 두 줄이 넘는 문단이 생기면 그건
    표로 쪼갤 신호다.
  · 구간 배분·컷 리스트는 대본과 같은 수를 쓴다. 마감 시각은 적지 않는다 —
    분 단위 배분만 두고, 시계를 칼같이 맞추게 하지 않는다.

부록 D(방배정표)는 한 쪽이다. `스마트팜실습실_방배정표_인쇄용.pdf` 는 scripts/make_roomsheet.py 가
같은 본문(room_sheet_body)으로 따로 만든다. 부록 D 를 고치면 그 스크립트도 다시 돌린다.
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
FORM_RULE = "C9C9C0"    # 부록 D 기입용 격자 — 이 문서에서 격자를 남기는 유일한 표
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
    "hold": "모르면 모른다고 하기",
    "prep": "준비 시간표",
    "trouble": "막혔을 때",
    "sql": "SQL 문장 읽는 법",
    "rule": "자동화 규칙 한 줄",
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


def figure(doc, name, *, width=WIDE, caption=None, label=None):
    """docs/guide-img 의 공유 그림 한 장 (FIG 담당의 make_guide_figs.mjs 산출물, cap/ 은 CAPS 담당).
    이름표 「그림 N · 이름」을 그림 바로 위에 단다(그림 안에는 굵은 제목이 없다 — §1-1).
    label 을 안 주면 FIG_LABELS 에서 찾는다(공유 그림). 앱 캡처(cap/*.png)는 이름이 고정 목록에
    없으니 호출부가 label 을 직접 준다.
    caption 을 주면 그림 아래 두세 줄 풀이를 붙인다 — 그림에 없는 정보(몇 번 슬라이드와 짝인지 등)만 적는다."""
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
    src = IMG / name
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
                table(doc, None, [list(r) for r in rows], [0.8, 17.0], check_col=0)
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

    if grid:                                    # 부록 D 기입표도 가로선만 사용한다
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
        # 12쪽 끝에 머리와 한 행만 남지 않게 기술 담당자 표는 13쪽에서 시작한다.
        3: {"기술 담당자가 할 일"},
        6: {"자주 나오는 질문"},
        # 안전·GPIO 운영 뒤, 급수 대기와 문제 해결 표를 같은 쪽에 둔다.
        8: {"급수 대기 숫자가 셋인 이유"},
        9: {"학생이 치는 것: 판정 코드 두 줄"},
        # 한 줄 if 설명 뒤에서 나누어 캡스톤·그림·실물 시연을 함께 둔다.
        10: {"캡스톤: 규칙 코딩 (4분)"},
        11: {"결합 판정 매트릭스"},
        13: {"기술 담당자에게 넘길 것"},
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
        "cd firmware && ./scripts/flash_edu.sh N N", "migration-008 · 009 · 필수", "「병해 (+과습 경고)」", "세 언어", "⑥·⑦ 실험",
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
    (7, "STEP 2: AI 비전 학습 (수업의 핵심)"),   # 본문 제목 그대로 — 목차가 본문을 따른다
    (8, "STEP 3: IoT 센서 연결 · 실물 보드"),
    (9, "STEP 4: 실물 카메라 연결"),
    (10, "재료 준비 · 파이썬 미니 강의 · 캡스톤 · 실물 연동"),
    (11, "심화 모듈: 두 데이터를 합치면"),
    (12, "캡스톤 대결 · 마무리"),
    (13, "트러블슈팅: 증상으로 찾기"),
    (14, "부록 A: 용어 사전"),
    (15, "부록 B: 함께 쓰는 인쇄물"),
    (16, "부록 C: 학교생활기록부 참고 문구"),
    (17, "부록 D: 좌석·방(=보드) 배정표"),
    (18, "부록 E: 심화 사다리 (전원 공통)"),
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


def _date_pill(doc, s):
    p = doc.add_paragraph()
    p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(0), Pt(0)
    r = p.add_run(f"  {s}  ")
    r.font.size, r.font.bold = Pt(9.5), True
    r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    _run_font(r)
    _rPr_shade(r, G1_HEX)
    return p


def cover(doc):
    para(doc, "", after=58)          # 표지 윗숨 (빈 문단 = 간격 장치)
    _brand_block(doc, "스마트팜 실습실")
    para(doc, "", after=0)
    p = doc.add_paragraph(style="Title")
    _run_font(p.add_run("수업 교안"))   # 꾸러미 「02 수업교안」과 같은 이름
    para(doc, "교사용 운영 매뉴얼 · 고등학생 · 서울로봇인공지능과학관",
         size=12, color=INK2, bold=True, after=10)
    _date_pill(doc, DOC_DATE)
    para(doc, "", after=14)

    deflist(doc, [
        ["수업 한 줄",
         "공공데이터·AI 비전·IoT 센서·카메라를 차례로 연결하고, 캡스톤에서 학생이 쓴 파이썬 if 규칙으로 책상 위 펌프 작동 · 가상 농장 대결"],
        ["이 문서는", "준비 · 구조 · 문제 해결의 기준표"],
        ["읽는 멘트는", "「07 수업대본」"],
        ["학생이 채우는 칸은", "「03 활동지」. 도입 때 전원 배부"],
    ], tint=True)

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
    para(doc, "처음부터 읽지 않아도 됩니다. 내 역할에 맞는 절만 읽습니다.")
    table(doc, ["내 역할", "읽는 곳"], [
        ["수업 진행 교사", "1~13절 · 부록 A~E (3절은 선생님 몫만)"],
        ["기술 담당자", "3절 「기술 담당자가 할 일」 · 13절 「기술 담당자에게 넘길 것」"],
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
        ["여분 보드", "esp32-16 예비 · esp32-00 교사용 방(시연)"],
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
        ["진행도", "STEP을 마칠 때마다 허브 카드가 「연결됨」. 4/4 면 「캡스톤 시작」"],
        ["단계 수", "STEP 1 = 3 · STEP 2 = 9(익음 모드 8) · STEP 3 = 실물 6 / 체험 4 · STEP 4 = 3"],
        ["이어 하기", "새로고침해도 하던 단계에서 이어짐"],
        ["체험 모드", "실물이 응답하지 않으면 STEP마다 자동 전환"],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "journey.png", caption="구간과 분은 4절 표와 같습니다.")
    figure(doc, "cap/cap-hub-progress.png", width=11, label="허브 진행도",
           caption="① 진행도(x/4)와 다음 STEP 시작 버튼.")
    figure(doc, "cap/cap-hub-top.png", width=13, label="허브 화면 위쪽",
           caption="③ 「선생님 확인」 버튼\n④ 언어 바꾸기.")
    figure(doc, "cap/cap-hub-steps.png", width=13, label="허브 STEP 카드",
           caption="② STEP 카드. 연결됨은 초록, 다음 할 STEP은 테두리와 「다음」.")
    figure(doc, "cap/cap-hub-bottom.png", width=11, label="허브 화면 아래쪽",
           caption="⑤ 「이 방 초기화 (처음부터 다시)」\n⑥ 「방별 리더보드 (선생님용)」 링크(7절).")

    h2(doc, "데이터가 오가는 길")
    figure(doc, "dataflow.png", caption="학생이 STEP 3에서 직접 조작하는 순환입니다.")

    h2(doc, "책상 위 구성")
    figure(doc, "desk.png", caption="방 번호 = 보드 스티커 번호. 자리 배치는 부록 D.")


def sec2(doc):
    h1(doc, 2, "학습 목표 · 교육과정 연계")
    table(doc, ["영역", "도달 목표"], [
        ["공공데이터 API", "인증키로 기상청 실제 날씨 받기"],
        ["AI 비전", "사진 모으기 · 학습 · 평가를 브라우저에서 직접, 학습 곡선 읽기"],
        ["정직한 평가", "시험(홀드아웃) 점수로 실력 판단. 데이터 · 정답표 · 기준을 바꿔 비교"],
        ["IoT 센서", "입김 · 급수로 실제 센서 값이 변하는 것 관찰"],
        ["SQL · 데이터베이스", "update · select를 직접 쓰고 오류를 스스로 고치기"],
        ["피지컬 컴퓨팅", "GPIO 신호로 배선 추리. 버튼 → 데이터베이스 → 보드 경로 설명"],
        ["카메라 + AI", "내가 학습시킨 모델로 실물 잎 판정"],
        ["조건문", "파이썬 if 한 줄로 실물 기계 제어"],
        ["보안 기초", "인증키 보관과 원격 제어 권한이 왜 필요한지 이해"],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "2022 개정 교육과정 연계 (참고)", "성취기준 코드는 NCIC 최신 고시로 확인합니다.")
    table(doc, ["과목 · 영역", "연계 요소"], [
        ["정보: 인공지능", "STEP 2 학습 · 평가 · 과적합 · 판단보류"],
        ["인공지능 기초", "STEP 2 · 심화 모듈(가드레일 · AI 윤리)"],
        ["정보: 디지털 문화", "인증키 보안 · 원격 제어 권한"],
        ["정보: 컴퓨팅 시스템", "STEP 3 센서 · 액추에이터 · GPIO"],
        ["정보: 데이터", "STEP 3 SQL · 클라우드 데이터베이스"],
        ["정보: 알고리즘과 프로그래밍", "캡스톤 자동화 규칙 설계 · 검증 · 가상 농장 대결"],
        ["수학: 확률과 통계", "혼동행렬 · 정밀도 · 오차 범위"],
        ["데이터 과학 (진로 선택)", "시계열 그래프 · 혼동행렬"],
        ["기술·가정: 미래를 여는 공학 혁신", "센서 · 급수 자동화"],
        ["진로와 직업", "슬라이드 44 · 45"],
    ], [5.4, 12.4], bold_first=True)


def sec3(doc):
    h1(doc, 3, "사전 준비 체크리스트")
    figure(doc, "prep.png")
    h2(doc, "수업 전날 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "보드 17대 배치·전원", "학생 01~15 · 예비 16 · 교사 00. LCD에 「RAIM Smart Farm」과 온습도가 뜨면 정상"],
        ["□", "펌프 급수 라인", "호스는 물통에, 출수는 화분에. 기판 위로 지나지 않게"],
        ["□", "토양수분 프로브", "두 날을 흙에 꽂기. 빠지면 0%로 읽혀 물 주기 규칙이 계속 발동"],
        ["□", "웹캠 · 카메라 권한", "PC마다 USB 연결. 앱 창엔 주소창이 없어 크롬 탭에서 허용(권한은 사이트 단위라 앱 창에도 적용)\n① 크롬 탭에서 doctor-green-edu.vercel.app 열기\n② 주소창 왼쪽 사이트 정보(자물쇠) → 카메라 「허용」"],
        ["□", "브라우저 저장", "시크릿 모드 금지, 쿠키·사이트 데이터 허용"],
        ["□", "위치 권한", "허용 권장(거부해도 지역 버튼으로 진행)"],
        ["□", "앱 설치 · 접속", "모든 PC에서 크롬 주소창 오른쪽 설치 아이콘. 인터넷 필요"],
        ["□", "배정표 작성", "부록 D"],
        ["□", "인쇄물", "활동지(학생 수) · 답지 · 배정표. 3시간판은 딸기 익음 사진(컬러 인쇄)"],
        ["□", "2-a 영상 구간 정하기", "기본판 · 3시간판. 영상을 보고 1~2분 구간을 골라 대본 2장 여백에 시작~끝 시각 적기"],
        ["□", "공통 시험 사진 · 정답", "4~10장. 견본과 촬영 묶음(농장 · 날짜)이 다른 딸기 잎, 잎이 화면을 채운 사진, 건강 · 병해 반반\n구할 곳: AI Hub 「시설 작물 질병 진단」 딸기 사진(견본과 같은 원천)\n견본은 쓰지 않음(mildew_07 · half_01 · ripe_04는 범위 밖 판단보류로 나와 변별력이 없음)"],
    ], [0.8, 4.6, 12.4], check_col=0, keep_together=True)   # 머리글과 첫 행만 쪽 끝에 남지 않게

    h2(doc, "기술 담당자가 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "(전날) Supabase 깨우기", "1주 쓰지 않으면 일시정지. 접속 뒤 보드 1대로 저장 확인"],
        ["□", "(전날) migration-003 · 필수", "없으면 LCD 이름 · GPIO · 리더보드가 잠김"],
        ["□", "(전날) migration-007 · 필수", "측정값 저장 간격 제한. 없으면 도배로 무료 용량이 찰 수 있음"],
        ["□", "(전날) migration-004 · 권장", "값 안전장치 · 리더보드 트리거. 서비스 키가 없으면 /teacher 초기화가 리더보드를 못 비움"],
        ["□", "(전날) migration-006 · 권장", "리더보드 쓰기 잠금(개발자도구로 점수를 직접 올리지 못함). 순서는 005와 같음"],
        ["□", "(전날) migration-005 · 선택", "남의 방 보드 조작 차단. 순서: 서비스 키 등록 → 재배포 → SQL. 어기면 제어 버튼이 조용히 멈춤"],
        ["□", "(전날) migration-008 · 009 · 필수", "대결 순위표 · 공통 시험 표. 배포 뒤 SQL Editor에서 실행. 없으면 대결이 순위표에 안 오르고 공통 시험을 못 냄"],
        ["□", "(전날) 종합 점검", "npm run preflight"],
        ["□", "(전날) 테스트 모드 비밀값", "배포 환경변수 EDU_TEST_SECRET 필수. 없으면 /teacher에 「서버에 EDU_TEST_SECRET(테스트 모드 서명 비밀)이 등록되지 않아 켤 수 없습니다.」 → 등록 뒤 재배포"],
        ["□", "(전날) 비밀번호 전달", "테스트 모드 · 초기화 비밀번호를 교사에게. 문서에 적지 않음"],
        ["□", "(수업 직전) 데이터베이스 비우기", "/teacher 「실습 데이터 초기화」. 리더보드 · 대결 순위 · 공통 시험 · 측정값 · 보드 상태를 함께 지움"],
    ], [0.8, 5.6, 11.4], check_col=0)

    h2(doc, "수업 직전 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "테스트 모드 익히기", "/teacher 「이 PC 정리」 → 「테스트 모드 켜기」. 위쪽에 노란 띠가 뜸. 12시간 뒤 저절로 꺼지니 수업 당일 켬. 끌 때는 띠의 「테스트 모드 끄기」"],
        ["□", "교사용 방 리허설", "/teacher 「교사용 방 열기 (보드 esp32-00)」 → 테스트 모드 켠 PC에서 LED · 환기팬 · 급수 1회. 끝나면 「방 배정 다시 하기」. 「교사용 방 보드는 테스트 모드를 켠 PC에서만 움직여요. /teacher에서 테스트 모드를 다시 켜 주세요.」는 테스트 모드가 꺼졌다는 뜻"],
        ["□", "판서 슬라이드 점검", "14 · 22~24 · 27 · 29~32장 글자가 뒷자리에서 읽히는지"],
        ["□", "학생 초기화 안내", "도입에서 각자 「이 방 초기화」"],
        ["□", "공통 시험 내기", "데이터베이스 비우기 뒤(비우기가 시험도 지움). /teacher 「AI 공통 시험」 → 「선생님 도구」 → 「시험 내기」. 순서는 12절"],
        ["□", "자리 코드표 인쇄", "/teacher 「자리 코드표」 → 「비밀번호」 → 「코드표 보기」 → 「인쇄」. 잘라 자리마다. 코드는 날마다 바뀜"],
    ], [0.8, 4.6, 12.4], check_col=0, keep_together=True)   # 머리와 첫 행만 쪽 끝에 남지 않게
    h3(doc, "테스트 모드: 정답 채우기로 리허설하기")
    bullet(doc, "노란 띠의 「정답 채우기」는 코드 칸만 채웁니다.")
    bullet(doc, "실행 · 확인 · 저장 버튼은 직접 누릅니다.")
    bullet(doc, "「채운 정답 지우기」는 채운 칸만 지우고, 직접 친 규칙은 남깁니다.")
    callout(doc, "주의: 채운 칸도 실물 보드를 움직입니다", kind="warn",
            text="· LCD 칸은 TEST를 띄우고, GPIO 칸은 18번 LED를 깜빡입니다.\n"
                 "· TEST는 STEP 3 「이름 지우기 (버튼)」로 지웁니다.\n"
                 "· 실물 연동을 켜면 그때 있는 규칙으로 10초 안에 움직입니다.\n"
                 "· 흙에 꽂지 않은 토양수분 센서는 0%라 물 주기 규칙이 바로 발동합니다.")
    # 주의 상자는 테스트 모드 글 바로 아래에 둔다(그림과 묶으면 다음 쪽으로 같이 넘어가 앞쪽이 비었다).
    figure(doc, "cap/cap-wizard.png", width=15.5, label="STEP 화면 위쪽 (체험 모드)",
           caption="① 단계 표시줄\n② 다음 버튼과 잠긴 이유\n③ 체험 모드 배너.")

    h2(doc, "알아두면 좋은 운영 특성")
    table(doc, None, [
        ["진행 확인", "학생 진행은 각 PC에만 저장. 허브 「선생님 확인」을 띄우면 방 번호와 진행 코드가 보임"],
        ["진행 코드 읽기", "R07-W1Y1S0C0 = 7번 방 · 날씨(W) · AI(Y) 완료 · 센서(S) · 카메라(C) 미완"],
        ["영어 수업", "언어 바꾸기 버튼 또는 주소 뒤 ?lang=en"],
        ["위치 개인정보", "위경도는 저장하지 않음(지역명 · 기온만 저장). 학부모 문의 때 이렇게 안내"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "cap/cap-check-room.png", width=8, label="선생님 확인 화면 · 방 번호",
           caption="① 방 번호.")
    figure(doc, "cap/cap-check-code.png", width=8, label="선생님 확인 화면 · 진행 코드",
           caption="② 진행 코드.")


def sec4(doc):
    h1(doc, 4, "수업 타임라인")
    para(doc, "기본판(162분)이 기준입니다. 회차 시간에 맞춰 2시간판 · 3시간판을 고릅니다.")
    table(doc, ["구간", "슬라이드", "기본", "2시간", "3시간"], [
        ["도입 · 접속", "1~5", "10", "8", "10"],
        ["STEP 1: 공공데이터 날씨", "6~10", "14", "10", "14"],
        ["STEP 2: AI 비전 학습", "11~19-a", "47", "38", "47"],
        ["휴식", "", "0", "0", "7"],
        ["STEP 3: IoT 센서 · SQL", "20~24", "27", "20", "27"],
        ["STEP 4: 실물 카메라", "25~27", "7", "6", "7"],
        ["파이썬 · 캡스톤", "28~33", "15", "13", "15"],
        ["실물 연동", "34", "6", "3", "6"],
        ["심화 모듈", "35~40", "12", "8", "12"],
        ["캡스톤 대결", "40-a · 40-b", "12", "7", "12"],
        ["딸기 익음 확장", "40-c", "0", "2 (시연)", "9"],
        ["퀴즈 · 진로", "41~46", "11", "5", "11"],
        ["윤리 질문", "46-a", "0", "0", "3"],
        ["예비", "", "1", "0", "0"],
        ["합계", "", "162", "120", "180"],
    ], [8.2, 2.8, 2.0, 2.8, 2.0], bold_first=True, num_cols=(1, 2, 3, 4))
    note(doc, "부번호 보강 장(2-a~4-a · 7-a · 12-a · 13-a · 13-b · 16-a · 17-a)은 시간표 밖입니다. 기본판 · 3시간판의 2-a 영상 1~2분 구간만 도입 동기 유발 2분 안에서 씁니다.").paragraph_format.keep_with_next = False   # 표 밑에 남게(다음 소제목 사슬에 끌려 18쪽 맨 위로 갔음)

    h2(doc, "심화 슬롯 (다섯 곳 · 28분)",
       "각 STEP 끝 슬라이드 시간 안에서 전원이 합니다. 기본판 · 3시간판에서는 줄이지 않고, 시간이 끝나면 못 한 칸은 비워 둔 채 넘어갑니다.")
    table(doc, ["슬라이드", "분", "앱에서", "활동지 · 발문", "활동지"], [
        ["10", "5", "응답 원문 · URL 네 부위\n상태 번호", "키를 서버에 숨긴 이유", "활동 1"],
        ["19-1", "9", "지표 코드 셀 3개\n곡선 다섯 점 · 발산 실험", "비용으로 기준 고르기\n오차 범위 · 오탐과 놓침", "활동 2"],
        ["24", "4", "count(*) 두 번", "표 두 개\n폴링과 푸시 · PWM", "활동 3"],
        ["34", "3", "촬영 조건 비교\nHOLD 칸 재판정", "fail-safe", "활동 4 HOLD 칸\n활동 5 ①·③·⑤"],
        ["38", "7", "결합 진단 미션 ①", "and 규칙\n미션 ② · 이중 경계(다 한 학생만)", "활동 6\n활동 5 ②·④"],
    ], [2.1, 1.25, 5.0, 5.15, 3.5], bold_first=True, num_cols=(0, 1))   # 칸 안 줄은 직접 나눈다(짧은 꼬리 줄 방지). 기본 행간이라 아래 「자르는 순서」 묶음이 같은 쪽에 든다

    # 소제목·안내·표 여섯 행을 한 쪽에(표가 두 쪽으로 갈렸음)
    h2(doc, "밀릴 때 자르는 순서")
    for line in ("기본판 · 3시간판용. 그 구간 안에서만 씁니다.",
                 "1~5번 8.5분, 6번까지 10.5분(예비 1분과 합쳐 최대 11.5분).",
                 "점검은 STEP 2 끝 · STEP 3 끝 두 번. 「한 걸음 더」 슬롯은 자르지 않습니다."):
        bullet(doc, line).paragraph_format.keep_with_next = True
    table(doc, ["순서", "무엇을", "되찾는 시간", "구간"], [
        ["1", "실험 ①-B를 교사 시연 1회로", "2분", "STEP 2"],
        ["2", "GPIO 23번을 교사용 방 보드로 시연", "2분", "STEP 3"],
        ["3", "촬영 3회 → 2회(두 조건 사진은 남김)", "1분", "STEP 4"],
        ["4", "캡스톤 규칙 3개 → 2개", "1.5분", "캡스톤"],
        ["5", "대결 「다시 돌리기」 생략, 순위표 1분", "2분", "캡스톤 대결"],
        ["6", "(최후) 실물 연동을 교사용 방 보드로 시연", "2분", "실물 연동"],
    ], [1.4, 9.8, 2.6, 3.2], keep_together=True)

    h2(doc, "2시간판 (120분): 처음부터 줄이는 곳",
       "기본판의 세 규칙(설명은 줄이지 않음 · 「한 걸음 더」는 자르지 않음 · 미션 ① 7분은 자르지 않음)이 없습니다. 줄인 활동지 칸은 비워 둡니다. 예비가 없습니다.")
    table(doc, ["구간 (기본 → 2시간)", "줄이는 법"], [
        ["도입 · 접속 (10 → 8)", "영상 생략, 활동지 미리 배치"],
        ["STEP 1 (14 → 10)", "인증키 사전 과제, URL 해부는 칠판 발문"],
        ["STEP 2 (47 → 38)", "실험 ④ · 실험 ①-B 교사 시연, 지표 셀은 정밀도만, 비용 생략, 오차 범위는 칠판 발문. 19-a 유지"],
        ["STEP 3 (27 → 20)", "GPIO 학생 1핀 + 교사 4핀 시연, count(*) 생략"],
        ["STEP 4 (7 → 6)", "촬영 2회(가까이 · 밝게 한 장, 멀리 · 어둡게 한 장)"],
        ["파이썬 · 캡스톤 (15 → 13)", "규칙 2개"],
        ["실물 연동 (6 → 3)", "교사용 방 보드로 시연, fail-safe 발문만"],
        ["심화 모듈 (12 → 8)", "설명 2 + 미션 ① 5 + 마무리 1"],
        ["캡스톤 대결 (12 → 7)", "③ 공통 시험 2 + 대결 한 판 3 + 순위표 2. 대결은 기본 ④ 병해, ⑤ 생육으로 바꿔도 됨"],
        ["딸기 익음 (0 → 2)", "교사 시연. 교사용 방이 아닌 다른 방(?room=번호)에서 미리 학습. 잎 시연은 교사용 방에서 18장 전에 ⑤까지"],
        ["퀴즈 · 진로 (11 → 5)", "마무리 퀴즈 5분(셀프체크 비교 생략). 복습 퀴즈 · 44 · 45장 · 46-a 생략"],
    ], [5.0, 12.8], bold_first=True, roomy=True)
    callout(doc, "주의: 방 번호는 PC 하나에 하나입니다", kind="warn",
            text="· 다른 방(?room=번호)을 열면 이 PC에 열린 창(설치 창 포함)이 모두 그 방으로 바뀝니다.\n"
                 "· 익음 학습을 마치면 /teacher 「교사용 방 열기」로 0번에 돌아온 뒤 수업을 시작합니다. 40-c 시연 뒤에도 같습니다.\n"
                 "· 익음 시연을 전자칠판 PC 같은 다른 PC나 다른 크롬 프로필에서 하면 이 전환이 필요 없습니다.")

    h2(doc, "3시간판 (180분): 더하는 곳", "기본판 규칙 그대로입니다. 모자라면 익음 확장을 교사 시연 2분으로 바꿉니다(7분을 되찾음).")
    table(doc, ["무엇을", "자리와 진행", "분"], [
        ["휴식", "19-a장 다음", "7"],
        ["딸기 익음 확장", "40-c장. 캡스톤 대결 뒤(모드를 바꾸면 모은 사진 · 학습 · 평가 기록 · 저장 모델이 지워지고 STEP 2 완료도 풀림). 자리마다 「딸기 익음 사진」. 우연 수준 비교는 시간이 남을 때만", "9"],
        ["윤리 질문", "46-a장. 활동지 활동 8", "3"],
    ], [4.2, 12.0, 1.6], bold_first=True, num_cols=(2,), roomy=True, keep_together=True)
    bullet(doc, "익음 정도(%) = 덜 익음 × 0 + 반쯤 익음 × 50 + 다 익음 × 100 (각 단계 확률). 신뢰도와 다른 숫자이고, 판단보류면 나오지 않습니다.")
    bullet(doc, "구간 판정: 신뢰도 75% 미만이어도 이웃 두 단계 확률 합이 90% 이상이면 판단보류 대신 「반쯤 익음~다 익음 사이 · 익음 정도 n%」로 답합니다.")


def sec5(doc):
    h1(doc, 5, "도입 · 접속·방 선택")
    h2(doc, "도입 (6분, 슬라이드 1~4)")
    table(doc, ["분", "무엇을", "요점"], [
        ["2", "동기 유발", "2-a 영상 1~2분 구간(기본판 · 3시간판). 보드는 아직 만지지 않음"],
        ["2", "수업 구조", "4개 STEP을 연결하면 캡스톤에서 내 규칙이 실물을 움직임"],
        ["2", "셀프체크", "활동지 배부, O/X 3문항(정답은 마무리 퀴즈 뒤)"],
    ], [1.2, 3.6, 13.0])
    note(doc, "도입 영상: 기본판 · 3시간판은 2-a 한 편만 1~2분 구간을 동기 유발 2분 안에서 틀고(구간은 전날 대본 2장 여백에 적어 둠), 나머지 영상 카드는 시간표 밖이라 건너뜁니다. 2시간판은 모두 건너뜁니다.")

    h2(doc, "접속·방 선택 (4분, 슬라이드 5)")
    table(doc, None, [
        ["접속", "바탕화면 「스마트팜 실습실」(없으면 크롬에서 doctor-green-edu.vercel.app)"],
        ["방 선택", "내 방 번호를 한 번 누름(PC에 고정)"],
        ["가장 중요한 확인", "방 번호 = 보드 스티커 번호"],
        ["초기화", "「이 방 초기화 (처음부터 다시)」 1회 → 방 번호 다시 선택"],
        ["잘못 골랐을 때", "13절 「방 번호를 잘못 고름」"],
        ["건드리지 말 것", "/teacher의 「(선생님용)」 버튼"],
        ["인증키", "발급 뒤 반영까지 최대 1시간이라 사전 과제 권장"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "room.png", caption="슬라이드 5에서 학생이 직접 대조합니다.")
    figure(doc, "cap/cap-room.png", width=9, label="첫 진입 방 선택 화면",
           caption="① 방 번호 버튼\n② 보드 스티커 번호와 같다는 안내.")


def sec6(doc):
    h1(doc, 6, "STEP 1: 공공데이터 날씨 연결")
    deflist(doc, [
        ["시간", "14분 · 슬라이드 6~10"],
        ["목표", ".env.local 한 줄로 잠긴 날씨 기능을 열고 실제 날씨 받기"],
        ["세부 단계", "① 인증키 발급\n② .env.local 만들기\n③ 진짜 날씨 받기"],
        ["다음 버튼 잠금", "②를 저장해야 ③이 열림"],
        ["완료", "날씨 카드 표시 → 진행도 1/4"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 6~10장.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["6", "0.5", "표지"],
        ["7", "1.5", "인증키 개념"],
        ["7-a", "0~1", "보강. 발급 화면 따라가기(키를 못 받아 온 학생이 여럿일 때만, 14분 밖)"],
        ["8", "3.5", ".env.local 한 줄 타이핑 · 저장"],
        ["9", "2", "「내 위치 날씨 가져오기」 → 날씨 카드"],
        ["10", "6.5", "응답 원문 기록 1.5 + 한 걸음 더 5"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것")
    note(doc, "함께 읽는 줄 (읽기 전용 weather.js)")
    code(doc, "const serviceKey = process.env.KMA_SERVICE_KEY;")
    note(doc, "학생이 .env.local 창에 만드는 한 줄. 이름은 직접 치고 값은 붙여 넣습니다. 대문자 · 밑줄 · 공백까지 검사합니다.")
    code(doc, "KMA_SERVICE_KEY=<인증키>")

    callout(doc, "오류는 학생이 읽고 고친다 (모든 STEP 공통)",
            "① 오류 문구를 소리 내어 읽게 합니다.\n② 스스로 고칠 때까지 기다립니다.\n"
            "③ 3분이 지나거나 오류가 두 번 연속 뜨면 손을 들게 하고, 위치만 가리킵니다(3분 룰).", kind="tip")

    h3(doc, "교사만 알아둘 것")
    bullet(doc, "실제 기상청 호출은 서버 키가 합니다.")
    bullet(doc, "학생 키는 형식만 맞으면 잠금을 엽니다(발급 지연 · 오타로 수업이 막히지 않게).")
    bullet(doc, "학생이 물으면 사실대로 답합니다.")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["③에 오류와 「체험 모드로 진행」 버튼", "학생 잘못 아님. 체험 모드로 계속하고 기술 담당자에게 알림"],
        ["저장했는데 잠금이 안 풀림", "키를 공백 없이 다시 붙여 넣기"],
        ["계속 체험 모드로만 나옴", "서버 키 호출 한도 초과 가능. 기술 담당자에게 알림"],
    ], [5.9, 11.1], bold_first=True, keep_together=True)   # 증상 칸 「…버튼」이 한 줄에 들게


def sec7(doc):
    h1(doc, 7, "STEP 2: AI 비전 학습 (수업의 핵심)")
    deflist(doc, [
        ["시간", "47분 · 슬라이드 11~19-a"],
        ["목표", "사진 모으기 · 학습 · 평가 · 실험을 브라우저에서 직접"],
        ["세부 단계 · 다음 버튼 조건", "① 견본: 클래스당 4장\n② 내 사진: 내 모종 4장(익음은 단계마다 2장부터 열림 · 수업 권장 4장)\n③ 시험 문제: 클래스마다 시험 1장 · 학습 3장 이상\n④ 학습: 끝까지\n⑤ 평가: 끝까지\n⑥ 데이터 실험: 실험 ①-A 1회\n⑦ 판단보류: 기준 슬라이더 한 번\n⑧ 진단\n⑨ 편향 찾기(잎 모드만)"],
        ["⑤ 참고 수치", "잎 「90번 재면 평균 91%예요(75~100%)」 · 익음 86.1%(66.7~100%). 바로 아래 줄이 「이 범위 안」 · 「이 범위보다 낮아요」 · 조건이 달라 비교 어려움을 알려 줌"],
        ["완료", "⑤ 평가 → 진행도 2/4"],
        ["대표 숫자", "④ 큰 숫자는 검증 정확도, ⑤ 평가 값(리더보드에 오름)은 홀드아웃 정확도. 둘 다 같은 홀드아웃 한 묶음으로 매김(실무에서는 학습 · 검증 · 시험 셋으로 나눔)"],
    ], tint=True)

    figure(doc, "ai-flow.png",
           caption="세부 단계와의 대응: ①② 사진 모으기 · ③ 시험지 떼기 · ④ 공부 · ⑤ 시험 · ⑥~⑨ 성적표.")
    figure(doc, "transfer.png", caption="슬라이드 12에서 함께 봅니다.")

    h2(doc, "진행", "멘트는 수업대본 11~19-a장.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["11", "0.5", "표지"],
        ["12", "2", "전이학습 개념"],
        ["13", "9", "견본 3.5 · 내 모종 4장 3.5 · 시험 문제 2"],
        ["14", "3", "판서: 학습 설정 코드"],
        ["15", "3.5", "학습"],
        ["15-a", "5", "실험 ④ · loss를 더 낮춰 보기(3회 이상)"],
        ["16", "2", "곡선 해석"],
        ["17", "5", "⑤ 평가 → 혼동행렬 · 판단보류 짚기"],
        ["18", "3", "⑥ 실험 ①-A · ①-B"],
        ["19", "1", "⑦ 판단보류"],
        ["19-1", "9", "한 걸음 더"],
        ["19-a 앞", "1", "⑧ 진단(⑥ · ⑦을 마쳐야 열림)"],
        ["19-a", "3", "⑨ 편향 찾기"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))
    callout(doc, "15-a장 실험 ④ · 19-1장 한 걸음 더는 줄이지 않습니다 (기본판 · 3시간판)",
            "⑤ 채점 뒤 발산 실험(learningRate 0.1)은 실험 학습이라 ⑤ 결과 · 기준 슬라이더 · ⑨ · 저장 모델을 지우지 않습니다.", kind="tip")

    h2(doc, "학생이 치는 것: 학습 설정 코드 (세부 ④)")
    note(doc, "epochs만 고칩니다(권장 15). 범위 밖 값은 자동으로 맞춰집니다.")
    code(doc, "const config = { epochs: 15, learningRate: 0.001 };")

    h2(doc, "실험 ④ 「loss를 더 낮춰 보기」 (전원)",
       "곡선 아래 표에서 「최저」(loss)와 「최고」(검증) 배지가 다른 줄에 붙으면 훈련 loss만으로 실력을 알 수 없다는 증거입니다(과적합이거나 시험 24장의 오차, 한 장이 4.2%p). 다음 버튼이 잠기지 않으니 3회 이상 시킵니다.")
    figure(doc, "overfit.png", caption="과적합이 생기면 이런 모양이 됩니다.")

    h2(doc, "⑤ 평가 · ⑦ 판단보류")
    figure(doc, "confusion.png", caption="⑤ 평가 화면의 네 칸과 같습니다.")
    figure(doc, "hold.png", width=11, caption="⑦에서 학생이 이 기준선을 직접 움직입니다. 학습 범위 밖 사진은 기준을 낮춰도 보류로 남습니다.")

    h2(doc, "방별 리더보드 (교사용)")
    table(doc, None, [
        ["여는 법", "doctor-green-edu.vercel.app/teacher 또는 허브 맨 아래 「방별 리더보드 (선생님용)」"],
        ["보이는 것", "방별 최고 홀드아웃 정확도(10초마다 갱신) · 초기화 패널"],
        ["활용", "기록이 없는 방부터 순회"],
        ["과열될 때", "점수는 등수가 아니라 실험 기록(방마다 시험 문제가 다름)"],
    ], [2.6, 14.4], bold_first=True, keep_together=True)   # 제목과 첫 행만 쪽 끝에 남지 않게(여는 법이 한 줄에 들게 폭도 조정)
    figure(doc, "cap/cap-teacher-table.png", width=13, label="/teacher 방별 리더보드 표",
           caption="① 방별 리더보드 표\n② 「15개 방 중 N개 방이 기록을 올렸어요」 줄.")
    figure(doc, "cap/cap-teacher-reset.png", width=13, label="/teacher 서버 초기화 패널",
           caption="③ 서버 초기화 패널(비밀번호는 기술 담당자에게).")
    figure(doc, "cap/cap-teacher-local.png", width=13, label="/teacher 이 PC 정리",
           caption="④ 이 PC 정리 · 방 배정 다시 하기(이 PC 기록만 지움).")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠이 안 잡힘", "USB 확인. 안 되면 견본만으로 진행"],
        ["「카메라 권한이 막혀 웹캠을 열 수 없어요.」", "앱 창엔 주소창이 없어 크롬 탭에서 고침(권한은 사이트 단위라 앱 창에도 적용)\n① 크롬 탭에서 doctor-green-edu.vercel.app 열기\n② 주소창 왼쪽 사이트 정보(자물쇠) → 카메라 「허용」\n③ 앱 창으로 돌아가 「웹캠 다시 켜기」"],
        ["① 「n장은 견본과 너무 달라…」", "딸기 · 잎이 화면을 채우게 잘라 다시 올림(올리기는 필수 아님)"],
        ["② 「잎이 화면을 채우게 다시 찍어요.」", "모종을 가까이 · 밝게 다시. 5번 연속 막히면 다음이 열리고 견본으로 계속"],
        ["견본이 일부만 로드됨", "「다시 눌러 이어받기」"],
        ["진행도가 2/4로 안 감", "⑤ 평가까지 마쳐야 함"],
        ["⑧에서 내 모종이 병해로 나옴", "⑨ 전이라 생길 수 있음. 내 모종을 웹캠으로 가까이 찍은 사진은 드묾(약 1%), 구도가 다른 남의 잎 사진은 대부분 병해로 나옴. 19-a에서 이유를 찾음"],
    ], [5.8, 11.2], bold_first=True, keep_together=True)   # ② 행이 한 줄에 들게


def sec8(doc):
    h1(doc, 8, "STEP 3: IoT 센서 연결 · 실물 보드")
    deflist(doc, [
        ["시간", "27분 · 슬라이드 20~24"],
        ["목표", "실제 측정값 관찰 · SQL로 LCD 바꾸기 · GPIO 배선 추리 · 원격 제어 · 조회"],
        ["세부 단계 (실물)", "① 내 보드\n② LCD 이름\n③ GPIO 탐구\n④ 센서 실험\n⑤ 원격 제어\n⑥ SQL 조회"],
        ["세부 단계 (체험)", "① 전원\n② 측정 실험\n③ 이상치 탐정\n④ SQL 조회"],
        ["다음 버튼 잠금", "① 첫 측정값\n② LCD SQL 1회\n③ 다섯 핀 채점"],
        ["완료", "첫 측정값 도착 → 진행도 3/4"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 20~24장.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["20", "0.5", "표지"],
        ["21", "1.5", "보드 번호 대조 · 「마지막 수신 N초 전」"],
        ["22", "5", "판서: LCD 이름 → null로 지우기"],
        ["23", "7", "판서: GPIO 다섯 핀 시험 · 채점(줄이지 않음)"],
        ["", "4", "센서 실험(입김) · 원격 제어"],
        ["24", "9", "판서: SELECT 조회 + count(*)"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것: 문장 전체 타이핑")
    note(doc, "② LCD 이름(영문 · 숫자 16자, id는 내 방 번호)")
    code(doc, "update public.devices set lcd_name = 'RAIM' where id = 'esp32-07';")
    note(doc, "② 이름 지우기(따옴표 없는 null)")
    code(doc, "update public.devices set lcd_name = null where id = 'esp32-07';")
    note(doc, "③ GPIO(핀 번호만 바꿔 다섯 번)")
    code(doc, "update public.devices set probe_pin = 18 where id = 'esp32-07';")
    # SELECT 한 문장(113자)은 본문 폭에서 두 줄로 넘쳐, 바로 아래 그림의 「한 줄로 이어 씁니다」와 어긋났다.
    # 같은 문장(esp32-07)을 조각마다 보여 주는 그림으로만 싣는다.
    note(doc, "⑥ 내 데이터 조회(아래 다섯 조각을 한 줄로 이어 침)")
    figure(doc, "sql.png", caption="⑥ SELECT 문장을 조각마다 읽는 법입니다.")

    table(doc, None, [
        ["성공하면", "「UPDATE 1: 1개 행이 바뀌었어요」. LCD는 10초쯤 뒤 바뀜"],
        ["검사 기준", "소문자 · 띄어쓰기 한 칸 · 세미콜론 · 따옴표 없는 null"],
        ["SELECT 변형", "컬럼 조합 · limit 1~20 허용, 내 보드만"],
        ["칸 이름 주의", "devices는 where id, sensor_readings는 where device_id"],
        ["구제 경로", "「이름 지우기 (버튼)」"],
    ], [3.4, 14.4], bold_first=True)

    callout(doc, "주의 · 안전: 물과 전기",
            "· 호스를 고정해 기판에 물이 튀지 않게 합니다.\n"
            "· 물은 앱으로만 주고, 젖은 손으로 보드를 만지지 않습니다.\n"
            "· GPIO 23번 시험 때도 물이 나옵니다.\n"
            "· 급수는 1회 4초 · 60초 간격 · 연동 한 번에 5회까지입니다.")

    h2(doc, "GPIO 탐구 운영")
    table(doc, None, [
        ["실행 뒤", "10~16초(최대 30초) 잠김. 정상"],
        ["기록", "핀마다 드롭다운 → 활동지 활동 3"],
        ["채점", "다섯 칸을 채우면 「채점하기」 → 정답 공개"],
    ], [3.4, 14.4], bold_first=True)
    h3(doc, "GPIO 정답: 학생에게 미리 공개 금지")
    bullet(doc, "18 = LED · 19 = 환기팬 · 23 = 물 펌프 · 26 · 27 = 연결 안 됨")
    bullet(doc, "23번은 물이 나옵니다(호스 방향 확인).")
    bullet(doc, "직전에 급수했으면 앱이 남은 초를 알려 줍니다.")
    h3(doc, "급수 대기 숫자가 셋인 이유")
    bullet(doc, "55초: 보드의 물넘침 방지")
    bullet(doc, "60초: 캡스톤 실물 연동의 간격")
    bullet(doc, "95초: STEP 3 GPIO의 여유")
    bullet(doc, "화면이 알려 주는 초만 지키면 됩니다.")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「체험 모드로 진행 중」 배너", "전원 · WiFi 확인 → 「실물 보드 다시 찾기」"],
        ["「선생님 준비 후 열려요」", "기술 담당자에게 migration 요청(13절)"],
        ["신선도 배지가 주황", "50초 넘게 새 값 없음. 전원 · WiFi 확인"],
        ["LED · 환기팬이 늦게 켜짐", "10초쯤은 정상. 20초가 넘으면 전원 · WiFi 확인"],
        ["GPIO 버튼이 잠김", "정상. 풀리면 다음 핀"],
        ["23번인데 반응 없음", "보드가 쉬는 중. 화면의 초만큼 기다려 재시험(「아무 일 없음」으로 적지 않기)"],
        ["「펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요.」", "LED · 환기팬으로 계속, 기술 담당자에게 알림"],
    ], [5.0, 12.8], bold_first=True, keep_together=True)


def sec9(doc):
    h1(doc, 9, "STEP 4: 실물 카메라 연결")
    deflist(doc, [
        ["시간", "7분 · 슬라이드 25~27"],
        ["목표", "내가 학습시킨 모델로 책상 위 딸기 모종 판정. 대부분 「건강한 잎」, 몇 장은 「판단보류 · 학습 범위 밖」이 나올 수 있음"],
        ["세부 단계", "① 웹캠 연결\n② AI 판정(코드 두 줄)\n③ DB 기록"],
        ["다음 버튼 잠금", "① 카메라 연결\n② 한 장 이상 촬영"],
        ["완료", "첫 「촬영 · AI 판정」 → 진행도 4/4. 마지막 버튼 「STEP 4 끝 · 캡스톤으로」"],
    ], tint=True)

    h2(doc, "진행", "멘트는 수업대본 25~27장.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["25", "0.5", "표지"],
        ["26", "1.5", "「웹캠 연결하기」 → LIVE"],
        ["27", "2.5", "판서: 판정 코드 두 줄"],
        ["", "2.5", "촬영 2~3회(한 장은 가까이 · 밝게, 한 장은 멀리 · 어둡게) · ③ 기록 확인"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것: 판정 코드 두 줄")
    code(doc, "const shot = webcam.capture();\nconst result = model.predict(shot);")
    note(doc, "구제 경로: 오류 2회부터 「붙여넣어 실행」 버튼이 나옵니다.")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠 미인식", "체험 흐름으로 자동 전환. USB 확인 뒤 「웹캠 다시 시도」"],
        ["「카메라 권한이 막혀 웹캠을 열 수 없어요.」", "체험 흐름으로 자동 전환. 앱 창엔 주소창이 없어 크롬 탭에서 고침(권한은 사이트 단위라 앱 창에도 적용)\n① 크롬 탭에서 doctor-green-edu.vercel.app 열기\n② 주소창 왼쪽 사이트 정보(자물쇠) → 카메라 「허용」\n③ 앱 창으로 돌아가 「웹캠 다시 시도」"],
        ["「브라우저 저장이 제한」", "STEP 2와 같은 탭에서 이어 하기"],
        ["「저장된 모델이 없어요」", "⑤ 평가 전이거나 10월 17일 전에 학습한 모델. STEP 2에서 다시 학습 · 평가"],
        ["「학습 사진과 충분히 닮지 않아 판정하지 않았어요」", "정상(학습 범위 밖). 잎이 화면을 가득 채우게 다시 촬영"],
    ], [5.0, 12.8], bold_first=True, keep_together=True)


def sec10(doc):
    h1(doc, 10, "재료 준비 · 파이썬 미니 강의 · 캡스톤 · 실물 연동")
    table(doc, ["구간", "슬라이드", "분"], [
        ["연결 확인 · 캡스톤 진입", "28", "1"],
        ["파이썬 미니 강의", "29~32", "10"],
        ["캡스톤 규칙 코딩", "33", "4"],
        ["실물 연동 시연 + 한 걸음 더", "34", "6"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)
    note(doc, "28장: 허브 진행도 4/4 → 「캡스톤 시작」. 못 끝낸 학생은 「미연결」 카드에서 보충합니다.")

    h2(doc, "파이썬 미니 강의 (10분): 변수 · 한 줄 if", "외우지 않고 판서를 보고 칩니다.")
    table(doc, ["변수", "뜻", "출처"], [
        ["soil", "토양수분 (%)", "STEP 3 · 내 보드"],
        ["hum", "습도 (%)", "STEP 3 · 내 보드"],
        ["temp", "센서 온도 (°C)", "STEP 3 · 내 보드"],
        ["outside_temp", "바깥 기온 (°C)", "STEP 1 · 기상청"],
        ["rain_forecast", "비 예보 (참/거짓)", "STEP 1 · 기상청"],
        ["disease", "병해 의심 (참/거짓)", "STEP 2 · 내 모델"],
        ["pest", "해충 흔적 (참/거짓)", "STEP 2 · AI 판정 라벨(내 모델엔 해충 칸 없음 · 시뮬레이터에서만)"],
        ["fruit", "열매 감지 (참/거짓)", "STEP 4 · 카메라 관찰(시뮬레이터에서만 · 실물 연동에선 늘 거짓)"],
        ["wilting", "잎 시듦 (참/거짓)", "STEP 4 · 카메라 관찰(시뮬레이터에서만 · 실물 연동에선 늘 거짓)"],
        ["ripe", "딸기 다 익음 (참/거짓)", "STEP 2 · 익음 모델\n3시간판 메모. 익음 확장 뒤 칠판에만 적음(아홉 칸 밖)"],
    ], [3.4, 3.8, 10.6], bold_first=True)   # 출처 칸을 넓혀 공통 출처 문구가 한 줄에 들게(두 줄이면 표가 쪽을 넘김)
    bullet(doc, "이름 짓기: 소문자, 뜻이 보이게, 두 단어는 밑줄(outside_temp).")

    h3(doc, "한 줄 if (슬라이드 31)")
    code(doc, "if soil < 40: give_water()")
    bullet(doc, "짜임: if · 조건 · 콜론 · 행동 함수()")
    bullet(doc, "참/거짓 변수는 비교 없이 씁니다(if disease:).")
    bullet(doc, "and는 모양만 보여 주고, 직접 만들기는 38장입니다.")

    table(doc, ["행동 함수", "뜻", "행동 함수", "뜻"], [
        ["give_water()", "물을 줍니다 (펌프 4초)", "close_shade()", "차광 커튼을 칩니다"],
        ["reduce_water()", "물 주기를 줄입니다", "log_event()", "기록을 남깁니다"],
        ["led_on()", "조명(LED)을 켭니다", "notify()", "농장주에게 알림을 보냅니다"],
        ["fan_on()", "환기팬을 켭니다", "", ""],
    ], [3.6, 5.3, 3.6, 5.3], bold_first=True)
    bullet(doc, "괄호까지 써야 실행됩니다(give_water는 이름, give_water()는 실행).")

    h2(doc, "캡스톤: 규칙 코딩 (4분)")
    table(doc, None, [
        ["목표", "규칙 3개 이상 · 데이터 3종 이상(날씨 · AI · 센서 · 카메라 중 3갈래) · 그중 2개는 코드 셀(2시간판은 규칙 2개)"],
        ["형식", "소문자 · 띄어쓰기 한 칸 · 콜론 · 괄호"],
        ["버튼", "코드로 두 개를 만든 뒤에는 버튼도 가능"],
        ["중복", "같은 규칙은 한 번만"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "rule.png", caption="슬라이드 33에서 학생이 만드는 규칙과 같은 모양입니다.")

    h2(doc, "실물 연동 (6분)", "시연 3 + 한 걸음 더 3. 멘트는 수업대본 34장.")
    table(doc, None, [
        ["실물로 움직이는 것", "LED · 환기팬 · 펌프 (알림 · 커튼 · 기록은 화면 안에서만)"],
        ["늘 거짓인 조건", "pest · fruit · wilting은 실물 연동에선 늘 거짓이라 「대기」(시뮬레이터에서만 확인)"],
        ["급수 안전장치", "1회 4초 · 60초 간격 · 연동 한 번에 5회"],
        ["연동 중", "규칙이 STEP 3 수동 스위치보다 우선. 켤 때의 규칙만 씀"],
        ["연동 중 규칙을 바꾸면", "「규칙이 바뀌어 실물 연동을 멈췄어요…」 → 다시 켜면 지금 규칙으로"],
        ["보드 응답 없음", "전원 · WiFi 확인 → 「보드 다시 찾기」(규칙은 유지)"],
    ], [3.8, 14.0], bold_first=True, keep_together=True)


def sec11(doc):
    h1(doc, 11, "심화 모듈: 두 데이터를 합치면")
    deflist(doc, [
        ["시간", "12분 · 슬라이드 35~40 (설명 3 · 실습 7 · 마무리 2)"],
        ["학생이 하는 일", "캡스톤 「한 걸음 더: 결합 진단」 미션 ① → 활동지 활동 6. 미션 ② · 이중 경계는 다 한 학생만"],
        ["미션 ① 앱 문구", "「흙이 젖었는데 AI가 병해를 의심하면 → 과습을 의심한다」. 아래 매트릭스 첫 줄 「병해 (+과습 경고)」의 과습 경고를 규칙으로 만드는 것"],
        ["정답은 주지 않음", "3분 넘게 막히면 판서의 흙 · 잎 줄만 짚기"],
        ["35~37장", "실제 서비스를 재구성한 개념 슬라이드(실습 화면에는 없음)"],
    ], tint=True)

    h2(doc, "12분 배분", "멘트는 수업대본 35~40장. 2시간판은 8분(설명 2 · 미션 ① 5 · 마무리 1).")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["노란 잎 사진으로 원인 맞히기", "35", "1"],
        ["비전 · 센서 · 둘을 합친 결론", "36", "1"],
        ["결합 판정 매트릭스 읽기", "37", "1"],
        ["학생 실습: 결합 미션 ① (다 한 학생은 미션 ② · 이중 경계)", "38", "7"],
        ["규칙 판정과 생성형 AI 소견", "39", "1"],
        ["AI 신뢰 규칙 세 가지", "40", "1"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)

    h2(doc, "결합 판정 매트릭스", "같은 잎 증상도 흙 상태에 따라 결론이 달라집니다. 병해는 수분 판정보다 우선합니다.")
    table(doc, ["비전 (잎 증상)", "흙: 젖음", "흙: 적정", "흙: 마름", "흙: 센서 없음"], [
        ["역병·시들음병 (확신)", "병해 (+과습 경고)", "병해", "병해", "병해 (비전만)"],
        ["황화 (노란 잎)", "과습", "영양·기타 의심", "판단보류 (신호 상충)", "판단보류"],
        ["잎끝마름", "판단보류 (상충)", "영양·기타 (염류?)", "물부족", "판단보류"],
        ["병징 없음 (정상 확인)", "과습 조기경보", "정상", "물부족 조기경보", "정상 (수분은 보류)"],
        ["미탐지 (신뢰도 낮음)", "과습 조기경보", "정상", "물부족 조기경보", "판단보류"],
    ], [4.2, 3.4, 3.4, 3.6, 3.2], bold_first=True, band=True, num_cols=(1, 2, 3, 4), keep_together=True)

    h2(doc, "진로 연계")
    bullet(doc, "AI 신뢰성·안전 엔지니어 · 프롬프트 엔지니어 · MLOps · 데이터 과학자.")


def sec12(doc):
    h1(doc, 12, "캡스톤 대결 · 마무리")
    deflist(doc, [
        ["시간", "12분 · 슬라이드 40-a · 40-b (2시간판 7분)"],
        ["학생이 하는 일", "캡스톤 ③ AI 공통 시험 · ④ 병해 대결 · ⑤ 생육 대결"],
        ["활동지 활동 7", "「공통 시험」 점수 · 「판단보류 7점의 까닭」 · 「대결 점수」 · 「바꾼 규칙」\n2시간판은 하지 않은 대결 칸 비움"],
        ["같은 조건", "모든 방이 같은 사진 · 같은 날씨라 순위로 비교(리더보드는 방마다 문제가 다름)"],
        ["실물 보드", "움직이지 않음. ②의 규칙이 가상 하우스(딸기 100포기)만 움직임"],
    ], tint=True)

    h2(doc, "캡스톤 대결 12분 배분", "멘트는 수업대본 40-a · 40-b장. 2시간판은 ③ 2 · 대결 한 판 3(기본 ④, ⑤로 바꿔도 됨) · 순위표 2.")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["③ AI 공통 시험", "40-a", "3"],
        ["④ 병해 대결 · 가상 7일", "40-b", "3"],
        ["⑤ 생육 대결 · 가상 30일", "40-b", "4"],
        ["순위표 보기", "40-b", "2"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)

    h2(doc, "선생님이 할 일")
    table(doc, ["순서", "언제", "무엇을"], [
        ["1", "수업 직전", "/teacher 「AI 공통 시험」 → 「선생님 도구」 → 「비밀번호」 → 「모델 모드」 → 「사진 고르기 (4~10장)」 → 사진마다 정답 → 「시험 내기」. 가장 최근 시험 하나만 씀. 사진 고르는 기준은 3절\n「자리 코드표」 → 「비밀번호」 → 「코드표 보기」 → 「인쇄」. 잘라 자리마다"],
        ["2", "40-a 끝", "「답안 낸 방 n / 15」 확인 → 「선생님 도구」 → 「시험 마감하고 정답 공개」. 정답은 마감 전까지 /teacher에도 안 보임"],
        ["3", "40-a · 40-b", "전자칠판: /teacher/board(「전자칠판 보기」). 조작: 교사 PC에서 /teacher"],
    ], [1.4, 3.0, 13.4], num_cols=(0,), roomy=True, keep_together=True)

    h2(doc, "학생 화면")
    table(doc, None, [
        ["자리 코드", "③ 바로 위 칸에 자리의 4자리 → 「코드 확인」 → 「n번 방으로 확인됐어요.」 그날 그 PC에서 한 번"],
        ["③ 시험", "「시험 시작」 → 「판정 중 n / N」 → 답안 자동 제출(한 번만) → 「답안을 냈어요. 선생님이 시험을 마감하면 점수와 정답이 나와요.」"],
        ["③ 마감 뒤", "점수 · 사진마다 「○ 맞힘」 「△ 판단보류」 「× 틀림」 · 정답"],
        ["④ · ⑤ 대결", "「병해 대결 시작」 · 「생육 대결 시작」 → 6초 재생 → 점수 · 항목 · 그래프"],
        ["규칙을 바꾼 뒤", "「다시 돌리기」. 돌릴 때마다 순위표에 올라가고 마지막 판이 남음(자리 코드를 넣은 PC만)"],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "점수 규칙")
    table(doc, None, [
        ["③ AI 공통 시험", "맞힘 10 · 판단보류 7 · 틀림 0. 75% 미만도 학습 범위 밖도 판단보류 7점"],
        ["④ 병해 대결", "병 없이 지킨 포기 − 헛걸음 1번 · 전기 5 kWh · 흙이 마른 10시간마다 1점. 100점 만점"],
        ["⑤ 생육 대결", "가상 순수익 = 수확 × 품질 − 물 · 전기(LED · 환기팬) · 헛걸음 인건비"],
        ["카메라 판정", "내 STEP 2 ⑤ 평가 성적(탐지 · 오경보)을 따름"],
        ["연습 점수", "STEP 2 시험 사진이 종류마다 4장보다 적으면 순위표에 안 오름"],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "발문")
    bullet(doc, "판단보류(7점)가 왜 틀림(0점)보다 높을까? → 40장 「모를 땐 판단보류」")
    bullet(doc, "모니터링만 하면 스마트팜이 아니다. 물을 늘 주거나 LED를 늘 켜면 비용으로 손해")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「선생님이 시험을 내면 여기서 열려요.」", "아직 낸 시험이 없음. 「시험 내기」 뒤 「시험 시작」이 켜짐"],
        ["「STEP 2 모델이 없어요」", "STEP 2에서 학습 · 평가를 마친 뒤 다시"],
        ["「내 모델은 다른 모드예요」", "시험과 같은 모드로 STEP 2 다시 학습 · 평가"],
        ["「자리 코드」를 넣으라는 안내", "③ 위 칸에 자리 코드 → 「시험 시작」 · 「다시 돌리기」"],
        ["「코드가 맞지 않아요.」", "방 번호와 종이가 맞는지, 오늘 코드표인지 확인. 8번 넘게 틀리면 1분 대기"],
        ["「연습 점수예요」", "③에서 종류마다 4장 이상 남기고 ⑤ 평가 뒤 「다시 돌리기」"],
        ["/teacher에 「…데이터베이스에 아직 없어요」", "migration-008 · 009 미실행. 기술 담당자에게(13절)"],
    ], [5.6, 12.2], bold_first=True, keep_together=True)

    h2(doc, "마무리 (11분)")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["복습 퀴즈 (구두 8문항)", "41~42", "3"],
        ["마무리 퀴즈 (앱 10문항) + 셀프체크 비교", "43", "6"],
        ["대학 연계 · 진로 · 인사", "44~46", "2"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)
    note(doc, "문항과 멘트는 수업대본 41~46장. 2시간판은 마무리 퀴즈 5분만(셀프체크 비교 · 복습 퀴즈 · 44 · 45장 생략).")

    h2(doc, "마무리 퀴즈 (앱 10문항, 슬라이드 43)")
    table(doc, None, [
        ["어디", "허브 「마무리 퀴즈」(화면 제목 「마무리 골든벨」) → 「채점하기」. 해설은 틀린 문항만 읽음"],
        ["범위", "인증키 · epoch · 과적합 · 오탐 · ESP32 · SQL · GPIO · 판단보류 · 데이터 편향 · 자동화 규칙"],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "진로 · 윤리 질문 (슬라이드 44~46 · 46-a)")
    bullet(doc, "못 끝낸 활동지 칸은 비워 둡니다(집으로 미루지 않음).").paragraph_format.keep_with_next = True  # 46-a 줄과 쪽 사이로 갈리지 않게
    bullet(doc, "46-a: 3시간판 3분. 기본판은 예비 1분이라 넘김, 2시간판 생략. 각자 활동 8에 적고 판정하지 않음.")

    # 수업 후 정리 목록은 정리하는 시점의 절에 둔다. 부록 D(방배정표) 뒤에 있을 때는
    # 41쪽 상단 1/7 만 쓰고 나머지가 백지였고, 정리 시점에 아무도 그 쪽을 펴지 않았다.
    unfold(doc,
           "수업 후 체크    □ /teacher 「실습 데이터 초기화」    □ 각 PC에서 「모든 방 초기화」    "
           "□ 기술 담당자에게 데이터베이스 정리 요청    □ 보드 전원 · 물통 정리    □ 활동지 수합",
           sep="    ", check=True)

def sec13(doc):
    h1(doc, 13, "트러블슈팅: 증상으로 찾기")
    para(doc, "STEP 안의 증상은 6~9절, 캡스톤 대결은 12절 「안 될 때」에 있습니다.")
    figure(doc, "trouble.png")
    table(doc, ["증상", "대처"], [
        "화면 · 진행",
        ["화면이 멈춤", "F5. 단, STEP 2 ①~④는 평가 전이라 새로고침하면 처음부터(재시도 버튼 먼저)"],
        ["처음부터 다시", "허브 「이 방 초기화」(인증키도 지워짐)"],
        ["진행도가 안 오름", "완료 조건: 날씨 카드 · ⑤ 평가 · 첫 측정값 · 카메라 사진 한 장 판정"],
        ["다음 버튼이 계속 잠김", "기본은 학생 PC에서 테스트 모드를 켜지 않음\n① 잠금 이유를 확인하고 견본 인증키(STEP 1) · 견본(STEP 2 ②) · 체험 모드(STEP 3 · 4)로 넘김\n② 그래도 넘길 길이 없는 고장일 때만 선생님이 직접 켜서 그 단계만 넘기고, 그 자리에서 노란 띠 「테스트 모드 끄기」\n③ 비밀번호는 학생이 보지 않게 치고, 「정답 채우기」는 누르지 않음"],
        ["학생 진행이 교사 화면에 없음", "정상. 「선생님 확인」 화면으로 순회 점검"],
        "방 배정",
        ["방 번호를 잘못 고름", "/teacher 「방 배정 다시 하기」 또는 주소 뒤 ?room=번호"],
        ["옆 친구와 같은 번호", "배정표대로 다시 배정"],
        "실물 보드 · 네트워크",
        ["보드 고장", "체험 모드로 계속, 기술 담당자에게 재플래시 요청(예비 esp32-16은 바로 못 씀)"],
        ["WiFi가 끊김", "앱은 체험 모드. 복구 뒤 「실물 보드 다시 찾기」"],
        ["인터넷이 끊김", "STEP 2는 계속 동작, STEP 1은 복구 뒤, STEP 3은 체험 모드"],
        "교사 화면",
        ["리더보드가 비어 있음", "아직 평가한 방이 없을 수 있음. 계속 비면 기술 담당자에게"],
        ["비밀번호가 안 먹음(초기화 · 시험 내기 · 마감 · 자리 코드표)", "값 재확인. 1분에 8번 넘게 틀리면 그 1분은 맞는 값도 「시도가 너무 잦아요」로 거절, 1분 뒤 다시"],
        ["공통 시험 · 대결 순위에 「…데이터베이스에 아직 없어요」", "기술 담당자에게 migration-008 · 009 요청. 학생 대결은 계속 진행"],
        ["교사용 방에서 「교사용 방 보드는 테스트 모드를 켠 PC에서만 움직여요…」", "/teacher에서 테스트 모드를 다시 켬(켠 지 12시간이 지나면 꺼짐)"],
    ], [5.4, 12.4], bold_first=True)

    h2(doc, "기술 담당자에게 넘길 것")
    table(doc, ["증상", "기술 담당자가 할 일"], [
        ["「선생님 준비 후 열려요」 · 리더보드 빔", "migration-003 실행 뒤 새로고침"],
        ["「펌프는 데이터베이스 준비(migration-002) 후에 쓸 수 있어요.」", "migration-002 실행"],
        ["보드 고장", "고장 난 번호로 재플래시(시작 · 끝 번호를 같게, 약 1분)\ncd firmware && ./scripts/flash_edu.sh N N"],
        ["초기화 비밀번호가 안 먹음", "배포 환경변수 EDU_RESET_PIN 확인"],
        ["테스트 모드가 안 켜짐: 「서버에 EDU_TEST_SECRET…이 등록되지 않아 켤 수 없습니다.」", "배포 환경변수 EDU_TEST_SECRET 등록 뒤 재배포"],
        ["공통 시험 · 대결 순위에 「…데이터베이스에 아직 없어요」", "migration-008 · 009 실행(배포 뒤 SQL Editor) 뒤 새로고침"],
        ["「시험 내기」에 「서버에 서비스 키…가 없어 쓸 수 없어요.」", "배포 환경변수 EDU_SUPABASE_SERVICE_KEY 등록 뒤 재배포"],
        ["자리 코드표에 「서버에 비밀값…이 없어 쓸 수 없어요.」", "배포 환경변수 EDU_SUPABASE_SERVICE_KEY 또는 EDU_ROOM_SECRET 등록 뒤 재배포"],
        ["수업 후 정리", "truncate sensor_readings; · devices 값 초기화"],
    ], [6.0, 11.8], bold_first=True)


GLOSSARY = [
    "수업 운영",
    ["허브", "실습실 첫 화면(STEP 카드 4개)"],
    ["캡스톤", "4개 STEP 연결 뒤 규칙을 코드로 쓰고 공통 시험 · 대결까지 하는 마지막 활동"],
    ["AI 공통 시험", "모든 방의 STEP 2 모델이 같은 사진을 판정하는 시험(맞힘 10 · 판단보류 7 · 틀림 0)"],
    ["자리 코드", "방마다 4자리. 캡스톤 공통 시험 · 대결 점수를 그 방으로 올리기 전에 한 번 넣음. 날마다 바뀜"],
    ["자동 스마트팜 대결", "내 규칙이 가상 하우스를 움직여 모든 방이 같은 날씨에서 겨루는 것(④ 병해 · ⑤ 생육)"],
    ["가상 순수익", "⑤ 생육 대결 점수. 수확 × 품질 − 물 · 전기 · 헛걸음 인건비"],
    ["슬롯", "심화 활동에 배정한 시간 칸"],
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
    ["전이학습", "학습된 특징 추출기 위에 작은 판별기만 학습하는 방법"],
    ["MobileNet", "가벼운 이미지 인식 AI(이 수업의 특징 추출기)"],
    ["epoch", "학습 데이터를 한 바퀴 학습하는 횟수"],
    ["loss", "AI의 실수 크기(학습될수록 내려감)"],
    ["accuracy(정확도)", "정답을 맞힌 비율"],
    ["learningRate", "학습 한 번의 보폭(오늘 0.001, 발산 실험 0.1)"],
    ["과적합", "학습 데이터를 외워 새 데이터에 약해지는 현상"],
    ["라벨 오염", "잘못 붙은 정답(실험 ①-B)"],
    ["도메인 시프트", "찍는 조건이 달라져 성능이 떨어지는 현상"],
    "평가 · 판단",
    ["홀드아웃", "학습에 쓰지 않고 떼어 둔 시험 데이터(약 25%)"],
    ["검증 정확도", "학습 중 바퀴(epoch)마다 시험 문제로 매기는 점수"],
    ["홀드아웃 정확도", "⑤ 평가에서 시험 문제를 채점한 최종 점수. 실력의 기준"],
    ["혼동행렬", "정답과 판단을 네 칸(TP/FP/FN/TN)으로 나눈 표"],
    ["정밀도(precision)", "병해 판정 중 실제 병해 비율 = TP/(TP+FP)"],
    ["재현율(recall)", "실제 병해 중 잡아낸 비율 = TP/(TP+FN)"],
    ["F1 점수", "2×정밀도×재현율 ÷ (정밀도+재현율)"],
    ["오탐(FP)", "병이 아닌데 병이라고 한 것(놓친 것은 FN)"],
    ["신뢰도", "AI가 자기 판단을 확신하는 정도(%)"],
    ["판단보류", "확신이 75% 미만이거나 학습 범위 밖이면 답하지 않는 것. 익음 모드는 이웃 두 단계 합이 90% 이상이면 「…~… 사이」 구간으로 답함"],
    ["학습 범위", "학습한 사진과 닮은 정도의 경계. 벗어나면 신뢰도와 상관없이 「판단보류 · 학습 범위 밖」"],
    ["ROC 곡선", "판단 기준을 바꿔 가며 재현율과 오탐률(실제 건강 중 병해로 판정한 비율)을 이은 곡선. 오늘 그린 판정 비율 · 정확도 곡선과는 축이 다름"],
    "데이터베이스 · SQL",
    ["데이터베이스(DB)", "데이터를 표(테이블)로 저장하는 시스템"],
    ["Supabase", "클라우드 데이터베이스(STEP 3)"],
    ["SQL", "데이터베이스에 말을 거는 언어"],
    ["SQL 명령 세 가지", "insert 새 행 추가 · update 값 바꾸기 · select 읽기"],
    ["IndexedDB", "브라우저 안의 작은 데이터베이스(STEP 2 모델 저장)"],
    "보드 · IoT",
    ["ESP32", "WiFi 내장 소형 컴퓨터(보드의 두뇌)"],
    ["토양수분", "흙 속 물기 비율(%). 공기 습도와 다름"],
    ["GPIO", "신호를 넣고 내보내는 범용 핀. 역할은 배선이 정함"],
    ["PWM", "켜고 끄기를 빠르게 반복해 세기를 조절하는 신호"],
    ["액추에이터", "전기 신호로 움직이는 장치(LED · 환기팬 · 펌프)"],
    ["폴링", "주기적으로 새 값을 묻는 방식(보드는 약 3초마다 묻고, 실제 반응은 5~16초)"],
    "코드 · 설계",
    ["const", "값이 안 바뀌는 상자를 만드는 자바스크립트 문법"],
    ["자동화 규칙", "「만약 ~이면 ~한다」로 묶은 조건과 행동"],
    ["히스테리시스(이중 경계)", "켜는 · 끄는 경계를 달리 두어 깜빡임을 막는 설계"],
    ["쿨다운", "같은 동작 사이의 최소 대기 시간(8절 급수 대기)"],
    ["fail-safe", "실패해도 안전한 쪽으로 멈추는 설계"],
    "결합 진단 · 생성형 AI",
    ["결합 진단(멀티모달)", "사진과 센서 수치를 합쳐 판단하는 것"],
    ["규칙 기반", "미리 정한 조건표로 판정(같은 입력, 같은 답)"],
    ["생성형 AI(LLM)", "문장을 만들어내는 AI"],
    ["환각", "AI가 없는 사실을 지어내는 오류"],
    ["가드레일", "AI가 넘지 않아야 할 규칙"],
    ["조기경보", "잎 증상 전에 흙 상태로 위험을 알리는 것"],
]


def sec14(doc):
    h1(doc, 14, "부록 A: 용어 사전")
    glossary(doc, GLOSSARY)


def sec15(doc):
    h1(doc, 15, "부록 B: 함께 쓰는 인쇄물")
    note(doc, "이름은 배포 꾸러미의 파일 번호입니다.")
    table(doc, ["문서", "누구에게", "쓰는 법"], [
        ["03 활동지", "학생 전원", "도입 때 배부. 활동 7은 캡스톤 대결\n활동 8(마지막 쪽)은 46-a 윤리 질문 · 3시간판"],
        ["04 활동지 답지", "교사", "붉은 글씨가 정답. 배부 금지"],
        ["05 방배정표", "교사", "부록 D와 같은 표(1쪽)"],
        ["06 수업슬라이드", "프로젝터", "슬라이드 66장. index.html을 더블클릭하면 인터넷 없이도 열림"],
        ["07 수업대본", "교사", "슬라이드별 멘트 · 발문"],
        ["08 1분 문제해결 카드", "교사", "수업 중 급할 때 보는 증상별 조치"],
        ["09 딸기 익음 사진", "3시간판 자리마다", "A4 한 장 · 컬러 인쇄. 익음 확장 ② 내 사진 찍기에 씀"],
    ], [4.6, 3.0, 10.2], bold_first=True)


def sec16(doc):
    h1(doc, 16, "부록 C: 학교생활기록부 참고 문구")
    note(doc, "예시입니다. 관찰한 학생의 실제 행동에 맞게 고쳐 씁니다.")
    unpack(doc, box="팁 상자", rows=[
        ["데이터 라벨링 · 학습 곡선",
         "잎 사진 견본을 직접 라벨링하고 브라우저 기반 전이학습으로 분류 모델을 학습시킴. loss 감소와 accuracy 상승을 "
         "반복 학습(epoch)과 연결해 설명하고, 홀드아웃 평가의 필요성과 과적합 가능성을 스스로 지적함."],
        ["실물 IoT 센서 · 데이터 해석",
         "실물 ESP32 보드의 온도·습도·토양수분 시계열을 관찰하고, 입김·급수 실험의 변화 구간을 근거로 "
         "자극과 데이터 변화를 연결해 해석함. 센서 잡음과 의미 있는 변화를 구분해 설명함."],
        ["자동화 규칙 설계 · 실물 제어",
         "「토양수분이 40% 아래면 물 주기」처럼 서로 다른 데이터를 조건으로 한 규칙을 설계하고 시뮬레이터와 실물 연동으로 "
         "발동 여부를 검증함. 급수 시간 제한·재급수 대기 같은 안전장치의 필요성을 설명함."],
        ["SQL · 데이터베이스 탐구",
         "UPDATE 문을 직접 작성·실행해 보드의 LCD 표시와 GPIO 동작을 바꾸고, 오류 메시지를 읽어 스스로 수정함. "
         "핀별 신호와 관찰 결과로 보드 배선을 추론함."],
    ])


def sec18(doc):
    h1(doc, 18, "부록 E: 심화 사다리 (전원 공통)")
    deflist(doc, [
        ["전원 공통", "빨리 끝낸 학생 전용이 아님. 내용은 같고 속도만 다름"],
        ["어디서", "앱: 앱 칸에서 직접 · 활동지: 「한 걸음 더」 칸에 적기 · 발문: 교사가 묻고 말로 답하기"],
        ["정답 처리", "처음 어긋난 곳만 짚고, 두세 번 고친 뒤 공개(전문은 답지)"],
        ["가장 오래 걸리는 곳", "19-1장 지표 코드 셀 3개(약 2~3분, 구제 버튼 없음)"],
    ])
    heads = ["활동", "분", "어디서", "정답 요지"]
    widths = [4.6, 1.2, 2.0, 10.0]

    h2(doc, "E-1. STEP 1: 공공데이터를 해부하기", "슬라이드 10 · 5분 · 활동지 활동 1 · 연계: 컴퓨터네트워크")
    table(doc, heads, [
        ["응답 원문 여섯 칸", "2", "앱", "PTY 강수 형태 · RN1 1시간 강수량 · UUU 동서 바람 · VVV 남북 바람 · VEC 풍향 · WSD 풍속"],
        ["URL 네 부위", "2", "앱", "https / apis.data.go.kr / getUltraSrtNcst / ?"],
        ["응답 상태 번호", "1", "앱", "200 성공 · 401 인증 실패 · 404 없는 주소"],
        ["키를 서버에 숨긴 이유", "", "발문", "나눠 주는 순간 유출된다. 키는 서버에 보관"],
    ], widths, bold_first=True, roomy=True)

    h2(doc, "E-2. STEP 2: 점수를 의심하기", "슬라이드 19-1 · 9분 · 활동지 활동 2 · 연계: 기계학습 · 확률과 통계")
    table(doc, heads, [
        ["지표 코드 셀 3개", "3", "앱", "precision = tp / (tp + fp)\nrecall = tp / (tp + fn)\nf1 = 2 * precision * recall / (precision + recall)"],
        ["오탐과 놓침", "", "발문", "근거가 서면 정답(오탐 = 농약 낭비, 놓침 = 병 확산)"],
        ["왜 평균이 아닐까", "", "발문", "평균은 한쪽이 0이어도 높다. F1은 둘 다 좋아야 높다"],
        ["곡선 다섯 점", "2", "앱", "기준을 올리면 판정 비율은 줄고 정확도는 오르면 성공"],
        ["비용으로 기준 고르기", "1", "활동지", "내 표에서 비용이 가장 작은 기준"],
        ["발산 실험", "1.5", "앱", "learningRate 0.1: loss가 평평하고 검증 50%. 실험 학습이라 ⑤에서 채점한 모델은 그대로"],
        ["점수의 오차 범위", "1.5", "활동지", "± 1 ÷ √24 ≈ ± 20%p. ± 5%p가 되려면 400장"],
    ], widths, bold_first=True, roomy=True)

    h2(doc, "E-3. STEP 3: 데이터베이스와 보드의 속사정", "슬라이드 24 · 4분 · 활동지 활동 3 · 연계: 데이터베이스 · 임베디드")
    code(doc, "select count(*) from public.sensor_readings where device_id = 'esp32-07';")
    table(doc, heads, [
        ["저장 속도 재기", "4", "앱", "위 문장을 30초 간격으로 두 번 → 늘어난 수 ÷ 30. 예) 11,300 → 11,303이면 약 0.1/초(8~10초에 한 줄). 설정 0.5/초보다 느린 이유는 블로킹 · 보낼 때마다 새 연결"],
        ["표가 두 개인 이유", "", "발문", "sensor_readings는 쌓기, devices는 덮어쓰기"],
        ["폴링과 푸시", "", "발문", "푸시는 바로 알리고 헛질문이 없다"],
        ["PWM", "", "발문", "개념만(오늘 펌웨어는 쓰지 않음)"],
    ], widths, bold_first=True, roomy=True)

    h2(doc, "E-4. STEP 4 · 캡스톤: 시스템으로 보기", "슬라이드 34 · 38 · 10분 · 활동지 활동 5 · 6 · 연계: 소프트웨어공학 · 제어")
    table(doc, heads, [
        ["결합 진단 미션 ①", "7", "앱", "if soil > 60 and disease: notify()"],
        ["미션 ② · 이중 경계", "", "앱", "다 한 학생만. if soil < 40 and wilting: give_water() · 켜는 경계 < 끄는 경계, 차이 3%p 이상"],
        ["촬영 조건 비교", "3", "앱", "조건에 따라 신뢰도가 달라지면 성공(HOLD 칸은 화면 표시만 바꿈)"],
        ["fail-safe", "", "발문", "앱 · 인터넷이 죽어도 보드가 스스로 펌프를 멈춘다"],
        ["전체 순환도", "", "활동지", "측정값(INSERT) · 조회(SELECT) · 사진 · 판정 · 명령"],
    ], widths, bold_first=True, roomy=True)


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
    """부록 D 와 배부용 방배정표가 함께 쓰는 본문. 15행을 한 쪽에 싣는다."""
    intro = para(doc, "학생 이름을 미리 채워 인쇄합니다. 접속 때 「보드 스티커 번호 = 화면의 방 번호」를 이 표로 대조합니다.",
         size=9, after=5)
    intro.paragraph_format.line_spacing = Pt(15.5)
    table(doc, ["방 번호 (= 보드)", "학생 이름", "PC 좌석", "비고 (보충 · 초기화 확인)"],
          [[f"{n:02d}", "", "", ""] for n in range(1, 16)],
          [4.2, 4.0, 2.8, 6.0], bold_first=True, min_h=0.7, grid=True)   # LibreOffice 가 위아래 칸 여백 0.4cm 를 더해 실제 행은 약 1.1cm
    table(doc, None, [
        ["예비 보드", "esp32-16 (고장 교체용). 고장 난 보드 번호로 재플래시해 씁니다."],
        ["교사 테스트 보드", "esp32-00 = 교사용 방. 테스트 모드 켠 PC만 제어, 학생 배정 금지"],
        ["견본 인증키 (칠판 게시용)", "________________________________  (빈칸 · 등호 없이 16자 이상)"],
    ], [4.4, 13.4], bold_first=True)


def sec17_room_sheet(doc):
    """부록 D 는 한 쪽이다. 배부용 PDF 는 make_roomsheet.py 가 같은 본문(room_sheet_body)으로 따로 만든다.
    앞쪽 쪽 바꿈은 h1() 이, 뒤쪽은 다음 부록 E 의 h1() 이 연다(수동 page_break 를 두면 빈 쪽)."""
    h1(doc, 17, "부록 D: 좌석·방(=보드) 배정표")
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
               sec10, sec11, sec12, sec13, sec14, sec15, sec16):
        fn(doc)
    sec17_room_sheet(doc)
    sec18(doc)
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
