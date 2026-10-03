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

부록 D(방배정표)는 앞뒤로 쪽나눔을 두어 한 쪽을 단독으로 쓴다 — `스마트팜실습실_방배정표_인쇄용.pdf`
를 이 쪽에서 뽑기 때문에, 본문을 고쳐 쪽이 밀리면 그 PDF 도 다시 추출해야 한다.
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
LINE = 1.47             # 사용설명서 line-height 1.62 를 워드 배수 행간으로 환산
TABLE_PT = 9.8          # 표 안 글자 — 본문보다 한 단계만 작게
SMALL_PT = 9.0          # 소제목 아래 안내문·캡션
META_PT = 8.0           # 머리글·바닥글
WIDE = 17.2             # A4 - 좌우 여백 1.9cm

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
    """한글은 w:eastAsia 까지 네 속성을 다 찍어야 폰트가 바뀐다."""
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
    """begin → instrText → separate → (자리표시) → end. separate 가 없으면 워드가 결과 자리를 못 잡는다."""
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


def _disp(s: str) -> int:
    """한글 2칸·영문 1칸 — 매달린 들여쓰기를 쓸지 두 문단으로 펼지 고르는 데 쓴다."""
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in s)


def _fixed_layout(t, widths):
    """지정한 칸 너비를 그대로 쓰게 한다 — w:tblLayout fixed 가 없으면 균등 분할된다."""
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
    sec.top_margin = Cm(1.7)
    sec.bottom_margin = Cm(1.6)
    sec.left_margin = sec.right_margin = Cm(1.9)
    sec.header_distance = Cm(0.9)
    sec.footer_distance = Cm(0.9)
    sec.different_first_page_header_footer = True   # 표지에는 머리글·바닥글을 걸지 않는다

    # python-docx 기본 템플릿의 <w:zoom w:val="bestFit"/> 는 스키마 검사에서 걸린다
    zoom = doc.settings.element.find(qn("w:zoom"))
    if zoom is not None:
        zoom.attrib.clear()
        zoom.set(qn("w:percent"), "100")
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
    pf.space_before, pf.space_after = Pt(0), Pt(4)
    pf.line_spacing = LINE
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
        p.line_spacing = 1.25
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
    head("Heading 2", 12.5, INK, 16, 4, bar=(G3_HEX, "18", "6"), indent=0.32)
    head("Heading 3", 11, G1, 12, 3)

    def sty(name, *, size=BODY_PT, color=None, bold=False, mono=False,
            left=None, right=None, first=None, before=0, after=5, line=None,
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

    sty("여백", size=4, before=0, after=0, line=1.0)   # 빈 문단 = 간격 장치. 높이만 줄인다
    sty("소제목 안내", size=SMALL_PT, color=INK2, after=6, keep_next=True)
    sty("불릿", left=0.42, first=-0.42, after=2, contextual=True)
    sty("정의 용어", bold=True, color=G1, before=6, after=0, keep_next=True)
    sty("정의 본문", left=0.4, after=5)
    sty("정의 항목", left=3.9, first=-3.9, after=3,
        tabs=((3.9, WD_TAB_ALIGNMENT.LEFT, None),))
    sty("질문", bold=True, color=G2, before=7, after=1, keep_next=True)
    sty("답", left=0.45, after=5)
    sty("코드 블록", size=10, color=INK, mono=True, left=0.4, right=0.2,
        before=2, after=2, line=1.2, keep_together=True, shade=CODE_BG, contextual=True)
    # 색면 상자는 keep_together 로 통째로 묶는다 — 쪽 경계에서 잘리면 아래 테두리 없이
    # 끊긴 상자가 남아 「여기서 끝인가」로 읽힌다.
    sty("팁 상자", left=0.5, right=0.25, before=3, after=3, line=1.42,
        shade=G5_HEX, bar=(G1_HEX, "24"), contextual=True, keep_together=True)
    sty("주의 상자", left=0.5, right=0.25, before=3, after=3, line=1.42,
        shade=WARN_BG, bar=(WARN_HEX, "24"), contextual=True, keep_together=True)
    sty("카드 용어", bold=True, color=G1, left=0.5, right=0.25, before=3, after=0,
        line=1.35, keep_next=True, shade=G5_HEX, bar=(G1_HEX, "24"), contextual=True,
        keep_together=True)
    sty("카드 본문", left=4.3, right=0.25, first=-3.8, before=0, after=3, line=1.35,
        shade=G5_HEX, bar=(G1_HEX, "24"), contextual=True, keep_together=True,
        tabs=((4.3, WD_TAB_ALIGNMENT.LEFT, None),))
    sty("표 머리글", size=TABLE_PT, bold=True, color=G1, before=2, after=2, line=1.2)
    sty("표 본문", size=TABLE_PT, color=INK, before=2, after=2, line=1.32)
    sty("표 구분줄", size=TABLE_PT, bold=True, color=G1, before=2, after=2, line=1.2)
    sty("목차 행", before=0, after=0, line=1.3)
    sty("머리글", size=META_PT, color=INK3, after=0)
    sty("바닥글", size=META_PT, color=INK3, after=0)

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
    from docx.oxml.ns import qn
    from docx.oxml import OxmlElement
    r = p.add_run("")
    r.font.size, r.font.color.rgb = Pt(size_pt), INK3
    _run_font(r)
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), ' STYLEREF "%s" \\* MERGEFORMAT ' % style_name)
    inner = OxmlElement("w:r")
    rPr = OxmlElement("w:rPr")
    sz = OxmlElement("w:sz"); sz.set(qn("w:val"), str(int(size_pt * 2))); rPr.append(sz)
    col = OxmlElement("w:color"); col.set(qn("w:val"), "666666"); rPr.append(col)
    rf = OxmlElement("w:rFonts")
    for a in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"): rf.set(qn(a), FONT)
    rPr.append(rf)
    inner.append(rPr)
    t = OxmlElement("w:t"); t.text = ""
    inner.append(t)
    fld.append(inner)
    p._p.append(fld)


def build_header(doc: Document):
    sec = doc.sections[0]
    p = sec.header.paragraphs[0]
    p.style = doc.styles["머리글"]
    r = p.add_run("스마트팜 실습실 · 수업 가이드라인")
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
    """크기·색을 안 주면 스타일에 맡긴다. 준 경우에만 run 에 얹는다."""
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
    chip = p.add_run(f" {num}. ")                  # 글자는 반드시 "N." 을 유지한다 (목차 2패스)
    chip.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    chip.font.bold = True
    _run_font(chip)
    _rPr_shade(chip, G1_HEX)
    p.add_run(" ")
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
    for line in lines:
        p = doc.add_paragraph(style="코드 블록")
        r = p.add_run(line)
        _run_font(r, MONO)
        out = out or p
    para(doc, "", after=3)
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
        tag.paragraph_format.space_before = Pt(4)
        tag.paragraph_format.space_after = Pt(1)
        tag.paragraph_format.keep_with_next = True
        r = tag.add_run(f"그림 {_FIG_N[0]} · {label}")
        r.font.size, r.font.bold, r.font.color.rgb = Pt(SMALL_PT), True, G1
        _run_font(r)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0) if label else Pt(4)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = bool(caption)
    src = IMG / name
    if src.exists():
        display_width = width
        if str(name).replace("\\", "/").startswith("cap/"):
            # 지정 폭과 캡처가 요구하는 최소 폭 중 큰 쪽 — 상한은 본문 폭
            display_width = min(max(width, _cap_min_width_cm(src)), CAP_MAX_CM)
        p.add_run().add_picture(str(src), width=Cm(display_width))
    else:
        # CAPS/FIG 아직 작업 중 — 자리만 비워 두고 계속 진행한다(§3 그림 대기, 최종 빌드 전엔 없어야 한다)
        miss = p.add_run(f"[[ 그림 대기 중: {name} ]]")
        miss.font.color.rgb = WARN
        _run_font(miss)
    if caption:
        note(doc, caption)
    para(doc, "", after=4)
    return p


def callout(doc, label, text, *, color=None, kind=None):
    """kind: 'warn'(주의·안전) | 'tip'(교사 참고·연출 원리). 옛 호출부는 color 로 고른다."""
    if kind is None:
        kind = "tip" if color is GREEN else "warn"
    p = doc.add_paragraph(style="주의 상자" if kind == "warn" else "팁 상자")
    lab = p.add_run(label)
    lab.font.bold = True
    lab.font.color.rgb = WARN if kind == "warn" else G1
    _run_font(lab)
    p.add_run("\n")                       # 같은 문단이라 음영이 한 덩이가 된다
    _run_font(p.add_run(text))
    para(doc, "", after=4)                # 뒤 숨돌림 — 빈 문단은 간격 장치다
    return p


# ───────────────────────────────────────────────── 표 대신 쓰는 조판
def deflist(doc, rows, *, tint=False, term_max=12, mono=()):
    """[[용어, 설명], ...] 을 표 대신 정의 목록으로 편다. 글자는 그대로 둔다."""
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
            # 카드형 블록은 표가 아니라 문단 묶음이라 cantSplit 보호를 못 받는다.
            # 그래서 STEP 요약 블록(시간·목표·세부 단계·완료 조건)이 18/19·23/24쪽에서
            # 반으로 잘려 나왔다. 문단끼리 붙여 두면 통째로 다음 쪽으로 넘어간다.
            block.append(p if _disp(term) <= term_max * 2 else tp)
            if _disp(term) > term_max * 2:
                block.append(bp)
    if tint:
        for q in block[:-1]:
            q.paragraph_format.keep_with_next = True
    para(doc, "", after=5)


def unpack(doc, rows, *, box=None):
    """[[라벨, 해설], ...] 을 소제목 + 문단으로 푼다 — 각주 같은 긴 해설이 본문 폭을 다 쓴다.
    예전엔 colhead 로 「영역 / 예시 문구」같은 열 이름을 위에 얹었지만, 소제목+문단은
    실제로 옆으로 나란한 두 칸이 아니라 그 열 위치를 가리킬 자리가 없었다(안 쓰이는 열 표시)."""
    for label, body in rows:
        h3(doc, label)
        para(doc, body, style=box)
    para(doc, "", after=4)


def qa(doc, pairs):
    """[[질문, 답], ...] → 질문 문단(굵게·G2) + 답 문단(들여쓰기). 글자는 그대로 둔다.
    예전엔 colhead 로 「질문 / 답」열 이름을 얹었지만 실제 칸이 없어 없앴다."""
    for q, a in pairs:
        p = doc.add_paragraph(style="질문")
        _run_font(p.add_run(q))
        b = doc.add_paragraph(style="답")
        _run_font(b.add_run(a))
    para(doc, "", after=4)


MIN_TAB = 6.6      # 부록 E — 활동 이름 뒤 「분」 칩이 서는 자리 (열 이름 「분」과 같은 x)


def ladder(doc, rows, *, sep=" · ", split_min=3):
    """부록 E 전용 — 「활동 · 분 · 무엇을 · 교사용 정답」 네 칸을 본문 폭으로 편다.

    좁은 칸(5cm 남짓)에 대여섯 줄짜리 서술이 갇히던 자리다. 활동 이름은 소제목으로,
    분은 소제목 줄 오른쪽 끝 칩으로, 「무엇을」은 본문 문단으로, 「교사용 정답」은
    틴트 상자로 내린다. 「무엇을」·「교사용 정답」은 실제로 나란한 열이 아니라 위아래로
    쌓이므로, 열 이름을 얹는 colhead 는 없앴다(안 쓰이는 열 위치를 가리키는 표시였다).
    나열이 긴 정답은 구분자 자리에서 미리 줄을 갈라, 좁은 자리에서 숫자·식별자가
    줄 끝에 걸리지 않게 한다(구분자는 줄 끝에 남기므로 글자는 그대로다)."""
    for act, mins, what, ans in rows:
        p = doc.add_paragraph(style="Heading 3")
        p.paragraph_format.tab_stops.add_tab_stop(Cm(MIN_TAB), WD_TAB_ALIGNMENT.LEFT)
        _run_font(p.add_run(act))
        if mins:
            p.add_run("\t")                      # 분은 열 이름 「분」 바로 아래에 세운다
            chip = p.add_run(f" {mins} ")
            chip.font.size = Pt(SMALL_PT)
            chip.font.bold = True
            chip.font.color.rgb = G1
            _run_font(chip)
            _rPr_shade(chip, G5_HEX)
        para(doc, what)
        parts = ans.split(sep)
        if len(parts) >= split_min:
            ans = "\n".join(s + (" " + sep.strip() if i < len(parts) - 1 else "")
                            for i, s in enumerate(parts))
        para(doc, ans, style="팁 상자")
    para(doc, "", after=4)


def glossary(doc, rows, *, hang=3.9):
    """부록 A — 그룹 문자열은 소제목으로 올리고 각 항목은 매달린 들여쓰기 한 문단으로."""
    for row in rows:
        if isinstance(row, str):
            h3(doc, row)
            continue
        term, mean = row
        p = doc.add_paragraph(style="정의 항목")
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

    if grid:                                    # 부록 D 기입표 — 여기만 격자를 남긴다
        for tag in EDGE_ORDER:
            _edge_put(b, tag, "single", "4", FORM_RULE)
    else:                                       # 나머지 전부: 가로선만
        for tag in ("w:top", "w:left", "w:bottom", "w:right", "w:insideV"):
            _edge_put(b, tag, "none", "0", "auto")
        _edge_put(b, "w:insideH", "single", "4", ROW_RULE)   # td border-bottom


def _cell_margins(t, dxa=("60", "120", "60", "120")):
    """사용설명서 td { padding: 5.5px 8px } 대응 — 「빽빽하다」의 절반이 여기서 풀린다."""
    mar = _tblPr_put(t._tbl.tblPr, "w:tblCellMar")
    for old in list(mar):
        mar.remove(old)
    for tag, w in zip(("w:top", "w:left", "w:bottom", "w:right"), dxa):
        e = OxmlElement(tag)
        e.set(qn("w:w"), w)
        e.set(qn("w:type"), "dxa")
        mar.append(e)


def _tight_cell(cell):
    """좁은 칸은 좌우 여백을 낮춘다 — 안 그러면 글자가 한 자씩 세로로 접힌다."""
    mar = _tcPr_put(cell._tc.get_or_add_tcPr(), "w:tcMar")
    for old in list(mar):
        mar.remove(old)
    for tag, w in (("w:top", "60"), ("w:left", "40"), ("w:bottom", "60"), ("w:right", "40")):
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
          grid=False, band=False, check_col=None, num_cols=()):
    """headers=None 이면 머리글 없는 표. rows 의 문자열 항목은 구분줄이 된다."""
    w = _scale(widths)
    if check_col is not None:                    # 체크 열은 폭을 못 박고 나머지에서 뺀다
        rest = WIDE - 0.95
        s = sum(x for j, x in enumerate(w) if j != check_col)
        w = [0.95 if j == check_col else x * rest / s for j, x in enumerate(w)]
        if min_h is None:
            min_h = 0.78                         # 펜이 들어갈 자리
    body = list(rows)
    cols = len(w)
    t = doc.add_table(rows=(1 if headers else 0) + len(body), cols=cols)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    _borders(t, grid=grid)
    _cell_margins(t)

    def fill(cell, text, style, *, j=None, first_col=False):
        p = cell.paragraphs[0]
        p.style = doc.styles[style]
        if j is not None and j == check_col:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.line_spacing = 1.0   # 13pt □ 의 줄높이를 본문 첫 줄에 맞춘다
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
            # 체크 열도 위쪽 정렬이다 — 가운데로 두면 두 줄짜리 행에서 □ 가 항목보다
            # 반 줄 아래로 내려가 어느 줄의 체크인지 헷갈린다
            _valign(c, "center" if j in num_cols else "top")
            if w[j] < 1.7 or j == check_col:
                _tight_cell(c)
            if j in num_cols:
                _tcPr_put(c._tc.get_or_add_tcPr(), "w:noWrap")
    if headers:
        t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
    _fixed_layout(t, w)
    para(doc, "", after=7)      # 표 뒤 숨돌림 — 지우면 LibreOffice 에서 표끼리 붙어 합쳐진다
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
            if j + 1 < len(kids) and name(kids[j + 1]) in HEAD_STYLES:
                break                                 # 사슬이 다음 항목으로 번지지 않게
            _pPr_put(kids[j].get_or_add_pPr(), "w:keepNext", **{"w:val": "1"})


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
    (12, "마무리"),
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
    _run_font(p.add_run("수업 가이드라인"))
    para(doc, "교사용 운영 매뉴얼 · 고등학생 · 서울로봇인공지능과학관",
         size=12, color=INK2, bold=True, after=10)
    _date_pill(doc, DOC_DATE)
    para(doc, "", after=14)

    deflist(doc, [
        ["수업 한 줄",
         "공공데이터·AI 비전·IoT(사물인터넷) 센서·카메라 네 가지를 하나씩 연결해 데이터를 모읍니다. "
         "마지막 캡스톤(4개 STEP 을 다 연결해 규칙을 코드로 쓰는 활동)에서는 학생이 파이썬 한 줄 if 로 쓴 규칙이 책상 위 펌프를 돌립니다."],
        ["이 문서는", "준비 · 구조 · 문제 해결의 기준표입니다. 표에서 필요한 줄만 찾아 씁니다."],
        ["읽는 멘트는", "「수업대본」(docs/스마트팜실습실_수업대본.md). 슬라이드마다 시계와 멘트가 그대로 적혀 있습니다."],
        ["학생이 채우는 칸은", "「활동지」. 도입 때 전원 배부. 심화 기록란도 활동지 안에 있습니다."],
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
    para(doc, "이 문서는 준비 · 구조 · 문제 해결의 기준표입니다. 처음부터 끝까지 읽지 않아도 됩니다. "
              "아래에서 내 역할을 찾아 그 절만 읽습니다.")
    table(doc, ["내 역할", "읽는 곳"], [
        ["수업만 진행하는 선생님",
         "1~2절(수업 개요) · 3절 사전 준비 중 선생님이 할 일 · 4~13절(수업 진행 · 트러블슈팅) · 부록 A~E"],
        ["기술 담당자(서버 · 데이터베이스 담당)",
         "3절 사전 준비 중 기술 담당자가 할 일 상자 · 12절 「수업 후 체크」 · 13절 「기술 담당자에게 넘길 것」"],
    ], [5.6, 11.6], bold_first=True)
    note(doc, "상자 첫머리에 안내문(이 묶음은 기술 담당자가 합니다)이 있는 곳은 수업만 진행하는 선생님은 건너뛰어도 됩니다.")

    h2(doc, "먼저 알아 둘 낱말", "수업 내내 반복해서 나옵니다. 본문에서 다시 나올 때는 화면 낱말을 괄호로 짧게 덧붙입니다.")

    def _group(title):
        p = para(doc, title, size=SMALL_PT, bold=True, color=G2, before=6, after=2)
        p.paragraph_format.keep_with_next = True

    _group("화면 · 수업 운영")
    deflist(doc, [
        ["허브:", "학생이 처음 보는 실습실 첫 화면. 4개 STEP 카드가 모인 곳"],
        ["스테이션:", "허브의 STEP 카드 하나. 날씨·AI·센서·카메라"],
        ["캡스톤:", "4개 STEP 을 다 연결한 뒤 규칙을 코드로 쓰는 마지막 활동"],
        ["슬롯:", "심화 활동을 넣어 둔 정해진 시간 칸"],
        ["위저드:", "한 화면에 한 단계씩 순서대로 넘어가는 진행 방식"],
        ["체험 모드:", "실물 보드·카메라가 없거나 응답하지 않을 때 자동으로 바뀌는 화면(폴백). 수업은 멈추지 않습니다"],
    ], tint=True)

    _group("AI")
    deflist(doc, [
        ["홀드아웃:", "공부에 안 쓰고 따로 떼어 둔 시험지"],
        ["epoch:", "전체 학습 데이터를 처음부터 끝까지 한 바퀴 학습하는 횟수"],
        ["loss:", "AI 의 실수 크기. 학습이 잘 될수록 내려갑니다"],
        ["검증 정확도:", "홀드아웃으로 매긴 정확도. 시험 삼아 매긴 값이라 실력을 더 정직하게 보여줍니다"],
        ["판단보류:", "확신이 부족하면 억지로 답하지 않고 모른다고 인정하는 것"],
    ], tint=True)

    _group("보드 · 데이터")
    deflist(doc, [
        ["IoT:", "사물(센서·가전 등)이 인터넷에 연결되는 것"],
        ["API:", "프로그램끼리 데이터를 주고받는 약속된 창구"],
        ["인증키:", "API 를 쓸 자격을 증명하는 열쇠 문자열"],
        ["ESP32:", "WiFi 가 내장된 손가락만 한 소형 컴퓨터. 간이 스마트팜 보드의 두뇌"],
    ], tint=True)


# ───────────────────────────────────────────────── 본문
def sec1(doc):
    h1(doc, 1, "수업 한눈에")
    deflist(doc, [
        ["수업명", "스마트팜 실습실: 나만의 스마트팜 앱으로 진짜 보드까지 움직이기"],
        ["대상·인원", "고등학생 00명 · 1인 1PC + 1인 1보드"],
        ["장소", "컴퓨터실(학생 PC 00대 + 교사 PC 1대 + 프로젝터)"],
        ["책상마다", "간이 스마트팜 보드(esp32-01~15) · NC-150 USB 웹캠 · 펌프 호스와 물통 · 견본 잎 인쇄물"],
        ["여분 보드", "예비 esp32-16 (고장 교체용) · 교사 테스트 esp32-00 (학생 배정 금지)"],
        ["실습 URL", "https://doctor-green-edu.vercel.app  (접속하면 자동으로 실습실로 이동)"],
        ["앱 아이콘", "바탕화면의 「스마트팜 실습실」 (수업 전날 PC 마다 한 번 설치해 둡니다 · §3 준비 체크리스트)"],
        ["네트워크", "과학관 WiFi ROBOT-SCIENCE (2.4GHz) · 인터넷 필수"],
        ["브라우저", "크롬 최신 버전 · 시크릿 모드 금지 (STEP 2 모델이 브라우저에 저장됩니다)"],
        ["기기 환경", "PC 환경으로만 진행합니다. 2단 화면 구성이라 태블릿·스마트폰에서는 레이아웃이 무너집니다. "
                      "웹캠도 PC 에 USB 로 꽂아 씁니다"],
        ["제작", "서울로봇인공지능과학관 이주원"],
    ], mono=("실습 URL",))

    h2(doc, "오늘 학생이 직접 타이핑하는 것 (전원 공통)",
       "버튼으로 대신할 수 있는 자리에도 코드 셀이 기본입니다. 버튼은 반칙이 아니라 구제 경로입니다.")
    table(doc, ["언어", "무엇을", "어디서"], [
        [".env", "KMA_SERVICE_KEY=<인증키>  한 줄", "STEP 1 ②"],
        ["자바스크립트", "const config = { epochs: 15, learningRate: 0.001 };", "STEP 2 ④"],
        ["SQL(데이터베이스 언어)", "update … set lcd_name = 'RAIM' … / … = null …", "STEP 3 ②"],
        ["SQL", "update … set probe_pin = 18 …  (핀 번호만 바꿔 다섯 번)", "STEP 3 ③"],
        ["SQL", "select hum, soil, created_at from … limit 5;", "STEP 3 ⑥"],
        ["자바스크립트", "const shot = webcam.capture();  /  const result = model.predict(shot);", "STEP 4 ②"],
        ["파이썬", "farm_data.py 의 변수 이름 아홉 개", "캡스톤"],
        ["파이썬", "if soil < 40: give_water() (두 줄 이상)", "캡스톤"],
    ], [2.3, 11.3, 4.2])

    h2(doc, "수업 구조")
    table(doc, None, [
        ["방 번호", "= 책상 위 보드의 스티커 번호. 이 대조가 접속 단계에서 가장 중요한 확인입니다."],
        ["진행도", "STEP 을 하나 통과할 때마다 허브의 카드가 「연결됨」이 됩니다 (x/4). 4/4 가 되면 「캡스톤 시작」 버튼이 열립니다."],
        ["화면", "각 STEP 은 세부 단계 위저드입니다. 한 화면에 한 단계이고, 하단 ‹ 이전 / 다음 › 으로 이동합니다."],
        ["단계 수", "STEP 1 = 3 · STEP 2 = 8 · STEP 3 = 실물 6 / 체험 4 · STEP 4 = 3"],
        ["이어보기", "단계 위치는 방별로 저장됩니다. 새로고침해도 보던 단계에서 이어집니다."],
        ["폴백", "실물이 없거나 응답하지 않으면 각 STEP 이 체험 모드로 자동 전환됩니다. 수업은 멈추지 않습니다."],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "journey.png",
           caption="구간 이름과 분은 4절 수업 타임라인의 표와 같습니다. 합계는 적지 않습니다. 시계를 칼같이 맞추지 않습니다.")
    figure(doc, "cap/cap-hub-progress.png", width=11, label="허브 진행도",
           caption="① 진행도(x/4).")
    figure(doc, "cap/cap-hub-top.png", width=13, label="허브 화면 위쪽",
           caption="③ 「선생님 확인」 버튼\n④ 언어 토글(누를 때마다 켜짐·꺼짐이 바뀌는 버튼).")
    figure(doc, "cap/cap-hub-steps.png", width=13, label="허브 STEP 카드",
           caption="② STEP 카드. 미연결(회색)과 연결됨(초록)이 이렇게 갈립니다.")
    figure(doc, "cap/cap-hub-bottom.png", width=11, label="허브 화면 아래쪽",
           caption="⑤ 「↺ 이 방 초기화 (처음부터 다시)」\n⑥ 「방별 리더보드 (선생님용) ↗」 링크.\n"
                   "방별 리더보드는 §7 「방별 리더보드 (교사용)」에서 더 설명합니다.")

    h2(doc, "데이터가 오가는 길")
    figure(doc, "dataflow.png",
           caption="STEP 3(§8)에서 이 순환을 학생이 직접 조작합니다.")

    h2(doc, "책상 위 구성")
    figure(doc, "desk.png",
           caption="방 번호 = 보드 스티커 번호. 자리 배치는 부록 D 에 채웁니다.")


def sec2(doc):
    h1(doc, 2, "학습 목표 · 교육과정 연계")
    table(doc, ["영역", "수업이 끝나면 학생은"], [
        ["공공데이터 API", "data.go.kr 인증키로 인증하고, 기상청 초단기실황으로 내 위치의 실제 날씨를 받습니다"],
        ["AI 비전", "다음 네 단계를 브라우저 안 실제 학습으로 돌리고 곡선을 해석합니다.\n① 라벨링(사진 이름표 붙이기)\n② 홀드아웃(시험 문제) 고르기\n"
                    "③ 전이학습(이미 사진을 많이 본 눈 빌려 쓰기)\n④ 평가"],
        ["정직한 평가", "훈련 정확도(공부에 쓴 문제로 매긴 점수)가 아니라 검증(홀드아웃) 정확도를 모델의 실력으로 읽습니다"],
        ["데이터 품질", "데이터를 줄이거나 라벨을 오염시키면 검증 정확도가 어떻게 변하는지 비교 실험으로 확인합니다"],
        ["판단 기준", "판단보류 기준을 움직이면 판정 비율과 정확도가 반대로 움직이는 트레이드오프를 관찰합니다"],
        ["IoT 센서", "실물 ESP32 가 2초마다 보내는 값이 입김·급수 같은 실제 자극으로 진짜 변하는 것을 봅니다"],
        ["SQL", "update·select 문을 처음부터 끝까지 직접 타이핑하고, 오류 메시지를 읽고 스스로 고칩니다"],
        ["데이터베이스", "모든 데이터가 테이블에 INSERT(새 줄 추가)되어 쌓이고, 앱 기능은 결국 그 표를 읽는 것임을 압니다"],
        ["피지컬 컴퓨팅", "GPIO(보드 핀마다 붙은 번호) 핀에 신호를 보내고 관찰해 숨은 배선을 추리합니다"],
        ["원격 제어", "명령이 전달되는 경로를 다음 순서로 설명합니다.\n① 앱 버튼\n② 데이터베이스 값 변경\n③ 보드가 읽어감\n④ 실물 동작"],
        ["카메라 + AI", "웹캠으로 찍은 실물 잎을 내가 학습시킨 모델이 그 자리에서 판정하는 것을 봅니다"],
        ["조건문", "if 조건: 행동() 한 줄을 파이썬으로 직접 써서 실물 기계를 움직입니다"],
        ["보안 기초", "인증키는 비밀번호와 같고, 원격 제어에는 권한 관리가 필요하다는 것을 압니다"],
    ], [3.2, 14.6], bold_first=True)

    h2(doc, "2022 개정 교육과정 연계 (참고)",
       "과목·영역 수준의 참고 매핑입니다. 성취기준 코드가 필요하면 NCIC 최신 고시로 확인합니다.")
    table(doc, ["과목 · 영역", "연계 요소"], [
        ["정보: 인공지능·데이터", "STEP 2 라벨링·전이학습·epoch·loss/accuracy, 홀드아웃 평가·오탐·과적합(외운 문제만 잘 푸는 것), 데이터 품질·판단보류 실험"],
        ["인공지능 기초", "STEP 2, 심화 모듈 (판단보류·가드레일·AI 윤리)"],
        ["정보: 디지털 문화(정보보호)", "인증키 보안, 원격 제어와 권한, SQL 에서 내 보드만 바꾸도록 제한하는 이유"],
        ["정보: 컴퓨팅 시스템(피지컬)", "STEP 3 센서 입력·액추에이터(전기 신호로 움직이는 장치) 출력의 시스템 구성, GPIO 탐구"],
        ["정보: 데이터(저장·관리)", "STEP 3 SQL 직접 작성·실행, 실제 클라우드 데이터베이스 관찰, INSERT 로 쌓이는 측정값"],
        ["정보: 알고리즘과 프로그래밍", "캡스톤 자동화 규칙(조건 → 행동)의 설계·시뮬레이션·실물 발동 검증"],
        ["수학: 확률과 통계", "혼동행렬(AI 성적표)·정밀도(맞힌 것 중 진짜 비율) 활동 (실측 데이터 기반)"],
        ["데이터 과학 (진로 선택)", "STEP 3 시계열 그래프·변화 구간 해석, 혼동행렬·정밀도"],
        ["기술·가정: 농업 생명과학", "전체 시스템, 실물 IoT 센서·급수 자동화 규칙"],
        ["진로와 직업", "마무리 진로 연계 (슬라이드 44·45)"],
    ], [5.0, 12.8], bold_first=True)


def sec3(doc):
    h1(doc, 3, "사전 준비 체크리스트")
    figure(doc, "prep.png", caption="자세한 항목은 아래 표에 있습니다.")
    h2(doc, "수업 전날 · 선생님이 할 일", "굵은 항목이 빠지면 수업 중에 활동 하나가 통째로 잠깁니다.")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "보드 16대 배치·전원", "배정표대로 놓고 켠 뒤 LCD 확인. 부팅 몇 초 뒤 esp32-NN, 1행 RAIM Smart Farm · 2행 T:24C H:55%"],
        ["□", "펌프 급수 라인", "호스를 물통에 담그고 출수 쪽은 화분으로 고정. 호스가 보드 기판 위를 지나지 않게"],
        ["□", "토양수분(흙 속 물기) 프로브(흙에 꽂는 금속 막대 센서) 확인", "프로브 두 날이 화분 흙에 충분히 꽂혀 있는지 봅니다. 빠져 있으면 값이 0% 로 고정됩니다. 그러면 캡스톤의 「토양수분이 40% 아래」 규칙이 늘 발동하고, STEP 3 ④ 물주기 전후 비교가 움직이지 않습니다. 리허설에서 물을 조금 주고 값이 오르는지까지 봅니다"],
        ["□", "NC-150 웹캠 연결", "PC 마다 꽂고 크롬 카메라 권한 허용 확인 (STEP 2 캡처·STEP 4 촬영)"],
        ["□", "브라우저 저장 점검", "시크릿 모드 금지. 쿠키·사이트 데이터가 막혀 있지 않은지 확인합니다. STEP 2 모델이 IndexedDB(브라우저 안의 작은 데이터베이스)에 남아야 합니다"],
        ["□", "위치 권한", "허용 권장. 거부돼도 5개 지역 버튼으로 실제 호출되므로 진행에는 지장 없음"],
        ["□", "앱 설치 · 접속 테스트", "PC 마다 한 번. 크롬으로 실습 URL 을 연 뒤 주소창 오른쪽의 설치 아이콘, 또는 메뉴 → 저장 및 공유 → 페이지를 앱으로 설치. 바탕화면에 아이콘이 생기고 주소창 없는 창으로 열립니다. 설치본이 아니라 바로가기라 인터넷은 그대로 필요합니다. 학생 PC 전부 + 프로젝터·교사 PC 시연용"],
        ["□", "좌석·방 배정표 작성", "부록 D. 1번 자리 = 방 1 = 보드 01 … 방 번호 = 보드 스티커 번호"],
        ["□", "견본 잎 인쇄물", "건강·병해 각 1장 이상을 책상마다"],
        ["□", "인쇄물 준비", "활동지(학생 수) · 답지(교사용) · 방배정표"],
    ], [0.8, 4.6, 12.4], check_col=0)

    h2(doc, "기술 담당자가 할 일")
    note(doc, "이 묶음은 기술 담당자가 합니다. 수업만 진행하는 선생님은 건너뛰어도 됩니다.")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "(전날) 교육용 Supabase(클라우드 데이터베이스) 깨우기", "무료 플랜은 1주 미사용 시 자동 일시정지. 대시보드 접속 + 보드 1대로 측정값이 쌓이는지 리허설"],
        ["□", "(전날) migration(데이터베이스 표를 만들거나 바꾸는 설정 파일)-003 실행 (필수)", "supabase/migration-003-explore.sql. 없으면 LCD 이름·GPIO 탐구·리더보드가 잠깁니다"],
        ["□", "(전날) migration-004 실행 (권장 · 무해)", "supabase/migration-004-integrity.sql. 값 안전장치(핀 화이트리스트·LCD 규격·측정값 범위·보드 외래키)와 리더보드 최고 기록 트리거. 권한을 안 건드려 순서 없이 안전합니다. 서비스 키 없이 004만 걸면 /teacher(선생님 화면) 초기화가 리더보드를 못 비우니 서비스 키와 함께 씁니다"],
        ["□", "(전날) migration-007 실행 (필수 · 1분)", "supabase/migration-007-readings-throttle.sql. 보드당 측정값 최소 간격 1초. 서비스 키도 재배포(달라진 설정을 앱에 반영해 다시 올리는 것)도 순서도 필요 없고 여러 번 실행해도 안전합니다. 안 걸면 측정값을 밀어 넣어 무료 용량을 태울 수 있습니다. 용량이 타면 그 순간 반 전체의 STEP 3 이 멈춥니다"],
        ["□", "(전날) migration-005·006 (선택)", "남의 방 보드 조작·리더보드 조작을 막습니다. 아래 순서를 지킬 것.\n① 서비스 키 등록\n② 재배포\n③ SQL\n어기면 제어 버튼과 「새 기록」이 오류창 없이 먹통이 됩니다. 시간이 빠듯하면 수업 뒤로 미뤄도 수업은 돌아갑니다"],
        ["□", "(전날) 종합 점검 원커맨드", "실습실 저장소에서 npm run preflight (배포 상태·e2e 스모크·접근성)"],
        ["□", "(수업 직전) 실제 데이터베이스 비우기",
         "truncate sensor_readings;  ·  truncate room_scores;  ·  devices 의 led_on·fan_on·pump_on 을 false, "
         "lcd_name·probe_pin 을 null 로. 지난 명령이 남으면 수업 시작과 동시에 기계가 움직입니다"],
        ["□", "(전날) 테스트 모드·초기화 비밀번호를 선생님에게 전달", "선생님은 이 값을 문서 어디에도 적지 않고 수업 중에만 씁니다"],
    ], [0.8, 5.2, 11.8], check_col=0)

    h2(doc, "수업 직전 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "교사 보드로 리허설", "esp32-00 으로 LED·환기팬·급수 1회. 펌프 호스가 물통에 잠겨 있는지 이때 함께"],
        ["□", "테스트 모드 익혀 두기",
         "단계 표시줄 오른쪽 끝의 「테스트 모드」를 켭니다. 비밀번호는 전날 기술 담당자에게 받아 둡니다. 켜면 잠금이 모두 열려 화면만 훑을 수 있습니다. "
         "PC 전체에 적용되고 방을 바꿔도 유지됩니다.\n켜져 있으면 어느 화면에서든 위쪽에 노란 띠 「이 PC 는 테스트 모드예요」가 뜹니다. "
         "그 띠의 「테스트 모드 끄기」로 끕니다. 「이 방 초기화 (처음부터 다시)」나 /teacher 화면의 「모든 방 초기화 (선생님용)」도 함께 끕니다. "
         "허브 진행률 아래에도 같은 버튼이 있습니다.\n4 STEP 을 연결하지 않고 캡스톤 화면을 열어 볼 때는 거기서 켜고 「캡스톤 시작 →」을 누릅니다"],
        ["□", "판서 슬라이드 점검", "14(학습 설정) · 22·23·24(SQL) · 27(판정 코드) · 29~32(파이썬). 뒷자리에서 따옴표·세미콜론·콜론·괄호가 읽히는지 프로젝터로 확인"],
        ["□", "학생 초기화 안내 준비", "도입에서 각자 「이 방 초기화」를 누르게 합니다. 저장된 인증키도 함께 지워집니다. 누르면 방 선택 화면으로 돌아가니 내 방 번호를 한 번 더 고르게 합니다"],
    ], [0.8, 4.6, 12.4], check_col=0)
    callout(doc, "테스트 모드: 정답 채우기로 리허설하기", kind="tip",
            text="노란 띠의 「정답 채우기」를 누르면 코드 칸이 정답으로 채워집니다. 켜기만 해서는 채워지지 않습니다. "
                 "채운 칸도 저절로 실행되지는 않아서, 칸마다 있는 실행·확인·저장·추가 버튼을 직접 눌러야 동작을 볼 수 있습니다.\n"
                 "새로고침하거나 주소를 새로 열면 채운 정답이 사라지니 「정답 채우기」를 한 번 더 누릅니다. "
                 "「채운 정답 지우기」나 「테스트 모드 끄기」를 누르면 채운 칸과, 그 정답으로 만든 규칙이 함께 지워집니다. "
                 "선생님이 직접 친 규칙은 남습니다.\n리허설이 끝나면 「이 방 초기화 (처음부터 다시)」나 /teacher 의 "
                 "「모든 방 초기화 (선생님용)」로 정리합니다. 둘 다 테스트 모드도 함께 끕니다.")
    callout(doc, "주의: 채운 칸도 실물 보드를 움직입니다", kind="warn",
            text="실물 보드로 가는 두 칸은 누르는 순간 보드가 움직입니다. LCD 이름 칸은 화면에 TEST 가 뜨고, GPIO 칸은 18번 LED 가 깜빡입니다.\n"
                 "캡스톤에서 실물 연동을 켠 채로 규칙을 추가하면 10초 안에 실물 LED·환기팬·펌프가 움직입니다. "
                 "흙에 꽂지 않은 토양수분 센서는 0% 로 읽혀 물 주기 규칙이 바로 물을 줍니다.\n"
                 "리허설 뒤 LCD 에 TEST 가 남아 있으면 STEP 3 의 「이름 지우기 (버튼)」를 누릅니다.")
    figure(doc, "cap/cap-wizard.png", width=15.5, label="STEP 화면 위쪽 (체험 모드)",
           caption="① 단계 표시줄\n② 「테스트 모드」 버튼\n③ 다음 버튼과 잠긴 이유 한 줄\n④ 체험 모드 배너.")

    h2(doc, "알아두면 좋은 운영 특성")
    table(doc, None, [
        ["진행 확인은 순회", "교사 화면에 학생 진행이 원격으로 보이지 않습니다 (진행도는 각 PC 브라우저에만 저장)."],
        ["전체 스캔 한 번", "허브의 「선생님 확인」 → 초대형 방 번호와 진행 코드 전체화면. 예) R07-W1Y1S0C0 = 7번 방, "
                            "W/Y/S/C 는 날씨/AI/센서/카메라, 1이면 완료·0이면 아직."],
        ["방 번호 중복 금지", "같은 방 번호를 두 PC 가 고르면 같은 보드의 값이 두 화면에 뜨고 LED·펌프 명령이 섞입니다."],
        ["인터넷", "STEP 1·STEP 3 실물·실물 연동은 인터넷 필수. STEP 2 는 첫 로드 뒤 브라우저 안에서 돕니다."],
        ["PC 시계", "어긋나 있어도 무방합니다. 「마지막 수신 N초 전」은 서버 시각 기준으로 자동 보정됩니다."],
        ["영어 수업 (선택)", "헤더의 언어 토글 또는 주소 뒤 ?lang=en. PC 별로 기억되고 마무리 퀴즈까지 영어로 나옵니다. "
                             "학생이 만든 규칙·진단 기록은 언어를 바꿔도 그대로 유지됩니다."],
        ["위치 개인정보", "학생 위경도는 격자 좌표 변환과 지역 이름 표시에만 그 순간 쓰이고 저장되지 않습니다. "
                          "weather_cache 에 남는 것은 지역명·기온·하늘 상태뿐입니다. 학부모 문의 시 이렇게 안내합니다."],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "cap/cap-check-room.png", width=8, label="선생님 확인 화면 · 방 번호",
           caption="① 방 번호.")
    figure(doc, "cap/cap-check-code.png", width=8, label="선생님 확인 화면 · 진행 코드",
           caption="② 진행 코드(예 R07-W1Y1S0C0).")


def sec4(doc):
    h1(doc, 4, "수업 타임라인")
    para(doc, "구간별 권장 배분입니다. 시계를 칼같이 맞출 필요는 없습니다. 크게 밀렸다 싶을 때만 아래 컷 리스트를 씁니다.")
    table(doc, ["구간", "슬라이드", "분"], [
        ["도입", "1–4", "6"],
        ["접속·방 선택", "5", "4"],
        ["STEP 1: 공공데이터 날씨", "6–10", "14"],
        ["STEP 2: AI 비전 학습 (수업의 핵심)", "11–19", "41"],
        ["STEP 3: IoT 센서·SQL", "20–24", "27"],
        ["STEP 4: 실물 카메라", "25–27", "7"],
        ["연결 확인 · 캡스톤 진입", "28", "1"],
        ["파이썬 미니 강의 + 변수 이름 붙이기", "29–32", "10"],
        ["캡스톤 규칙 코딩", "33", "4"],
        ["실물 연동 시연", "34", "7"],
        ["심화 모듈: 두 데이터를 합치면 (설명 7 + 학생 실습 10 + 마무리 3)", "35–40", "20"],
        ["복습 퀴즈 (구두 8문항)", "41–42", "3"],
        ["마무리 퀴즈 + 셀프체크 비교", "43", "6"],
        ["대학 연계 · 진로 · 인사 (보강 46-a 열린 질문 3분은 예비에서)", "44–46", "2"],
        ["예비", "", "4"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2))

    unpack(doc, [
        ["STEP 2 는 41분", "슬라이드 15 화면에서 실험 ④ 「loss를 더 낮춰 보기」를 새로 합니다. 위 학습 설정 코드 셀 값만 바꿔 "
                          "3회 이상 다시 학습합니다. 훈련 loss는 내려가도 검증 정확도는 따라오지 않는 반전(과적합)을 학생이 "
                          "스스로 찾습니다.\n새 입력 위젯(화면 속 작은 입력 장치)은 없습니다. 전원 필수라 다른 활동을 줄이지 않고 5분을 새로 배정했습니다."],
        ["심화 모듈은 학생 실습", "35~40장은 오늘 다 봅니다. 슬라이드 35~37 은 실제 서비스가 카메라 진단 결과를 "
                             "어떻게 보여주는지 재구성한 개념 슬라이드입니다(오늘 실습 화면에는 없습니다)."
                             "\n교사가 프로젝터로 보여 주지만, 그 판정 논리는 학생이 자기 앱에서 직접 만듭니다. "
                             "38장이 그 자리입니다. 캡스톤 화면의 「심화: 결합 진단」(사진과 센서 값을 합쳐 판단하기) 미션 두 개와 "
                             "「채터링과 이중 경계」(껐다 켰다 반복하지 않게 만드는 이중 기준) 칸. "
                             "설명만 듣고 넘어가는 구간이 아닙니다."],
        ["복습 퀴즈는 구두", "41~42장을 다 같이 답을 말하며 3분에 훑습니다. 여기서 훑었으므로 인앱 마무리 퀴즈는 "
                             "해설 없이 풀고 점수만 확인합니다."],
        ["휴식", "이 배분에는 별도 휴식이 없습니다. 넣는다면 자리는 STEP 2 를 마친 직후 하나뿐입니다. "
                 "예비 4분과 아래 컷 리스트로 그만큼 회수합니다."],
    ])

    h2(doc, "심화는 별도 시간이 아닙니다. 슬롯은 이 다섯 곳, 합 28분입니다",
       "심화 전용 슬라이드는 없습니다. 각 STEP 의 마지막 슬라이드 안에 들어가 있고, 그 STEP 시간 안에서 전원이 함께 합니다. "
       "슬롯당 분이지 항목당 분이 아닙니다. 한 슬롯에 여러 항목이 있으니 부록 E 표의 위에서부터 하고, "
       "모자라면 아래쪽부터 자릅니다(집으로 미루지 않습니다).")
    table(doc, ["슬롯", "분", "무엇을 (★ = 앱 전용 셀에서 학생이 직접, 위에서부터)", "활동지"], [
        ["슬라이드 10", "5", "★ 응답 원문 나머지 여섯 칸(전체 여덟 칸 중) · ★ 요청 URL 해부 셀 네 부위 · "
                            "★ 응답 상태 번호 읽기 · 키를 왜 서버에 숨겼나(교사 발문)", "활동 1"],
        ["슬라이드 19 (+17·14)", "6", "★ 지표 코드 셀 3개(정밀도 → 재현율: 실제 병해 중 잡아낸 비율 → F1: 정밀도·재현율 종합 점수) · "
                            "★ 기준을 바꿔 곡선 다섯 점 · "
                            "★ learningRate 0.1 발산(값이 널뛰며 학습이 안 되는 것) · 오탐과 놓침·평균이 아닌 이유·12.5%p(교사 발문)", "활동 2"],
        ["슬라이드 24 (+21·23)", "4", "★ count(*) 두 번으로 저장 속도 · 표가 두 개인 이유·폴링(주기로 물어보는 방식)과 푸시·PWM(교사 발문)", "활동 3"],
        ["슬라이드 34 (+33)", "3", "★ 촬영 조건 비교와 HOLD 기준 바꿔 재판정 · fail-safe(교사 발문)", "활동 5"],
        ["슬라이드 38", "10", "★ 결합 진단 미션 두 개(and) 7분 · ★ 채터링과 이중 경계 칸 3분", "활동 6"],
    ], [3.4, 0.9, 10.9, 2.6], bold_first=True)
    callout(doc, "이 다섯 슬롯은 실측으로 잰 값입니다. 줄이지 않습니다",
            "부록 E 의 ★ 항목을 하나씩 실제로 재서(정답 문자열 길이·강제 대기·기록량) 그 합을 슬롯으로 잡았습니다. "
            "가장 비싼 곳이 슬라이드 19 입니다. 초 단위 근거는 부록 E 표를 봅니다. "
            "예전 배분(3분)은 여기서 반드시 밀렸습니다. "
            "심화를 자르는 대신 슬롯을 실측에 맞춰 늘렸습니다. "
            "이후 실험 ④ 가 전원 필수로 들어오며 STEP 2 에 5분이 더해졌습니다.", kind="tip")

    h2(doc, "시간이 밀릴 때는 이 순서로 자릅니다",
       "설명 블록은 자르지 않습니다. 각 카드는 그 구간 안에서만 쓸 수 있습니다. 구간이 지나가면 못 씁니다.")
    table(doc, ["순서", "무엇을", "회수", "어느 구간에서"], [
        ["1", "STEP 2 실험 B(라벨 오염)를 교사 프로젝터 단체 시연 1회로", "2분", "STEP 2 안에서"],
        ["2", "GPIO 23번(펌프)을 교사 보드 esp32-00 으로 단체 시연", "2분", "STEP 3 안에서"],
        ["3", "STEP 4 촬영 3회 → 2회 (가까이·밝게 / 멀리·어둡게 두 장은 남깁니다)", "1분", "STEP 4 안에서"],
        ["4", "캡스톤 목표를 규칙 3개 → 2개", "1.5분", "캡스톤 안에서"],
        ["5", "심화 모듈의 설명 부분만 압축합니다. 36·37장을 붙여 읽고 39·40장은 한 문장씩. "
              "학생 실습 10분(결합 미션 2개·이중 경계)은 자르지 않습니다", "4분", "심화 모듈 안에서"],
        ["6", "(최후) 실물 연동 시연을 각자 보드 → 교사 보드 단체 시연으로", "3분", "실물 연동 안에서"],
    ], [1.4, 10.6, 1.8, 4.0])
    unpack(doc, [
        ["회수량", "1~5번만으로 10.5분, 6번까지 13.5분. 예비 4분과 합치면 최대 17.5분."],
        ["점검은 두 번", "STEP 2 를 마쳤을 때와 STEP 3 을 마쳤을 때. 여기서 밀려 있으면 그 자리에서 발동합니다. "
                         "「나중에 따라잡자」가 가장 위험합니다."],
        ["자르지 않는 것", "각 STEP 끝의 「한 걸음 더」. 남는 시간에 하는 곁가지가 아니라 활동지에 채울 칸이 있는 수업의 한 부분입니다. "
                         "다만 못 채운 학생은 그대로 넘어가게 합니다. 앱도 이 칸으로 다음 단계를 잠그지 않습니다. 칸마다 「시간이 없으면 건너뛰어도 돼요」가 적혀 있습니다."],
    ])


def sec5(doc):
    h1(doc, 5, "도입 · 접속·방 선택")
    h2(doc, "도입 (6분, 슬라이드 1~4)")
    table(doc, ["분", "무엇을", "요점"], [
        ["2", "동기 유발", "보드 부품(온습도·토양수분 센서, LED, 환기팬, 워터펌프, LCD)을 짧게 소개. 아직 만지지 않게 하고 "
                           "펌프 호스와 물통 위치만 눈으로 확인시킵니다"],
        ["2", "수업 구조 안내", "STEP 을 통과할 때마다 허브의 카드가 「연결됨」이 되고, 4/4 가 되면 열리는 캡스톤에서 내가 쓴 규칙이 "
                                 "이 보드의 LED·환기팬·펌프를 실제로 움직입니다"],
        ["2", "화면 구성 · 셀프체크", "진행도 바(0/4)·STEP 카드 4개·하단 실습용 테이블을 훑습니다. 활동지를 전원에게 배부합니다. "
                                       "맨 위 O/X 3문항을 풀게 하고(정답은 알려주지 않습니다), 「오늘의 지도」 상자에 네 기술 이름과 캡스톤을 적게 합니다"],
    ], [1.2, 3.6, 13.0])
    callout(doc, "셀프체크의 쓸모",
            "같은 문항을 마무리 퀴즈가 다룹니다. 채점 뒤 1분간 「시작 전 나의 답」과 비교하게 하면 배움이 눈에 보입니다.",
            color=GREEN)

    h2(doc, "접속·방 선택 (4분, 슬라이드 5)")
    table(doc, None, [
        ["접속", "바탕화면의 「스마트팜 실습실」 아이콘. 아이콘이 없는 PC 는 크롬에서 doctor-green-edu.vercel.app"],
        ["방 선택", "진입 화면에서 자기 방 번호를 한 번 누릅니다. 한 번 고르면 그 PC 에 고정되고 학생 화면에는 변경 버튼이 없습니다."],
        ["가장 중요한 확인", "방 번호 = 책상 위 보드의 스티커 번호. 잘못 고르면 옆 친구의 보드를 원격 조종하게 됩니다."],
        ["잘못 골랐을 때", "교사가 /teacher 화면의 「방 배정 다시 하기 (선생님용)」(확인 2회, 방 데이터는 유지) 또는 주소 뒤 ?room=번호"
                          "(완성 예: doctor-green-edu.vercel.app/control?room=7)."],
        ["초기화", "「이 방 초기화 (처음부터 다시)」를 한 번 눌러 깨끗한 상태로 시작합니다. 저장된 인증키도 함께 지워집니다. 누른 뒤에는 방 선택 화면으로 돌아가니, 내 방 번호를 한 번 더 고릅니다."],
        ["건드리지 말 것", "허브 하단의 「방별 리더보드 (선생님용)」 링크로 넘어간 /teacher 화면의 「(선생님용)」 버튼들. 잘못 누르면 그 PC 의 진행이 통째로 지워질 수 있습니다."],
        ["인증키", "STEP 1 에서 학생이 직접 써 넣습니다. 발급은 즉시지만 기상청 서버 반영에 최대 1시간이 걸립니다. "
                   "사전 과제로 미리 받아 오게 하면 가장 매끄럽습니다."],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "room.png", caption="슬라이드 5에서 학생에게 이 대조를 직접 시킵니다.")
    figure(doc, "cap/cap-room.png", width=9, label="첫 진입 방 선택 화면",
           caption="① 방 번호 버튼\n② 한 번 고르면 고정된다는 안내.")


def sec6(doc):
    h1(doc, 6, "STEP 1: 공공데이터 날씨 연결")
    deflist(doc, [
        ["시간", "14분 · 슬라이드 6~10"],
        ["목표", ".env.local(비밀 값을 코드와 따로 적어 두는 설정 파일) 한 줄을 직접 만들어 잠긴 날씨 기능을 엽니다. "
                 "기상청 초단기실황으로 내 위치의 진짜 날씨를 받아 weather_cache 에 쌓이는 것을 관찰합니다"],
        ["세부 단계", "① 인증키 발급 받기\n② .env.local 파일 만들기\n③ 진짜 날씨 받아오기"],
        ["다음 버튼 잠금", "② 에서 한 줄을 저장해야 ③ 이 열립니다"],
        ["완료 조건", "실제 날씨 카드가 뜨면 스테이션 연결 (진행도 1/4)"],
    ], tint=True)

    h2(doc, "진행")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["6", "0.5", "STEP 01 표지"],
        ["7", "1.5", "열쇠 개념: 공공데이터 · data.go.kr · 인증키"],
        ["7-a", "1", "(보강. 사전 과제로 키를 받아 온 반은 건너뜁니다) 인증키 발급 화면 따라가기: data.go.kr 캡처 4장에 누를 곳을 표시했습니다.\n"
                     "① 오른쪽 위 로그인\n② 로그인 방식\n③ 「기상청_단기예보 조회서비스」 검색\n④ 활용신청\n"
                     "⑤ 마이페이지 › 데이터활용 › Open API › 활용신청 현황에서 일반 인증키 Decoding 복사는 글로만(로그인 화면). "
                     "새 키는 기상청 반영까지 최대 1시간이라 오늘은 견본 키로"],
        ["8", "3.5", "세부 ①②: 읽기 전용 weather.js 에서 코드가 찾는 이름을 학생이 직접 찾고, .env.local 창에 한 줄을 타이핑해 저장"],
        ["9", "2", "세부 ③: 「내 위치 날씨 가져오기」 → 위치 권한 허용 → 실제 기온·하늘 카드, weather_cache 에 INSERT"],
        ["10", "6.5", "관찰 1.5 + 한 걸음 더 5: 「응답 원문 보기」를 열어 T1H·REH 를 활동지 활동 1 에 옮겨 적습니다. "
                       "이어서 URL 해부 셀 네 부위와 응답 상태 번호까지 그 자리에서 합니다"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것")
    note(doc, "먼저 함께 읽는 줄 (읽기 전용 weather.js)")
    code(doc, "const serviceKey = process.env.KMA_SERVICE_KEY;")
    note(doc, "학생이 .env.local 창에 만드는 한 줄입니다. 이름은 직접 치고, 값은 붙여넣습니다 "
              "(실제 인증키가 88자쯤이라 값까지 치면 배정된 쓰기 2분이 그것만으로 찹니다. 칠판 견본 키를 쓰는 반만 값도 직접 칩니다)")
    code(doc, "KMA_SERVICE_KEY=<인증키>")
    table(doc, None, [
        ["저장 확인", "약 1초 뒤 「.env.local 저장됨 · N번 방」. 방별 저장이라 새로고침해도 다시 입력할 필요가 없습니다."],
        ["검사 기준", "대문자·밑줄·등호 양옆 공백·따옴표·세미콜론까지 엄격합니다."],
        ["위치 권한이 안 될 때", "「지역을 골라 호출하기」 → 서울·양평·광주·부산·제주. 이 경로도 실제 기상청 호출입니다."],
    ], [3.4, 14.4], bold_first=True)

    callout(doc, "오류는 학생이 읽고 고친다 (STEP 1~4·캡스톤 공통 규칙)",
            "교사가 정답 문장을 대신 불러 주지 않습니다.\n① 오류 문구를 소리 내어 읽게 합니다.\n② 스스로 고칠 때까지 기다립니다.\n"
            "③ 두 번 연속 막히면 3분을 기다리지 말고 짝꿍과 함께 화면을 봅니다. 교사는 위치만 가리킵니다.\n"
            "오류는 실패가 아니라 개발자가 하루에도 수십 번 만나는 일상입니다.", kind="tip")

    h2(doc, "짚어줄 것")
    bullet(doc, "잠김 → 켜짐 전환이 이 스테이션의 하이라이트입니다. 저장 전후를 일부러 비교해 보여줍니다.")
    bullet(doc, "화면에 뜬 기온을 지금 창밖·휴대폰 날씨 앱과 비교하게 합니다. 「진짜 데이터」임을 확인하는 순간입니다.")
    bullet(doc, "호출 URL 의 nx/ny 는 기상청 격자 좌표입니다. 위경도를 예보 지도의 칸 번호로 바꾼 것입니다.")
    bullet(doc, "코드에는 여전히 키가 없습니다. 이름만 있고 값은 .env.local 에서 찾아옵니다. 이름과 값을 떼어 두는 것이 개발 현장의 열쇠 보관법입니다.")
    bullet(doc, "한 걸음 더 한 줄: 「기상청은 여덟 가지를 보냈고 우리는 둘만 골라 썼어요. 활동지 활동 1 의 한 걸음 더 칸에서 이어가요.」")

    callout(doc, "교사만 알아둘 것: 연출 원리",
            "실제 기상청 호출은 서버에 저장된 키가 수행합니다. 학생이 넣는 키는 잠긴 기능을 여는 스위치일 뿐입니다. 그래서 형식만 맞으면 "
            "발급 지연·오타가 있어도 수업이 막히지 않습니다. 학생이 물으면 그 자리에서 사실대로 답합니다.\n"
            "\"진짜 키를 나눠주면 그 순간이 곧 키 유출이라서 이렇게 만들었어요.\"라고 답합니다.\n"
            "STEP 2 학습·STEP 3 센서와 제어·STEP 4 카메라는 실제로 동작하는 것이므로 \"다른 것도 이런 식인가요?\"에는 아니라고 답합니다.", kind="tip")

    h2(doc, "자주 나오는 질문")
    qa(doc, [
        ["진짜 오늘 날씨예요?", "네. 기상청 초단기실황, 방금 관측된 실제 값입니다 (매시간 갱신)."],
        ["왜 친구랑 온도가 달라요?", "위치(격자 칸)가 다르면 관측값이 다릅니다."],
        ["인증키는 왜 필요해요?", "누가 얼마나 쓰는지 관리하고 서버 과부하를 막기 위해. data.go.kr 에서 누구나 무료 발급."],
        ["친구에게 알려줘도 돼요?", "안 됩니다. 비밀번호와 같아서 남이 내 이름으로 서버를 호출할 수 있습니다. 그래서 키는 코드가 아니라 "
                                    ".env 같은 파일에 따로 두고 그 파일은 함께 올리지 않습니다."],
        ["PTY·VEC 같은 건 뭐예요?", "PTY=강수형태 · RN1=1시간 강수량 · UUU·VVV=동서/남북 바람 성분 · VEC=풍향 · WSD=풍속. "
                                     "기상청은 여덟 가지를 한꺼번에 보냅니다. 앱은 T1H·REH 둘만 골라 씁니다."],
    ])

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["세부 ③ 에 오류와 「체험 모드로 진행」 버튼",
         "학생 키 문제가 아닙니다. 급하면 체험 모드로 계속하고, 기술 담당자에게 알립니다(서버 키 미설정·기상청 장애·네트워크 확인 요청)."],
        ["저장했는데 잠금이 안 풀림", "붙여넣은 키가 너무 짧습니다. data.go.kr 의 일반 인증키(Decoding)를 공백 없이 다시 붙여넣습니다."],
        ["계속 체험 모드로만 나옴", "모든 학생이 서버 키 하나를 공유해 일 호출 한도를 넘겼을 수 있습니다. 기술 담당자에게 알립니다(한도가 넉넉한 키로 교체 요청)."],
    ], [5.2, 12.6], bold_first=True)


def sec7(doc):
    h1(doc, 7, "STEP 2: AI 비전 학습 (수업의 핵심)")
    deflist(doc, [
        ["시간", "41분 · 슬라이드 11~19"],
        ["목표", "실제 AI 를 만들 때 밟는 순서를 그대로 브라우저 안에서 해 보고, 학습 곡선과 AI 성적표(혼동행렬)까지 읽습니다:\n"
                 "라벨링(사진에 이름표 붙이기) · 시험 문제 고르기(화면: 홀드아웃) · 전이학습 · 홀드아웃 평가 · "
                 "데이터 품질·판단보류 실험 · 진단(동그라미 번호는 아래 세부 단계에서만 씁니다)"],
        ["세부 단계", "① 견본\n② 내 사진 찍기(웹캠, 필수)\n③ 시험 문제 고르기\n④ 학습(+ 실험 ④ loss 낮추기)\n"
                      "⑤ 홀드아웃 평가\n⑥ 데이터 실험\n"
                      "⑦ 판단보류 실험(+ 실험 ③ AI는 어디를 봤을까: ⑤ 평가를 마치면 열리는 순수 추가 카드, "
                      "다음 버튼 조건 아님)\n⑧ 진단. 여덟 단계 전부 전원이 합니다"],
        ["다음 버튼 잠금", "① 클래스당 4장 이상\n② 클래스마다 내가 찍은 사진 2장 이상\n③ 클래스마다 시험 1장·학습 3장 이상 남기기\n"
                            "⑥ 실험 A 1회"],
        ["완료 조건", "⑤ 홀드아웃 테스트를 마치면 스테이션 연결 (진행도 2/4). 학습만으로는 미완입니다"],
        ["대표 숫자", "훈련 정확도가 아니라 검증(홀드아웃) 정확도. 학습된 모델은 STEP 4 에서 실물 잎 판정에 다시 쓰입니다"],
    ], tint=True)

    figure(doc, "ai-flow.png",
           caption="다섯 단계와 아래 세부 단계의 대응:\n① 사진 모으기 = 세부 ①②\n② 시험지 떼기 = ③\n③ 공부 = ④\n"
                   "④ 시험 = ⑤\n⑤ 성적표 = ⑤ 결과와 ⑥~⑧ 실험.")
    figure(doc, "transfer.png", caption="슬라이드 12에서 함께 보는 그림입니다.")

    h2(doc, "진행")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["11", "0.5", "STEP 02 표지"],
        ["12", "2", "AI 학습 3단계: MobileNet(특징 추출) + 내 판별기, 전이학습이라 32장으로도 학습이 됩니다. 활동지 활동 2 「사진 서른 몇 장으로도 되는 이유」 칸(특징 · 판별기 · 전이학습)을 채웁니다"],
        ["13", "9", "세부 ①②③: 견본 32장 3.5 / 웹캠으로 내 사진 3.5 / 시험 문제 고르기 2"],
        ["14", "3", "판서: 학습 설정 코드를 먼저 읽고 그다음 칩니다. 이 3분은 줄이지 않습니다"],
        ["15", "8.5", "세부 ④ 실행 3.5 + 실험 ④ loss 낮추기 5: 「학습 중… epoch n/15」, loss·accuracy 곡선이 "
                      "7~8초 동안 실시간으로 그려집니다. 그 뒤 같은 코드 셀 값만 바꿔 3회 이상 다시 학습해 반전(과적합)을 찾습니다"],
        ["16", "2", "곡선 해석: 전체가 학습을 마친 뒤 교사 화면으로 한 번 같이 봅니다"],
        ["17", "6", "세부 ⑤ 홀드아웃 평가 (진행도 2/4) → 혼동행렬·정밀도 → 세부 ⑧ 진단 한 장"],
        ["18", "3", "세부 ⑥ 데이터 실험 A·B (전원 공통)"],
        ["19", "7", "세부 ⑦ 판단보류 기준 실험 1 + 한 걸음 더 6: 이 장이 STEP 2 의 심화 슬롯입니다. "
                    "(지표 코드 셀 3 → 곡선 다섯 점 1.5 → 발산 실험 1.5, 실측).\n같은 ⑦ 화면 아래 "
                    "실험 ③ AI는 어디를 봤을까(히트맵) 카드도 있습니다. ⑤ 평가를 마치면 함께 열리는 순수 추가 "
                    "활동이라 시간을 따로 배정하지 않습니다.\n"
                    "위 세 가지까지 다 끝내고도 남는 학생에게만 활동지의 「(시간 되면) 실험 ③」과 함께 안내합니다"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))
    callout(doc, "슬라이드 15 의 실험 ④ 5분은 새 활동입니다. 전원 필수, 줄이지 않습니다",
            "한 번 돌릴 때 걸리는 시간은 이렇습니다.\n"
            "① epochs·learningRate 값을 정해 코드 셀에 세미콜론까지 정확히 치는 시간(회당 15~20초)\n"
            "② 학습 진행을 지켜보는 시간(8~16초)\n"
            "③ 표를 읽고 다음 값을 고르는 시간(10~15초). 이 셋을 세 번 반복합니다.\n"
            "마지막에 반전 문구를 읽고 이해하는 시간(20~30초)까지 더해도 약 2~3분입니다. 5분은 여기에 학생마다 "
            "타이핑·이해 속도 편차와 화면 전환 여유를 더한 값입니다. 다음 버튼 조건은 아닙니다. 하지만 "
            "「훈련 loss 를 낮추는 것과 실력이 느는 것은 다른 일이다」를 스스로 발견하는 이 수업의 핵심 활동이라 "
            "교사가 전원에게 직접 지시합니다.", kind="tip")
    callout(doc, "슬라이드 19 의 한 걸음 더 6분은 실측입니다. 줄이지 않습니다",
            "지표 코드 셀 3개만 120자를 직렬로 칩니다. 앞 셀을 통과해야 다음이 열립니다. 다른 셀에 있는 "
            "붙여넣기·슬라이더 구제가 여기만 없습니다. 초 단위 근거는 부록 E 표를 봅니다."
            "\n여기에 곡선 다섯 점(1.5)과 발산 실험(1.5)이 더 있습니다. 순서는 지표 셀 → 곡선 다섯 점 → 발산 실험입니다. "
            "먼저 끝낸 학생은 기다리지 말고 활동지 활동 2 의 나머지 칸을 채웁니다.", kind="tip")

    h2(doc, "학생이 치는 것: 학습 설정 코드 (세부 ④)")
    code(doc, "const config = { epochs: 15, learningRate: 0.001 };")
    table(doc, None, [
        ["고칠 곳", "epochs 자리 하나. 5~30 범위이고 오늘은 15 를 권합니다."],
        ["범위 밖", "epochs 5~30 · learningRate 0.0001~0.5 로 자동 클램프 (안내 후 클램프)."],
        ["폴백", "「코드가 어려우면 슬라이더로」 토글. 먼저 코드로 시도하게 합니다."],
        ["낱말 뜻", "const = 값이 안 바뀌는 상자 · { } = 여러 값을 묶는 표시 · ; = 문장의 마침표. 자바스크립트입니다."],
        ["learningRate", "한 번에 얼마나 크게 배울지(보폭). 오늘은 그대로 두고, 한 걸음 더에서 0.1 로 올려 망가뜨려 봅니다."],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "실험 ④ 「loss를 더 낮춰 보기」 (전원 필수)",
       "④ 학습 화면 그대로입니다. 위 코드 셀에 값만 바꿔 다시 실행합니다. 새 입력 위젯을 만들지 않습니다.")
    table(doc, None, [
        ["위치", "④ 학습 화면, 곡선 아래에 표가 새로 뜹니다(첫 학습을 마치면 나타납니다)."],
        ["학생이 할 일", "위 학습 설정 코드 셀에서 epochs 나 learningRate 를 바꿔 「실행」을 3회 이상 반복합니다. "
                        "값은 매번 학생이 직접 고릅니다."],
        ["표에 쌓이는 것", "회차 · epochs · learningRate · 훈련 loss · 검증 정확도 · 홀드아웃 정확도. "
                          "훈련 loss 가 가장 낮은 행에 「최저」, 검증 정확도가 가장 높은 행에 「최고」 배지가 붙습니다. "
                          "홀드아웃 정확도 칸은 세부 ⑤ 평가를 마쳐야 마지막 행에 채워집니다."],
        ["발견", "「최저」와 「최고」 배지가 서로 다른 행에 붙으면, 훈련 loss 를 가장 낮춘 판이 검증 정확도까지 "
                "가장 좋지는 않았다는 뜻입니다. 화면이 그 자리에서 이유(훈련 문제를 외우는 것과 처음 보는 사진을 "
                "맞히는 것은 다른 일입니다)까지 말해 줍니다."],
        ["아직 안 갈렸을 때", "두 배지가 같은 행이면 「아직 갈리지 않았어요. epochs나 learningRate를 다른 값으로 바꿔 몇 번 더 학습해 보세요」로 안내합니다. "
                             "거짓을 참으로 말하지 않습니다."],
        ["다음 버튼", "잠그지 않습니다. 몇 번을 돌려야 갈리는지는 판마다 달라 강제로 막지 않되, 전원이 3회 이상 "
                     "돌리도록 교사가 직접 지시합니다."],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "overfit.png", caption="실험 ④(슬라이드 15)에서 학생이 직접 만드는 그래프와 같은 모양입니다.")

    h2(doc, "각 단계에서 화면에 뜨는 것")
    table(doc, ["단계", "화면", "짚을 것"], [
        ["① 견본", "클래스마다 「견본 불러오기 (딸기 잎 16장)」 → 특징 뽑는 중 n/16 → 총 32장",
         "사진을 클래스 상자에 넣는 일이 곧 라벨링입니다. 견본은 실제 병해 진단 데이터셋의 딸기 잎"],
        ["② 웹캠", "「● 건강한 잎으로 캡처」 / 「▲ 병해 잎으로 캡처」, 클래스마다 2장 이상",
         "같은 잎을 같은 각도로 여러 장 찍으면 정확도가 부풀어 오릅니다. 잎과 각도를 바꿔 찍게 합니다"],
        ["③ 시험 문제", "썸네일을 클릭해 홀드아웃을 학습 전에 고릅니다. 클래스마다 약 25% 가 기본 선택",
         "학습 전에 골라야 「공부한 문제로 시험 보는 반칙」을 막습니다. 나중에 바꾸면 학습·평가가 지워지고 다시 학습합니다"],
        ["④ 학습", "실선=학습 · 점선=검증. 검은 로그에 Epoch n/15 · loss … · acc …% · val_loss … · val_acc …%",
         "모든 값은 model.fit() 이 방금 계산한 실제 숫자입니다. 실수는 줄고 정답률은 오릅니다"],
        ["⑤ 평가", "「맞음 n장 ÷ 시험 m장 = p%」 분수와 누적 곡선 → 검증 정확도 큰 숫자, 혼동행렬, 정밀도·오탐·판단보류",
         "훈련 100% 를 「완성」으로 읽지 않게 합니다. 암기의 신호일 수 있고, 검증 점수가 실력입니다"],
        ["⑥ 데이터 실험", "실험 A(클래스당 4장) · 실험 B(라벨 2장·4장 오염). 시험 문제별 O/X 그리드와 분수까지 보입니다",
         "라벨을 뒤집어도 진짜 데이터와 저장된 모델은 그대로입니다. 결과는 「실험 기록」 표에 남습니다"],
        ["⑦ 판단보류", "기준 신뢰도(AI 가 얼마나 확신하는지, %) 슬라이더 50~95% → 「판정한 비율」과 「판정한 것 중 정확도」가 즉시 바뀝니다",
         "다시 학습하는 게 아니라 같은 답안을 채점 기준만 바꿔 다시 매기는 것. 실제 기준 75% 는 그대로입니다"],
        ["⑧ 진단", "시험 문제 한 장을 무작위 판정 → diagnoses 테이블에 INSERT. 「내 사진으로 진단하기」도 가능",
         "업로드한 사진은 이 컴퓨터 안에서만 판정되고 어디로도 전송되지 않습니다"],
    ], [1.9, 8.0, 7.9], bold_first=True)

    h2(doc, "짚어줄 것")
    bullet(doc, "정직한 정확도 읽기가 이 STEP 의 축입니다. 훈련 정확도는 100%까지 오르기도 합니다. 실력은 검증 점수로 봅니다.")
    bullet(doc, "실험 ④ 는 이 축을 학생이 직접 겪어 보는 자리입니다. 「최저」(훈련 loss)와 「최고」(검증 정확도) 배지가 "
                "다른 행에 붙는 순간, 낮추던 loss 와 오르던 실력이 다른 이야기였음을 스스로 발견합니다.")
    bullet(doc, "혼동행렬이 실측 성적표입니다. 오탐(FP)이 많으면 농부가 멀쩡한 작물에 약을 칩니다.")
    bullet(doc, "꼭 소리 내어 말할 문장: 「신뢰도 75% 미만이면 판단보류. 좋은 AI 는 모를 때 모른다고 말해요.」 (마무리 퀴즈 8번)")
    bullet(doc, "정확도가 학생마다·실행마다 다른 것은 정상입니다. 시험 문제가 자리마다 다르게 뽑히기 때문입니다.")
    bullet(doc, "학습이 끝나면 「학습한 모델을 저장했어요」 안내를 확인시킵니다. STEP 4 에서 이 모델을 다시 씁니다. 탭을 닫지 않게 합니다.")
    bullet(doc, "한 걸음 더 한 줄: 「정밀도의 짝꿍이 재현율이에요. 시험이 8장이라 점수가 12.5%p 씩 움직였죠. 활동지 활동 2 에서 손으로 계산해 봐요.」")

    figure(doc, "confusion.png", caption="세부 ⑤ 평가 화면에서 보는 것과 같은 네 칸입니다.")
    figure(doc, "hold.png", width=11, caption="세부 ⑦ 판단보류 실험(슬라이드 19)에서 이 기준선을 학생이 직접 움직여 봅니다.")

    callout(doc, "실험 A·B 의 결과는 실측 예시로만 말합니다",
            "예) 전체 데이터 75% 였던 판에서 클래스당 4장이 62.5% 로 떨어진 사례가 있습니다. 한 판의 예시일 뿐입니다. "
            "홀드아웃이 8장뿐이라 점수는 12.5%p 단위로만 움직입니다. 무작위 추첨에 따라 차이가 없거나 오히려 오르는 판도 나옵니다."
            "\n결과가 예시와 달라도 실험이 실패한 것이 아님을 미리 말해 둡니다.", kind="tip")

    h2(doc, "방별 리더보드 (교사용)")
    table(doc, None, [
        ["여는 법", "① 크롬 주소창에 doctor-green-edu.vercel.app/teacher\n② 허브 맨 아래 「방별 리더보드 (선생님용) ↗」 링크.\n"
                    "바탕화면 아이콘으로 연 창에는 주소창이 없으니(§3 참고) 주소를 직접 쳐야 할 때는 크롬 창에서 합니다. "
                    "학생 화면과 분리돼 있고 방 배정 없이 열립니다."],
        ["보이는 것", "각 방이 ⑤ 에서 낸 최고 검증 정확도가 순위·표본 수·갱신 시각과 함께 10초마다 갱신 (방당 최고 기록만)."],
        ["같은 화면 아래", "실습 데이터 초기화 패널 (비밀번호 필요)."],
        ["활용", "중간 점검 때 프로젝터로 잠깐 펼쳐 아직 기록이 없는 방을 순회 지도 대상으로 삼습니다."],
        ["과열될 때", "\"리더보드 숫자는 등수가 아니라 실험 기록이에요. 시험 문제가 방마다 달라서 점수만으로 실력을 비교할 수 없어요. "
                      "점수가 왜 그렇게 나왔는지 설명할 수 있는 방이 오늘 가장 많이 배운 방입니다.\" 점수 올리기에만 몰두하면 ⑥·⑦ 실험으로 유도합니다."],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "cap/cap-teacher-table.png", width=13, label="/teacher 방별 리더보드 표",
           caption="① 방별 리더보드 표\n② 「15개 방 중 N개 방이 기록을 올렸어요」 줄.")
    figure(doc, "cap/cap-teacher-reset.png", width=13, label="/teacher 서버 초기화 패널",
           caption="③ 서버 초기화 패널(비밀번호). 비밀번호는 전날 기술 담당자에게 받아 둡니다(§3).")
    figure(doc, "cap/cap-teacher-local.png", width=13, label="/teacher 이 PC 정리",
           caption="④ 이 PC 정리·방 배정 다시 하기. 지금 이 화면을 보는 PC 안의 기록만 지웁니다.")

    h2(doc, "자주 나오는 질문")
    qa(doc, [
        ["epoch 를 30 으로 하면?", "더 오래 공부하는 것. 대체로 오르지만 어느 순간부터 거의 안 오릅니다. 너무 반복하면 과잉 학습(암기)이 생깁니다."],
        ["32장으로 충분해요?", "전이학습 덕분입니다. 특징 추출기가 이미 「사진의 특징을 뽑는 법」을 갖췄습니다. 우리는 그 위의 작은 판별기만 학습시킵니다."],
        ["실험 A 에서 점수가 올랐어요", "정상입니다. 남길 4장을 무작위로 뽑기 때문입니다. 매번 같지 않은 것 자체가 진짜 실험의 성질입니다."],
        ["실험 ④ 에서 훈련 loss 가 제일 낮은 판이 왜 검증 정확도는 1등이 아니에요?", "그게 이 실험이 보여주려는 것입니다. "
         "훈련 loss 는 「공부한 문제를 얼마나 안 틀렸나」이고, 검증 정확도는 「처음 보는 문제를 얼마나 맞혔나」입니다. "
         "너무 오래·너무 크게 배우면 공부한 문제만 외우는 과적합이 생깁니다."],
        ["판단보류 기준을 100%로?", "슬라이더는 95%까지입니다. 아주 높이면 거의 전부 보류돼 판정 자체를 못 합니다. 확실함과 쓸모 사이의 균형 문제입니다."],
        ["사진이 서버로 가요?", "아닙니다. 학습은 전부 이 컴퓨터 안에서 돌고 사진은 어디로도 전송되지 않습니다."],
        ["라벨링을 사람이 다 해요?", "그렇습니다. 그래서 데이터 라벨러라는 직업이 있습니다. 실험 B 가 보여주듯 라벨이 틀리면 모델도 함께 나빠집니다."],
    ])

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠이 안 잡힘", "USB 재연결 · 크롬 주소창의 카메라 권한 · 웹캠을 쓰는 다른 프로그램 종료. 그래도 안 되면 견본만으로 진행 "
                           "(카메라를 아예 열 수 없는 자리에서만 ② 잠금이 자동으로 풀립니다)."],
        ["견본이 일부만 로드됨", "버튼이 「일부만 불러왔어요. 다시 눌러 이어받기」로 바뀝니다. 다시 누르면 받은 장수는 유지한 채 이어받습니다."],
        ["진행도가 2/4 로 안 감", "학습만으로는 미완입니다. ⑤ 홀드아웃 테스트까지 마쳐야 합니다."],
    ], [4.6, 13.2], bold_first=True)


def sec8(doc):
    h1(doc, 8, "STEP 3: IoT 센서 연결 · 실물 보드")
    deflist(doc, [
        ["시간", "27분 · 슬라이드 20~24"],
        ["목표", "내 자리 보드가 2초마다 보내는 실데이터를 봅니다:\n"
                 "SQL 을 처음부터 끝까지 직접 타이핑해 LCD 글자를 바꿉니다\nGPIO 핀에 신호를 보내 숨은 배선을 추리합니다\n"
                 "실물 LED·환기팬·펌프를 원격 제어합니다\n내가 쌓은 데이터를 SELECT(읽어오기)로 조회합니다"],
        ["세부 단계 (실물)", "① 내 보드 확인\n② LCD 에 내 이름 (null 변형 포함)\n③ GPIO 탐구\n④ 센서 실험\n⑤ 원격 제어\n⑥ SQL 조회"],
        ["세부 단계 (체험)", "① 전원\n② 측정 실험\n③ 이상치 탐정\n④ SQL 조회. LCD·GPIO 는 실물 전용이라 잠금 안내가 뜹니다"],
        ["다음 버튼 잠금", "① 첫 측정값 도착\n② LCD SQL 1회 성공\n③ 다섯 핀을 모두 기록하고 채점\n(④⑤⑥ 에는 잠금 없음)"],
        ["완료 조건", "첫 실물 측정값이 도착하면 스테이션 연결 (진행도 3/4)"],
    ], tint=True)

    h2(doc, "진행")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["20", "0.5", "STEP 03 표지"],
        ["21", "1.5", "개념 + 세부 ①: device_id 가 보드 스티커 번호와 같은지 확인. 신선도 배지 「마지막 수신 N초 전」과 흐름도의 초록 점"],
        ["22", "5", "판서 ① + 세부 ②: LCD 에 내 이름 띄우기, 이어서 null 로 지우기"],
        ["23", "7", "판서 ② + 세부 ③: GPIO 탐구. 다섯 핀 18·19·23·26·27 을 하나씩 시험하고 기록·채점"],
        ["", "4", "세부 ④⑤: 센서 실험(입김)과 원격 제어 3종"],
        ["24", "9", "판서 ③ 1.5 + 세부 ⑥ 조립·타이핑 3.5 + 한 걸음 더 4: SELECT 조회와 count(*) 실측"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))
    callout(doc, "GPIO 7분은 줄이지 않습니다. 다만 이유를 정확히 압니다",
            "강제 대기는 핀당 10~18초(재전송 잠금 10~16초 + 앱 조회 0~2초)로 다섯 핀 합쳐 50~90초, 7분의 1/5 남짓입니다. "
            "나머지는 63자 첫 문장 타이핑과 핀 번호 4회 수정(콘솔 입력이 실행 뒤에도 남습니다), 다섯 칸 기록, 활동지 옮겨 적기입니다."
            "\n「어차피 기다리는 시간」으로 읽고 타이핑이 느린 학생을 재촉하면, 앞 핀이 펄스를 내기 전에 다음 핀이 덮어써 오답이 기록됩니다.", kind="tip")

    h2(doc, "학생이 치는 것: 판서를 보고 문장 전체를 타이핑합니다 (빈칸 채우기가 아닙니다)")
    note(doc, "② LCD 에 내 이름: 이름은 영문·숫자 16자 이내, id 는 esp32 + 내 방 번호 두 자리")
    code(doc, "update public.devices set lcd_name = 'RAIM' where id = 'esp32-07';")
    note(doc, "② 이어서 이름 지우기: 따옴표 없는 null 만 정답입니다")
    code(doc, "update public.devices set lcd_name = null where id = 'esp32-07';")
    note(doc, "③ GPIO 탐구: 같은 문장에서 핀 번호만 18 · 19 · 23 · 26 · 27 로 바꿔 다섯 번")
    code(doc, "update public.devices set probe_pin = 18 where id = 'esp32-07';")
    note(doc, "⑥ 내 데이터 조회: select = 무엇을 · from = 어느 표에서 · order by … desc = 최신순 · limit = 몇 행까지")
    code(doc, "select hum, soil, created_at from public.sensor_readings where device_id = 'esp32-NN' order by created_at desc limit 5;")
    figure(doc, "sql.png", caption="세부 ⑥에서 방금 친 SELECT 문장을 조각마다 이렇게 읽습니다.")

    table(doc, None, [
        ["성공하면", "초록 결과 줄 「UPDATE 1: 1개 행이 바뀌었어요」. LCD 는 10초쯤 뒤 바뀝니다. 화면에 「지금 데이터베이스에 저장된 값」도 보입니다."],
        ["검사 기준", "소문자 키워드 · 띄어쓰기 한 칸 · 세미콜론까지 엄격합니다. 코딩 수업이라 일부러 관대하지 않습니다."],
        ["자주 나오는 오류", "「SQL 키워드는 소문자로 써요」 · 「등호(=) 양옆에 빈칸을 한 칸씩 띄어요」 · "
                             "「띄어쓰기는 한 칸만 써요」 · 「문장은 세미콜론(;)으로 끝나야 해요」 · 「null 은 따옴표를 쓰지 않아요」"],
        ["SELECT 허용 변형", "컬럼은 temp·hum·soil·created_at 중 1개 이상 조합(콤마 뒤 한 칸) · limit 1~20 · device_id 는 내 보드만."],
        ["표마다 다른 칸 이름", "UPDATE 는 where id = 'esp32-NN' (devices 표)를 씁니다. "
                                "SELECT 는 where device_id = 'esp32-NN' (sensor_readings 표)를 씁니다. "
                                "표마다 보드를 가리키는 칸 이름이 다르다는 것을 짚습니다."],
        ["구제 경로", "「이름 지우기 (버튼)」 버튼. 오류 규칙은 §6 공통 규칙과 같습니다."],
    ], [3.4, 14.4], bold_first=True)

    callout(doc, "주의 · 안전: 물과 전기",
            "급수 중 보드 기판에 물이 튀지 않도록 호스 방향을 미리 고정합니다. 학생에게는 「물은 앱으로만 준다(컵으로 붓지 않기), "
            "젖은 손으로 보드를 만지지 않기」를 안내합니다. 바로 아래 GPIO 23번을 시험할 때도 물이 나오므로 같은 규칙이 적용됩니다. "
            "급수량은 1회 4초·보드당 60초 간격·연동 한 번에 5회로 제한되어 있어 물넘침 위험이 낮습니다.\n연동 중에 보드가 죽으면 화면이 「보드 응답 없음」으로 바뀌고 평가를 멈춥니다. "
            "보드 전원과 WiFi 를 확인한 뒤 그 카드의 「보드 다시 찾기」를 누르면 그 자리에서 이어집니다. 그동안 만든 규칙은 그대로 살아 있어 위 규칙 시뮬레이터로 확인시키면 됩니다.")

    h2(doc, "GPIO 탐구 운영")
    table(doc, None, [
        ["시험할 핀", "18 · 19 · 23 · 26 · 27 다섯 개. 판서와 앱 모두 다섯 핀을 전원 공통으로 안내합니다."],
        ["실행 뒤", "보드가 신호를 처리할 때까지 재전송이 잠깁니다. 보통 10~16초, 최대 30초. 4초에 안 풀리는 것이 정상입니다."],
        ["기다리는 동안", "「보드가 신호를 처리하는 중… 보드에서 눈을 떼지 마세요」. 신호는 이 표시가 사라지기 전에 나타납니다."],
        ["처리되면", "probe_pin 이 스스로 null 로 돌아가 같은 핀을 다시 시험할 수 있습니다. 시험한 핀에는 체크 표시가 붙습니다."],
        ["기록", "핀마다 드롭다운(아직 모름 / LED 조명 / 환기팬 / 물 펌프 / 아무 일 없음). "
                 "「변화가 없어 보이는 것도 관찰 결과예요. 그대로 기록하세요.」가 상시 문구로 떠 있습니다."],
        ["채점", "다섯 칸을 모두 기록하면(시험하지 않은 핀도 추측으로) 「채점하기」가 열리고 「n / 5 맞혔어요」와 함께 정답이 공개됩니다."],
        ["활동지", "관찰 결과를 활동지 활동 3 의 GPIO 관찰 기록표에 옮겨 적게 합니다."],
    ], [3.4, 14.4], bold_first=True)
    callout(doc, "GPIO 정답: 학생에게 미리 공개 금지",
            "18 = LED 조명 · 19 = 환기팬 · 23 = 물 펌프 · 26·27 = 미배선(아무 일 없음). 「채점하기」가 화면에서 정답을 공개하므로 "
            "교사가 먼저 말할 필요가 없습니다. 26·27 은 「신호를 보냈는데 아무 일도 없는」 핀을 일부러 넣은 것입니다. 변화 없음도 관찰 결과라는 게 출제 의도입니다.\n"
            "23번은 펌프가 잠깐 돌아 물이 나오므로 탐구 전에 호스가 화분을 향해 있는지 확인합니다. 23번은 급수와 물넘침 방지 대기(55초, 가드 95초)를 "
            "함께 쓰므로, 직전에 급수했으면 앱이 전송을 막고 남은 초를 알려줍니다.")

    callout(doc, "급수 대기가 세 가지 숫자로 보이는 이유 (셋 다 맞습니다)",
            "학생·교사가 보는 숫자가 화면마다 달라 고장으로 오해하기 쉽습니다. 재는 대상이 서로 다릅니다.\n"
            "① 55초: 보드 자신의 물넘침 방지. 「보드가 실제로 물을 뿜기 시작한 순간」부터 셉니다(펌웨어). 이게 진짜 기준입니다.\n"
            "② 60초: 캡스톤 실물 연동이 약속하는 최소 간격. 「앱이 명령을 보낸 순간」부터 셉니다. 명령이 보드에 닿는 데 "
            "10~16초가 걸립니다. 그 지연이 다음 명령에도 똑같이 붙어, 보드가 느끼는 간격은 55초를 넘습니다.\n"
            "③ 95초: STEP 3 의 가드. 여기서는 보드가 신호를 건너뛰면 학생이 「아무 일 없음」으로 잘못 기록하고 "
            "그대로 채점에서 틀립니다. 그래서 일부러 넉넉히 잡아, 펄스가 반드시 나오는 것을 보장합니다.\n"
            "정리 멘트: \"기다리라는 초가 화면마다 다른 건 각자 재는 시작점이 달라서예요. 화면이 말해 주는 초만 지키면 돼요.\"", kind="tip")

    h2(doc, "④ 센서 실험 · ⑤ 원격 제어")
    table(doc, ["활동", "화면", "짚을 것"], [
        ["④ 입김", "온습도 센서에 2~3초 불면 실시간 습도 카드와 그래프가 정말로 뛰어오릅니다",
         "STEP 1 의 「창밖과 비교」에 이어, 이번엔 내 몸이 데이터를 바꿉니다. 전송값이 미세하게 흔들리는 것(노이즈)도 실물이라 생기는 현상"],
        ["④ 토양수분", "⑤ 의 「물 주기(펌프 4초)」로 비교합니다. 급수 전 값을 활동지 활동 3 에 적고 급수 뒤와 비교",
         "흙에 직접 물을 붓지 않습니다"],
        ["⑤ LED·환기팬", "「명령 전송 완료!」 → 10초쯤 뒤 실물이 켜집니다. 20초가 넘도록 반응이 없을 때만 전원·WiFi 확인",
         "명령이 기계로 직접 가는 게 아니라 데이터베이스를 거칩니다"],
        ["⑤ 물 주기", "버튼이 「급수 중… (4초)」로 잠기고 4초 급수 후 「급수 완료!」",
         "보드가 4초 후 스스로 멈춥니다. 기계를 움직이는 소프트웨어에는 안전장치가 따라옵니다"],
    ], [2.2, 8.0, 7.6], bold_first=True)

    h2(doc, "짚어줄 것")
    bullet(doc, "명령의 여정을 꼭 설명합니다: 버튼(또는 SQL)을 누르면 데이터베이스 값이 바뀌고, "
                "보드가 그 값을 주기적으로 읽어(폴링) 실물이 반응합니다.")
    bullet(doc, "SQL 보안 설계: 검사를 통과한 형태만 요청으로 나가고, 내 보드 id 가 아니면 막힙니다. 권한 관리의 실물 예시입니다.")
    bullet(doc, "GPIO 채점 후 정리 멘트: \"핀이 무슨 일을 하는지는 번호가 정하는 게 아니라, 보드를 어떻게 배선했는지가 정해요.\"")
    bullet(doc, "측정 간격은 실측이 기준입니다. 설정 2초는 하한이고 실측은 3~8초로 들쭉날쭉한 것이 정상입니다.")
    bullet(doc, "오른쪽 「교육용 Supabase (실제)」 패널을 함께 봅니다. STEP 1·2 의 실습용 테이블과 달리 진짜 클라우드 데이터베이스입니다.")
    bullet(doc, "⑥ 미션: \"방금 내 입김과 급수가 만든 행을 SQL 로 직접 찾아보세요.\" 입김 → 10초 뒤 실행 → 결과 표 맨 윗줄의 습도 확인.")
    bullet(doc, "한 걸음 더 한 줄: \"측정값은 쌓는 표, 상태는 덮어쓰는 표예요. 표를 나누는 게 데이터베이스 설계의 시작이에요.\"")

    h2(doc, "자주 나오는 질문")
    qa(doc, [
        ["SQL 이 진짜 실행돼요?", "네. 앱이 Supabase REST 로 요청을 보내면 서버가 같은 내용의 문장을 실행합니다. 단, 검사를 통과한 형태만 나갑니다."],
        ["대문자로 쓰면 왜 안 돼요?", "실제 SQL 은 대문자도 허용하지만 오늘 검사기는 판서를 정확히 옮겨 쓰는 연습이라 그대로 요구합니다."],
        ["26·27번은 고장난 거예요?", "아닙니다. 아무것도 연결되지 않은 핀입니다. 「신호를 보냈는데 변화가 없다」도 훌륭한 관찰 결과입니다."],
        ["물이 왜 4초만 나와요?", "물넘침 방지 안전장치. 보드가 4초 급수 후 스스로 pump_on 을 false 로 되돌립니다."],
        ["왜 바로 안 켜져요?", "보드가 데이터베이스 값을 주기적으로 확인(폴링)하기 때문입니다. 설정은 3초지만 실제로는 10초 안팎입니다."],
        ["설정 3초인데 왜 더 걸려요?", "보드가 한 번에 한 가지 일만 하는 단순 반복(블로킹) 구조라서입니다. 진짜 제품은 병렬로 처리합니다."],
        ["친구 보드도 조종할 수 있어요?", "버튼·SQL 모두 내 방 보드만 대상으로 잠겨 있습니다. 실제 서비스라면 로그인과 권한 관리로 막습니다."],
    ])

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「체험 모드로 진행 중」 배너", "내 보드가 최근 2분 안에 데이터를 못 보낸 상태. 전원·LCD·WiFi 를 확인하고 「실물 보드 다시 찾기」. "
                                          "그동안 슬라이더 시뮬레이션과 이상치 탐정으로 같은 개념을 실습하므로 수업은 멈추지 않습니다."],
        ["②·③ 에 「선생님 준비 후 열려요」", "데이터베이스 준비가 아직 안 된 상태입니다. 그동안 다른 세부 단계로 진행하고, "
                                              "기술 담당자에게 알립니다(§3 사전 준비의 migration 적용 요청)."],
        ["신선도 배지가 주황", "50초 넘게 새 값이 없다는 뜻입니다. 보드 전원·WiFi 점검. 간격이 10초 안팎으로 들쭉날쭉한 것은 정상입니다."],
        ["GPIO 실행 버튼이 잠김", "정상입니다. 일찍 풀리면 앞 핀이 덮어써져 오답이 됩니다. 상태줄이 풀리면 다음 핀을 시험합니다."],
        ["23번인데 아무 일도 없음", "「…보드가 쉬는 중이에요. 지금 보내면 아무 일도 일어나지 않아요. N초 뒤에 다시 시험해 주세요」. 알려주는 초만큼 기다렸다 다시 시험합니다. "
                                     "「아무 일 없음」으로 기록하지 않게 안내합니다."],
        ["펌프 버튼에 「준비 중」 안내", "데이터베이스에 펌프 준비가 안 된 상태입니다. LED·환기팬은 정상이므로 수업은 계속하고 급수 시연만 생략합니다. "
                                       "기술 담당자에게 알립니다(§3 사전 준비의 migration 적용 요청)."],
    ], [4.6, 13.2], bold_first=True)


def sec9(doc):
    h1(doc, 9, "STEP 4: 실물 카메라 연결")
    deflist(doc, [
        ["시간", "7분 · 슬라이드 25~27"],
        ["목표", "USB 웹캠(NC-150)으로 실물 잎을 촬영하고, STEP 2 에서 내가 학습시킨 모델이 그 자리에서 판정하는 것을 체험합니다. "
                 "카메라 + AI = 자동 감시"],
        ["세부 단계", "① 웹캠 연결하기\n② 내 모델로 판정하기 (판정 전 코드 2줄 게이트)\n③ 장면 저장과 요약"],
        ["다음 버튼 잠금", "① 카메라 연결\n② 두 줄 코드를 실행해 한 장 이상 촬영"],
        ["완료 조건", "웹캠이 연결되면 스테이션 연결 (진행도 4/4)"],
    ], tint=True)

    h2(doc, "진행")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["25", "0.5", "STEP 04 표지"],
        ["26", "1.5", "세부 ①: 「웹캠 연결하기」 → 권한 허용 → 프리뷰에 LIVE 배지 (진행도 4/4). "
                     "이어서 「STEP 2 에서 학습한 내 모델을 찾았어요!」와 정확도·샘플 수·epoch·저장 시각"],
        ["27", "2.5", "판서: 판정 코드 두 줄을 먼저 읽고 그다음 칩니다"],
        ["", "2.5", "세부 ②③: 촬영 2~3회(가까이·밝게 / 멀리·어둡게 각 1장), ★ HOLD 기준 바꿔 재판정, "
                     "판정 로그 타임라인, 「오늘 농장 요약」 한 문장"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것: 두 줄을 쳐야 「촬영 · AI 판정」이 열린다")
    code(doc, "const shot = webcam.capture();\nconst result = model.predict(shot);")
    table(doc, None, [
        ["낱말 뜻", "capture = 찍기 · shot = 방금 찍은 사진을 담은 변수 · predict = AI 에게 「판정해 봐」라고 시키는 것."],
        ["구제 경로", "오류 2회부터 「붙여넣어 실행」 버튼이 뜹니다. 반칙이 아니라 안전장치입니다. 직접 쓰는 경험은 앞선 시도로 이미 했습니다."],
        ["이후 반복", "한 번 통과하면 반복 촬영은 버튼만 누르면 같은 코드가 실행됩니다."],
        ["촬영 지시", "한 장은 가까이·밝게, 한 장은 멀리·어둡게 찍어 신뢰도를 비교하고 활동지 활동 4 에 기록합니다."],
        ["저장되는 것", "스냅샷과 판정 결과가 camera_frames 테이블에 frame_0001.jpg 형식으로 INSERT."],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "짚어줄 것")
    bullet(doc, "판정 결과는 각자 STEP 2 에서 학습시킨 모델에 따라 다릅니다. 같은 잎을 찍어도 학생마다 결과가 다를 수 있습니다. 그 차이가 토론거리입니다.")
    bullet(doc, "판단보류가 뜨면 「잎을 더 가까이, 밝게 찍어보세요」. 조명·거리·초점이 신뢰도를 좌우합니다. 데이터 품질이 곧 판정 품질입니다.")
    bullet(doc, "개념 카드 「카메라 + 내 AI = 자동 감시」는 다음 캡스톤 자동화 규칙의 예습입니다.")
    bullet(doc, "마무리로 「오늘 우리 농장은 ______ 했다.」 한 문장을 쓰고 발표하게 합니다.")

    h2(doc, "자주 나오는 질문")
    qa(doc, [
        ["영상 전체가 DB 에 저장돼요?", "아닙니다. 영상 스트림은 브라우저 안에서만 흐르고 DB 에는 파일 이름과 판정 결과 같은 기록만 남습니다."],
        ["왜 판단보류가 자꾸 나와요?", "학습 견본과 다른 조건(어두움·멀리·흔들림)이면 신뢰도가 떨어집니다. 더 가까이·밝게 찍거나 "
                                        "STEP 2 에서 웹캠 샘플을 추가해 다시 학습하면 좋아집니다."],
        ["잎이 아니라 손을 찍으면?", "이 AI 는 건강한 잎과 병해 잎 두 가지만 배웠습니다. 배운 범위 밖의 사진은 억지 분류되거나 판단보류가 됩니다. "
                                     "AI 는 학습한 세계 안에서만 판단합니다."],
    ])

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠 권한 거부·미인식", "「체험 모드로 진행 중」 배너와 함께 체험 흐름으로 자동으로 전환됩니다. USB·권한을 정리한 뒤 「웹캠 다시 시도」를 누릅니다."],
        ["「브라우저 저장이 제한」 안내", "같은 탭 그대로 STEP 2 에서 학습·평가를 마친 뒤 STEP 4 로 이동합니다 (탭을 닫지 않습니다). "
                                          "시크릿 모드는 사전 점검에서 막습니다."],
    ], [4.6, 13.2], bold_first=True)


def sec10(doc):
    h1(doc, 10, "재료 준비 · 파이썬 미니 강의 · 캡스톤 · 실물 연동")
    table(doc, ["구간", "슬라이드", "분"], [
        ["연결 확인 · 캡스톤 진입", "28", "1"],
        ["파이썬 미니 강의 (변수 3 · farm_data.py 3 · 한 줄 if 2.5 · 행동 함수와 세 언어 1.5)", "29–32", "10"],
        ["캡스톤 규칙 코딩", "33", "4"],
        ["실물 연동 시연 + 한 걸음 더", "34", "7"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2))

    h2(doc, "연결 확인 · 캡스톤 진입 (1분)")
    table(doc, None, [
        ["어디", "허브(스마트팜 실습실 첫 화면)의 STEP 카드와 진행률"],
        ["볼 것", "STEP 카드 네 장이 모두 「연결됨」, 진행률 4 / 4. 그러면 진행률 아래에 「캡스톤 시작」 버튼이 나타납니다. 그 버튼으로 캡스톤에 들어갑니다."],
        ["못 끝낸 학생", "「미연결」 카드를 눌러 해당 STEP 에 가서 마저 완료합니다. 이 시간이 자연스러운 보충 시간입니다."],
        ["정리 멘트", "「오늘 연결한 네 기술이 모여 캡스톤 재료가 다 모였습니다. 세상의 모든 앱이 이런 식으로 여러 기술과 데이터의 조합입니다. 완성은 다음 파이썬 규칙까지입니다.」"],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "파이썬 미니 강의 (10분): 새로 배우는 것은 변수와 한 줄 if 둘뿐",
       "조건에 쓰는 값은 전부 오늘 이미 만든 데이터입니다. 아홉 개를 외우게 하지 말고 판서를 보고 치게 합니다.")
    table(doc, ["변수", "뜻", "어느 STEP 에서 온 값"], [
        ["soil", "토양수분 (%)", "STEP 3: 내 보드가 잰 값"],
        ["hum", "습도 (%)", "STEP 3: 내 보드가 잰 값"],
        ["temp", "센서 온도 (°C)", "STEP 3: 내 보드가 잰 값"],
        ["outside_temp", "바깥 기온 (°C)", "STEP 1: 날씨 (기상청)"],
        ["rain_forecast", "비 예보 (참/거짓)", "STEP 1: 날씨 (기상청)"],
        ["disease", "병해 의심 (참/거짓)", "STEP 2: 내가 학습시킨 모델"],
        ["pest", "해충 흔적 (참/거짓)", "STEP 2: 내가 학습시킨 모델"],
        ["fruit", "열매 감지 (참/거짓)", "STEP 4: 카메라 관찰"],
        ["wilting", "잎 시듦 (참/거짓)", "STEP 4: 카메라 관찰"],
    ], [3.6, 5.4, 8.8], bold_first=True)
    bullet(doc, "이름 짓기: 소문자로, 뜻이 보이게. 두 단어는 outside_temp 처럼 밑줄로 잇습니다.")
    bullet(doc, "발문 ①: 「soil 이 40 아래로 내려가는 장면을 오늘 어디서 봤나요?」 → STEP 3 의 급수 실험이 답으로 나오면 연결된 것입니다.")

    h3(doc, "한 줄 if: 문장의 모양은 이것 하나뿐입니다 (슬라이드 31)")
    code(doc, "if soil < 40: give_water()")
    bullet(doc, "문장의 짜임: if(만약) · 조건(soil < 40) · 콜론(조건은 여기까지) · 행동 함수 호출(give_water()).")
    bullet(doc, "비교 연산자는 <(보다 작다)와 >(보다 크다) 둘만 씁니다.")
    bullet(doc, "수치형 조건 6문장: if soil < 40:  ·  if soil > 60:  ·  if hum < 40:  ·  if hum > 80:  ·  if temp > 30:  ·  if outside_temp > 30:")
    bullet(doc, "불리언형 조건 5문장: if rain_forecast:  ·  if disease:  ·  if pest:  ·  if fruit:  ·  if wilting:")
    bullet(doc, "발문 ②: 「if rain_forecast: 에는 왜 < 나 > 가 없을까요?」\n"
                "답은 이미 참/거짓이라 그 자체로 조건이 된다는 것입니다. 이 답이 나오면 불리언을 이해한 것입니다.")
    bullet(doc, "조건 두 개는 and 로 묶습니다. 판서 셋째 줄 if hum > 80 and temp > 30: fan_on(). 둘 다 참일 때만 발동합니다. "
                "여기서는 모양만 보여 주고, 실제로 만드는 것은 심화 모듈(38장)에서 학생이 직접 합니다. 답을 미리 말하지 않습니다.")

    table(doc, ["행동 함수", "뜻", "행동 함수", "뜻"], [
        ["give_water()", "물을 줍니다 (펌프 4초)", "close_shade()", "차광 커튼을 칩니다"],
        ["reduce_water()", "물 주기를 줄입니다", "log_event()", "기록을 남깁니다"],
        ["led_on()", "조명(LED)을 켭니다", "notify()", "농장주에게 알림을 보냅니다"],
        ["fan_on()", "환기팬을 켭니다", "", ""],
    ], [3.6, 5.3, 3.6, 5.3], bold_first=True)
    bullet(doc, "이름 뒤 괄호까지 써야 「실행해라」는 뜻이 됩니다. give_water 는 이름을 부른 것일 뿐입니다. give_water() 라야 물을 줍니다.")
    bullet(doc, "세 언어 비교: 자바스크립트는 문장 끝마다 세미콜론, SQL 은 한 문장 끝에 세미콜론, 파이썬은 콜론과 들여쓰기. 활동지 활동 5 「오늘 친 세 언어의 끝맺음」 칸을 이 자리에서 채우게 합니다. "
                "오늘은 한 줄로 쓰니 콜론 뒤에 한 칸 띄고 행동을 씁니다.")

    h2(doc, "캡스톤: 규칙 코딩 (4분)")
    table(doc, None, [
        ["위치", "캡스톤 화면의 「스마트팜 자동화 규칙 만들기」. 코드 셀이 기본으로 열립니다."],
        ["목표", "코드로 2규칙 이상 + 1규칙은 자유(코드 또는 버튼) + 서로 다른 데이터 3종 이상. 화면의 체크리스트로 확인합니다."],
        ["형식 규칙", "전부 소문자 · 띄어쓰기는 한 칸씩(if 뒤·비교 연산자 양옆·콜론 뒤·and 양옆) · 콜론 필수 · 행동 뒤 괄호 필수 · "
                      "비교값은 판서 그대로(40·60·80·30)."],
        ["오류가 복습이 된다", "세미콜론을 붙이면 「파이썬은 세미콜론을 붙이지 않아요. 자바스크립트와 달라요」, 대문자로 치면 "
                                "「파이썬은 소문자로 써요」. 오늘 친 세 언어의 차이를 오류 문구가 그대로 복습시킵니다."],
        ["버튼은 구제 경로", "코드로 두 규칙을 완주했으면 마지막은 버튼으로 채워도 좋습니다. 코드로 만들든 버튼으로 만들든 같은 규칙이 됩니다. "
                              "규칙 카드에는 같은 파이썬 코드가 표시됩니다."],
        ["중복 방지", "같은 조건·행동 조합은 한 번만 추가됩니다. 「이미 같은 규칙을 만들었어요」."],
        ["시뮬레이터", "하늘·기온·습도·토양수분·AI 판정을 바꿔가며 내 규칙이 발동하는지 확인합니다. 설계 → 검증 → 수정 루프입니다."],
        ["물 주기 규칙", "공기 습도가 아니라 토양수분(40% 아래로 내려가면)으로 만들게 안내합니다. 실제 농업의 관수 판단 기준이 흙의 수분입니다."],
        ["짚을 것", "방금 타이핑한 한 줄이 프로그래밍의 조건문(if → then)입니다. 오늘 연결한 네 데이터가 조건이 되는 순간, "
                    "사람이 없어도 스스로 판단하는 스마트팜이 됩니다."],
        ["오류 규칙", "§6 공통 규칙과 같습니다. 교사가 오류창을 풀어주지 않습니다."],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "rule.png", caption="캡스톤 규칙 코딩(슬라이드 33)에서 학생이 만드는 규칙과 같은 모양입니다.")
    qa(doc, [
        ["콜론(:)이 뭐예요?", "「조건은 여기까지, 다음이 할 일」이라는 표시. 파이썬은 문장 끝에 아무것도 붙이지 않습니다."],
        ["왜 40이에요?", "딸기 기준 흙의 마름 경계입니다. 실제 서비스의 결합 진단도 같은 경계를 씁니다. 작물마다 달라집니다. "
                        "위쪽 경계 60 은 「젖음」 쪽입니다. 심화 모듈의 결합 판정에서 씁니다."],
    ])

    h2(doc, "실물 연동 시연 (7분): 수업의 마지막 실습")
    table(doc, None, [
        ["위치", "캡스톤 화면 하단 「실물 연동: 내 규칙이 진짜 기계를 움직여요」"],
        ["대상 행동", "조명(LED)을 켭니다 · 환기팬을 켭니다 · 물을 줍니다. 이 세 가지만 실물 연동 대상입니다 "
                      "(알림·차광 커튼·기록은 화면 안에서만, 물 주기를 줄인다는 급수를 줄이는 행동이라 제외)."],
        ["실행", "「실물 연동 켜기 (10초마다 자동)」 또는 「지금 바로 평가하기」 → 내 보드의 실제 최신 센서값으로 평가되고, "
                 "발동한 규칙에 「발동! → LED ON」 같은 배지가 붙습니다."],
        ["추천 시나리오", "「토양수분이 40% 아래면 물을 준다」로 시연합니다. 흙이 이미 축축해 「펌프 대기 (조건 미충족)」이 뜨면 "
                           "「센서 온도가 30°C 를 넘으면 환기팬을 켠다」로 바꿉니다."],
        ["조건 고르는 법", "실물 연동은 내 보드가 잰 값으로 평가하므로 「바깥 기온(날씨)」이 아니라 「센서 온도」를 고릅니다."],
        ["급수 안전장치", "한 번에 4초, 보드당 최소 60초 간격, 연동 한 번에 5회까지. 조건이 계속 참이어도 「급수 대기 · 물넘침 방지 N초 남음」으로 기다립니다. 5회를 다 쓰면 「급수 5회를 다 썼어요」로 멈춥니다(연동을 껐다 켜면 다시 셉니다)."],
        ["규칙이 수동보다 우선", "연동 중에는 STEP 3 의 수동 스위치보다 규칙이 우선합니다. 실제 제어 시스템의 원칙입니다."],
        ["발표 (여기서만)", "대표 규칙 하나를 고르고 「왜 그 조건에 그 행동인지」 근거를 한 줄로 설명하게 합니다 (1~2명). "
                             "근거를 말하게 하는 것이 핵심입니다."],
        ["한 걸음 더 한 줄", "「앱이 죽어도 펌프가 스스로 멈추는 fail-safe 를 방금 봤죠. 활동지 활동 5 에 적어요.」 "
                              "히스테리시스(이중 경계)는 여기서 답을 말하지 말고, 심화 모듈에서 학생이 직접 넣게 남겨 둡니다."],
    ], [3.4, 14.4], bold_first=True)
    qa(doc, [
        ["조건 두 개를 동시에 걸 수 없나요?", "걸 수 있습니다. 코드 셀에서 and 로 묶으면 둘 다 참일 때만 발동합니다(버튼 경로에도 「그리고 (조건 2 · and)」 칸이 있습니다). 심화 모듈에서 직접 만듭니다."],
        ["연동을 켜두면 물을 계속 주지 않아요?", "4초 제한과 60초 쿨다운(다시 주기 전 최소 대기 시간), 연동당 5회 상한이 있습니다. 급수로 토양수분이 오르면 조건이 거짓이 되어 저절로 멈춥니다. "
                                                  "센서가 행동의 결과를 되먹임하는 닫힌 루프입니다."],
    ])


def sec11(doc):
    h1(doc, 11, "심화 모듈: 두 데이터를 합치면")
    deflist(doc, [
        ["시간", "20분 · 슬라이드 35~40 · 설명 7분 + 학생 실습 10분 + 마무리 3분 "
                "(121:00~141:00, 타임라인 안입니다. 학생 실습 10분 = 결합 규칙 7 + 이중 경계 3 이고 부록 E-4 와 같은 활동입니다)"],
        ["보여 주는 화면", "슬라이드 35~37 은 실제 서비스가 카메라 진단 결과를 어떻게 보여주는지 재구성한 "
                       "개념 슬라이드입니다. 오늘 실습 화면에는 없습니다. 그 개념을 프로젝터로 보여 줍니다."],
        ["학생이 하는 일", "그 판정 논리를 자기 앱에서 직접 만듭니다. 캡스톤 화면으로 돌아가 「심화: 결합 진단」 미션 두 개를 "
                       "and 규칙으로 채웁니다(「결합 규칙 2/2」). 이어서 「채터링과 이중 경계」 칸에 경계 두 개를 넣습니다. "
                       "만든 규칙과 경계는 활동지 활동 6 에 옮겨 적습니다."],
        ["한 줄 소개", "「잎만 보면 노랗다는 것만, 흙만 보면 젖었다는 것만 안다. 둘을 합쳐야 비로소 과습이라고 말할 수 있다. "
                    "그 '합치는 규칙'을 지금 여러분이 직접 만듭니다.」"],
        ["정답은 주지 않는다", "미션 문장은 우리말 상황만 준다(「흙이 젖었는데 AI가 병해를 의심하면」). 변수 이름은 판서의 표에서 "
                          "학생이 옮겨 와야 합니다. 3분 넘게 막힌 학생에게만 판서의 어느 줄을 볼지 짚어 줍니다."],
        ["별도 차시", "후속 차시로 25~30분 확장할 수 있습니다. 실제 앱에서 학생이 직접 스냅샷을 찍어 진단하는 구성입니다."],
    ], tint=True)

    h2(doc, "20분 배분", "설명만 늘어지면 실습 시간이 사라집니다. 실습 10분은 어떤 경우에도 지킵니다.")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["노란 잎 사진 한 장으로 원인 맞히기 → 못 맞히는 게 출발점", "35", "1.5"],
        ["비전이 보는 것 · 센서가 재는 것 · 둘을 합친 결론", "36", "2"],
        ["결합 판정 매트릭스: 「황화」 행을 가로로 읽습니다", "37", "3.5"],
        ["★ 학생 실습 ① 결합 규칙 두 개 (앱: 결합 규칙 2/2)", "38", "7"],
        ["★ 학생 실습 ② 채터링과 이중 경계 (앱: 경계 두 개)", "38", "3"],
        ["규칙 기반 판정과 생성형 AI 소견: 왜 칸이 둘인가", "39", "2"],
        ["AI 신뢰 규칙(가드레일) 세 가지", "40", "1"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2))

    h2(doc, "학습 목표")
    table(doc, None, [
        ["결합 (멀티모달)", "서로 다른 데이터(사진 + 센서 수치)를 합치면 각각만으로는 불가능한 판단이 가능해집니다."],
        ["규칙 기반 판정", "「비전 증상 × 토양수분」 조합표로 원인(과습 / 물부족 / 병해 / 영양의심)을 가려냅니다."],
        ["판단보류", "신호가 서로 엇갈리면 시스템은 억지로 답하지 않습니다."],
        ["규칙 AI vs 생성형 AI", "정해진 표로 계산하는 판정(💧)과, 그 위에서 사람 말로 소견을 쓰는 생성형 AI(🌿)의 차이."],
        ["믿을 수 있는 AI", "「없는 값을 지어내지 않기」·「센서가 응답 없으면 그렇다고 말하기」 같은 가드레일이 왜 필요한가."],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "결합 판정 매트릭스", "같은 잎 증상이라도 토양수분에 따라 결론이 달라집니다. 역병·시들음병은 병해 방제가 먼저라 수분 판정보다 우선합니다.")
    table(doc, ["비전 (잎 증상)", "흙: 젖음", "흙: 적정", "흙: 마름", "흙: 센서 없음"], [
        ["역병·시들음병 (확신)", "병해 (+과습 경고)", "병해", "병해", "병해 (비전만)"],
        ["황화 (노란 잎)", "과습", "영양·기타 의심", "판단보류 (신호 상충)", "판단보류"],
        ["잎끝마름", "판단보류 (상충)", "영양·기타 (염류?)", "물부족", "판단보류"],
        ["병징 없음 (정상 확인)", "과습 조기경보", "정상", "물부족 조기경보", "정상 (수분은 보류)"],
        ["미탐지 (신뢰도 낮음)", "과습 조기경보", "정상", "물부족 조기경보", "판단보류"],
    ], [4.2, 3.4, 3.4, 3.6, 3.2], bold_first=True, band=True, num_cols=(1, 2, 3, 4))
    bullet(doc, "조기경보 = 잎에 아직 증상이 없어도 흙 상태만으로 위험을 미리 알리는 것.")
    bullet(doc, "판단보류 = 근거가 엇갈리거나 부족해 억지로 결론 내지 않는 것.")

    h2(doc, "결과 화면 개념도 4층 읽는 법",
       "실제 서비스를 재구성한 개념도입니다. 오늘 학생 실습 화면(캡스톤 앱)에는 이 4층이 없습니다.")
    table(doc, None, [
        ["① 종합 건강 평가", "병해가 있나 없나를 한 문장으로 (초록 / 노랑 / 빨강)."],
        ["② 환경 항목", "온도·습도·토양수분을 각각 적정 / 주의 / 위험으로."],
        ["③ 💧 수분 상태 판정", "비전 근거(잎)와 센서 근거(흙)를 나란히 보여주고 원인 뱃지와 확신(높음/보통/낮음)을 붙입니다. 이것이 결합의 결과입니다."],
        ["④ 🌿 AI 종합 소견", "생성형 AI 가 위 정보를 종합해 소견 한 문장·근거(실제 수치 인용)·권장 조치를 씁니다. "
                               "확신이 낮으면 「확실하지 않아요」 뱃지가 붙습니다."],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "학생 실습 10분: 무엇을 어떻게 시키나",
       "매트릭스를 읽은 직후, 학생을 캡스톤 화면으로 돌려보냅니다. 앱은 계속 열려 있습니다.")
    table(doc, ["단계", "지시 멘트", "앱에서 확인", "막히면"], [
        ["① 결합 규칙 2개", "「방금 표에서 본 두 줄을 여러분 규칙으로 만들어 봅시다. 조건 두 개를 and 로 묶어요.」",
         "「심화: 결합 진단」 미션 두 칸이 모두 「완성」, 아래 「결합 규칙 2/2」",
         "판서의 변수 표에서 흙(soil)과 잎(disease·wilting) 줄만 짚어 줍니다. 코드는 불러 주지 않습니다"],
        ["② 발동 확인", "「만든 규칙이 진짜 반응하는지 봅시다. 폭우를 누르고 병해 발생도 눌러 보세요.」",
         "시뮬레이터에서 결합 규칙이 「작동!」으로 바뀝니다",
         "둘 중 하나만 눌러서는 발동하지 않는다는 것이 바로 and 의 뜻입니다. 그 자리에서 짚습니다"],
        ["③ 이중 경계", "「40% 하나로만 두면 그 근처에서 켜졌다 꺼졌다 해요. 켜는 값과 끄는 값을 다르게 정해 보세요.」",
         "「채터링과 이중 경계」 칸에 「N%에 켜고 M%에 꺼요」",
         "켜는 경계가 더 낮아야 한다는 것만 알려 주고 숫자는 학생이 고르게 둡니다"],
    ], [2.6, 6.0, 5.0, 4.2], bold_first=True)
    bullet(doc, "실습 중 교사는 순회합니다. 앱은 정답을 알려주지 않고 처음 어긋난 곳만 짚으므로, 학생이 두세 번 스스로 고쳐 보게 둡니다.")
    bullet(doc, "다 만든 학생은 활동지 활동 6 에 자기가 친 규칙 두 줄과 경계 두 값을 그대로 옮겨 적습니다. 그게 이 구간의 기록입니다.")
    bullet(doc, "「and 없이 규칙 두 개로 나누면 안 되나요?」가 나오면 그 자리에서 만들어 보게 합니다. 어느 한쪽만 참이어도 실행됩니다(OR). 이 대비가 이 실습의 핵심입니다.")

    h2(doc, "짚어줄 것")
    bullet(doc, "같은 노란 잎, 다른 결론: 매트릭스의 「황화」 행을 가로로 읽어 과습 → 영양의심 → 판단보류로 달라지는 걸 짚습니다. 이 모듈의 핵심 장면.")
    bullet(doc, "💧 는 정해진 표로 계산한 규칙의 답, 🌿 는 그 위에서 생성형 AI 가 수치를 인용해 쓴 문장. 두 칸이 왜 따로 있는지 물어봅니다.")
    bullet(doc, "판단보류·「확실하지 않아요」 뱃지가 뜨는 케이스를 일부러 만들어 보여줍니다. 「좋은 AI 는 모를 때 모른다고 한다.」")

    h2(doc, "자주 나오는 질문")
    qa(doc, [
        ["잎만 보고 과습인 줄 어떻게 알아요?", "모릅니다. 흙을 같이 봐야 「노란 잎 + 젖은 흙 = 과습」을 알 수 있습니다. 그래서 두 데이터를 합칩니다."],
        ["왜 판단보류라고 나와요?", "신호가 엇갈리면(노란 잎인데 흙은 마름) 억지로 답하지 않습니다. 의사도 애매하면 검사를 더 하자고 합니다."],
        ["💧 랑 🌿 는 뭐가 달라요?", "💧 는 정해진 표라 같은 입력이면 늘 같은 답. 🌿 는 생성형 AI 가 수치를 인용해 사람 말로 써준 소견."],
        ["AI 가 없는 값을 지어내면요?", "「준 데이터에 없는 수치는 지어내지 마라, 센서가 응답 안 하면 그렇다고 말하라」는 가드레일을 미리 정해뒀습니다."],
        ["센서값이 오래된 거면요?", "「이건 마지막 측정값이고 지금은 센서가 응답하지 않는다」고 밝히도록 만들었습니다 (실제 앱은 50초 지나면 오래된 값으로 표시)."],
    ])

    h2(doc, "진로 연계")
    bullet(doc, "AI 신뢰성·안전 엔지니어 · 프롬프트 엔지니어 · MLOps · 데이터 과학자. 「AI 에게 규칙을 정해주고, 틀리지 않게 지키도록 만드는 사람들」입니다.")


def sec12(doc):
    h1(doc, 12, "마무리")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["복습 퀴즈: 구두 8문항, 다 같이 답을 말합니다", "41–42", "3"],
        ["마무리 퀴즈 (인앱 9문항, 자동 채점) + 셀프체크 비교", "43", "6"],
        ["대학 연계 · 진로 · 인사 (보강 46-a 열린 질문 3분은 예비에서)", "44–46", "2"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2))

    h2(doc, "복습 퀴즈 (구두, 슬라이드 41~42)", "여기서 한 번 훑었으므로 인앱 마무리 퀴즈는 해설 없이 풀고 점수만 확인합니다.")
    table(doc, ["문항", "답"], [
        ["공공데이터를 쓰려면 먼저 무엇을 발급받아야 할까?", "인증키"],
        ["AI 학습에서 「반복 횟수」를 뭐라고 부를까?", "epoch"],
        ["학습이 잘 될수록 내려가는 값은?", "loss (올라가는 값은 accuracy)"],
        ["센서 값이 저장되는 곳은?", "데이터베이스(Supabase)의 sensor_readings 테이블"],
        ["테이블에 새 데이터 한 줄을 추가하는 명령은?", "INSERT"],
        ["이미 있는 행의 값을 바꾸는 명령은?", "UPDATE (오늘 LCD·GPIO 에서 직접 타이핑한 그 문장)"],
        ["앱 버튼이 실물을 움직일 때 명령이 거쳐 가는 곳은?", "데이터베이스 (보드가 주기적으로 읽어 갑니다)"],
        ["펌프가 4초 급수를 마친 뒤 스스로 하는 일은?", "pump_on 을 false 로 되돌립니다 (스스로 멈춥니다)"],
    ], [10.4, 7.4])

    h2(doc, "마무리 퀴즈 (인앱 9문항, 슬라이드 43)")
    table(doc, None, [
        ["어디", "허브 상단 「마무리 퀴즈」 버튼. 각자 풀고 자동 채점."],
        ["범위", "인증키 보안 / epoch / 수확체감·과적합 / 오탐 / ESP32 / SQL UPDATE / GPIO 와 배선 / 판단보류(75%) / 자동화 규칙."],
        ["진행", "9문항을 먼저 다 풀게 하고, 해설은 틀린 문항만 읽게 합니다. 교사는 순회하며 점수를 확인합니다."],
        ["셀프체크 비교", "도입의 O/X 3문항과 비교하게 합니다. 배움이 눈에 보이는 순간입니다."],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "대학 연계 · 진로 (슬라이드 44~46 · 보강 46-a)")
    bullet(doc, "「오늘 각 STEP 에서 한 걸음 더 들어가 본 것들은 대학 1~2학년 강의실에서 이름만 바꿔 다시 나와요.」 (슬라이드 44)")
    bullet(doc, "직업: 스마트팜 엔지니어 · AI 개발자 · 데이터 라벨러 · IoT 임베디드·펌웨어 개발자 · 백엔드 개발자. "
                "「오늘 두 문장으로 해본 것을 코드로 직접 짜는 사람들」입니다. (슬라이드 45)")
    bullet(doc, "활동지에서 못 끝낸 칸은 비워 둬도 된다고 안내합니다. 집으로 미루지 않습니다.")
    bullet(doc, "보강 46-a 「이야기가 시작되는 곳 · AI가 틀리면 누구 책임일까」: 인사 뒤 마지막 장, 3분(예비에서).\n"
                "질문 두 개를 읽어 줍니다.\n"
                "① 여러분이 가르친 AI가 틀렸다면 책임은 누구에게\n"
                "② 기계가 「모르겠어요」라고 말하게 한 건 잘한 일인가.\n"
                "혼자 1분(활동지 활동 7 에 두세 줄), 짝과 1분, 두세 명 발표 1분 순서로 진행합니다. 정답은 없고 교사는 「왜?」만 되묻습니다. "
                "시간이 없으면 질문만 읽고 「집에 가서 생각해 보세요」로 30초.")

    # 수업 후 정리 목록은 정리하는 시점의 절에 둔다. 부록 D(방배정표) 뒤에 있을 때는
    # 41쪽 상단 1/7 만 쓰고 나머지가 백지였고, 정리 시점에 아무도 그 쪽을 펴지 않았다.
    unfold(doc,
           "수업 후 체크    □ 각 PC 에서 /teacher 의 「모든 방 초기화」 실행    □ 기술 담당자에게 알립니다(데이터베이스 정리 요청, §13 참고)    "
           "□ 보드 전원 차단·물통 회수    □ 활동지 수합    □ (선택) 사전·사후 변화 확인",
           sep="    ", check=True)

def sec13(doc):
    h1(doc, 13, "트러블슈팅: 증상으로 찾기")
    para(doc, "STEP 안에서만 생기는 증상은 §6~§9 의 「안 될 때」에 있습니다. 여기는 어느 구간에서나 생길 수 있는 것만 모았습니다.")
    figure(doc, "trouble.png")
    table(doc, ["증상", "대처"], [
        "화면 · 진행",
        ["화면이 멈추거나 이상함", "새로고침(F5). 진행 데이터는 대부분 브라우저에 저장되어 사라지지 않습니다. STEP 3 은 새로고침 후 자동으로 실물 보드를 다시 찾습니다.\n"
                                    "예외: STEP 2 ①~④(견본·내 사진·시험 문제·학습 중)는 ⑤ 홀드아웃 평가를 마치기 전까지 브라우저 메모리에만 있습니다. "
                                    "새로고침하면 사라지므로 ①부터 다시 하고 내 사진도 재촬영해야 합니다. 이 구간에서는 화면 자체의 안내·재시도 버튼을 먼저 쓰게 합니다."],
        ["처음부터 다시 하고 싶음", "허브의 「↺ 이 방 초기화」. 저장된 인증키도 함께 삭제되므로 STEP 1 은 인증키 재입력부터 다시 시작합니다. 지운 뒤에는 방 선택 화면으로 돌아가니 방 번호를 다시 고릅니다."],
        ["진행도(x/4)가 안 올라감", "완료 조건을 확인합니다. 날씨: 데이터 받아오기까지 · AI 비전: 홀드아웃 테스트 완료까지 · "
                                     "센서: 첫 실물 측정값 도착 · 카메라: 웹캠 연결."],
        ["다음 버튼이 계속 잠김", "먼저 §6~§9 의 잠금 조건을 확인합니다. 채웠는데도 잠겨 있으면 단계 표시줄 오른쪽 「테스트 모드」(비밀번호는 전날 기술 담당자에게 받아 둡니다)로 "
                                  "그 PC 만 넘긴 뒤 바로 끕니다.\n학생 PC 의 잠금만 풀려는 것이므로 노란 띠의 「정답 채우기」는 누르지 않습니다. 누르면 그 화면에 정답이 모두 보입니다. "
                                  "학생 PC 에 켜 둔 채 방치하지 않습니다. 켜진 PC 는 위쪽 노란 띠로 표시되고, "
                                  "그 띠의 「테스트 모드 끄기」나 「이 방 초기화 (처음부터 다시)」, /teacher 화면의 「모든 방 초기화」로 끕니다."],
        ["학생 진행이 교사 화면에 안 보임", "정상입니다 (원격 전송 기능 없음). 순회 지도가 기본이고, 전체 점검이 필요하면 "
                                             "「다 같이 선생님 확인 화면을 띄워 보세요」로 「선생님 확인」 전체화면을 띄우게 해 한눈에 스캔합니다."],
        "방 배정",
        ["방 번호를 잘못 선택함", "학생 화면에는 변경 버튼이 없습니다. 교사가 /teacher 화면의 「방 배정 다시 하기 (선생님용)」(확인 2회, 데이터는 유지) "
                                  "또는 주소 뒤 ?room=번호로 재배정합니다(완성 예: doctor-green-edu.vercel.app/control?room=7)."],
        ["옆 친구와 같은 방 번호를 씀", "같은 보드를 둘이 조종하게 됩니다 (측정값이 같고 LED·펌프 명령이 섞임). 배정표대로 교사가 재배정합니다."],
        "실물 보드 · 네트워크",
        ["보드가 고장나 교체해야 함", "예비 esp32-16 은 방 번호로 접속할 수 없습니다 (앱이 1~15만 허용). 그동안 학생 화면은 체험 모드로 폴백되어 "
                                       "수업은 계속됩니다. 기술 담당자에게 알립니다(고장 난 보드 번호로 재플래시 요청, 아래 표 참고)."],
        ["WiFi(ROBOT-SCIENCE)가 끊김", "보드는 자동 재접속을 시도하고 앱은 체험 모드로 폴백합니다. 복구되면 「실물 보드 다시 찾기」."],
        ["인터넷이 끊김", "STEP 1 은 인터넷 필수(복구 후 진행). STEP 2 는 첫 로드 뒤 브라우저 안에서 동작. STEP 3 실물과 실물 연동은 "
                          "체험 모드로 폴백해 수업은 계속됩니다."],
        ["PC 시계가 어긋난 자리가 있음", "신선도 판정은 서버 시각 기준으로 자동 보정됩니다. 별도 조치 불필요."],
        "교사 화면 · 정리",
        ["리더보드가 비어 있음", "아직 홀드아웃 평가를 마친 방이 없을 수 있습니다(/teacher 에서 10초마다 갱신). 계속 비어 있으면 "
                                  "기술 담당자에게 알립니다(데이터베이스 준비 확인 요청)."],
        ["초기화 비밀번호가 안 먹음", "전날 기술 담당자에게 받은 값을 다시 확인합니다. 틀린 입력이 분당 8회를 넘으면 1분간 잠깁니다."],
        ["수업 후 데이터 정리", "① /teacher 의 「실습 데이터 초기화」(비밀번호)\n② 학생 PC 각각에서 /teacher 의 「모든 방 초기화」(브라우저 데이터는 서버가 못 지웁니다)\n"
                                 "③ 기술 담당자에게 알립니다(데이터베이스 정리 요청, 아래 표 참고)\n④ 보드 전원 차단·물통 회수\n⑤ 활동지 수합."],
    ], [4.6, 13.2], bold_first=True)

    h2(doc, "기술 담당자에게 넘길 것")
    note(doc, "이 표는 기술 담당자가 봅니다. 수업만 진행하는 선생님은 위 표에서 「기술 담당자에게 알린다」로 충분합니다.")
    table(doc, ["증상", "기술 담당자가 할 일"], [
        ["②·③ 에 「선생님 준비 후 열려요」 · 리더보드가 계속 비어 있음",
         "migration-003 미적용 신호. SQL Editor 에서 migration-003-explore.sql 을 실행하고 새로고침하면 이어갑니다."],
        ["펌프 버튼에 「준비 중」 안내", "migration-002 미적용 신호. 해당 migration 을 실행합니다."],
        ["보드가 고장나 교체해야 함", "고장 난 보드의 번호로 재플래시해 같은 방 번호로 이어갑니다. "
                                       "플래시 노트북에서 cd firmware && ./scripts/flash_edu.sh N N (약 1분)."],
        ["초기화 비밀번호가 안 먹음", "배포에 등록한 EDU_RESET_PIN 값을 확인합니다(.env.local·배포 환경변수에만 둡니다)."],
        ["수업 후 데이터 정리 요청", "Supabase 에서 truncate sensor_readings; 와 devices 값 초기화."],
    ], [6.0, 11.8], bold_first=True)


GLOSSARY = [
    "수업 운영",
    ["허브", "학생이 처음 보는 실습실 첫 화면. 4개 STEP 카드가 모인 곳"],
    ["스테이션", "허브의 STEP 카드 하나. 날씨·AI·센서·카메라"],
    ["캡스톤", "4개 STEP 을 다 연결한 뒤 규칙을 코드로 쓰는 마지막 활동"],
    ["슬롯", "심화 활동을 넣어 둔 정해진 시간 칸"],
    ["위저드", "한 화면에 한 단계씩 순서대로 넘어가는 진행 방식"],
    ["폴백", "무언가 안 될 때 자동으로 넘어가는 대체 방식. 이 수업에서는 체험 모드"],
    [".env.local", "비밀 값을 적어 두는 설정 파일. 코드와 따로 둡니다"],
    ["migration", "데이터베이스 표를 만들거나 바꾸는 설정 파일. 기술 담당자가 실행"],
    ["서버", "앱을 인터넷에 올려 두고 요청에 답하는 컴퓨터"],
    ["브라우저", "인터넷 화면을 여는 프로그램. 이 수업은 크롬"],
    ["클램프", "범위를 넘는 값을 가장 가까운 허용값으로 고쳐 넣는 것"],
    ["토글", "누를 때마다 켜짐과 꺼짐이 바뀌는 버튼"],
    ["위젯", "화면 속 작은 입력 장치. 슬라이더·버튼 등"],
    ["프로브", "흙에 꽂는 금속 막대 센서"],
    ["펌웨어", "보드 안에 심어 둔 프로그램"],
    ["/teacher", "선생님 화면 주소"],
    "공공데이터 · 웹",
    ["공공데이터", "정부·공공기관이 누구나 쓰도록 무료로 공개한 데이터 (예: 기상청 날씨)"],
    ["API", "프로그램끼리 데이터를 주고받는 약속된 창구(영어로는 Application Programming Interface)"],
    ["REST API", "API 중에서도 주소(URL) 하나와 정해진 요청 규칙만으로 데이터를 주고받는, 웹에서 가장 흔한 방식"],
    ["인증키(serviceKey)", "API 를 쓸 자격을 증명하는 열쇠 문자열. data.go.kr 에서 발급"],
    ["초단기실황", "기상청이 매시간 발표하는 현재 날씨 관측값 (기온·습도·강수 등)"],
    ["격자 좌표(nx, ny)", "위경도를 기상청 예보 지도의 칸 번호로 바꾼 좌표"],
    "AI 학습",
    ["라벨링", "학습용 데이터에 사람이 정답을 표시하는 작업. 이 수업에선 사진을 클래스 상자에 넣는 일"],
    ["전이학습", "사진을 이미 아주 많이 본 눈을 빌려 쓰고, 그 위에 오늘 가르칠 작은 판별기만 새로 학습시키는 방법. "
                "그래서 적은 사진으로도 학습이 됩니다"],
    ["MobileNet", "적은 계산으로도 돌아가는 가벼운 이미지 인식 AI. 이 수업에서 이미 사진을 많이 본 눈 역할을 하는 특징 추출기"],
    ["임베딩", "사진을 AI 가 이해할 수 있는 숫자 목록(여기선 1,280개)으로 바꾼 것"],
    ["epoch", "전체 학습 데이터를 처음부터 끝까지 한 바퀴 학습하는 횟수"],
    ["loss", "AI 의 실수 크기. 학습이 잘 될수록 내려갑니다"],
    ["accuracy(정확도)", "AI 가 정답을 맞힌 비율. 학습이 잘 될수록 올라갑니다"],
    ["learningRate", "학습 한 번에 얼마나 크게 값을 바꿀지 정하는 보폭. 오늘은 0.001 그대로, 심화에서 0.1 로 올려 발산을 봅니다"],
    ["과적합", "연습문제 답만 외운 학생처럼, 학습 데이터를 암기해버려 처음 보는 데이터에 오히려 약해지는 현상"],
    ["라벨 오염", "학습 데이터에 잘못 붙은 정답. 조금만 섞여도 검증 정확도가 떨어질 수 있습니다. 실험 B 가 이를 재현합니다"],
    ["도메인 시프트", "학습 데이터와 운영 데이터의 조건(조명·각도·배경)이 달라 성능이 떨어지는 현상"],
    "평가 · 판단",
    ["홀드아웃", "공부에 안 쓰고 따로 떼어 둔 시험지. 세부 ③ 에서 학생이 직접 고릅니다 (기본은 클래스마다 약 25%)"],
    ["검증 정확도", "홀드아웃으로 매긴 정확도. 훈련 정확도는 외운 문제 점수라 부풀 수 있어, 실력은 이 값으로 봅니다"],
    ["혼동행렬", "AI 성적표. 실제 정답과 AI 판단을 네 칸(TP/FP/FN/TN)으로 나눠 집계한 표"],
    ["정밀도(precision)", "병해라고 판정한 것 중 실제 병해였던 비율 = TP/(TP+FP)"],
    ["재현율(recall)", "실제 병해 중 AI 가 잡아낸 비율 = TP/(TP+FN). 정밀도의 짝꿍"],
    ["F1 점수", "정밀도와 재현율 둘 다 챙겼는지 보는 종합 점수. 2×정밀도×재현율 ÷ (정밀도+재현율)로 구하고, "
               "둘 중 하나가 0 이면 F1 도 0 입니다"],
    ["오탐(FP)", "병이 아닌데 병이라고 잘못 알린 것. 반대로 병인데 놓친 것은 누락(FN)"],
    ["신뢰도", "AI 가 자기 판단을 얼마나 확신하는지 나타내는 확률(%). 100% 는 없습니다"],
    ["판단보류", "확신이 부족하면 억지로 답하지 않고 모른다고 인정하는 것. 이 수업의 기준은 신뢰도 75% 입니다"],
    ["ROC 곡선", "판단 기준을 바꿔 가며 (판정한 비율, 판정한 것 중 정확도)를 점으로 찍어 이은 곡선. 대학에서 다시 만납니다"],
    "데이터베이스 · SQL",
    ["데이터베이스(DB)", "데이터를 표(테이블) 형태로 저장·관리하는 시스템"],
    ["Supabase", "실제 개발자들이 많이 쓰는 클라우드 데이터베이스. STEP 3 에서 진짜로 씁니다"],
    ["SQL", "데이터베이스에 말을 거는 표준 언어"],
    ["INSERT", "테이블에 새 데이터 한 줄(행)을 추가하는 명령"],
    ["UPDATE", "조건(where)에 맞는 행의 값을 바꾸는 명령. INSERT 가 새 줄 추가라면 UPDATE 는 있는 줄 고치기"],
    ["SELECT", "테이블에서 데이터를 읽어오는 명령. 이미 있는 값을 그대로 찾아보는 것"],
    ["IndexedDB", "브라우저 안의 작은 데이터베이스. STEP 2 에서 학습한 모델이 방 번호별로 저장되는 곳"],
    "보드 · IoT",
    ["IoT", "사물(센서·가전 등)이 인터넷에 연결되는 것(영어로는 Internet of Things)"],
    ["ESP32", "WiFi 가 내장된 손가락만 한 소형 컴퓨터. 간이 스마트팜 보드의 두뇌"],
    ["토양수분", "흙 속의 물기 비율(%). 실제 농업에서 관수를 판단하는 기준입니다. 공기 습도와는 다릅니다"],
    ["GPIO", "보드의 다리(핀)마다 붙은 번호(영어로는 범용 입출력, General Purpose Input/Output). "
             "핀의 역할은 번호가 아니라 배선이 정합니다"],
    ["PWM", "켜고 끄기를 1초에 수백 번 반복하며 그 비율로 밝기·세기를 조절하는 신호 방식"],
    ["액추에이터", "전기 신호로 실제 물리 동작을 만드는 장치(이 수업의 LED·환기팬·워터펌프)"],
    ["폴링", "일정 주기로 「새 값 있어?」 하고 물어보는 통신 방식. 보드는 약 3초마다 명령을 읽습니다. 값은 2초마다 보냅니다"],
    ["스냅샷", "카메라가 지금 이 순간을 찍은 사진 한 장(프레임)"],
    "코드 · 언어",
    ["자바스크립트", "웹 브라우저에서 실행되는 언어. 학습 설정 코드와 판정 코드가 이 언어입니다"],
    ["const", "값이 안 바뀌는 상자를 만드는 자바스크립트 문법. { } 로 여러 값을 묶고 문장 끝은 세미콜론"],
    ["변수", "값에 붙인 이름표. soil·hum·temp 처럼 오늘 만든 데이터가 이름으로 담겨 조건에 그대로 쓰입니다"],
    ["비교 연산자", "두 값을 비교해 참/거짓을 만드는 기호(<, >). 비교의 결과가 곧 조건이 됩니다"],
    ["함수 호출(괄호)", "이름 뒤에 괄호를 붙여 실행시키는 것. give_water() 라야 실행됩니다"],
    "시스템 설계",
    ["자동화 규칙", "「만약 ~이면, ~한다」로 조건과 행동을 묶은 것. 스마트팜 자동 제어의 기본 단위"],
    ["히스테리시스", "보일러 온도조절기처럼, 켜는 경계와 끄는 경계를 다르게 두어 경계 근처에서 껐다 켰다 반복(채터링)하지 않게 하는 설계"],
    ["쿨다운", "같은 동작을 너무 자주 반복하지 못하게 두는 최소 대기 시간. 실물 급수의 기준은 보드가 쥐고 있습니다. §8 「급수 대기가 세 가지 숫자로 보이는 이유」 참고"],
    ["fail-safe", "실패해도 안전한 쪽으로 동작하게 만드는 설계. 앱이 멈춰도 보드가 스스로 급수를 끝내는 것"],
    ["체험 모드", "실물 보드·카메라가 없거나 응답하지 않을 때 자동으로 바뀌는 화면. 슬라이더 등으로 같은 개념을 계속 연습하고, 수업은 멈추지 않습니다"],
    "결합 진단 · 생성형 AI",
    ["결합 진단(멀티모달)", "사진·센서 수치처럼 서로 다른 종류의 데이터를 합쳐 하나로 판단하는 것"],
    ["규칙 기반", "미리 정한 조건표로 판정. 같은 입력이면 항상 같은 답"],
    ["생성형 AI(LLM)", "사람처럼 문장을 만들어내는 AI(영어로는 대형 언어 모델, Large Language Model). 근거를 사람 말로 서술합니다"],
    ["환각", "AI 가 없는 사실을 그럴듯하게 지어내는 오류"],
    ["가드레일", "도로의 가드레일처럼, AI 가 넘지 않아야 할 안전선. 지켜야 할 규칙(지어내지 마라 등)을 미리 정해 두는 안전장치"],
    ["조기경보", "잎에 아직 증상이 없어도 흙 상태로 위험을 미리 알리는 것"],
]


def sec14(doc):
    h1(doc, 14, "부록 A: 용어 사전")
    note(doc, "쉬운 말을 앞에 두고 화면·코드에 실제로 찍히는 낱말은 뒤 괄호에 그대로 남겼습니다. "
              "이 낱말들이 화면에서 어디에 쓰이는지는 본문 각 절에서 다시 나옵니다.")
    glossary(doc, GLOSSARY)


def sec15(doc):
    h1(doc, 15, "부록 B: 함께 쓰는 인쇄물")
    table(doc, ["문서", "누구에게", "쓰는 법"], [
        ["스마트팜실습실_활동지.pdf", "학생 전원", "학생 수만큼 인쇄해 도입 때 배부. 심화(E-1~E-4) 기록란은 각 활동 안의 「한 걸음 더」 칸입니다. "
                                            "별도 기록지를 배부하지 않습니다. 마지막 쪽 활동 7 은 덱 46-a 의 열린 질문 Q1·Q2 답칸입니다(수업 마지막 3분)."],
        ["스마트팜실습실_활동지_답지.pdf", "교사", "학생 활동지와 문항 순서가 같고 각 문항 아래 붉은 글씨로 정답과 채점 포인트가 붙어 있습니다. 배부 금지."],
        ["스마트팜실습실_방배정표_인쇄용.pdf", "교사", "부록 D 와 같은 표. 수업 전 이름을 채워 인쇄해 둡니다."],
        ["deck/slides.dc.html", "프로젝터(정본)", "HTML 덱. 필수 46장+보강 15장=61장. 판서 슬라이드(14 학습 설정, 22·23·24 SQL, 27 판정 코드, 29~32 파이썬)는 학생이 보고 그대로 칩니다. 38장은 심화 학생 실습 자리입니다. 실행법은 deck/README.md."],
        ["deck/index.html (file://)", "프로젝터(폴백)", "서버가 안 뜨면 더블클릭으로 엽니다. 슬라이드는 그대로, 영상만 새 탭으로 열립니다. 인터넷이 막히면 영상 슬라이드 6장만 건너뜁니다. 예전 pptx 폴백은 없앴습니다."],
        ["스마트팜실습실_수업대본.md", "교사", "슬라이드마다 시계·멘트·발문이 그대로 적혀 있습니다. 수업 중에는 이 문서를 봅니다."],
    ], [5.4, 2.2, 10.2], bold_first=True)
    bullet(doc, "활동지와 답지는 한 소스에서 함께 만들어져 문항 순서가 항상 같습니다.")


def sec16(doc):
    h1(doc, 16, "부록 C: 학교생활기록부 참고 문구")
    note(doc, "교사 참고용 예시입니다. 그대로 옮겨 적지 말고 실제 관찰한 학생의 행동 사실에 맞게 수정해 씁니다.")
    unpack(doc, box="팁 상자", rows=[
        ["데이터 라벨링 · 학습 곡선",
         "스마트팜 AI 실습에서 잎 사진 견본을 직접 라벨링하고 브라우저 기반 전이학습으로 분류 모델을 학습시킴. 학습 곡선에서 loss 가 "
         "내려가고 accuracy 가 올라가는 이유를 반복 학습(epoch)과 연결해 설명하고, 학습에 쓰지 않은 홀드아웃 데이터로 성능을 평가해야 "
         "하는 이유와 과적합 가능성을 스스로 지적함."],
        ["실물 IoT 센서 · 데이터 해석",
         "실물 ESP32 스마트팜 보드 실습에서 온도·습도·토양수분의 실측 시계열 그래프를 관찰하고, 입김·급수 실험으로 만든 변화 구간을 "
         "근거로 물리 자극과 데이터 변화를 연결해 해석함. 센서의 잡음과 의미 있는 변화를 구분해 설명하는 등 데이터 해석 역량을 보임."],
        ["자동화 규칙 설계 · 실물 제어",
         "스마트팜 자동화 규칙 설계 활동에서 「토양수분이 40% 아래면 물 주기」처럼 서로 다른 데이터를 조건으로 삼는 조건·행동 규칙을 "
         "설계하고, 시뮬레이터와 실물 보드 연동으로 발동 여부를 검증함. 급수 시간 제한·재급수 대기 같은 안전장치가 필요한 이유를 "
         "설명하는 등 실제 시스템 관점의 사고를 보임."],
        ["SQL · 데이터베이스 탐구",
         "실물 스마트팜 보드 실습에서 데이터베이스 UPDATE 문을 직접 작성·실행해 보드의 LCD 표시와 GPIO 동작을 바꾸고, 문법 오류 "
         "메시지를 읽고 원인을 찾아 스스로 수정함. GPIO 탐구 활동에서 핀별 신호 전송과 관찰 결과를 근거로 보드의 배선을 추론하는 등 "
         "근거 기반의 탐구적 문제 해결 역량을 보임."],
    ])


def sec18(doc):
    h1(doc, 18, "부록 E: 심화 사다리 (전원 공통)")
    deflist(doc, [
        ["전원 공통", "빨리 끝낸 학생 전용이 아닙니다. 모두가 배우는 내용이 같고, 도달 속도만 다릅니다."],
        ["실습이 원칙", "판서로 설명하고 끝내지 않습니다. 아래 표의 ★ 항목은 앱에 전용 셀·미션이 있어 학생이 "
                     "직접 치고 앱에서 확인받습니다. 나머지는 앱 화면을 보며 활동지에 손으로 적습니다. "
                     "어느 쪽이든 학생이 하는 일이지, 듣기만 하는 시간이 아닙니다."],
        ["기록란", "활동지 각 활동 끝의 「한 걸음 더」 칸. 별도 기록지를 배부하지 않고, 특정 학생에게만 주는 개별 배부도 하지 않습니다."],
        ["소개 시점", "각 STEP 마무리에서 교사가 전원에게 한 줄씩 소개합니다 (§4 「심화는 별도 시간이 아닙니다」 표 참조)."],
        ["슬롯", "타임라인이 심화에 내주는 시간은 슬라이드 10(5분)·19(6분)·24(4분)·34(3분)와 "
              "슬라이드 38 학생 실습 10분, 합 28분입니다. 항목당 분이 아니라 슬롯당 분입니다. "
              "한 슬롯에 여러 항목이 들어 있으니 아래 표의 순서대로 위에서부터 합니다."],
        ["분은 실측이다", "★ 항목마다 정답 문자열 길이·강제 대기·기록량을 실제로 재서 잡은 값입니다. "
                    "슬롯을 심화에 맞춰 늘렸고 실험 ④ 몫도 따로 더했으므로 "
                    "자를 것을 미리 정해 둘 필요가 없습니다. "
                    "그 자리에서 끝내는 것이 목표입니다. 집에 가서 이어서 하게 두지 않습니다."],
        ["가장 비싼 곳", "슬라이드 19 의 지표 코드 셀 3개입니다. 120자를 「직렬로」 칩니다(앞 셀을 통과해야 다음이 열리고, "
                  "다른 셀에 있는 붙여넣기·슬라이더 구제가 여기만 없습니다). 느린 학생 104초, 셀마다 오류 한 번이면 "
                  "152초입니다. 이 셋을 먼저 하고 곡선 다섯 점·발산 실험으로 넘어갑니다."],
        ["정답 처리", "앱 셀은 정답을 알려주지 않고 처음 어긋난 지점만 짚습니다. 교사용 정답·해설은 각 항목 오른쪽 칸에 있습니다. "
                  "학생이 두세 번 스스로 고쳐 본 다음에 열어 줍니다."],
        ["§11 과의 관계", "심화 모듈(결합 진단, 슬라이드 35~40)도 이제 학생 실습입니다. 캡스톤 화면의 "
                      "「심화: 결합 진단」 미션 두 개가 그 자리입니다. 사다리 E-4 와 한 몸으로 진행합니다."],
    ])

    h2(doc, "E-1. STEP 1: 공공데이터를 해부하기",
       "연계: 컴퓨터네트워크 · 웹프로그래밍 · 슬라이드 10 안의 5분 슬롯. 위에서부터 합니다")
    ladder(doc, [
        ["원문 여섯 칸 해독", "2", "★ 「응답 원문 보기」를 열어 나머지 여섯 개를 활동지 표에 옮기고, 힌트 열의 영어 약자로 뜻을 찾아 적습니다",
         "PTY=강수형태(0이면 없음) · RN1=1시간 강수량(mm) · UUU=동서 바람(m/s) · VVV=남북 바람(m/s) · VEC=풍향(도, 270=서풍) · WSD=풍속(m/s)"],
        ["URL 해부", "2", "★ 실황 화면 아래 「한 걸음 더: 요청 URL 해부」 셀에 네 부위를 직접 칩니다.\n"
                        "① 프로토콜\n② 호스트\n③ 경로의 마지막 조각\n④ 쿼리스트링을 여는 글자\n「찾은 부위 4/4」가 되면 통과",
         "https / apis.data.go.kr / getUltraSrtNcst / ?. 대학에서는 이 형식을 REST API 라고 부릅니다. "
         "셀은 오답마다 어디가 어긋났는지만 짚습니다(호스트에 경로를 붙이면 「첫 슬래시 앞까지」라고 알려 줍니다)"],
        ["서버가 거절하는 법", "1", "★ 「응답 원문 보기」 맨 위의 「응답 상태 번호」를 읽고 활동지에 옮긴 뒤, "
                             "인증키가 틀리면 어떤 번호가 올지 적습니다",
         "오늘 화면에 뜨는 것은 200(성공). 401 인증 실패 · 404 없는 주소. 세 번호의 뜻이 맞으면 정답"],
        ["키를 왜 서버에 숨겼을까", "", "교사 발문 한 줄로 받습니다(별도 분 없음). 진짜 키를 학생 모두에게 나눠주면 그 순간이 유출입니다. 활동지에 한 줄로 씁니다",
         "「나눠주는 순간이 유출」과 「키는 서버에 보관」 두 가지가 들어가면 정답입니다(§6 연출 원리와 같은 내용)"],
    ])

    # 앞서 여기에 쪽나눔이 있었다 — 표를 새 쪽에서 시작시켜 LibreOffice 의 행 소실
    # 버그(cantSplit 행이 쪽 경계를 넘으면 통째로 사라진다)를 피하려던 것이다.
    # 이제 이 절에 표가 없으니 그 회피도 필요 없다.
    h2(doc, "E-2. STEP 2: 점수를 의심하기",
       "연계: 기계학습개론 · 확률과 통계 · 슬라이드 19 안의 6분 슬롯 (+17·14). 이 수업에서 가장 비싼 심화입니다")
    ladder(doc, [
        ["지표 코드 셀 3개", "3", "★ 평가 화면 아래 「한 걸음 더: 성적 지표 코드 셀 3개」에서 정밀도 → 재현율 → F1 을 차례로 직접 칩니다. "
                            "앞 셀을 통과해야 다음 셀이 열립니다. tp·fp·fn 은 내 혼동행렬 실측값이 주석으로 이미 떠 있습니다",
         "const precision = tp / (tp + fp); · const recall = tp / (tp + fn); · const f1 = 2 * precision * recall / (precision + recall);  "
         "셀은 값이 아니라 식의 형태를 봅니다. 통과하면 내 실측값으로 계산한 %가 뜹니다"],
        ["오탐과 놓침의 값", "", "교사 발문(별도 분 없음). 농장에서 오탐과 놓침 중 무엇이 더 비싼지 활동지에 한 줄로 논증합니다",
         "어느 쪽이든 근거가 성립하면 정답 (오탐=농약 낭비, 놓침=병 확산). 재현율 셀에서 「진짜 병 N장 중 M장을 찾아냈어요」를 본 직후가 제일 좋은 타이밍"],
        ["왜 평균이 아닐까", "", "교사 발문(별도 분 없음). F1 셀을 통과한 뒤, 산술평균으로 바꾸면 무엇이 달라질지 활동지에 적습니다",
         "산술평균은 한쪽이 0 이어도 높게 나옵니다. 「둘 다 좋아야 높다」가 요점"],
        ["판정 비율·정확도 곡선", "1.5", "★ ⑦ 슬라이더를 50·60·75·85·95% 로 놓고 다섯 점을 찍습니다 (활동지 ④ 표의 다섯 행과 같은 값)",
         "다섯 점이 매끈하지 않아도 정상(표본 8장). 기준↑ → 판정 비율↓·정확도↑ 경향을 읽으면 성공"],
        ["발산 실험", "1.5", "★ ④ 로 돌아가 learningRate 를 0.1 로 올려 재학습합니다. loss 가 큰 값에서 더 안 내려가고 검증 점수가 50%에 붙습니다",
         "실측(견본 24장·12회 반복): 곡선이 요동치는 게 아니라 두 번째 epoch 부터 평평해지고 검증이 50%에 고정됩니다. 「널뛴다」고 예고하면 학생이 자기 화면을 실패로 읽습니다. 보폭이 너무 커서 골짜기를 아예 건너뛴 것이라고 짚어 줍니다.\n반드시 정상 곡선을 한 번 본 뒤에 시킵니다(앱도 첫 학습 뒤에만 이 미션을 띄웁니다). 끝나면 0.001 로 되돌려 다시 학습하게 합니다 (STEP 4 가 이 모델을 씁니다)"],
        ["왜 12.5%p 씩 움직일까", "", "교사 발문(별도 분 없음). 시험이 8장이라 한 장이 12.5%p 입니다. 87.5% 와 75% 의 차이는 한 장 차이일 뿐입니다",
         "12.5 = 100÷8. 「한 장 차이로 점수가 계단식으로 움직인다」가 나오면 정답. 대학 통계의 신뢰구간으로 이어집니다"],
    ])

    h2(doc, "E-3. STEP 3: 데이터베이스와 보드의 속사정",
       "연계: 데이터베이스 · 임베디드시스템 · 슬라이드 24 안의 4분 슬롯 (+21·23). 30초 대기 두 번을 포함합니다")
    para(doc, "count(*) 조회: 실행하고 30초 뒤 다시 실행해 행이 몇 개 늘었는지 셉니다")
    code(doc, "select count(*) from public.sensor_readings where device_id = 'esp32-07';")
    ladder(doc, [
        ["INSERT 속도 실측", "4", "★ 위 count(*) 문장을 SQL 콘솔에 직접 쳐서 실행하고, 30초 뒤 한 번 더 실행합니다. "
                             "(나중 값 − 처음 값) ÷ 30 = 초당 INSERT 속도. 설정은 2초에 한 번(0.5/초)인데 실측이 더 느리다면 왜일까",
         "예) 11,300 → 11,310 이면 ≈ 0.33/초. 0.5/초보다 느린 것이 정상입니다. 이유에 「한 번에 한 가지 일(블로킹)」이 들어가면 정답"],
        ["표가 왜 두 개일까", "", "교사 발문 + 활동지 기록(별도 분 없음, 전용 셀이 없습니다). 화면의 sensor_readings(측정값이 쌓임)와 devices(현재 상태 한 줄) 두 표를 나란히 보고 차이를 적습니다",
         "쌓기(역사) vs 덮어쓰기(현재)의 대비가 나오면 정답. 정규화라는 용어 암기는 요구하지 않습니다"],
        ["폴링의 값", "", "교사 발문(별도 분 없음). 이 앱은 2초마다 「새 거 있어요?」라고 묻습니다. 두 방식의 이름(폴링·푸시)과, 서버가 먼저 알려주면 좋은 점 하나를 활동지에 적습니다. 복잡해지는 점(연결을 계속 붙들어야 합니다)은 교사가 말로 보탭니다",
         "푸시의 장점 = 즉시 알림·헛질문 없음. 복잡해지는 점 = 연결을 계속 유지해야 하고 서버가 「누가 듣고 있는지」를 관리해야 합니다"],
        ["GPIO 한 걸음 더", "", "교사 발문(별도 분 없음, 23장에서 한 줄로 짚고 옵니다). 오늘 핀은 켜짐/꺼짐 두 가지였습니다. 켜고 끄기를 1초에 수백 번 반복하며 비율을 조절하면 밝기를 바꿀 수 있습니다(PWM)",
         "개념만 다룹니다. 오늘 보드 펌웨어는 PWM 을 쓰지 않습니다"],
    ])

    h2(doc, "E-4. STEP 4 · 캡스톤: 시스템으로 보기",
       "연계: 소프트웨어공학 · 제어시스템 · 슬라이드 38 학생 실습 10분 + 슬라이드 34 안의 3분 슬롯 (+33)")
    ladder(doc, [
        ["결합 판정 두 개 만들기 (38장)", "7", "★ 캡스톤 규칙 셀에서 and 로 조건 두 개를 묶어 「심화: 결합 진단」 미션 두 개를 채웁니다.\n"
                              "① 젖은 흙 + 병해 의심 → 과습\n② 마른 흙 + 시든 잎 → 물부족\n「결합 규칙 2/2」가 되면 통과. "
                              "이것이 슬라이드 38 의 실습 지시입니다",
         "if soil > 60 and disease: notify() · if soil < 40 and wilting: give_water() (행동은 자유). "
         "미션 문장은 우리말만 줍니다. 변수 이름은 판서 표에서 학생이 옮겨 와야 합니다. "
         "and 없이 규칙 두 개로 나눠 만들면 어느 한쪽만 참이어도 실행되는 OR 이 된다는 점을 꼭 짚을 것"],
        ["채터링과 이중 경계 (38장)", "3", "★ 시뮬레이터 아래 「한 걸음 더: 채터링과 이중 경계」 칸에 켜는 경계·끄는 경계를 직접 넣습니다",
         "켜는 경계 < 끄는 경계면 통과(수치는 자유), 완충 구간이 3%p 미만이면 좁다고 되돌려 줍니다. "
         "통과하면 「N%에 켜고 M%에 꺼요. 그 사이 X%p가 완충 구간이에요」이 뜹니다. 보일러 온도 조절기가 쓰는 방법. "
         "34장에서 수치(40·45 같은 것)를 먼저 말하지 말 것. 학생이 여기서 채울 답입니다"],
        ["도메인 시프트 실험 (34장)", "2", "★ 같은 잎을 가까이·밝게 / 멀리·어둡게 찍어 신뢰도를 비교합니다 (활동 4 와 연결). "
                              "STEP 4 ③ 화면에서 촬영 직후 「한 걸음 더」 HOLD 상수 셀의 기준을 바꿔 "
                              "같은 사진의 판정이 어떻게 달라지는지도 함께 봅니다",
         "대체로 가까이·밝게가 높습니다(견본 촬영 조건과 비슷해서). 반대가 나와도 「조건이 달라지면 성능이 달라진다」를 확인했으면 성공."
         "\nHOLD 셀은 프리필된 숫자만 고치면 되고(예: 0.75 → 0.6) 이 화면 표시에만 적용됩니다. "
         "저장·채점 기준 75%와 STEP 2 ⑦ 의 threshold 는 그대로입니다"],
        ["안전장치 읽기 (34장)", "", "교사 발문(별도 분 없음). 펌프는 왜 앱이 아니라 보드가 스스로 멈출까 (4초 급수·60초 쿨다운·연동당 5회 상한·자가 리셋). 활동지에 적습니다",
         "「앱·인터넷이 죽어도 보드가 스스로 멈춘다」가 요점입니다. 이것을 fail-safe 라고 부릅니다"],
        ["전체 순환도", "", "활동지에서 마무리(별도 분 없음). 순환도 그림의 화살표마다 무엇이 흐르는지 점선 칸에 적습니다. 그림의 차례는 다음과 같습니다.\n① 보드\n② 데이터베이스\n③ 앱\n④ 모델\n⑤ 규칙\n⑥ 다시 보드",
         "측정값(INSERT) · 조회한 값(SELECT) · 사진 · 판정 · 명령. 낱말이 달라도 흐름의 종류가 맞으면 정답. 닫힌 고리까지 말하면 완전 정답"],
    ])


def sec17_room_sheet(doc):
    """부록 D — 한 쪽을 단독으로 쓴다. 이 쪽에서 방배정표 인쇄용 PDF 를 뽑는다.
    앞쪽 쪽 바꿈은 h1() 이, 뒤쪽은 다음 부록 E 의 h1() 이 연다(수동 page_break 를 두면 빈 쪽)."""
    h1(doc, 17, "부록 D: 좌석·방(=보드) 배정표")
    para(doc, "수업 전 학생 이름을 채워 인쇄해 두면 접속 4분의 방 선택이 빨라집니다. "
              "방 번호 = 보드 스티커 번호이므로, 접속 때 「책상 보드의 번호와 화면의 방 번호가 같은지」를 이 표로 대조합니다.",
         size=9, after=5)
    table(doc, ["방 번호 (= 보드)", "학생 이름", "PC 좌석", "비고 (보충 · 초기화 확인)"],
          [[f"{n:02d}", "", "", ""] for n in range(1, 16)],
          [3.2, 5.0, 3.0, 6.6], bold_first=True, min_h=0.85, grid=True)
    table(doc, None, [
        ["예비 보드", "esp32-16 (고장 교체용). 앱은 방 번호를 1~15만 허용하므로 16번 방으로는 접속할 수 없습니다. "
                      "고장 난 보드의 번호로 재플래시해 같은 방 번호로 이어갑니다."],
        ["교사 테스트 보드", "esp32-00 (수업 직전 리허설용). 학생 배정 금지."],
        ["견본 인증키 (칠판 게시용)", "________________________________  (공백 없이 16자 이상 아무 문자열)"],
    ], [4.4, 13.4], bold_first=True)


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
    """목차용 — 각 절 제목이 실제로 몇 쪽에 앉았는지 PDF 에서 읽는다."""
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
    ap.add_argument("--pdf", action="store_true", help="LibreOffice 로 PDF 까지 만든다")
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
        print("경고: LibreOffice 가 없어 목차 쪽수를 비워 둡니다.", file=sys.stderr)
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
