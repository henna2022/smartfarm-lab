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

부록 D(방배정표)는 배정 행과 안내를 두 쪽에 균형 있게 나눈다. `스마트팜실습실_방배정표_인쇄용.pdf`
를 이 부록에서 뽑기 때문에, 본문을 고쳐 쪽이 밀리면 그 PDF 도 다시 추출해야 한다.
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
    p.paragraph_format.space_before = Pt(0)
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
        elif name == "cap/cap-wizard.png":
            # §3은 주의 상자와 한 쪽에 배치한다. ①~④ 식별용 캡처의 폭은 호출부를 따른다.
            display_width = min(width, WIDE)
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
    """kind: 'warn'(주의·안전) | 'tip'(교사 참고·연출 원리). 옛 호출부는 color 로 고른다."""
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
    여백 있는 본문으로 내린다. 「무엇을」·「교사용 정답」은 실제로 나란한 열이 아니라 위아래로
    쌓이므로, 열 이름을 얹는 colhead 는 없앴다(안 쓰이는 열 위치를 가리키는 표시였다).
    나열이 긴 정답은 구분자 자리에서 미리 줄을 갈라, 좁은 자리에서 숫자·식별자가
    줄 끝에 걸리지 않게 한다(줄 끝 구분자는 줄바꿈으로 대체한다)."""
    for act, mins, what, ans in rows:
        p = doc.add_paragraph(style="Heading 3")
        p.paragraph_format.tab_stops.add_tab_stop(Cm(MIN_TAB), WD_TAB_ALIGNMENT.LEFT)
        _run_font(p.add_run(act))
        if mins:
            p.add_run("\t")                      # 분은 열 이름 「분」 바로 아래에 세운다
            chip = p.add_run(f" {mins}분 ")
            chip.font.size = Pt(SMALL_PT)
            chip.font.bold = True
            chip.font.color.rgb = G1
            _run_font(chip)
            _rPr_shade(chip, G5_HEX)
        description = para(doc, what, after=10)
        description.paragraph_format.keep_with_next = True
        description.paragraph_format.keep_together = True
        parts = ans.split(sep)
        if len(parts) >= split_min:
            ans = "\n".join(parts)
        answer = para(doc, ans, indent=0.4, before=6, after=14)
        answer.paragraph_format.line_spacing = Pt(19)
        answer.paragraph_format.keep_together = True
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
            # 마지막 본문 행 하나만 다음 쪽으로 떨어지는 것을 막는다.
            # 표 전체를 묶지 않아 긴 표의 정상적인 쪽 나눔은 유지한다.
            if keep_together:
                for p in c.paragraphs:
                    p.paragraph_format.keep_with_next = ri < len(t.rows) - 1
            elif len(body) >= 2 and ri == len(t.rows) - 2:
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
    """60쪽 시안의 짧은 끝 쪽을 앞의 관련 소절과 함께 배치한다.

    쪽 번호 대신 절 번호와 기존 소제목을 기준으로 잡아 목차 갱신과 독립시킨다.
    본문 행간과 칸 여백을 줄이지 않고, 기존 순서에서 소절 시작만 옮긴다.
    실제 점유율과 총 쪽수는 다음 LibreOffice 렌더에서 확인한다.
    """
    starts = {
        2: {"2022 개정 교육과정 연계 (참고)"},
        6: {"자주 나오는 질문"},
        9: {"학생이 치는 것: 판정 코드 두 줄"},
        12: {"대학 연계 · 진로 (슬라이드 44~46 · 보강 46-a)"},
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
        "「오늘 농장 요약」", "다시(내 사진 재촬영)", "안 보임", "ROBOT-SCIENCE",
        "cd firmware", "_활동지_답지.pdf", "_방배정표_인쇄용.pdf", "세 언어", "⑥·⑦ 실험",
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
         "공공데이터·AI 비전·IoT 센서·카메라를 차례로 연결하고, 캡스톤에서 학생이 쓴 파이썬 if 규칙으로 책상 위 펌프 작동"],
        ["이 문서는", "준비 · 구조 · 문제 해결의 기준표"],
        ["읽는 멘트는", "「수업대본」(docs/스마트팜실습실_수업대본.md)"],
        ["학생이 채우는 칸은", "「활동지」. 도입 때 전원 배부"],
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
        ["수업 진행 교사", "1~2절 · 3절 중 교사 몫 · 4~13절 · 부록 A~E"],
        ["기술 담당자(서버 · 데이터베이스)",
         "3절 「기술 담당자가 할 일」 · 12절 「수업 후 체크」 · 13절 「기술 담당자에게 넘길 것」"],
    ], [5.6, 11.6], bold_first=True)
    note(doc, "「이 묶음은 기술 담당자가 합니다」가 붙은 곳은 수업 진행 교사가 건너뜁니다. 낱말 뜻은 부록 A 에 있습니다.")


# ───────────────────────────────────────────────── 본문
def sec1(doc):
    h1(doc, 1, "수업 한눈에")
    deflist(doc, [
        ["수업명", "스마트팜 실습실: 나만의 스마트팜 앱으로 진짜 보드까지 움직이기"],
        ["대상·인원", "고등학생 00명 · 1인 1PC + 1인 1보드"],
        ["장소", "컴퓨터실(학생 PC 00대 + 교사 PC 1대 + 프로젝터)"],
        ["책상마다", "간이 스마트팜 보드(esp32-01~15) · NC-150 USB 웹캠 · 펌프 호스와 물통 · 견본 잎 인쇄물"],
        ["여분 보드", "esp32-16 예비(고장 교체용) · esp32-00 교사 테스트(학생 배정 금지)"],
        ["실습 URL", "https://doctor-green-edu.vercel.app"],
        ["앱 아이콘", "바탕화면 「스마트팜 실습실」(전날 PC마다 설치, §3)"],
        ["네트워크", "과학관 WiFi ROBOT-SCIENCE (2.4GHz) · 인터넷 필수"],
        ["브라우저", "크롬 최신 버전 · 시크릿 모드 금지(STEP 2 모델을 브라우저에 저장)"],
        ["기기 환경", "PC 전용(태블릿·스마트폰은 화면이 깨짐) · 웹캠은 PC 에 USB 연결"],
        ["제작", "서울로봇인공지능과학관 이주원"],
    ], mono=("실습 URL",))

    h2(doc, "수업 구조")
    table(doc, None, [
        ["방 번호", "= 책상 위 보드의 스티커 번호. 접속 때 가장 먼저 대조"],
        ["진행도", "STEP 통과마다 허브 카드가 「연결됨」(x/4). 4/4 에서 「캡스톤 시작」 열림"],
        ["화면", "STEP마다 한 화면에 한 단계(위저드). 하단 ‹ 이전 / 다음 › 으로 이동"],
        ["단계 수", "STEP 1 = 3 · STEP 2 = 9(딸기 익음 모드 8) · STEP 3 = 실물 6 / 체험 4 · STEP 4 = 3"],
        ["이어보기", "단계 위치는 방별 저장. 새로고침해도 이어짐"],
        ["폴백", "실물이 응답하지 않으면 각 STEP 이 체험 모드로 자동 전환"],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "journey.png", caption="구간과 분은 4절 기본판 표와 같습니다.")
    figure(doc, "cap/cap-hub-progress.png", width=11, label="허브 진행도",
           caption="① 진행도(x/4).")
    figure(doc, "cap/cap-hub-top.png", width=13, label="허브 화면 위쪽",
           caption="③ 「선생님 확인」 버튼\n④ 언어 토글.")
    figure(doc, "cap/cap-hub-steps.png", width=13, label="허브 STEP 카드",
           caption="② STEP 카드. 미연결은 회색, 연결됨은 초록.")
    figure(doc, "cap/cap-hub-bottom.png", width=11, label="허브 화면 아래쪽",
           caption="⑤ 「↺ 이 방 초기화 (처음부터 다시)」\n⑥ 「방별 리더보드 (선생님용) ↗」 링크(§7).")

    h2(doc, "데이터가 오가는 길")
    figure(doc, "dataflow.png", caption="STEP 3(§8)에서 학생이 이 순환을 직접 조작합니다.")

    h2(doc, "책상 위 구성")
    figure(doc, "desk.png", caption="방 번호 = 보드 스티커 번호. 자리 배치는 부록 D.")


def sec2(doc):
    h1(doc, 2, "학습 목표 · 교육과정 연계")
    table(doc, ["영역", "도달 목표"], [
        ["공공데이터 API", "data.go.kr 인증키로 기상청 초단기실황을 호출해 내 위치의 실제 날씨 수신"],
        ["AI 비전", "라벨링 · 홀드아웃 · 전이학습 · 평가를 브라우저 안 실제 학습으로 수행하고 곡선 해석"],
        ["정직한 평가", "검증(홀드아웃) 정확도로 실력 판단. 데이터 축소·라벨 오염·판단보류 기준 실험으로 변화 비교"],
        ["IoT 센서", "ESP32 가 몇 초마다 보내는 값이 입김·급수로 실제 변하는 것 관찰"],
        ["SQL · 데이터베이스", "update·select 문을 직접 쓰고 오류를 스스로 수정. 모든 데이터가 INSERT 로 쌓이는 구조 이해"],
        ["피지컬 컴퓨팅", "GPIO 신호로 배선 추리. 앱 버튼 → 데이터베이스 → 보드 → 실물 동작의 경로 설명"],
        ["카메라 + AI", "웹캠으로 찍은 실물 잎을 내가 학습시킨 모델이 판정"],
        ["조건문", "파이썬 if 조건: 행동() 한 줄로 실물 기계 제어"],
        ["보안 기초", "인증키는 비밀번호와 같고 원격 제어에는 권한 관리가 필요함을 이해"],
    ], [3.2, 14.6], bold_first=True)

    h2(doc, "2022 개정 교육과정 연계 (참고)",
       "과목·영역 수준의 참고 매핑입니다. 성취기준 코드는 NCIC 최신 고시로 확인합니다.")
    table(doc, ["과목 · 영역", "연계 요소"], [
        ["정보: 인공지능·데이터", "STEP 2 라벨링·전이학습·epoch·loss/accuracy, 홀드아웃 평가·오탐·과적합, 데이터 품질·판단보류 실험"],
        ["인공지능 기초", "STEP 2, 심화 모듈(판단보류·가드레일·AI 윤리)"],
        ["정보: 디지털 문화(정보보호)", "인증키 보안, 원격 제어와 권한, 내 보드만 바꾸도록 제한한 SQL"],
        ["정보: 컴퓨팅 시스템(피지컬)", "STEP 3 센서 입력·액추에이터 출력, GPIO 탐구"],
        ["정보: 데이터(저장·관리)", "STEP 3 SQL 작성·실행, 클라우드 데이터베이스, INSERT 로 쌓이는 측정값"],
        ["정보: 알고리즘과 프로그래밍", "캡스톤 자동화 규칙(조건 → 행동)의 설계·시뮬레이션·실물 검증"],
        ["수학: 확률과 통계", "혼동행렬·정밀도(실측 데이터)"],
        ["데이터 과학 (진로 선택)", "STEP 3 시계열 그래프 해석, 혼동행렬·정밀도"],
        ["기술·가정: 농업 생명과학", "전체 시스템, 실물 IoT 센서·급수 자동화 규칙"],
        ["진로와 직업", "마무리 진로 연계(슬라이드 44·45)"],
    ], [5.0, 12.8], bold_first=True)


def sec3(doc):
    h1(doc, 3, "사전 준비 체크리스트")
    figure(doc, "prep.png")
    h2(doc, "수업 전날 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "보드 16대 배치·전원", "배정표대로 켜고 LCD 확인. esp32-NN 표시 뒤 1행 RAIM Smart Farm · 2행 T:24C H:55%"],
        ["□", "펌프 급수 라인", "호스는 물통에, 출수 쪽은 화분에 고정. 기판 위로 지나지 않게"],
        ["□", "토양수분 프로브 확인", "두 날이 흙에 꽂혔는지 확인. 빠지면 0% 고정(캡스톤 40% 규칙 상시 발동, STEP 3 ④ 비교 불가). 리허설 때 물을 조금 주고 값 상승 확인"],
        ["□", "NC-150 웹캠 연결", "PC마다 연결, 크롬 카메라 권한 허용 (STEP 2 캡처·STEP 4 촬영)"],
        ["□", "브라우저 저장 점검", "시크릿 모드 금지, 쿠키·사이트 데이터 허용. STEP 2 모델을 IndexedDB 에 저장"],
        ["□", "위치 권한", "허용 권장. 거부해도 5개 지역 버튼으로 실제 호출"],
        ["□", "앱 설치 · 접속 테스트", "학생 PC 전부 + 교사 PC. 크롬 주소창 오른쪽 설치 아이콘(또는 메뉴 → 저장 및 공유 → 페이지를 앱으로 설치). 인터넷 필요"],
        ["□", "좌석·방 배정표 작성", "부록 D. 방 번호 = 보드 스티커 번호"],
        ["□", "인쇄물 준비", "활동지(학생 수) · 답지(교사용) · 방배정표 · 견본 잎(건강·병해 각 1장 이상, 책상마다)"],
    ], [0.8, 4.6, 12.4], check_col=0)

    h2(doc, "기술 담당자가 할 일")
    note(doc, "이 묶음은 기술 담당자가 합니다.")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "(전날) 교육용 Supabase 깨우기", "무료 플랜은 1주 미사용 시 일시정지. 대시보드 접속 후 보드 1대로 측정값 저장 리허설"],
        ["□", "(전날) migration-003 실행 (필수)", "supabase/migration-003-explore.sql. 없으면 LCD 이름·GPIO 탐구·리더보드 잠김"],
        ["□", "(전날) migration-004 실행 (권장)", "supabase/migration-004-integrity.sql. 값 안전장치·리더보드 트리거. 서비스 키 없이 004만 걸면 /teacher 초기화가 리더보드를 못 비움"],
        ["□", "(전날) migration-007 실행 (필수 · 1분)", "supabase/migration-007-readings-throttle.sql. 보드당 측정값 최소 간격 1초. 미적용 시 무료 용량 소진으로 반 전체 STEP 3 정지 위험"],
        ["□", "(전날) migration-006 (권장) · 005 (선택)", "남의 방 보드·리더보드 조작 차단. 순서: ① 서비스 키 등록 ② 재배포 ③ SQL. 어기면 제어 버튼과 「새 기록」이 오류창 없이 먹통. 수업 뒤로 미뤄도 됨"],
        ["□", "(전날) 종합 점검 원커맨드", "실습실 저장소에서 npm run preflight (배포 상태·e2e 스모크·접근성)"],
        ["□", "(수업 직전) 실제 데이터베이스 비우기",
         "truncate sensor_readings;  ·  truncate room_scores;  ·  devices 의 led_on·fan_on·pump_on 을 false, "
         "lcd_name·probe_pin 을 null 로(남은 명령은 수업 시작과 함께 실행됨)"],
        ["□", "(전날) 테스트 모드·초기화 비밀번호 전달", "교사는 이 값을 문서에 적지 않고 수업 중에만 사용"],
    ], [0.8, 5.2, 11.8], check_col=0)

    h2(doc, "수업 직전 · 선생님이 할 일")
    table(doc, ["□", "할 일", "확인 포인트"], [
        ["□", "교사 보드로 리허설", "esp32-00 으로 LED·환기팬·급수 1회. 펌프 호스가 물통에 잠겼는지 함께 확인"],
        ["□", "테스트 모드 익혀 두기",
         "/teacher 「이 PC 정리 (선생님용)」의 「테스트 모드 켜기」(비밀번호는 기술 담당자에게, 학생 화면에는 스위치가 없음). 켜면 모든 잠금 해제, PC 전체 적용, 위쪽에 노란 띠 「이 PC 는 테스트 모드예요」.\n"
         "끄기: 띠의 「테스트 모드 끄기」 · 「이 방 초기화 (처음부터 다시)」 · /teacher 「모든 방 초기화 (선생님용)」. "
         "캡스톤을 바로 열 때는 /teacher 에서 켠 뒤 허브 진행률 아래 「캡스톤 시작 →」"],
        ["□", "판서 슬라이드 점검", "14 · 22·23·24 · 27 · 29~32. 뒷자리에서 따옴표·세미콜론·콜론·괄호가 읽히는지 프로젝터로 확인"],
        ["□", "학생 초기화 안내 준비", "도입에서 각자 「이 방 초기화」(§5)"],
    ], [0.8, 4.6, 12.4], check_col=0)
    h3(doc, "테스트 모드: 정답 채우기로 리허설하기")
    bullet(doc, "노란 띠의 「정답 채우기」는 코드 칸만 채웁니다(새로고침하면 다시).")
    bullet(doc, "실행·확인·저장·추가 버튼은 직접 누릅니다.")
    bullet(doc, "「채운 정답 지우기」·「테스트 모드 끄기」는 채운 칸과 그 규칙만 지우고 직접 친 규칙은 남깁니다.")
    warning = callout(doc, "주의: 채운 칸도 실물 보드를 움직입니다", kind="warn",
            text="· LCD 이름 칸은 LCD 에 TEST 를 띄웁니다.\n"
                 "· GPIO 칸은 18번 LED 를 깜빡입니다.\n"
                 "· 리허설 뒤 TEST 는 STEP 3 「이름 지우기 (버튼)」로 지웁니다.\n"
                 "· 캡스톤 실물 연동을 켠 채 규칙을 추가하면 10초 안에 실물이 움직입니다.\n"
                 "· 흙에 꽂지 않은 토양수분 센서는 0% 라 물 주기 규칙이 바로 발동합니다.")
    warning.paragraph_format.keep_with_next = True
    figure(doc, "cap/cap-wizard.png", width=12.5, label="STEP 화면 위쪽 (체험 모드)",
           caption="① 단계 표시줄\n② 「테스트 모드」 버튼\n③ 다음 버튼과 잠긴 이유 한 줄\n④ 체험 모드 배너.")

    # 운영 특성 표와 짧은 확인 화면 두 장은 다음 쪽에서 함께 시작한다.
    h2(doc, "알아두면 좋은 운영 특성").paragraph_format.page_break_before = True
    table(doc, None, [
        ["진행 확인", "학생 진행은 각 PC 브라우저에만 저장(교사 화면에 안 보임). 허브 「선생님 확인」 → 방 번호·진행 코드 전체화면. "
                    "예) R07-W1Y1S0C0 = 7번 방, W/Y/S/C = 날씨/AI/센서/카메라, 1 완료·0 미완"],
        ["영어 수업 (선택)", "언어 토글 또는 주소 뒤 ?lang=en. PC별 기억, 마무리 퀴즈까지 영어. 만든 규칙·진단 기록은 유지"],
        ["위치 개인정보", "위경도는 격자 좌표 변환·지역 이름 표시에만 쓰고 저장하지 않음. weather_cache 에는 지역명·기온·하늘 상태만. 학부모 문의 시 이 내용으로 안내"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "cap/cap-check-room.png", width=8, label="선생님 확인 화면 · 방 번호",
           caption="① 방 번호.")
    figure(doc, "cap/cap-check-code.png", width=8, label="선생님 확인 화면 · 진행 코드",
           caption="② 진행 코드(예 R07-W1Y1S0C0).")


def sec4(doc):
    h1(doc, 4, "수업 타임라인")
    para(doc, "기본판(162분)을 기준으로 두고 회차 시간에 맞춰 2시간판(120분)·3시간판(180분)을 고릅니다. "
              "판별 진행은 수업대본 「오늘의 시간 배분」 절을 따릅니다.")
    table(doc, ["구간", "슬라이드", "기본", "2시간", "3시간"], [
        ["도입·접속", "1–5", "10", "8", "10"],
        ["STEP 1: 공공데이터 날씨", "6–10", "14", "10", "14"],
        ["STEP 2: AI 비전 학습", "11–19-a", "47", "38", "47"],
        ["휴식 (STEP 2 직후)", "", "0", "0", "7"],
        ["STEP 3: IoT 센서·SQL", "20–24", "27", "20", "27"],
        ["STEP 4: 실물 카메라", "25–27", "7", "6", "7"],
        ["파이썬·캡스톤 (연결 확인 + 미니 강의 + 규칙 코딩)", "28–33", "15", "13", "15"],
        ["실물 연동", "34", "7", "3", "7"],
        ["심화 모듈", "35–40", "20", "12", "20"],
        ["딸기 익음 확장 (STEP 2 화면, 심화 모듈 뒤)", "40-a", "0", "2 (시연)", "12"],
        ["퀴즈·진로 (복습 퀴즈 + 마무리 퀴즈 + 진로·인사)", "41–46", "11", "7", "11"],
        ["윤리 질문 (보강 46-a, 혼자 적기)", "46-a", "0", "0", "3"],
        ["예비", "", "4", "1", "0"],
        ["합계", "", "162", "120", "180"],
    ], [9.4, 2.4, 1.8, 2.4, 1.8], bold_first=True, num_cols=(1, 2, 3, 4))

    h2(doc, "기본판 세부 (162분)", "구간별 권장 배분입니다. 크게 밀릴 때만 컷 리스트를 씁니다.")
    table(doc, ["구간", "슬라이드", "분"], [
        ["도입", "1–4", "6"],
        ["접속·방 선택", "5", "4"],
        ["STEP 1: 공공데이터 날씨", "6–10", "14"],
        ["STEP 2: AI 비전 학습 (수업의 핵심)", "11–19-a", "47"],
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
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)

    h2(doc, "심화 슬롯 (다섯 곳 · 합 31분)",
       "각 STEP 마지막 슬라이드 시간 안에서 전원이 합니다. 분은 슬롯 단위 계산치이며 기본판·3시간판에서 줄이지 않습니다. "
       "부록 E 순서대로 하고, 못 한 아래 항목은 남깁니다(집으로 미루지 않음).")
    table(doc, ["슬롯", "분", "무엇을 (★ = 앱 전용 셀)", "활동지"], [
        ["슬라이드 10", "5", "★ 응답 원문 나머지 여섯 칸 · ★ 요청 URL 네 부위 · ★ 응답 상태 번호 · 키를 서버에 숨긴 이유(발문)", "활동 1"],
        ["슬라이드 19 (+17·14)", "9", "★ 지표 코드 셀 3개(정밀도 → 재현율 → F1) · ★ 곡선 다섯 점 · 비용으로 기준 고르기 · "
                            "★ learningRate 0.1 발산 · 점수의 오차 범위 · 오탐과 놓침·평균이 아닌 이유(발문)", "활동 2"],
        ["슬라이드 24 (+21·23)", "4", "★ count(*) 두 번으로 저장 속도 · 표가 두 개인 이유 · 폴링과 푸시 · PWM(발문)", "활동 3"],
        ["슬라이드 34 (+33)", "3", "★ 촬영 조건 비교와 HOLD 기준 재판정 · fail-safe(발문)", "활동 5"],
        ["슬라이드 38", "10", "★ 결합 진단 미션 두 개(and) 7분 · ★ 채터링과 이중 경계 3분", "활동 6"],
    ], [3.4, 1.4, 10.4, 2.6], bold_first=True, num_cols=(1,), roomy=True)

    h2(doc, "시간이 밀릴 때는 이 순서로 자릅니다",
       "기본판·3시간판용입니다. 설명 블록은 자르지 않습니다. 각 카드는 그 구간 안에서만 씁니다.")
    table(doc, ["순서", "무엇을", "회수", "어느 구간에서"], [
        ["1", "STEP 2 실험 B(라벨 오염)를 교사 프로젝터 단체 시연 1회로", "2분", "STEP 2 안에서"],
        ["2", "GPIO 23번(펌프)을 교사 보드 esp32-00 으로 단체 시연", "2분", "STEP 3 안에서"],
        ["3", "STEP 4 촬영 3회 → 2회 (가까이·밝게 / 멀리·어둡게는 유지)", "1분", "STEP 4 안에서"],
        ["4", "캡스톤 목표를 규칙 3개 → 2개", "1.5분", "캡스톤 안에서"],
        ["5", "심화 모듈 설명만 압축(36·37장 붙여 읽기, 39·40장 한 문장씩). 학생 실습 10분은 유지", "4분", "심화 모듈 안에서"],
        ["6", "(최후) 실물 연동 시연을 각자 보드 → 교사 보드 단체 시연으로", "3분", "실물 연동 안에서"],
    ], [1.4, 10.6, 1.8, 4.0])
    table(doc, None, [
        ["회수량", "1~5번 10.5분 · 6번까지 13.5분 · 예비 4분 포함 최대 17.5분"],
        ["점검", "STEP 2 종료 · STEP 3 종료 두 번. 밀려 있으면 그 자리에서 발동"],
        ["자르지 않는 것", "각 STEP 「한 걸음 더」 슬롯. 시간이 끝나면 못 채운 학생도 넘어감(앱도 잠그지 않음)"],
    ], [3.4, 14.4], bold_first=True)

    h2(doc, "2시간판 (120분): 처음부터 줄이는 곳",
       "「설명 블록」「한 걸음 더」「38장 실습 10분」 보존 규칙이 적용되지 않습니다. 줄인 활동지 칸은 비워 둡니다. "
       "컷 리스트 1~6번이 이미 들어 있어 여유는 예비 1분뿐입니다.")
    table(doc, ["구간 (기본 → 2시간)", "줄이는 법"], [
        ["도입·접속 (10 → 8)", "2장 영상 생략, 활동지 사전 배치"],
        ["STEP 1 (14 → 10)", "인증키 사전 과제(없으면 칠판 견본 키), URL 해부는 칠판 발문 1분"],
        ["STEP 2 (47 → 38)", "실험 ④·B 교사 시연, 지표 셀은 정밀도만, 비용 생략, 오차 범위는 칠판 ± 1 ÷ √24 ≈ ±20%p 발문. 19-a 유지"],
        ["STEP 3 (27 → 20)", "GPIO 학생 18번 1핀 + 교사 보드 4핀 시연(기록·채점은 각자), count(*) 생략"],
        ["STEP 4 (7 → 6)", "촬영 2회 (가까이·밝게 / 멀리·어둡게)"],
        ["파이썬·캡스톤 (15 → 13)", "규칙 2개(둘 다 코드 셀)"],
        ["실물 연동 (7 → 3)", "교사 보드 단체 시연, 「한 걸음 더」는 fail-safe 발문만"],
        ["심화 모듈 (20 → 12)", "설명 3 + 미션 ① 실습 7 + 마무리 2, 이중 경계 생략"],
        ["딸기 익음 (0 → 2)", "교사 시연(미리 교사 PC 에서 익음 모드 학습), ⑧ 「익음 정도 약 n%」만 표시"],
        ["퀴즈·진로 (11 → 7)", "구두 복습 퀴즈·46-a 생략, 44·45장 한 문장씩"],
    ], [4.6, 13.2], bold_first=True, roomy=True)

    h2(doc, "3시간판 (180분): 더하는 곳", "기본판 규칙·컷 리스트가 그대로 적용됩니다. 예비가 없으니 모자라면 익음 확장을 교사 시연 2분으로 바꿉니다.")
    table(doc, ["무엇을", "자리와 진행", "분"], [
        ["휴식", "STEP 2 직후(19-a장 다음)", "7"],
        ["딸기 익음 확장", "심화 모듈 뒤(모드 전환 시 STEP 2 기록·저장 모델이 바뀜). 자리마다 「딸기 익음 사진」 인쇄물(부록 B). 진행은 수업대본 「딸기 익음 확장」", "12"],
        ["윤리 질문 (보강 46-a)", "46장 인사 뒤. 각자 활동지 활동 7 에 기록", "3"],
    ], [4.2, 12.0, 1.6], bold_first=True, num_cols=(2,), roomy=True, keep_together=True)
    bullet(doc, "익음 정도(%) = 덜 익음 확률 × 0 + 반쯤 익음 확률 × 50 + 다 익음 확률 × 100. 신뢰도(고른 단계를 얼마나 확신하는지)와 다른 숫자입니다.")


def sec5(doc):
    h1(doc, 5, "도입 · 접속·방 선택")
    h2(doc, "도입 (6분, 슬라이드 1~4)", "멘트는 수업대본 슬라이드 1~4.")
    table(doc, ["분", "무엇을", "요점"], [
        ["2", "동기 유발", "보드 부품 소개. 아직 만지지 않고 펌프 호스·물통 위치만 확인"],
        ["2", "수업 구조 안내", "STEP 통과 → 카드 「연결됨」, 4/4 → 캡스톤에서 내 규칙이 실물 제어"],
        ["2", "화면 구성 · 셀프체크", "활동지 전원 배부. O/X 3문항(정답 비공개, 마무리 퀴즈 뒤 비교), 「오늘의 지도」 상자 작성"],
    ], [1.2, 3.6, 13.0])

    h2(doc, "접속·방 선택 (4분, 슬라이드 5)")
    table(doc, None, [
        ["접속", "바탕화면 「스마트팜 실습실」. 아이콘이 없으면 크롬에서 doctor-green-edu.vercel.app"],
        ["방 선택", "자기 방 번호를 한 번 누름. PC에 고정되고 학생 화면에는 변경 버튼 없음"],
        ["가장 중요한 확인", "방 번호 = 보드 스티커 번호. 틀리면 옆 보드를 원격 조종"],
        ["잘못 골랐을 때", "§13 「방 번호를 잘못 선택함」"],
        ["초기화", "「이 방 초기화 (처음부터 다시)」 1회. 인증키도 지워지고 방 선택 화면으로 돌아가므로 방 번호 다시 선택"],
        ["건드리지 말 것", "/teacher 화면의 「(선생님용)」 버튼. 잘못 누르면 그 PC 진행이 지워질 수 있음"],
        ["인증키", "STEP 1 에서 학생이 입력. 발급은 즉시, 기상청 반영은 최대 1시간이라 사전 과제 권장"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "room.png", caption="슬라이드 5에서 학생이 이 대조를 직접 합니다.")
    figure(doc, "cap/cap-room.png", width=9, label="첫 진입 방 선택 화면",
           caption="① 방 번호 버튼\n② 한 번 고르면 고정된다는 안내.")


def sec6(doc):
    h1(doc, 6, "STEP 1: 공공데이터 날씨 연결")
    deflist(doc, [
        ["시간", "14분 · 슬라이드 6~10"],
        ["목표", ".env.local 한 줄을 직접 만들어 잠긴 날씨 기능을 열고, 기상청 초단기실황 실제 날씨가 weather_cache 에 쌓이는 것 관찰"],
        ["세부 단계", "① 인증키 발급받기\n② .env.local 파일 만들기\n③ 진짜 날씨 받아오기"],
        ["다음 버튼 잠금", "② 에서 한 줄 저장 → ③ 열림"],
        ["완료 조건", "실제 날씨 카드 표시 → 진행도 1/4"],
    ], tint=True)

    h2(doc, "진행", "멘트·짚을 것·오류 문구는 수업대본 슬라이드 6~10.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["6", "0.5", "STEP 01 표지"],
        ["7", "1.5", "열쇠 개념: 공공데이터 · data.go.kr · 인증키"],
        ["7-a", "1", "(보강, 키를 받아 온 반은 생략) data.go.kr 발급 화면 따라가기. 오늘은 견본 키"],
        ["8", "3.5", "세부 ①②: 읽기 전용 weather.js 에서 이름 찾기 → .env.local 한 줄 타이핑·저장"],
        ["9", "2", "세부 ③: 「내 위치 날씨 가져오기」 → 위치 권한 허용 → 날씨 카드, weather_cache INSERT"],
        ["10", "6.5", "관찰 1.5 + 한 걸음 더 5: 「응답 원문 보기」의 T1H·REH 를 활동지 활동 1 에 기록, URL 해부 셀·응답 상태 번호"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것")
    note(doc, "함께 읽는 줄 (읽기 전용 weather.js)")
    code(doc, "const serviceKey = process.env.KMA_SERVICE_KEY;")
    note(doc, "학생이 .env.local 창에 만드는 한 줄. 이름은 직접 치고 값은 붙여넣습니다(칠판 견본 키를 쓰는 반은 값도 직접)")
    code(doc, "KMA_SERVICE_KEY=<인증키>")
    note(doc, "검사 기준은 대문자·밑줄·등호 양옆 공백·따옴표·세미콜론까지 엄격합니다. 저장되면 약 1초 뒤 「.env.local 저장됨 · N번 방」")

    callout(doc, "오류는 학생이 읽고 고친다 (STEP 1~4·캡스톤 공통 규칙)",
            "교사가 정답을 불러 주지 않습니다.\n① 오류 문구를 소리 내어 읽게 합니다.\n② 스스로 고칠 때까지 기다립니다.\n"
            "③ 두 번 연속 막히면 교사가 위치만 가리킵니다.", kind="tip")

    callout(doc, "교사만 알아둘 것: 연출 원리",
            "실제 기상청 호출은 서버 키가 합니다. 학생 키는 형식만 맞으면 잠금을 여는 스위치라 발급 지연·오타로 수업이 막히지 않습니다. "
            "학생이 물을 때만 사실대로 답합니다(수업대본 슬라이드 8). STEP 2~4 는 실제 동작입니다.", kind="tip")

    h2(doc, "자주 나오는 질문", "그 밖의 질문 대비는 수업대본 슬라이드 7~10.")
    qa(doc, [
        ["인증키는 왜 필요해요?", "사용량을 관리하고 서버 과부하를 막기 위해서입니다. data.go.kr 에서 누구나 무료로 발급합니다."],
        ["PTY·VEC 같은 건 뭐예요?", "PTY=강수형태 · RN1=1시간 강수량 · UUU·VVV=동서/남북 바람 성분 · VEC=풍향 · WSD=풍속. "
                                     "여덟 칸 중 앱은 T1H(기온)·PTY(강수 형태)만 씁니다."],
    ])

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["세부 ③ 에 오류와 「체험 모드로 진행」 버튼",
         "학생 키 문제 아님. 체험 모드로 계속, 기술 담당자에게 서버 키·기상청 장애·네트워크 확인 요청"],
        ["저장했는데 잠금이 안 풀림", "키가 너무 짧음. data.go.kr 일반 인증키(Decoding)를 공백 없이 다시 붙여넣기"],
        ["계속 체험 모드로만 나옴", "공유 서버 키의 일 호출 한도 초과 가능. 기술 담당자에게 한도가 넉넉한 키로 교체 요청"],
    ], [5.2, 12.6], bold_first=True)


def sec7(doc):
    h1(doc, 7, "STEP 2: AI 비전 학습 (수업의 핵심)")
    deflist(doc, [
        ["시간", "47분 · 슬라이드 11~19-a"],
        ["목표", "라벨링 · 홀드아웃 · 전이학습 · 평가 · 데이터 실험 · 진단을 브라우저 안에서 수행, 학습 곡선과 혼동행렬 해석"],
        ["세부 단계", "① 견본\n② 내 사진 찍기(웹캠, 필수)\n③ 시험 문제 고르기\n④ 학습(+ 실험 ④ loss 낮추기)\n"
                      "⑤ 홀드아웃 평가\n⑥ 데이터 실험\n"
                      "⑦ 판단보류 실험(+ 실험 ③ 히트맵: 추가 카드, 다음 버튼 조건 아님)\n⑧ 진단\n"
                      "⑨ 데이터 편향 찾기(잎 모드만, ⑤ 평가 뒤 열림). 전 단계 전원"],
        ["다음 버튼 잠금", "① 클래스당 4장 이상\n② 클래스마다 내가 찍은 사진 2장 이상\n③ 클래스마다 시험 1장·학습 3장 이상 남기기\n"
                            "⑥ 실험 A 1회"],
        ["완료 조건", "⑤ 홀드아웃 테스트 완료 → 진행도 2/4 (학습만으로는 미완)"],
        ["대표 숫자", "검증(홀드아웃) 정확도. 학습한 모델은 STEP 4 에서 재사용"],
    ], tint=True)

    figure(doc, "ai-flow.png",
           caption="다섯 단계와 세부 단계의 대응:\n① 사진 모으기 = 세부 ①②\n② 시험지 떼기 = ③\n③ 공부 = ④\n"
                   "④ 시험 = ⑤\n⑤ 성적표 = ⑤ 결과와 ⑥~⑨ 실험.")
    figure(doc, "transfer.png", caption="슬라이드 12에서 함께 봅니다.")

    h2(doc, "진행", "멘트·짚을 것·질문 대비는 수업대본 슬라이드 11~19-a.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["11", "0.5", "STEP 02 표지"],
        ["12", "2", "AI 학습 3단계(MobileNet + 내 판별기, 전이학습). 활동지 활동 2"],
        ["13", "9", "세부 ①②③: 견본 100장 3.5 / 웹캠으로 내 사진 3.5 / 시험 문제 고르기 2"],
        ["14", "3", "판서: 학습 설정 코드 읽기 → 타이핑 (줄이지 않음)"],
        ["15", "8.5", "세부 ④ 실행 3.5 + 실험 ④ loss 낮추기 5 (같은 코드 셀 값만 바꿔 3회 이상)"],
        ["16", "2", "곡선 해석: 전체 학습 후 교사 화면으로"],
        ["17", "6", "세부 ⑤ 홀드아웃 평가 (진행도 2/4) → 혼동행렬·정밀도 → 세부 ⑧ 진단 한 장"],
        ["18", "3", "세부 ⑥ 데이터 실험 A·B (전원 공통)"],
        ["19", "10", "세부 ⑦ 판단보류 기준 실험 1 + 한 걸음 더 9 (지표 코드 셀 3 → 곡선 다섯 점 2 → 비용 1 → "
                    "발산 실험 1.5 → 오차 범위 1.5). 실험 ③ 히트맵은 다 끝낸 학생만"],
        ["19-a", "3", "세부 ⑨ 데이터 편향 찾기(잎 모드만): 새 사진 판정 0.5 → 왜 그럴까 1 → 정답 0.5 → 다시 학습 1"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))
    callout(doc, "15장 실험 ④ 5분 · 19장 한 걸음 더 9분은 기본판·3시간판에서 줄이지 않습니다",
            "19장 비용 계산은 발산 실험 전에 끝냅니다. 다시 학습하면 평가 결과가 지워집니다.", kind="tip")

    h2(doc, "학생이 치는 것: 학습 설정 코드 (세부 ④)")
    note(doc, "epochs 만 고칩니다(5~30, 권장 15). 범위 밖 값은 epochs 5~30 · learningRate 0.0001~0.5 로 자동 클램프. "
              "폴백은 「코드가 어려우면 슬라이더로」 토글")
    code(doc, "const config = { epochs: 15, learningRate: 0.001 };")

    h2(doc, "실험 ④ 「loss를 더 낮춰 보기」 (전원 필수)",
       "④ 학습 화면 곡선 아래 표에서 「최저」(훈련 loss)·「최고」(검증 정확도) 배지가 다른 행에 붙으면 과적합 신호입니다. "
       "다음 버튼은 잠기지 않으니 교사가 3회 이상 지시합니다. 진행은 수업대본 슬라이드 15.")
    figure(doc, "overfit.png", caption="실험 ④(슬라이드 15)에서 학생이 만드는 그래프와 같은 모양입니다.")

    h2(doc, "⑤ 평가 · ⑦ 판단보류")
    figure(doc, "confusion.png", caption="세부 ⑤ 평가 화면의 네 칸과 같습니다.")
    figure(doc, "hold.png", width=11, caption="세부 ⑦ 판단보류 실험(슬라이드 19)에서 학생이 이 기준선을 직접 움직입니다.")

    h2(doc, "방별 리더보드 (교사용)")
    table(doc, None, [
        ["여는 법", "① 크롬 주소창에 doctor-green-edu.vercel.app/teacher\n② 허브 맨 아래 「방별 리더보드 (선생님용) ↗」 링크.\n"
                    "앱 아이콘 창에는 주소창이 없으니 주소 입력은 크롬 창에서. 방 배정 없이 열림"],
        ["보이는 것", "방별 ⑤ 최고 검증 정확도·순위·표본 수·갱신 시각(10초마다). 아래에 실습 데이터 초기화 패널(비밀번호)"],
        ["활용", "중간 점검 때 프로젝터로 펼쳐 기록 없는 방을 순회 지도 대상으로"],
        ["과열될 때", "점수는 등수가 아닌 실험 기록(방마다 시험 문제가 다름)임을 안내. 점수 올리기에만 몰두하면 ⑥·⑦ 실험으로 유도"],
    ], [3.0, 14.8], bold_first=True)
    figure(doc, "cap/cap-teacher-table.png", width=13, label="/teacher 방별 리더보드 표",
           caption="① 방별 리더보드 표\n② 「15개 방 중 N개 방이 기록을 올렸어요」 줄.")
    figure(doc, "cap/cap-teacher-reset.png", width=13, label="/teacher 서버 초기화 패널",
           caption="③ 서버 초기화 패널(비밀번호는 전날 기술 담당자에게, §3).")
    figure(doc, "cap/cap-teacher-local.png", width=13, label="/teacher 이 PC 정리",
           caption="④ 이 PC 정리·방 배정 다시 하기. 이 화면을 보는 PC 의 기록만 지웁니다.")

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠이 안 잡힘", "USB 재연결 · 크롬 카메라 권한 · 웹캠을 쓰는 다른 프로그램 종료. 그래도 안 되면 견본만으로 진행 "
                           "(카메라를 열 수 없는 자리만 ② 잠금 자동 해제)"],
        ["견본이 일부만 로드됨", "「일부만 불러왔어요. 다시 눌러 이어받기」를 다시 누르면 받은 장수를 유지한 채 이어받기"],
        ["진행도가 2/4 로 안 감", "⑤ 홀드아웃 테스트까지 완료 필요"],
    ], [4.6, 13.2], bold_first=True)


def sec8(doc):
    h1(doc, 8, "STEP 3: IoT 센서 연결 · 실물 보드")
    deflist(doc, [
        ["시간", "27분 · 슬라이드 20~24"],
        ["목표", "실데이터 관찰 · SQL 로 LCD 변경 · GPIO 배선 추리 · LED·환기팬·펌프 원격 제어 · SELECT 조회"],
        ["세부 단계 (실물)", "① 내 보드 확인\n② LCD 에 내 이름 (null 변형 포함)\n③ GPIO 탐구\n④ 센서 실험\n⑤ 원격 제어\n⑥ SQL 조회"],
        ["세부 단계 (체험)", "① 전원\n② 측정 실험\n③ 이상치 탐정\n④ SQL 조회. LCD·GPIO 는 실물 전용"],
        ["다음 버튼 잠금", "① 첫 측정값 도착\n② LCD SQL 1회 성공\n③ 다섯 핀 기록·채점\n(④⑤⑥ 잠금 없음)"],
        ["완료 조건", "첫 실물 측정값 도착 → 진행도 3/4"],
    ], tint=True)

    h2(doc, "진행", "멘트·체험 자리 대체 활동은 수업대본 슬라이드 20~24.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["20", "0.5", "STEP 03 표지"],
        ["21", "1.5", "개념 + 세부 ①: device_id 와 보드 스티커 대조, 신선도 배지 「마지막 수신 N초 전」(실측 간격 3~8초, 설정 2초는 하한)"],
        ["22", "5", "판서 ① + 세부 ②: LCD 에 내 이름 → null 로 지우기"],
        ["23", "7", "판서 ② + 세부 ③: GPIO 다섯 핀 18·19·23·26·27 시험·기록·채점. 기본판·3시간판에서 줄이지 않음(재촉하면 앞 핀이 덮어써져 오답)"],
        ["", "4", "세부 ④⑤: 센서 실험(입김)과 원격 제어 3종"],
        ["24", "9", "판서 ③ 1.5 + 세부 ⑥ 조립·타이핑 3.5 + 한 걸음 더 4: SELECT 조회·count(*) 실측"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것: 문장 전체 타이핑")
    note(doc, "② LCD 에 내 이름: 이름은 영문·숫자 16자 이내, id 는 esp32 + 내 방 번호 두 자리")
    code(doc, "update public.devices set lcd_name = 'RAIM' where id = 'esp32-07';")
    note(doc, "② 이름 지우기: 따옴표 없는 null 만 정답")
    code(doc, "update public.devices set lcd_name = null where id = 'esp32-07';")
    note(doc, "③ GPIO 탐구: 핀 번호만 18 · 19 · 23 · 26 · 27 로 바꿔 다섯 번")
    code(doc, "update public.devices set probe_pin = 18 where id = 'esp32-07';")
    note(doc, "⑥ 내 데이터 조회")
    code(doc, "select hum, soil, created_at from public.sensor_readings where device_id = 'esp32-NN' order by created_at desc limit 5;")
    figure(doc, "sql.png", caption="세부 ⑥ SELECT 문장을 조각마다 읽는 법입니다.")

    table(doc, None, [
        ["성공하면", "「UPDATE 1: 1개 행이 바뀌었어요」, LCD 는 10초쯤 뒤 변경. 「지금 데이터베이스에 저장된 값」 표시"],
        ["검사 기준", "소문자 키워드 · 등호 양옆 한 칸 · 띄어쓰기 한 칸 · 세미콜론 · 따옴표 없는 null 까지 엄격"],
        ["SELECT 허용 변형", "컬럼은 temp·hum·soil·created_at 중 1개 이상 조합(콤마 뒤 한 칸) · limit 1~20 · device_id 는 내 보드만"],
        ["표마다 다른 칸 이름", "UPDATE 는 where id = 'esp32-NN'(devices), SELECT 는 where device_id = 'esp32-NN'(sensor_readings)"],
        ["구제 경로", "「이름 지우기 (버튼)」. 오류 지도는 §6 공통 규칙"],
    ], [3.4, 14.4], bold_first=True)

    callout(doc, "주의 · 안전: 물과 전기",
            "· 호스 방향을 고정해 기판에 물이 튀지 않게 합니다.\n"
            "· 학생에게는 물은 앱으로만 주고 젖은 손으로 보드를 만지지 않게 안내합니다.\n"
            "· GPIO 23번 시험 때도 물이 나옵니다.\n"
            "· 급수는 1회 4초 · 보드당 60초 간격 · 연동 한 번에 5회로 제한됩니다.")

    h2(doc, "GPIO 탐구 운영")
    table(doc, None, [
        ["실행 뒤", "재전송 잠금 보통 10~16초, 최대 30초. 「보드가 신호를 처리하는 중…」 표시가 사라지기 전에 신호 발생"],
        ["처리되면", "probe_pin 이 null 로 돌아가 같은 핀 재시험 가능, 시험한 핀에 체크 표시"],
        ["기록", "핀마다 드롭다운(아직 모름 / LED 조명 / 환기팬 / 물 펌프 / 아무 일 없음) → 활동지 활동 3"],
        ["채점", "다섯 칸 모두 기록하면(미시험 핀은 추측) 「채점하기」 → 「n / 5 맞혔어요」와 정답 공개"],
    ], [3.4, 14.4], bold_first=True)
    h3(doc, "GPIO 정답: 학생에게 미리 공개 금지")
    bullet(doc, "18 = LED 조명")
    bullet(doc, "19 = 환기팬")
    bullet(doc, "23 = 물 펌프")
    bullet(doc, "26·27 = 미배선(아무 일 없음).")
    bullet(doc, "「채점하기」가 정답을 공개합니다.")
    bullet(doc, "23번은 물이 나오므로 호스 방향을 확인합니다.")
    bullet(doc, "직전에 급수했으면 물넘침 방지 대기(55초, 가드 95초) 때문에 앱이 전송을 막고 남은 초를 알려줍니다.")

    callout(doc, "급수 대기가 세 가지 숫자로 보이는 이유",
            "① 55초: 보드의 물넘침 방지(실제 급수 시작부터, 펌웨어 기준)\n"
            "② 60초: 캡스톤 실물 연동의 최소 간격(앱이 명령을 보낸 순간부터)\n"
            "③ 95초: STEP 3 GPIO 가드(펄스가 반드시 나오도록 둔 여유)\n"
            "화면이 알려 주는 초만 지키면 됩니다.", kind="tip")

    h2(doc, "자주 나오는 질문")
    qa(doc, [
        ["SQL 이 진짜 실행돼요?", "네. 앱이 Supabase REST 로 요청하면 서버가 같은 내용을 실행합니다. 검사를 통과한 형태만 나갑니다."],
        ["친구 보드도 조종할 수 있어요?", "아닙니다. 버튼·SQL 모두 내 방 보드만 대상입니다. 실제 서비스는 로그인과 권한으로 막습니다."],
    ])

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["「체험 모드로 진행 중」 배너", "최근 2분간 데이터 없음. 전원·LCD·WiFi 확인 → 「실물 보드 다시 찾기」. "
                                          "그동안 슬라이더 시뮬레이션·이상치 탐정으로 진행"],
        ["②·③ 에 「선생님 준비 후 열려요」", "데이터베이스 준비 미완. 다른 세부 단계 먼저, 기술 담당자에게 migration 적용 요청(§3)"],
        ["신선도 배지가 주황", "50초 넘게 새 값 없음. 전원·WiFi 점검 (10초 안팎으로 들쭉날쭉한 것은 정상)"],
        ["LED·환기팬이 바로 안 켜짐", "10초쯤 걸리는 것이 정상(폴링 설정 3초 + 블로킹 구조). 20초 넘게 무반응일 때만 전원·WiFi 확인"],
        ["GPIO 실행 버튼이 잠김", "정상(앞 핀 덮어쓰기 방지). 상태줄이 풀리면 다음 핀"],
        ["23번인데 아무 일도 없음", "「…보드가 쉬는 중이에요. … N초 뒤에 다시 시험해 주세요」 → 그 초만큼 기다려 재시험. "
                                     "「아무 일 없음」으로 기록하지 않기"],
        ["펌프 버튼에 「준비 중」 안내", "펌프 준비 미완. LED·환기팬으로 계속, 급수 시연만 생략. 기술 담당자에게 migration 적용 요청(§3)"],
    ], [4.6, 13.2], bold_first=True)


def sec9(doc):
    h1(doc, 9, "STEP 4: 실물 카메라 연결")
    deflist(doc, [
        ["시간", "7분 · 슬라이드 25~27"],
        ["목표", "웹캠(NC-150)으로 찍은 실물 잎을 STEP 2 에서 학습시킨 내 모델이 그 자리에서 판정"],
        ["세부 단계", "① 웹캠 연결하기\n② 내 모델로 판정하기 (판정 전 코드 2줄 게이트)\n③ 장면 저장과 요약"],
        ["다음 버튼 잠금", "① 카메라 연결\n② 두 줄 코드를 실행해 한 장 이상 촬영"],
        ["완료 조건", "웹캠 연결 → 진행도 4/4"],
    ], tint=True)

    h2(doc, "진행", "멘트·웹캠이 안 되는 자리 안내는 수업대본 슬라이드 25~27.")
    table(doc, ["슬라이드", "분", "무엇을"], [
        ["25", "0.5", "STEP 04 표지"],
        ["26", "1.5", "세부 ①: 「웹캠 연결하기」 → 권한 허용 → LIVE 배지 (진행도 4/4) → 「STEP 2 에서 학습한 내 모델을 찾았어요!」"],
        ["27", "2.5", "판서: 판정 코드 두 줄 읽기 → 타이핑"],
        ["", "2.5", "세부 ②③: 촬영 2~3회(가까이·밝게 / 멀리·어둡게), ★ HOLD 기준 재판정, 판정 로그, 「오늘 농장 요약」 한 문장"],
    ], [1.8, 1.2, 14.8], num_cols=(0, 1))

    h2(doc, "학생이 치는 것: 판정 코드 두 줄")
    code(doc, "const shot = webcam.capture();\nconst result = model.predict(shot);")
    table(doc, None, [
        ["구제 경로", "오류 2회부터 「붙여넣어 실행」 버튼. 한 번 통과하면 버튼만으로 같은 코드 실행"],
        ["저장되는 것", "스냅샷·판정 결과 → camera_frames (frame_0001.jpg 형식)"],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "안 될 때")
    table(doc, ["증상", "대처"], [
        ["웹캠 권한 거부·미인식", "「체험 모드로 진행 중」 배너와 함께 체험 흐름으로 자동 전환. USB·권한 정리 후 「웹캠 다시 시도」"],
        ["「브라우저 저장이 제한」 안내", "같은 탭에서 STEP 2 학습·평가 후 STEP 4 로 이동(탭 유지). 시크릿 모드는 사전 점검에서 차단"],
    ], [4.6, 13.2], bold_first=True)


def sec10(doc):
    h1(doc, 10, "재료 준비 · 파이썬 미니 강의 · 캡스톤 · 실물 연동")
    table(doc, ["구간", "슬라이드", "분"], [
        ["연결 확인 · 캡스톤 진입", "28", "1"],
        ["파이썬 미니 강의 (변수 3 · farm_data.py 3 · 한 줄 if 2.5 · 행동 함수와 세 언어 1.5)", "29–32", "10"],
        ["캡스톤 규칙 코딩", "33", "4"],
        ["실물 연동 시연 + 한 걸음 더", "34", "7"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)
    note(doc, "멘트·발문·오류 문구는 수업대본 슬라이드 28~34. 28장은 허브 진행률 4 / 4 → 「캡스톤 시작」 확인(못 끝낸 학생은 「미연결」 카드에서 보충).")

    h2(doc, "파이썬 미니 강의 (10분): 변수 · 한 줄 if",
       "조건 값은 모두 오늘 만든 데이터입니다. 외우지 않고 판서를 보고 칩니다.")
    table(doc, ["변수", "뜻", "출처"], [
        ["soil", "토양수분 (%)", "STEP 3 · 내 보드"],
        ["hum", "습도 (%)", "STEP 3 · 내 보드"],
        ["temp", "센서 온도 (°C)", "STEP 3 · 내 보드"],
        ["outside_temp", "바깥 기온 (°C)", "STEP 1 · 기상청"],
        ["rain_forecast", "비 예보 (참/거짓)", "STEP 1 · 기상청"],
        ["disease", "병해 의심 (참/거짓)", "STEP 2 · 내 모델"],
        ["pest", "해충 흔적 (참/거짓)", "STEP 2 · 내 모델"],
        ["fruit", "열매 감지 (참/거짓)", "STEP 4 · 카메라"],
        ["wilting", "잎 시듦 (참/거짓)", "STEP 4 · 카메라"],
        ["ripe", "딸기 다 익음 (참/거짓) · 3시간판 메모", "STEP 2 · 익음 모델. 익음 확장 뒤 칠판에만 적음(아홉 칸 밖)"],
    ], [3.6, 5.4, 8.8], bold_first=True)
    bullet(doc, "이름 짓기: 소문자, 뜻이 보이게, 두 단어는 밑줄(outside_temp).")

    h3(doc, "한 줄 if (슬라이드 31)")
    code(doc, "if soil < 40: give_water()")
    bullet(doc, "짜임: if · 조건(soil < 40) · 콜론 · 행동 함수 호출(give_water()). 비교 연산자는 < 와 > 둘만, 참/거짓 변수는 비교 없이 조건. 조건 목록은 수업대본 슬라이드 33.")
    bullet(doc, "and: 판서 셋째 줄 if hum > 80 and temp > 30: fan_on(). 모양만 보여 주고, 직접 만들기는 38장입니다.")

    table(doc, ["행동 함수", "뜻", "행동 함수", "뜻"], [
        ["give_water()", "물을 줍니다 (펌프 4초)", "close_shade()", "차광 커튼을 칩니다"],
        ["reduce_water()", "물 주기를 줄입니다", "log_event()", "기록을 남깁니다"],
        ["led_on()", "조명(LED)을 켭니다", "notify()", "농장주에게 알림을 보냅니다"],
        ["fan_on()", "환기팬을 켭니다", "", ""],
    ], [3.6, 5.3, 3.6, 5.3], bold_first=True)
    bullet(doc, "괄호까지 써야 실행됩니다(give_water 는 이름, give_water() 는 실행).")
    bullet(doc, "세 언어 끝맺음: 자바스크립트는 문장마다 세미콜론, SQL 은 문장 끝 세미콜론, 파이썬은 콜론과 들여쓰기(활동지 활동 5).")

    h2(doc, "캡스톤: 규칙 코딩 (4분)")
    table(doc, None, [
        ["위치", "캡스톤 화면 「스마트팜 자동화 규칙 만들기」. 코드 셀이 기본"],
        ["목표", "규칙 3개 이상 + 서로 다른 데이터 3종 이상(화면 체크리스트), 그중 2개 이상은 코드 셀. "
                 "2시간판은 규칙 2개(둘 다 코드 셀)"],
        ["형식 규칙", "전부 소문자 · 띄어쓰기 한 칸(if 뒤·비교 연산자 양옆·콜론 뒤·and 양옆) · 콜론 필수 · 행동 뒤 괄호 필수 · "
                      "비교값은 판서 그대로(40·60·80·30)"],
        ["버튼은 구제 경로", "코드로 두 규칙을 마친 뒤 나머지는 버튼 가능(같은 규칙·같은 파이썬 코드)"],
        ["중복 방지", "같은 조건·행동 조합은 1회만(「이미 같은 규칙을 만들었어요」)"],
    ], [3.4, 14.4], bold_first=True)
    figure(doc, "rule.png", caption="캡스톤 규칙 코딩(슬라이드 33)에서 학생이 만드는 규칙과 같은 모양입니다.")
    qa(doc, [
        ["콜론(:)이 뭐예요?", "「조건은 여기까지」라는 표시입니다. 파이썬은 문장 끝에 아무것도 붙이지 않습니다."],
        ["왜 40이에요?", "딸기 기준 흙의 마름 경계입니다(작물마다 다름). 위쪽 경계 60 은 젖음 쪽으로, 심화 모듈의 결합 판정에서 씁니다."],
    ])

    h2(doc, "실물 연동 시연 (7분)", "실행·추천 시연·멘트는 수업대본 슬라이드 34.")
    table(doc, None, [
        ["위치", "캡스톤 화면 하단 「실물 연동: 내 규칙이 진짜 기계를 움직여요」"],
        ["대상 행동", "실물 동작은 조명(LED) 켜기 · 환기팬 켜기 · 물 주기 3종. 알림·차광 커튼·기록·물 주기 줄이기는 화면 안에서만"],
        ["조건 평가", "온도·습도·토양수분·날씨·AI 조건은 실제 값으로 평가. 카메라 조건(fruit·wilting)만 늘 거짓이라 「대기」, 시뮬레이터에서 확인"],
        ["급수 안전장치", "1회 4초 · 보드당 최소 60초 간격 · 연동 한 번에 5회. 다 쓰면 「급수 5회를 다 썼어요」(연동을 껐다 켜면 다시 셈)"],
        ["규칙이 수동보다 우선", "연동 중에는 STEP 3 수동 스위치보다 규칙 우선"],
        ["보드 응답 없음", "카드가 「보드 응답 없음」으로 바뀌고 평가 정지. 전원·WiFi 확인 뒤 그 카드의 「보드 다시 찾기」, 만든 규칙은 유지"],
    ], [3.4, 14.4], bold_first=True)


def sec11(doc):
    h1(doc, 11, "심화 모듈: 두 데이터를 합치면")
    deflist(doc, [
        ["시간", "20분 · 슬라이드 35~40 · 설명 7 + 학생 실습 10 + 마무리 3 "
                "(학생 실습 = 결합 규칙 7 + 이중 경계 3, 부록 E-4 와 같은 활동)"],
        ["보여 주는 화면", "35~37장은 실제 서비스가 카메라 진단 결과를 보여주는 방식을 재구성한 개념 슬라이드(오늘 실습 화면에는 없음)"],
        ["학생이 하는 일", "캡스톤 화면 「심화: 결합 진단」 미션 두 개를 and 규칙으로 채움(「결합 규칙 2/2」) → "
                       "「채터링과 이중 경계」 칸에 경계 두 개 → 활동지 활동 6"],
        ["정답은 주지 않는다", "미션은 우리말 상황만 제시, 변수 이름은 학생이 판서 표에서 옮김. 3분 넘게 막히면 판서의 흙·잎 줄만 짚기"],
        ["별도 차시", "후속 차시로 25~30분 확장 가능(실제 앱에서 학생이 스냅샷을 찍어 진단)"],
    ], tint=True)

    h2(doc, "20분 배분", "멘트는 수업대본 슬라이드 35~40. 기본판·3시간판에서는 실습 10분을 지킵니다.")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["노란 잎 사진 한 장으로 원인 맞히기", "35", "1.5"],
        ["비전이 보는 것 · 센서가 재는 것 · 둘을 합친 결론", "36", "2"],
        ["결합 판정 매트릭스: 「황화」 행 가로 읽기", "37", "3.5"],
        ["★ 학생 실습 ① 결합 규칙 두 개 (앱: 결합 규칙 2/2)", "38", "7"],
        ["★ 학생 실습 ② 채터링과 이중 경계 (앱: 경계 두 개)", "38", "3"],
        ["규칙 기반 판정과 생성형 AI 소견: 칸이 둘인 이유", "39", "2"],
        ["AI 신뢰 규칙(가드레일) 세 가지", "40", "1"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)

    h2(doc, "결합 판정 매트릭스", "같은 잎 증상도 토양수분에 따라 결론이 달라집니다. 역병·시들음병은 병해 방제가 수분 판정보다 우선입니다.")
    table(doc, ["비전 (잎 증상)", "흙: 젖음", "흙: 적정", "흙: 마름", "흙: 센서 없음"], [
        ["역병·시들음병 (확신)", "병해 (+과습 경고)", "병해", "병해", "병해 (비전만)"],
        ["황화 (노란 잎)", "과습", "영양·기타 의심", "판단보류 (신호 상충)", "판단보류"],
        ["잎끝마름", "판단보류 (상충)", "영양·기타 (염류?)", "물부족", "판단보류"],
        ["병징 없음 (정상 확인)", "과습 조기경보", "정상", "물부족 조기경보", "정상 (수분은 보류)"],
        ["미탐지 (신뢰도 낮음)", "과습 조기경보", "정상", "물부족 조기경보", "판단보류"],
    ], [4.2, 3.4, 3.4, 3.6, 3.2], bold_first=True, band=True, num_cols=(1, 2, 3, 4))

    h2(doc, "결과 화면 개념도 4층 읽는 법", "실제 서비스를 재구성한 개념도입니다(오늘 실습 화면에는 없음).")
    table(doc, None, [
        ["① 종합 건강 평가", "병해 유무를 한 문장으로 (초록 / 노랑 / 빨강)"],
        ["② 환경 항목", "온도·습도·토양수분 각각 적정 / 주의 / 위험"],
        ["③ 💧 수분 상태 판정", "비전 근거(잎)와 센서 근거(흙)를 나란히, 원인 뱃지와 확신(높음/보통/낮음). 결합의 결과"],
        ["④ 🌿 AI 종합 소견", "생성형 AI 의 소견 한 문장·근거(실제 수치 인용)·권장 조치. 확신이 낮으면 「확실하지 않아요」 뱃지"],
    ], [3.6, 14.2], bold_first=True)

    h2(doc, "진로 연계")
    bullet(doc, "AI 신뢰성·안전 엔지니어 · 프롬프트 엔지니어 · MLOps · 데이터 과학자.")


def sec12(doc):
    h1(doc, 12, "마무리")
    table(doc, ["무엇을", "슬라이드", "분"], [
        ["복습 퀴즈: 구두 8문항", "41–42", "3"],
        ["마무리 퀴즈 (인앱 10문항, 자동 채점) + 셀프체크 비교", "43", "6"],
        ["대학 연계 · 진로 · 인사 (보강 46-a 열린 질문 3분은 예비에서)", "44–46", "2"],
    ], [12.4, 3.4, 2.0], bold_first=True, num_cols=(1, 2), keep_together=True)
    note(doc, "복습 퀴즈 문항·답과 진로 멘트는 수업대본 슬라이드 41~46. 2시간판은 복습 퀴즈를 뺍니다.")

    h2(doc, "마무리 퀴즈 (인앱 10문항, 슬라이드 43)")
    table(doc, None, [
        ["어디", "허브 상단 「마무리 퀴즈」. 다 푼 뒤 「채점하기」 → 점수·해설(해설은 틀린 문항만, 세 판 공통)"],
        ["범위", "인증키 보안 / epoch / 수확체감·과적합 / 오탐 / ESP32 / SQL UPDATE / GPIO 와 배선 / 판단보류(75%) / 익음 정도와 신뢰도 / 자동화 규칙"],
    ], [3.0, 14.8], bold_first=True)

    h2(doc, "대학 연계 · 진로 (슬라이드 44~46 · 보강 46-a)")
    bullet(doc, "활동지에서 못 끝낸 칸은 비워 둡니다. 집으로 미루지 않습니다.")
    bullet(doc, "보강 46-a 「이야기가 시작되는 곳 · AI가 틀리면 누구 책임일까」: 기본판 3분(예비에서) · 3시간판 3분(시간표 안) · 2시간판 생략. "
                "각자 활동지 활동 7 에 적고, 교사는 판정하지 않습니다. 질문과 순서는 수업대본 슬라이드 46.")

    # 수업 후 정리 목록은 정리하는 시점의 절에 둔다. 부록 D(방배정표) 뒤에 있을 때는
    # 41쪽 상단 1/7 만 쓰고 나머지가 백지였고, 정리 시점에 아무도 그 쪽을 펴지 않았다.
    unfold(doc,
           "수업 후 체크    □ /teacher 의 「실습 데이터 초기화」(비밀번호)    □ 각 PC 에서 /teacher 의 「모든 방 초기화」 실행(브라우저 데이터는 서버가 못 지움)    "
           "□ 기술 담당자에게 데이터베이스 정리 요청(§13)    □ 보드 전원 차단·물통 회수    □ 활동지 수합    □ (선택) 사전·사후 변화 확인",
           sep="    ", check=True)

def sec13(doc):
    h1(doc, 13, "트러블슈팅: 증상으로 찾기")
    para(doc, "STEP 안에서만 생기는 증상은 §6~§9 「안 될 때」에 있습니다. 여기는 구간과 무관한 증상입니다.")
    figure(doc, "trouble.png")
    table(doc, ["증상", "대처"], [
        "화면 · 진행",
        ["화면이 멈추거나 이상함", "새로고침(F5). 진행은 대부분 브라우저에 저장, STEP 3 은 보드 자동 재탐색.\n"
                                    "예외: STEP 2 ①~④ 는 ⑤ 평가 전까지 메모리에만 있어 새로고침하면 ①부터 다시(내 사진 재촬영). "
                                    "이 구간은 화면의 재시도 버튼 먼저"],
        ["처음부터 다시 하고 싶음", "허브 「↺ 이 방 초기화」. 인증키도 삭제되어 STEP 1 은 재입력부터, 방 선택부터 다시"],
        ["진행도(x/4)가 안 올라감", "완료 조건 확인: 날씨 수신 · 홀드아웃 테스트 완료 · 첫 실물 측정값 · 웹캠 연결"],
        ["다음 버튼이 계속 잠김", "§6~§9 잠금 조건 확인. 채웠는데도 잠기면 「테스트 모드」로 그 PC 만 넘기고 바로 끄기(§3). "
                                  "「정답 채우기」는 누르지 않기(정답 노출)"],
        ["학생 진행이 교사 화면에 안 보임", "정상(원격 전송 없음). 순회 지도, 전체 점검은 「선생님 확인」 전체화면을 일제히 띄워 스캔(§3)"],
        "방 배정",
        ["방 번호를 잘못 선택함", "/teacher 「방 배정 다시 하기 (선생님용)」(확인 2회, 데이터 유지) "
                                  "또는 주소 뒤 ?room=번호 (예: doctor-green-edu.vercel.app/control?room=7)"],
        ["옆 친구와 같은 방 번호를 씀", "같은 보드를 둘이 조종(측정값 동일, LED·펌프 명령 섞임). 배정표대로 재배정"],
        "실물 보드 · 네트워크",
        ["보드가 고장나 교체해야 함", "예비 esp32-16 은 방 번호로 접속 불가(앱은 1~15만). 체험 모드로 계속하고 기술 담당자에게 재플래시 요청"],
        ["WiFi(ROBOT-SCIENCE)가 끊김", "보드 자동 재접속, 앱은 체험 모드. 복구 후 「실물 보드 다시 찾기」"],
        ["인터넷이 끊김", "STEP 1 은 복구 후 진행. STEP 2 는 첫 로드 뒤 브라우저 안에서 동작. STEP 3 실물·실물 연동은 체험 모드로 계속"],
        ["PC 시계가 어긋난 자리가 있음", "조치 불필요(신선도 판정은 서버 시각으로 보정)"],
        "교사 화면 · 정리",
        ["리더보드가 비어 있음", "홀드아웃 평가를 마친 방이 아직 없을 수 있음. 계속 비면 기술 담당자에게 확인 요청"],
        ["초기화 비밀번호가 안 먹음", "기술 담당자에게 받은 값 재확인. 분당 8회 넘게 틀리면 1분간 잠김"],
        ["수업 후 데이터 정리", "§12 「수업 후 체크」"],
    ], [4.6, 13.2], bold_first=True)

    h2(doc, "기술 담당자에게 넘길 것")
    note(doc, "이 표는 기술 담당자가 봅니다.")
    table(doc, ["증상", "기술 담당자가 할 일"], [
        ["②·③ 에 「선생님 준비 후 열려요」 · 리더보드가 계속 비어 있음",
         "migration-003 미적용. SQL Editor 에서 migration-003-explore.sql 실행 후 새로고침"],
        ["펌프 버튼에 「준비 중」 안내", "migration-002 미적용. 해당 migration 실행"],
        ["보드가 고장나 교체해야 함", "고장 난 보드 번호로 재플래시해 같은 방 번호로 이어감. "
                                       "플래시 노트북에서 cd firmware && ./scripts/flash_edu.sh N N (약 1분)"],
        ["초기화 비밀번호가 안 먹음", "배포에 등록한 EDU_RESET_PIN 확인(.env.local·배포 환경변수에만 보관)"],
        ["수업 후 데이터 정리 요청", "Supabase 에서 truncate sensor_readings; 와 devices 값 초기화"],
    ], [6.0, 11.8], bold_first=True)


GLOSSARY = [
    "수업 운영",
    ["허브", "실습실 첫 화면(STEP 카드 4개)"],
    ["스테이션", "허브의 STEP 카드 하나"],
    ["캡스톤", "4개 STEP 연결 뒤 규칙을 코드로 쓰는 마지막 활동"],
    ["슬롯", "심화 활동에 배정한 시간 칸"],
    ["위저드", "한 화면에 한 단계씩 넘어가는 진행 방식"],
    ["폴백", "안 될 때 자동으로 넘어가는 대체 방식(체험 모드)"],
    [".env.local", "비밀 값을 코드와 따로 적는 설정 파일"],
    ["migration", "데이터베이스 표를 만들거나 바꾸는 설정 파일"],
    ["서버", "요청에 답하는 인터넷 쪽 컴퓨터"],
    ["브라우저", "인터넷 화면을 여는 프로그램(크롬)"],
    ["클램프", "범위 밖 값을 가장 가까운 허용값으로 바꾸기"],
    ["토글", "누를 때마다 켜짐·꺼짐이 바뀌는 버튼"],
    ["위젯", "화면 속 작은 입력 장치(슬라이더·버튼)"],
    ["프로브", "흙에 꽂는 금속 막대 센서"],
    ["펌웨어", "보드 안에 심어 둔 프로그램"],
    ["/teacher", "선생님 화면 주소"],
    "공공데이터 · 웹",
    ["공공데이터", "공공기관이 무료로 공개한 데이터(예: 기상청 날씨)"],
    ["API", "프로그램끼리 데이터를 주고받는 약속된 창구"],
    ["REST API", "URL 과 정해진 요청 규칙으로 주고받는 웹 방식"],
    ["인증키(serviceKey)", "API 사용 자격을 증명하는 문자열(data.go.kr 발급)"],
    ["초단기실황", "기상청의 매시간 현재 날씨 관측값"],
    ["격자 좌표(nx, ny)", "위경도를 예보 지도 칸 번호로 바꾼 좌표"],
    "AI 학습",
    ["라벨링", "학습 데이터에 사람이 정답을 다는 작업"],
    ["전이학습", "학습된 특징 추출기 위에 작은 판별기만 학습하는 방법"],
    ["MobileNet", "가벼운 이미지 인식 AI(이 수업의 특징 추출기)"],
    ["epoch", "전체 학습 데이터를 한 바퀴 학습하는 횟수"],
    ["loss", "AI 의 실수 크기(학습될수록 내려감)"],
    ["accuracy(정확도)", "정답을 맞힌 비율(학습될수록 올라감)"],
    ["learningRate", "학습 한 번의 보폭(오늘 0.001, 심화에서 0.1)"],
    ["과적합", "학습 데이터를 외워 새 데이터에 약해지는 현상"],
    ["라벨 오염", "잘못 붙은 정답(실험 B)"],
    ["도메인 시프트", "학습·운영 데이터의 조건 차이로 성능이 떨어지는 현상"],
    "평가 · 판단",
    ["홀드아웃", "학습에 쓰지 않고 떼어 둔 시험 데이터(기본 약 25%)"],
    ["검증 정확도", "홀드아웃으로 매긴 정확도. 실력의 기준"],
    ["혼동행렬", "정답과 판단을 네 칸(TP/FP/FN/TN)으로 나눈 표"],
    ["정밀도(precision)", "병해 판정 중 실제 병해 비율 = TP/(TP+FP)"],
    ["재현율(recall)", "실제 병해 중 잡아낸 비율 = TP/(TP+FN)"],
    ["F1 점수", "2×정밀도×재현율 ÷ (정밀도+재현율)"],
    ["오탐(FP)", "병이 아닌데 병이라고 한 것(놓친 것은 누락 FN)"],
    ["신뢰도", "AI 가 자기 판단을 확신하는 정도(%)"],
    ["판단보류", "확신이 부족하면 답하지 않는 것(기준 75%)"],
    ["ROC 곡선", "판단 기준별 판정 비율·정확도를 이은 곡선"],
    "데이터베이스 · SQL",
    ["데이터베이스(DB)", "데이터를 표(테이블)로 저장·관리하는 시스템"],
    ["Supabase", "클라우드 데이터베이스(STEP 3)"],
    ["SQL", "데이터베이스에 말을 거는 표준 언어"],
    ["INSERT", "새 행 추가"],
    ["UPDATE", "조건(where)에 맞는 행의 값 변경"],
    ["SELECT", "데이터 읽기"],
    ["IndexedDB", "브라우저 안의 작은 데이터베이스(STEP 2 모델 저장)"],
    "보드 · IoT",
    ["IoT", "사물이 인터넷에 연결되는 것"],
    ["ESP32", "WiFi 내장 소형 컴퓨터(보드의 두뇌)"],
    ["토양수분", "흙 속 물기 비율(%). 공기 습도와 다름"],
    ["GPIO", "보드 핀 번호(범용 입출력). 역할은 배선이 정함"],
    ["PWM", "켜고 끄기를 빠르게 반복해 세기를 조절하는 신호"],
    ["액추에이터", "전기 신호로 움직이는 장치(LED·환기팬·펌프)"],
    ["폴링", "주기적으로 새 값을 묻는 방식(보드는 약 3초마다)"],
    ["스냅샷", "카메라가 찍은 사진 한 장"],
    "코드 · 언어",
    ["자바스크립트", "브라우저에서 실행되는 언어(학습 설정·판정 코드)"],
    ["const", "값이 안 바뀌는 상자를 만드는 문법"],
    ["변수", "값에 붙인 이름표(soil·hum·temp 등)"],
    ["비교 연산자", "두 값을 비교해 참/거짓을 만드는 기호(<, >)"],
    ["함수 호출(괄호)", "이름 뒤 괄호로 실행시키기(give_water())"],
    "시스템 설계",
    ["자동화 규칙", "「만약 ~이면 ~한다」로 묶은 조건과 행동"],
    ["히스테리시스", "켜는·끄는 경계를 달리 두어 채터링을 막는 설계"],
    ["쿨다운", "같은 동작 사이의 최소 대기 시간(§8 급수 대기)"],
    ["fail-safe", "실패해도 안전한 쪽으로 멈추는 설계"],
    ["체험 모드", "실물이 응답하지 않을 때 자동으로 바뀌는 화면"],
    "결합 진단 · 생성형 AI",
    ["결합 진단(멀티모달)", "사진·센서 수치를 합쳐 판단하는 것"],
    ["규칙 기반", "미리 정한 조건표로 판정(같은 입력, 같은 답)"],
    ["생성형 AI(LLM)", "문장을 만들어내는 AI(대형 언어 모델)"],
    ["환각", "AI 가 없는 사실을 지어내는 오류"],
    ["가드레일", "AI 가 넘지 않아야 할 규칙을 정한 안전장치"],
    ["조기경보", "잎 증상 전에 흙 상태로 위험을 알리는 것"],
]


def sec14(doc):
    h1(doc, 14, "부록 A: 용어 사전")
    glossary(doc, GLOSSARY)


def sec15(doc):
    h1(doc, 15, "부록 B: 함께 쓰는 인쇄물")
    table(doc, ["문서", "누구에게", "쓰는 법"], [
        ["스마트팜실습실_활동지.pdf", "학생 전원", "학생 수만큼 인쇄, 도입 때 배부. 심화 기록란은 각 활동의 「한 걸음 더」 칸. "
                                            "마지막 쪽 활동 7 은 46-a 열린 질문 답칸(2시간판 없음)"],
        ["스마트팜실습실_활동지_답지.pdf", "교사", "활동지와 문항 순서 같음, 붉은 글씨로 정답·채점 포인트. 배부 금지"],
        ["스마트팜실습실_방배정표_인쇄용.pdf", "교사", "부록 D 와 같은 표. 이름을 채워 인쇄"],
        ["스마트팜실습실_딸기익음_사진.pdf", "3시간판 자리마다", "덜·반·다 익음 딸기 사진 A4 한 장. 익음 확장 ② 내 사진 찍기에 씀. 자리 수만큼 인쇄"],
        ["deck/index.html", "프로젝터", "HTML 덱, 필수 46장 + 부번호 17장 = 63장. 더블클릭하면 인터넷 없이도 열림(영상만 새 탭). 실행법은 deck/README.md"],
        ["스마트팜실습실_수업대본.md", "교사", "슬라이드별 시간·멘트·발문. 수업 중에 보는 문서"],
    ], [5.4, 2.2, 10.2], bold_first=True)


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
        ["실습이 원칙", "★ 항목은 앱 전용 셀·미션에서 직접, 나머지는 활동지 「한 걸음 더」 칸에 기록"],
        ["슬롯", "§4 「심화 슬롯」 표(합 31분, 계산치). 위에서부터 진행"],
        ["가장 비싼 곳", "19장 지표 코드 셀 3개. 120자 직렬 입력, 구제 버튼 없음. 느린 학생 104초, 셀마다 오류 한 번이면 152초"],
        ["정답 처리", "앱 셀은 처음 어긋난 지점만 짚음. 아래 상자는 요점, 전문은 활동지 답지. 두세 번 고친 뒤 공개"],
    ])

    h2(doc, "E-1. STEP 1: 공공데이터를 해부하기",
       "연계: 컴퓨터네트워크 · 웹프로그래밍 · 슬라이드 10 슬롯 5분 · 활동지 활동 1")
    ladder(doc, [
        ["원문 여섯 칸 해독", "2", "★ 「응답 원문 보기」의 나머지 여섯 칸 뜻 적기",
         "PTY=강수형태(0이면 없음) · RN1=1시간 강수량(mm) · UUU=동서 바람(m/s) · VVV=남북 바람(m/s) · VEC=풍향(도, 270=서풍) · WSD=풍속(m/s)"],
        ["URL 해부", "2", "★ 「한 걸음 더: 요청 URL 해부」 셀에 네 부위 입력. 「찾은 부위 4/4」면 통과",
         "https / apis.data.go.kr / getUltraSrtNcst / ?"],
        ["서버가 거절하는 법", "1", "★ 「응답 상태 번호」를 옮기고, 인증키가 틀리면 올 번호 적기",
         "200 성공 · 401 인증 실패 · 404 없는 주소"],
        ["키를 왜 서버에 숨겼을까", "", "교사 발문(별도 분 없음)",
         "「나눠주는 순간이 유출」 · 「키는 서버에 보관」"],
    ])

    # 앞서 여기에 쪽나눔이 있었다 — 표를 새 쪽에서 시작시켜 LibreOffice 의 행 소실
    # 버그(cantSplit 행이 쪽 경계를 넘으면 통째로 사라진다)를 피하려던 것이다.
    # 이제 이 절에 표가 없으니 그 회피도 필요 없다.
    h2(doc, "E-2. STEP 2: 점수를 의심하기",
       "연계: 기계학습개론 · 확률과 통계 · 슬라이드 19 슬롯 9분 (+17·14) · 활동지 활동 2")
    ladder(doc, [
        ["지표 코드 셀 3개", "3", "★ 「한 걸음 더: 성적 지표 코드 셀 3개」에서 정밀도 → 재현율 → F1 직렬 입력",
         "const precision = tp / (tp + fp); · const recall = tp / (tp + fn); · const f1 = 2 * precision * recall / (precision + recall);"],
        ["오탐과 놓침의 값", "", "교사 발문(별도 분 없음). 무엇이 더 비싼지 한 줄 논증",
         "근거가 서면 정답(오탐=농약 낭비, 놓침=병 확산)"],
        ["왜 평균이 아닐까", "", "교사 발문(별도 분 없음). 산술평균이면 무엇이 달라질지",
         "산술평균은 한쪽이 0 이어도 높음. 「둘 다 좋아야 높다」"],
        ["판정 비율·정확도 곡선", "2", "★ ⑦ 슬라이더 50·60·75·85·95% 다섯 점(보류·틀린 장수 포함)",
         "기준↑ → 판정 비율↓·정확도↑ 경향이면 성공(표본 24장이라 들쭉날쭉해도 정상)"],
        ["비용으로 기준 고르기", "1", "틀림 10점·보류 3점으로 다섯 기준의 비용을 계산해 가장 싼 기준 선택. 발산 실험 전에 끝내기",
         "자기 표에서 가장 싼 기준이면 정답. 보류 6점이면 기준이 내려감. (도전) p = 70%"],
        ["발산 실험", "1.5", "★ 정상 곡선을 본 뒤 ④ 에서 learningRate 0.1 로 재학습",
         "두 번째 epoch 부터 평평, 검증 50% 고정(「널뛴다」고 예고하지 않기). 끝나면 0.001 로 재학습(STEP 4 가 이 모델 사용)"],
        ["점수의 오차 범위", "1.5", "± 1 ÷ √n 으로 범위·실험 A 포함 여부·±5%p 에 필요한 장수 계산(범위를 먼저 말하지 않기)",
         "√24 ≈ 4.9 → ± 약 20%p. ±5%p → 400장"],
    ])

    h2(doc, "E-3. STEP 3: 데이터베이스와 보드의 속사정",
       "연계: 데이터베이스 · 임베디드시스템 · 슬라이드 24 슬롯 4분 (+21·23) · 활동지 활동 3")
    code(doc, "select count(*) from public.sensor_readings where device_id = 'esp32-07';")
    ladder(doc, [
        ["INSERT 속도 실측", "4", "★ 위 count(*) 를 30초 간격으로 두 번 실행. (나중 − 처음) ÷ 30 = 초당 INSERT",
         "예) 11,300 → 11,310 ≈ 0.33/초. 설정 0.5/초보다 느린 이유 = 블로킹"],
        ["표가 왜 두 개일까", "", "교사 발문(전용 셀 없음). sensor_readings 와 devices 비교",
         "쌓기(역사) vs 덮어쓰기(현재)"],
        ["폴링의 값", "", "교사 발문(별도 분 없음). 폴링·푸시의 이름과 푸시의 장점",
         "즉시 알림·헛질문 없음. 대신 연결 유지 부담"],
        ["GPIO 한 걸음 더", "", "교사 발문(23장에서 한 줄). PWM 소개",
         "개념만. 오늘 펌웨어는 PWM 미사용"],
    ])

    h2(doc, "E-4. STEP 4 · 캡스톤: 시스템으로 보기",
       "연계: 소프트웨어공학 · 제어시스템 · 슬라이드 38 학생 실습 10분 + 슬라이드 34 슬롯 3분 (+33) · 활동지 활동 5·6")
    ladder(doc, [
        ["결합 판정 두 개 만들기 (38장)", "7", "★ and 로 「심화: 결합 진단」 미션 두 개(젖은 흙 + 병해 의심 → 과습, 마른 흙 + 시든 잎 → 물부족). "
                              "「결합 규칙 2/2」면 통과",
         "if soil > 60 and disease: notify() · if soil < 40 and wilting: give_water() (행동은 자유)"],
        ["채터링과 이중 경계 (38장)", "3", "★ 「채터링과 이중 경계」 칸에 켜는·끄는 경계 입력(34장에서 수치를 먼저 말하지 않기)",
         "켜는 경계 < 끄는 경계면 통과, 완충 3%p 미만은 반려"],
        ["도메인 시프트 실험 (34장)", "2", "★ 가까이·밝게 / 멀리·어둡게 신뢰도 비교, STEP 4 ③ HOLD 상수 셀 기준을 바꿔 재판정",
         "조건에 따라 성능이 달라짐을 확인하면 성공. HOLD 셀은 이 화면 표시에만 적용(저장·채점 기준 75% 그대로)"],
        ["안전장치 읽기 (34장)", "", "교사 발문(별도 분 없음). 펌프가 보드에서 스스로 멈추는 이유",
         "fail-safe: 앱·인터넷이 죽어도 보드가 멈춤(4초 급수·60초 쿨다운·연동당 5회 상한·자가 리셋)"],
        ["전체 순환도", "", "활동지 마무리(별도 분 없음). 순환도 화살표마다 흐르는 것 적기",
         "측정값(INSERT) · 조회한 값(SELECT) · 사진 · 판정 · 명령"],
    ])


def sec17_room_sheet(doc):
    """부록 D는 두 쪽에 나눈다. 이 부록에서 방배정표 인쇄용 PDF 를 뽑는다.
    앞쪽 쪽 바꿈은 h1() 이, 뒤쪽은 다음 부록 E 의 h1() 이 연다(수동 page_break 를 두면 빈 쪽)."""
    h1(doc, 17, "부록 D: 좌석·방(=보드) 배정표")
    intro = para(doc, "수업 전 학생 이름을 채워 인쇄해 두면 접속 4분의 방 선택이 빨라집니다. "
              "방 번호 = 보드 스티커 번호이므로, 접속 때 「책상 보드의 번호와 화면의 방 번호가 같은지」를 이 표로 대조합니다.",
         size=9, after=5)
    intro.paragraph_format.line_spacing = Pt(15.5)
    table(doc, ["방 번호 (= 보드)", "학생 이름", "PC 좌석", "비고 (보충 · 초기화 확인)"],
          [[f"{n:02d}", "", "", ""] for n in range(1, 9)],
          [4.2, 4.0, 2.8, 6.0], bold_first=True, min_h=0.85, grid=True)
    continuation = para(doc, "", before=0, after=0)
    continuation.paragraph_format.page_break_before = True
    continuation.paragraph_format.keep_with_next = True
    table(doc, ["방 번호 (= 보드)", "학생 이름", "PC 좌석", "비고 (보충 · 초기화 확인)"],
          [[f"{n:02d}", "", "", ""] for n in range(9, 16)],
          [4.2, 4.0, 2.8, 6.0], bold_first=True, min_h=0.85, grid=True)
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
