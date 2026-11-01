#!/usr/bin/env python3
"""학생 배포용 활동지와 교사용 답지를 생성한다.

  python3 scripts/make_worksheet.py            # docx 두 개를 docs/ 에 씀
  python3 scripts/make_worksheet.py --pdf      # LibreOffice 로 PDF 까지

교안(스마트팜실습실_수업_가이드라인.docx)의 부록에서 떼어 내 독립 문서로 만든 이유
  · 학생에게 그대로 나가는 인쇄물이라 '부록 B' 같은 내부 명칭이 보이면 안 된다.
  · 쪽 번호가 1부터 시작해야 하고(교안 쪽수를 이어받으면 안 된다), 하단 중앙에는
    과학관 시그니처(img_sig02), 오른쪽 아래에는 쪽 번호가 와야 한다.
  · 답지는 같은 문항 순서를 그대로 두고 답과 채점 포인트만 얹는다. 두 문서가
    한 소스에서 나오므로 문항이 어긋날 수 없다.
  · 심화(E-1~E-3)는 **별도 기록지로 빼지 않고** 각 활동 안에 '한 걸음 더'로 들어가 있다.
    공통 질문은 모두 확인하고 선택 심화는 수업 전에 정한 범위만 채운다.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path
from document_runtime import document_environment

import pypdf

import tighten_tails   # 아주 조금 넘친 꼬리 줄을 자간으로 끌어올리는 공통 조판 규칙(교안과 같은 모듈)
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from docx.text.paragraph import Paragraph

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
LOGO = ROOT / "public" / "img_sig02.png"
IMG = ROOT / "docs" / "worksheet-img"   # scripts/make_worksheet_figs.mjs 가 만든다
GUIDE_IMG = ROOT / "docs" / "guide-img"  # scripts/make_guide_figs.mjs 가 만든다(FIG 담당, 공유 그림)
TINT = "E8F8F0"                          # 한 걸음 더 띠·맞힌 칸
# LibreOffice 가 인라인 그림을 문단 왼쪽 끝보다 실측 3.16mm(8.95pt) 안쪽에 앉힌다(pdfplumber 로
# 실측: 본문 x0=56.8pt, 그림 x0=65.75pt, 폭과 무관하게 고정폭). 그림 문단에 이만큼 음수 들여쓰기를
# 줘서 본문 왼쪽 끝과 맞춘다(FIX-SPEC r2 §2-SHEET-13).
IMG_LEFT_FIX = Cm(-0.316)

FONT = "Paperlogy"   # 덱과 같은 서체. ~/Library/Fonts 에 설치돼 있어야 LibreOffice PDF 에 그대로 실린다
GREEN = RGBColor(0x2D, 0x7A, 0x5F)
RED = RGBColor(0xB0, 0x30, 0x20)     # 답지 정답·채점 포인트(교안 부록 B 「붉은 글씨」). 교사가 한눈에 가려 보게 초록과 다른 색으로 둔다
GREY = RGBColor(0x66, 0x66, 0x66)
ACCENT = RGBColor(0x4E, 0xCA, 0xA0)
G1 = RGBColor(0x0F, 0x46, 0x36)     # 팔레트 g1. 낱말 풀이 띠 글자(배경 TINT 대비 4.5:1 이상)
INK = RGBColor(0x1A, 0x1A, 0x1A)    # 팔레트 먹. "이번 활동에서 하는 일" 본문색(FIX-SPEC r2 §2-SHEET-9)

# 한 줄에 붙어 있어야 하는 라벨+빈칸이 줄바꿈으로 갈라지지 않게 하는 문자(FIX-SPEC r2 §2-SHEET-7).
# NBSP 는 보이는 공백을 유지한 채 그 자리의 줄바꿈만 막고, WJ(word joiner, 폭 0)는 "F1도" 처럼
# 라틴/숫자와 한글 조사 사이에 원래 공백이 없던 자리에 끼워 그 사이가 갈라지지 않게 한다.
NBSP = " "
WJ = "⁠"

# 코디네이터 지시(조사 떨어짐 전면 수정): 영문 낱말·숫자·빈칸 바로 뒤에 붙는 조사가 줄 첫머리에
# 혼자 떨어지지 않게 한다. 사람이 하나하나 찾은 10곳 말고 문서 전체에 같은 규칙을 건다.
_PARTICLES = "는은이가을를도로의와과에"
_WORD = r"[A-Za-z0-9][A-Za-z0-9_.]*|_{3,}"                # 영문·숫자 낱말, 또는 BLANK(밑줄 3개 이상)
_PARTICLE_RE = re.compile(rf"({_WORD})( ?)([{_PARTICLES}])(?![A-Za-z0-9_가-힣])")
_LETTERDIGIT_RE = re.compile(r"(?<=[A-Za-z])(?=[0-9])|(?<=[0-9])(?=[A-Za-z])")


def fix_line_breaks(text: str) -> str:
    """para()·term_note()·answer()·grid() 가 문단에 글을 넣기 직전에 공통으로 거친다.
      1) letter↔digit 경계(예: F1, T1H)에 WJ(word joiner, 폭 0)를 끼워 낱말 안에서 줄이
         갈리지 않게 한다("F1도"가 "F" 다음에서 갈린 실측 사례가 있었다).
      2) 영문 낱말·숫자·빈칸 바로 뒤의 조사(는·은·이·가·을·를·도·로·의·와·과·에)를 앞말에 붙인다.
         영문·숫자 뒤 조사 앞 공백은 없애고 WJ로 붙인다. 빈칸 뒤 공백은 유지한다.
    이미 NBSP/WJ 를 손으로 넣어 둔 자리를 다시 통과해도 그 위치에서는 새로 매치되지 않아
    안전하다(WJ/NBSP 는 이 함수가 찾는 글자 집합에 없다)."""
    if not text:
        return text
    text = _LETTERDIGIT_RE.sub(WJ, text)

    def repl(m):
        word, sp, particle = m.group(1), m.group(2), m.group(3)
        return word + (NBSP if sp and word.startswith("_") else WJ) + particle

    text = _PARTICLE_RE.sub(repl, text)

    def bind(value):
        # 한글 글자 사이도 보호한다. 공백만 NBSP로 바꾸면 한글 내부는 여전히 갈린다.
        return WJ.join(value.replace(" ", NBSP))

    for phrase in (
        "떨어졌다」고", "말한 것 →",
        "비용(점) = 틀림 × 10 + 보류 × 3", "비용(점) =", "÷ 30 = 초당", "2 * precision * recall",
    ):
        text = text.replace(phrase, bind(phrase))
    text = re.sub(r"\(변화 [^()]+\)", lambda m: bind(m.group()), text)
    # 밑줄 개수는 유지하고 연속된 쓰기 칸 내부의 줄바꿈만 막는다.
    text = re.sub(r"_{3,}", lambda m: WJ.join(m.group()), text)
    text = re.sub(r"·( +)", lambda m: "·" + NBSP * len(m.group(1)), text)
    return text


# ─────────────────────────────────────────────────────── 기본 서식
def new_doc() -> Document:
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = FONT
    st.font.size = Pt(11)
    st.font.color.rgb = INK
    rpr = st.element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"):
        rpr.set(qn(attr), FONT)
    # 언어 태그가 없으면 LibreOffice 가 한글을 중국어·일본어처럼 **글자 단위**로 줄바꿈한다.
    # 어절 중간에서 낱말이 쪼개진다(교안 84곳·활동지 21곳 실측). ko-KR 로 못 박아
    # 한국어 규칙(공백 단위 줄바꿈)을 태우면 keep-all 카피 규칙과 같은 결과가 된다.
    lang_el = st.element.get_or_add_rPr().find(qn("w:lang"))
    if lang_el is None:
        from docx.oxml import OxmlElement
        lang_el = OxmlElement("w:lang")
        st.element.get_or_add_rPr().append(lang_el)
    lang_el.set(qn("w:eastAsia"), "ko-KR")
    lang_el.set(qn("w:val"), "ko-KR")
    st.paragraph_format.space_after = Pt(8)
    st.paragraph_format.line_spacing = Pt(19)
    st.paragraph_format.widow_control = True
    wrap = OxmlElement("w:wordWrap")
    wrap.set(qn("w:val"), "0")
    st.element.get_or_add_pPr().append(wrap)

    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)     # A4
    # 좌우는 사용설명서·교안과 같은 20mm. 위아래 여백은 기존 값을 유지한다.
    sec.top_margin = Cm(2.5)
    sec.bottom_margin = Cm(3.0)
    sec.left_margin = sec.right_margin = Cm(2.0)
    sec.footer_distance = Cm(0.9)    # 높이 1.1cm 로고와 본문 사이에 약 1cm 확보
    sec.header_distance = Cm(1.0)    # 머리글과 본문 사이 여유 확보

    # 활동 제목 스타일 · 머리글의 STYLEREF 가 이 스타일이 붙은 문단을 찾아 지금 쪽의
    # 활동 이름을 보여준다(FIX-SPEC r2 §2-SHEET-12). section() 이 모든 절 제목에 붙인다.
    if "활동 제목" not in [s.name for s in doc.styles]:
        act_style = doc.styles.add_style("활동 제목", WD_STYLE_TYPE.PARAGRAPH)
        act_style.base_style = doc.styles["Normal"]
    doc._fig_n = 0   # 그림 이름표(§1-1) 순번 · 문서 안에서 1부터, figure()/guide_figure() 가 올린다
    return doc


def _page_field(run):
    """결과 run까지 갖춘 PAGE 필드. 모든 구성 run에 같은 서식을 명시한다."""
    p = run._parent
    for kind, text in (("begin", None), (None, " PAGE "),
                       ("separate", None), ("result", "1"), ("end", None)):
        field_run = p.add_run()
        field_run.font.size, field_run.font.color.rgb = Pt(8.5), GREY
        sz_cs = OxmlElement("w:szCs")
        sz_cs.set(qn("w:val"), "17")
        field_run._r.get_or_add_rPr().append(sz_cs)
        if kind == "result":
            field_run.add_text(text)
        elif kind:
            fld = OxmlElement("w:fldChar")
            fld.set(qn("w:fldCharType"), kind)
            field_run._r.append(fld)
        else:
            instr = OxmlElement("w:instrText")
            instr.set(qn("xml:space"), "preserve")
            instr.text = text
            field_run._r.append(instr)


def _fill_footer_para(sec, p):
    """하단 중앙 = 과학관 시그니처, 오른쪽 = 쪽 번호(1부터). 한 문단에 가운데 탭·오른쪽 탭을 두어
    로고와 쪽 번호를 같은 줄에 나란히 놓는다. sec.footer 와 sec.first_page_footer 양쪽에 같은
    내용을 넣을 때 재사용한다(지휘자 지시: 1쪽도 쪽 번호·로고는 그대로 나와야 한다)."""
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    usable = sec.page_width - sec.left_margin - sec.right_margin
    p.paragraph_format.line_spacing = Pt(34)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.AT_LEAST
    p.paragraph_format.tab_stops.add_tab_stop(int(usable / 2), WD_TAB_ALIGNMENT.CENTER)
    p.paragraph_format.tab_stops.add_tab_stop(int(usable), WD_TAB_ALIGNMENT.RIGHT)

    run = p.add_run("\t")
    if LOGO.exists():
        run.add_picture(str(LOGO), height=Cm(1.1))   # 인쇄물에서 잘 보이게 키운다(사용자 지시, 0.62 → 1.1cm)
    else:                                    # 자산이 없으면 글자로 대체(빌드는 계속)
        alt = p.add_run("서울로봇인공지능과학관")
        alt.font.size, alt.font.color.rgb = Pt(7.5), GREY
    tail = p.add_run("\t")
    tail.font.size, tail.font.color.rgb = Pt(8.5), GREY
    _page_field(tail)


def build_footer(doc: Document):
    """활동지·답지 모든 쪽의 바닥글을 만든다. 1쪽 머리글을 비우려면(지휘자 지시) 섹션 전체의
    "첫 쪽 다른 머리글/바닥글" 플래그를 켜야 하는데, 그러면 바닥글도 1쪽만 따로 그려야 해서
    first_page_footer 에도 같은 내용을 한 번 더 채운다. 비우는 건 머리글뿐이다(build_header)."""
    sec = doc.sections[0]
    sec.different_first_page_header_footer = True
    _fill_footer_para(sec, sec.footer.paragraphs[0])
    _fill_footer_para(sec, sec.first_page_footer.paragraphs[0])


def start_page_numbering_at_one(doc: Document):
    """쪽 번호를 1부터 매긴다. 교안에서 떼어 온 문서라 이어받기를 명시적으로 끊는다."""
    sec = doc.sections[0]
    pgnum = OxmlElement("w:pgNumType")
    pgnum.set(qn("w:start"), "1")
    sec._sectPr.append(pgnum)


def _styleref_field(p, style_name, size_pt):
    """머리글에 STYLEREF 필드를 넣는다. 그 쪽에 있는 style_name 문단의 글자를 따온다.
    scripts/make_guideline.py 의 같은 함수와 같은 방식(w:fldSimple) · LibreOffice 가
    PDF 로 뽑을 때 캐시 값을 직접 계산해 채운다."""
    r = p.add_run("")
    r.font.size, r.font.color.rgb = Pt(size_pt), GREY
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), ' STYLEREF "%s" \\* MERGEFORMAT ' % style_name)
    inner = OxmlElement("w:r")
    rPr = OxmlElement("w:rPr")
    sz = OxmlElement("w:sz"); sz.set(qn("w:val"), str(int(size_pt * 2))); rPr.append(sz)
    col = OxmlElement("w:color"); col.set(qn("w:val"), "666666"); rPr.append(col)
    rf = OxmlElement("w:rFonts")
    for a in ("w:ascii", "w:eastAsia", "w:hAnsi", "w:cs"):
        rf.set(qn(a), FONT)
    rPr.append(rf)
    inner.append(rPr)
    t = OxmlElement("w:t")
    t.text = ""
    inner.append(t)
    fld.append(inner)
    p._p.append(fld)


def build_header(doc: Document):
    """쪽 머리에 지금 활동 이름을 작게(FIX-SPEC r2 §2-SHEET-12).
    STYLEREF 가 "활동 제목" 스타일이 붙은 문단(section() 이 붙인다)의 글자를 그 쪽 기준으로 따온다."""
    sec = doc.sections[0]
    p = sec.header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = Pt(14)
    _styleref_field(p, "활동 제목", 8.5)


# ─────────────────────────────────────────────────────── 문단 도우미
def para(doc, text="", *, size=11, bold=False, color=None, before=0, after=8,
         align=None, italic=False, indent=None, page_break=False):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.line_spacing = Pt(19 if size == 11 else round(size * 1.7, 1))
    p.paragraph_format.keep_together = True
    p.paragraph_format.page_break_before = page_break
    if align is not None:
        p.alignment = align
    if indent is not None:
        p.paragraph_format.left_indent = Cm(indent)
    if text:
        r = p.add_run(fix_line_breaks(text))
        r.font.size, r.font.bold, r.font.italic = Pt(size), bold, italic
        if color is not None:
            r.font.color.rgb = color
    return p


def _heading_border(p, edge="bottom", color=GREEN, size=6):
    borders = OxmlElement("w:pBdr")
    border = OxmlElement(f"w:{edge}")
    for name, value in (("val", "single"), ("sz", str(size)),
                        ("color", str(color)), ("space", "5")):
        border.set(qn(f"w:{name}"), value)
    borders.append(border)
    p._p.get_or_add_pPr().append(borders)


def title(doc, text, sub=None):
    # 교안 브랜드 띠의 축소판: 본문 폭의 무테 1칸 표, 최소 높이 1.2cm.
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    t.columns[0].width = Cm(WIDE)
    c = t.cell(0, 0)
    c.width = Cm(WIDE)
    _fixed_layout(t, [WIDE])
    _cell_padding(t)
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "nil")
        borders.append(el)
    t._tbl.tblPr.append(borders)
    cell_shade(c, str(G1))
    valign = OxmlElement("w:vAlign")
    valign.set(qn("w:val"), "center")
    c._tc.get_or_add_tcPr().append(valign)
    t.rows[0].height = Cm(1.2)
    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
    p = c.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    r = p.add_run("스마트팜 실습실")
    r.font.size, r.font.bold, r.font.color.rgb = Pt(12), True, RGBColor(255, 255, 255)
    p = para(doc, text, size=24, bold=True, color=INK, before=8, after=8)
    p.paragraph_format.keep_with_next = True
    _heading_border(p)
    p = para(doc, "서울로봇인공지능과학관", size=10, color=GREY, after=14)
    p.paragraph_format.keep_with_next = True
    if sub:
        p = para(doc, sub, size=10, color=GREY, after=14)
        p.paragraph_format.keep_with_next = True


ACT_NOTE_LABEL = "이번 활동에서 하는 일"


def section(doc, text, note=None, *, page_break=False):
    p = para(doc, "", size=12, bold=True, color=INK, before=18, after=10)
    match = re.match(r"(활동 \d+)\.\s*(.*)", text)
    if match:
        # 활동 이름 전체를 칩으로 묶고, 마침표 대신 가운뎃점으로 제목을 잇는다.
        # 가운뎃점은 흰 글씨라 제목에서는 칩 뒤 여백으로만 보이고, 쪽 머리(STYLEREF)에는
        # 「활동 1 · STEP 2: …」로 찍힌다(칩 없이 「활동 1 STEP 2」로 붙어 읽히던 것).
        # 칩 안 여백은 아래 테두리의 space로 확보해 머리글 텍스트에 여분 공백을 넣지 않는다.
        for value, chip in ((match[1], True), (" ·", None), (" " + match[2], False)):
            r = p.add_run(fix_line_breaks(value))
            r.font.size, r.font.bold = Pt(12), True
            r.font.color.rgb = RGBColor(255, 255, 255) if chip is not False else INK
            if chip:
                shd = OxmlElement("w:shd")
                shd.set(qn("w:fill"), str(G1))
                r._r.get_or_add_rPr().append(shd)
                border = OxmlElement("w:bdr")
                for name, value in (("val", "single"), ("sz", "6"),
                                    ("space", "3"), ("color", str(G1))):
                    border.set(qn(f"w:{name}"), value)
                r._r.get_or_add_rPr().append(border)
        _heading_border(p)
    else:
        r = p.add_run(fix_line_breaks(text))
        r.font.size, r.font.bold, r.font.color.rgb = Pt(12), True, INK
        _heading_border(p, "left", ACCENT, 12)
    p.paragraph_format.keep_with_next = True
    p.style = doc.styles["활동 제목"]   # 머리글 STYLEREF 가 이 스타일로 지금 절 이름을 찾는다
    if page_break:
        # 활동 2~5 는 새 쪽에서 시작한다(활동 1 은 1쪽 이름 줄 바로 아래)(지휘자 지시). 이러면 "제목만 앞 쪽에 남고 내용은
        # 다음 쪽" 문제와 "STYLEREF 가 그 쪽 첫 제목을 집어 머리글이 한 활동 앞서 보이는"
        # 문제가 함께 풀린다. 활동이 끝난 쪽에 남는 여백은 그대로 둔다(사용자가 넉넉한 여백을 원함).
        p.paragraph_format.page_break_before = True
    if note:
        prefix = ACT_NOTE_LABEL + ":"
        if note.startswith(prefix):
            # "이번 활동에서 하는 일" 줄: 이름표만 굵게, 나머지는 본문색 11pt(FIX-SPEC r2 §2-SHEET-9)
            q = doc.add_paragraph()
            q.paragraph_format.space_after = Pt(10)
            r1 = q.add_run(prefix)
            r1.font.size, r1.font.bold, r1.font.color.rgb = Pt(11), True, INK
            r2 = q.add_run(fix_line_breaks(note[len(prefix):]))
            r2.font.size, r2.font.bold, r2.font.color.rgb = Pt(11), False, INK
        else:
            para(doc, note, size=10, color=GREY, after=10)
    return p


def section_icon(p, name, height_cm=0.5):
    """번호 칩을 제목의 시각적 표식으로 사용하므로 별도 아이콘은 생략한다."""
    return p


def shade(p, hex_fill):
    """문단 배경색 (w:shd)"""
    p.paragraph_format.left_indent = Cm(0)
    p.paragraph_format.right_indent = Cm(0)
    p.paragraph_format.first_line_indent = Cm(0)
    pr = p._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_fill)
    pr.append(shd)
    return p


def cell_shade(cell, hex_fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_fill)
    tcpr.append(shd)


def deeper(doc, text, *, scope="선택 심화"):
    """활동 안의 '한 걸음 더' 소제목. 부록이 아니라 그 활동의 마지막 칸이다.
    왼쪽 세로 막대로 본문과 구분한다. 공통과 선택 심화를 소제목에 표시한다."""
    p = para(doc, f"한 걸음 더: {text} ({scope})", size=12, bold=True, color=INK, before=20, after=8, indent=0.0)
    _heading_border(p, "left", ACCENT, 12)
    # 소제목이 쪽 끝에 홀로 남지 않게 다음 문단과 붙여 둔다
    p.paragraph_format.keep_with_next = True
    return p


def step_head(doc, text):
    """한 걸음 더 묶음 뒤에 이어지는 전원 활동의 소제목(웹 단계 제목과 같은 글). 한 걸음 더 띠와 섞이지 않게 한다."""
    p = para(doc, text, size=12, bold=True, color=GREEN, before=18, after=8, indent=0.0)
    p.paragraph_format.keep_with_next = True
    return p


def write_box(doc, prompt, height_cm=2.2, indent=0.35, *, page_break=False):
    """서술형 답: 기본 두 줄(2.2cm), 한 줄 답은 호출부에서 1.5cm로 지정한다."""
    if indent >= 0.7:
        _keep_previous(doc)
    p = para(doc, prompt, size=11, before=20, after=8, indent=indent,
             page_break=page_break)
    p.paragraph_format.keep_with_next = True
    return draw_box(doc, height_cm=height_cm, label="")


def fig_label(doc, name):
    """그림 바로 위 이름표 "그림 N · 이름"(스펙 §1-1). N 은 문서 안 순번(doc._fig_n).
    문서 소제목(12pt)보다 작은 10pt 굵게·g1 색. 본문에서는 이 번호로 「그림 N」이라 부른다."""
    doc._fig_n = getattr(doc, "_fig_n", 0) + 1
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(f"그림 {doc._fig_n} · {name}")
    r.font.size, r.font.bold, r.font.color.rgb = Pt(10), True, G1
    return doc._fig_n


def figure(doc, name, width_cm, after=10, before=10, label=None):
    """docs/worksheet-img 의 그림 한 장. label 을 주면 그림 위에 이름표를 단다(스펙 §1-1)."""
    if label:
        fig_label(doc, label)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0 if label else max(10, before))
    p.paragraph_format.space_after = Pt(max(10, after))
    p.paragraph_format.line_spacing = Pt(19)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.AT_LEAST
    p.paragraph_format.keep_with_next = False
    p.paragraph_format.keep_together = True
    p.paragraph_format.left_indent = IMG_LEFT_FIX + Cm((WIDE - min(width_cm, WIDE)) / 2)   # 본문 폭 가운데
    p.add_run().add_picture(str(IMG / name), width=Cm(min(width_cm, WIDE)))
    return p


def guide_figure(doc, name, width_cm, after=10, before=10, label=None):
    """docs/guide-img 의 공유 그림(FIG 담당, scripts/make_guide_figs.mjs) 한 장.
    답이 드러나는 confusion.png 는 여기서 쓰지 않는다(스펙 §6-3). label 을 주면 이름표를 단다(§1-1)."""
    if label:
        fig_label(doc, label)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0 if label else max(10, before))
    p.paragraph_format.space_after = Pt(max(10, after))
    p.paragraph_format.line_spacing = Pt(19)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.AT_LEAST
    p.paragraph_format.keep_with_next = False
    p.paragraph_format.keep_together = True
    p.paragraph_format.left_indent = IMG_LEFT_FIX
    p.add_run().add_picture(str(GUIDE_IMG / name), width=Cm(min(width_cm, WIDE)))
    return p


def term_note(doc, text):
    """전문용어를 풀이하는 일반 문단. 한 쪽에 강조 상자가 겹치지 않게 면색은 쓰지 않는다.
    본문과 같은 크기(11pt)·g1 색을 쓰고 「낱말 풀이」만 굵게 한다."""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(10)
    p.paragraph_format.keep_with_next = True
    label = p.add_run("낱말 풀이")
    label.font.size, label.font.bold, label.font.color.rgb = Pt(11), True, G1
    body = p.add_run(fix_line_breaks(f" · {text}"))
    body.font.size, body.font.color.rgb = Pt(11), G1
    return p


def _keep_block(element, doc):
    """문단 또는 표의 마지막 행을 다음 블록과 연결한다."""
    if element.tag == qn("w:p"):
        Paragraph(element, doc).paragraph_format.keep_with_next = True
    elif element.tag == qn("w:tbl"):
        for p in element.xpath("./w:tr[last()]/w:tc/w:p"):
            Paragraph(p, doc).paragraph_format.keep_with_next = True


def _keep_previous(doc):
    """표 뒤 간격만 붙어 해설이 홀로 넘어가지 않게 실제 앞 블록까지 연결한다."""
    blocks = list(doc.element.body)
    for element in reversed(blocks):
        if element.tag == qn("w:sectPr"):
            continue
        _keep_block(element, doc)
        if element.tag != qn("w:p") or element.xpath(".//w:t | .//w:drawing"):
            break


def bullet(doc, text, size=11, indent=0.35):
    # 하위 기입 항목은 질문에 붙이고, 독립 문항은 넓게 띄운다.
    if indent >= 0.7:
        _keep_previous(doc)
    before = 4 if indent >= 0.7 else 20
    return para(doc, f"· {text}", size=size, before=before, after=8, indent=indent)


def answer(doc, text):
    """답지 전용 정답/채점 포인트 줄"""
    _keep_previous(doc)
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(0.35)
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(12)
    p.paragraph_format.line_spacing = Pt(17)
    p.paragraph_format.keep_together = True
    r = p.add_run(fix_line_breaks("▶ " + text))
    r.font.size, r.font.bold, r.font.color.rgb = Pt(10), False, RED
    return p


def draw_box(doc, height_cm=5.0, label="여기에 그려요"):
    """손으로 그리는 칸. 표 한 칸에 최소 높이를 줘서 실제로 그릴 공간을 만든다"""
    _table_space(doc, before=True)
    tb = doc.add_table(rows=1, cols=1)
    tb.autofit = False
    tb.columns[0].width = Cm(WIDE)
    tb.rows[0].cells[0].width = Cm(WIDE)
    _fixed_layout(tb, [WIDE])
    _cell_padding(tb)
    tb.style = "Table Grid"
    tb.alignment = WD_TABLE_ALIGNMENT.LEFT
    c = tb.rows[0].cells[0]
    c.text = ""
    c.paragraphs[0].paragraph_format.keep_together = True
    r = c.paragraphs[0].add_run(label)
    r.font.size, r.font.color.rgb = Pt(10), GREY
    trh = OxmlElement("w:trHeight")
    trh.set(qn("w:val"), str(int(height_cm * 567)))   # cm → twip
    trh.set(qn("w:hRule"), "atLeast")
    tb.rows[0]._tr.get_or_add_trPr().append(trh)
    tb.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
    _table_space(doc)
    return tb


WIDE = 17.0   # 본문 폭(cm) = 페이지 21.0 − 좌우 여백 2.0×2


def _scale(widths, total=WIDE):
    """호출부에 적힌 cm 값을 비율로만 읽어 본문 폭에 딱 맞춘다(scripts/make_guideline.py 와 같은 방식).
    이러면 호출부 숫자는 대충 적어도 표는 항상 17.0cm 로 맞는다."""
    s = sum(widths)
    return [w * total / s for w in widths]


def _fixed_layout(t, widths_cm):
    """지정한 칸 너비를 그대로 쓰게 한다 · w:tblLayout fixed 가 없으면 LibreOffice 가 PDF 에서
    tblGrid 를 등분해 버린다(FIX-SPEC r2 §2-SHEET-1, scripts/make_guideline.py 의 같은 처리 참고)."""
    tbl = t._tbl
    tblPr = tbl.tblPr
    # Word/LibreOffice의 왼쪽 정렬 기준은 첫 셀의 글 시작점이다.
    # 셀 안쪽 여백만큼 들여써 표 테두리를 본문 시작점에 맞춘다.
    ind = tblPr.find(qn("w:tblInd"))
    if ind is None:
        ind = OxmlElement("w:tblInd")
        tblPr.append(ind)
    ind.set(qn("w:w"), "142")
    ind.set(qn("w:type"), "dxa")
    tbl_width = tblPr.find(qn("w:tblW"))
    tbl_width.set(qn("w:w"), str(round(sum(widths_cm) * 567)))
    tbl_width.set(qn("w:type"), "dxa")
    old_layout = tblPr.find(qn("w:tblLayout"))
    if old_layout is not None:
        tblPr.remove(old_layout)
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblPr.append(layout)
    grid_el = OxmlElement("w:tblGrid")
    for w in widths_cm:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(int(w * 567)))
        grid_el.append(gc)
    old_grid = tbl.find(qn("w:tblGrid"))
    if old_grid is not None:
        tbl.replace(old_grid, grid_el)
    else:
        tbl.insert(1, grid_el)


def _table_space(doc, *, before=False):
    """표 전후 6pt 간격. 앞 지시문은 표와 함께 이동한다."""
    if before:
        _keep_previous(doc)
    p = doc.add_paragraph()
    p.paragraph_format.line_spacing = Pt(6)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = before
    p.add_run().font.size = Pt(1)


def _cell_padding(t):
    margins = OxmlElement("w:tblCellMar")
    for edge, twips in (("top", 113), ("bottom", 113), ("left", 142), ("right", 142)):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:w"), str(twips))
        el.set(qn("w:type"), "dxa")
        margins.append(el)
    t._tbl.tblPr.append(margins)


def grid(doc, headers, rows, widths=None):
    _table_space(doc, before=True)
    t = doc.add_table(rows=1 + len(rows), cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    _cell_padding(t)
    if widths:
        widths = _scale(widths)
    for j, h in enumerate(headers):
        c = t.rows[0].cells[j]
        c.text = ""
        r = c.paragraphs[0].add_run(fix_line_breaks(h))
        r.font.size, r.font.bold = Pt(10), True
        r.font.color.rgb = GREEN
    for i, row in enumerate(rows, start=1):
        for j, v in enumerate(row):
            c = t.rows[i].cells[j]
            c.text = ""
            r = c.paragraphs[0].add_run(fix_line_breaks(v))
            r.font.size = Pt(10)
    if widths:
        for row in t.rows:
            for j, w in enumerate(widths):
                row.cells[j].width = Cm(w)
        _fixed_layout(t, widths)
    for i, row in enumerate(t.rows):
        # 칸 하나가 쪽 경계에서 반으로 잘리지 않게 한다
        pr = row._tr.get_or_add_trPr()
        pr.append(OxmlElement("w:cantSplit"))
        # 손으로 숫자·글자를 쓰는 칸이라 행 높이를 최소 1.0cm 이상 확보한다(사용자 지시)
        trh = OxmlElement("w:trHeight")
        trh.set(qn("w:val"), str(int(1.0 * 567)))
        trh.set(qn("w:hRule"), "atLeast")
        pr.append(trh)
        for c in row.cells:
            for p in c.paragraphs:
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(0)
                p.paragraph_format.line_spacing = Pt(17)
                p.paragraph_format.keep_together = True
                p.paragraph_format.keep_with_next = i < len(t.rows) - 1
    # 표가 쪽을 넘어가면 머리글 줄을 다음 쪽에도 다시 그린다
    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
    for c in t.rows[0].cells:
        c.paragraphs[0].paragraph_format.keep_with_next = True
    _table_space(doc)
    return t


# ─────────────────────────────────────────────────────── 본문
BLANK = "_________"   # 손글씨가 들어갈 길이로 늘렸다(사용자 지시, 6칸 → 9칸)


def build(doc: Document, *, key: bool, page_map: dict[int, str] | None = None):
    """key=False → 학생 배포용 활동지 / key=True → 교사용 답지.
    page_map: {활동 번호: 활동지 쪽 범위 "1~7"} · 답지 절 제목 옆에 "(활동지 1~7쪽)" 을 달 때 쓴다
    (FIX-SPEC r2 §2-SHEET-14). 학생 활동지 PDF 를 먼저 뽑아 실측한 값을 받는다."""
    A = (lambda text: answer(doc, text)) if key else (lambda text: None)

    def act_title(n: int, text: str) -> str:
        if key and page_map and n in page_map:
            return f"{text} (활동지 {page_map[n]}쪽)"
        return text

    if key:
        title(doc, "활동지 답지 (교사용)",
              "▶ 줄이 정답·채점 기준입니다. 학생에게 배부하지 않습니다.")
    else:
        title(doc, "활동지")
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(6)
        r = p.add_run("이름 ______________________            방 번호(= 보드 번호) ________ 번")
        r.font.size, r.font.bold = Pt(11), True

    term_note(doc, "공통 질문은 모두 확인합니다. ‘선택 심화’는 선생님이 정한 칸만 풀고, 선택하지 않은 칸은 비워 둡니다. 실물·체험 모드·슬라이드로 관찰한 결과를 구별해 적습니다.")

    # ── 활동 1 ─────────────────────────────────────────
    # 제목에 "(전이학습)" 을 넣지 않는다 · 같은 쪽 빈칸 "이 방식의 이름: ___" 의 답을 제목이 미리
    # 밝히게 된다(FIX-SPEC r2 §2-SHEET-2). 개념은 뒤에서 그림·빈칸으로 여전히 배운다.
    # 값 옮겨 적기 칸(내 사진 장수·시험 문제 장수·실험 ④ 기록표·판단보류 장수·①-B 값·진단 결과·
    # 편향 찾기 장수)은 2026-10-22 운영자 승인으로 뺐다(plan150 3-2, 활동지는 중요한 이론만).
    section_icon(section(doc, act_title(1, "활동 1. STEP 2: AI 비전 학습(잎 질병)"),
            page_break=False),
        "icon-ai.png")
    guide_figure(doc, "ai-flow.png", 16.8, label="AI를 가르치는 흐름")
    # 웹 ① 견본 데이터의 「이번엔 진짜 학습이에요: 전이학습」 카드
    bullet(doc, f"적은 사진으로도 학습을 시도할 수 있는 이유: 이미 사진의 {BLANK*2}을 뽑을 줄 아는 모델{WJ}(MobileNet) 위에 "
                f"내 {BLANK*2}만 얹어 배웁니다.\n이 방식의 이름:{NBSP}{BLANK*2}")
    # 「이 방식의 이름:」 앞은 줄을 직접 바꾼다. 저절로 갈리게 두면 「이름:」 뒤에서 빈칸만 다음 줄로
    # 떨어졌다(밑줄 칸 앞은 NBSP·WJ 로도 LibreOffice 가 줄을 가른다)
    A("특징 / 판별기 / 전이학습.")

    term_note(doc, "loss: 정답 클래스 점수가 낮을수록 커지는 손실(교차엔트로피) · "
                   "epochs: 학습 사진 전체를 몇 번 사용할지 · "
                   "learningRate: 한 번에 값을 바꾸는 보폭")
    _t_acc = term_note(doc, "검증 정확도: 가중치 갱신에서 뺀 사진으로 epoch마다 매기는 점수 · "
                   "⑤ 홀드아웃 평가도 같은 검증셋. 최종 시험은 별도 사진(잎 100장·딸기 120장)")
    # 답지는 답 줄이 더해져 낱말 풀이~실험 ④ 묶음이 통째로 2쪽으로 넘어가 1쪽 아래가 비었다.
    # 답지에서만 낱말 풀이를 1쪽에 남긴다(학생 활동지는 1쪽에 다 들어가 그대로).
    _t_acc.paragraph_format.keep_with_next = not key
    _p_exp4 = para(doc, "실험 ④ · loss를 더 낮춰 보기 (공통). 기본값으로 학습한 뒤 epochs 값을 "
               "한 번 바꿔 비교합니다. 추가 반복은 선택입니다",
         size=11, before=14, after=8)
    _p_exp4.paragraph_format.keep_with_next = True   # 안내문이 문항과 떨어져 쪽 끝에 홀로 남지 않게
    bullet(doc, "앱 기록표에서 훈련 loss가 가장 낮았던 회차가 검증 정확도도 가장 높았나요? ( 예 / 아니요 )")
    A("「최저」 배지(훈련 loss)와 「최고」 배지(검증 정확도)가 같은 줄이면 ‘예’, 다른 줄이면 ‘아니요’. "
      "다른 줄이면 훈련 loss만으로는 실력을 알 수 없다는 뜻. 차이가 한두 장이면 시험 사진이 24장뿐이라 생긴 흔들림일 수 있음(한 장 약 4.2%p).")
    # 그림은 학생이 기록표에서 반전을 스스로 찾은 뒤 확인하는 순서로 둔다
    # (교안 설계: 실험 ④는 학생이 먼저 발견하게 한다 · 그림을 문항보다 앞에 두면 정답을 먼저 보여준다).
    guide_figure(doc, "overfit.png", 16.8, label="외우기와 실력은 다르다")
    write_box(doc, "실험 ④에서 알게 된 것", height_cm=2.4)
    A("‘loss가 낮아도 검증 정확도가 늘 높지는 않다’ 또는 "
      "‘큰 learningRate는 학습을 불안정하게 할 수 있다’면 정답. 곡선만으로 기울기 소실을 단정하지 않음.")

    para(doc, "혼동행렬(홀드아웃 시험): 화면의 표를 옮겨 적습니다", size=11, before=20, after=8)
    t_cm = grid(doc,
         ["실제 ↓   AI가 말한 것 →", "AI: 건강 판정", "AI: 병해 판정"],
         [["실제 건강", f"TN 맞힘: {BLANK}", f"FP 틀림(오탐): {BLANK}"],
          ["실제 병해", f"FN 틀림(놓침): {BLANK}", f"TP 맞힘: {BLANK}"]],
         widths=[4.2, 6.7, 6.7])
    # 맞힌 두 칸(대각선)에만 음영을 둔다. 예전에는 틀린 칸도 FBE9E7 로 칠했는데
    # 흑백 출력에서 두 색의 회색값이 240.1 대 236.7 로 1.3% 밖에 차이가 안 나
    # 캡션이 가리키는 「초록 칸·붉은 칸」이 지면에 존재하지 않았다.
    # 음영 있음 = 맞힘, 없음 = 틀림이면 색·흑백·연필 어디서든 성립하고,
    # 혼동행렬이 원래 가르치는 「대각선이 정답」 구조와도 맞는다.
    cell_shade(t_cm.rows[1].cells[1], TINT); cell_shade(t_cm.rows[2].cells[2], TINT)        # 맞힌 두 칸
    # 캡션은 색·음영이 아니라 구조(대각선)로 답한다 · 흑백 인쇄에서도 그대로 성립한다(FIX-SPEC r2 §2-SHEET-5).
    _keep_previous(doc)   # 표와 같은 쪽에
    para(doc, "맞힌 두 칸은 대각선입니다",
         size=10, color=GREY, after=8, indent=0.35)
    term_note(doc, "정밀도(precision): AI가 병이라 한 것 중 진짜 병의 비율 · "
                   "판단보류: 확신이 75% 미만이거나 학습한 사진과 많이 달라(학습 범위 밖) 답하지 않는 것")
    bullet(doc, f"홀드아웃 정확도 {BLANK} %")
    bullet(doc, f"선택 심화: 정밀도 = TP ÷ (TP + FP) = {BLANK} %")
    A("홀드아웃 정확도 = (TP+TN) ÷ 전체 시험 장수, 정밀도 = TP ÷ (TP+FP). "
      "앱은 판단보류 사진도 AI가 가장 높게 본 칸으로 맞음·틀림을 셈.")
    # 웹 ⑤ 홀드아웃 평가 화면 아래 「한 걸음 더: 성적 지표 코드 셀 3개」와 같은 자리. learningRate 0.1 미션은
    # ⑤ 채점 뒤에야 ④ 학습 화면에 뜨므로 이 묶음 끝에 둔다.
    deeper(doc, "점수를 의심하기", scope="② 공통 · 나머지 선택 심화")
    _p_metric_cells = para(doc, "① 선택 심화: 화면 아래 「성적 지표 코드 셀 3개」에 식을 칩니다",
         size=11, after=8, indent=0.35)
    _p_metric_cells.paragraph_format.keep_with_next = True
    term_note(doc, "recall(재현율): 실제 병 중 AI가 찾아낸 비율 · "
                   f"F{WJ}1: 정밀도와 재현율의 조화평균. 장수식은 2TP ÷ (2TP+FP+FN)")
    grid(doc, ["셀", "내가 친 식", "나온 값(%)"],
         [["precision.js", "const precision =", ""],
          ["recall.js", "const recall =", ""],
          ["f1.js", "const f1 =", ""]],
         widths=[3.6, 9.0, 4.8])
    A("const precision = tp / (tp + fp); · const recall = tp / (tp + fn); · const f1 = 2 * precision * recall / (precision + recall); 장수식에서 TP=0이고 FP+FN>0이면 F1=0, TP=FP=FN=0이면 정의되지 않음. 정밀도·재현율도 분모 0이면 정의되지 않음.")
    write_box(doc, "② 공통: 농장에서는 오탐과 놓침 중 무엇이 더 비쌀까요? 그 이유는?", height_cm=2.4)
    A("근거가 있으면 어느 쪽이든 정답. 오탐 = 농약·물 낭비, 놓침 = 병이 번짐.")
    write_box(doc, "③ 선택 심화: F1을 그냥 평균으로 바꾸면 무엇이 달라질까요?", height_cm=2.4, page_break=key)
    A(f"산술평균은 큰 값으로 작은 값을 보완하지만 조화평균 F{WJ}1은 작은 값의 영향을 더 받음. 예: 정밀도 1, 재현율 0.1이면 산술평균 0.55, F1은 약 0.18. 0 분모는 위의 장수식으로 따로 확인.")
    bullet(doc, f"④ 선택 심화: ⑤ 평가 뒤 learningRate를 0.1로 바꿔 다시 학습하면 loss는 어떻게 되나요?{NBSP}{BLANK*6}")
    A("오늘 견본에서는 loss가 크게 남고 한 종류로만 답하는 등 학습이 잘 안 될 수 있음. 자기 화면에서 본 곡선과 판정을 설명하면 정답. 사진·조건에 따라 결과가 달라지므로 특정 수치나 곡선 모양만 정답으로 삼지 않음.")

    step_head(doc, "실험 ① · 데이터 품질")   # 웹 ⑥
    term_note(doc, "%p(퍼센트포인트): 두 퍼센트의 차이(80% → 90%는 10%p)")
    bullet(doc, f"실험 ①-A(데이터 양): 전체 데이터 {BLANK} % → 클래스당 4장 {BLANK} % (변화 {BLANK} %p)")
    A("자기 결과대로 기록. 데이터가 적으면 성능이 나빠질 수 있지만 한 번의 결과는 오르거나 같을 수도 있음. 과거 견본 90회 평균 91.0% → 67.4%는 현재 확대 견본의 보장 점수가 아님.")
    # 공통은 적은 시험 사진의 한계, 제곱근과 구간 계산은 선택 심화.
    deeper(doc, "점수의 흔들림", scope="공통 질문 · 계산은 선택 심화")
    term_note(doc, "시험 사진이 적으면 한두 장만 달라져도 점수가 크게 바뀝니다. 점수 ± 1 ÷ √n은 표본 수에 따른 흔들림을 보는 어림이며, 실제 실력을 95% 보장하는 범위가 아닙니다.")
    bullet(doc, f"공통: 내 시험 장수 n = {BLANK} 장  →  한 장 = 100 ÷ n ≈ {BLANK} %p")
    A("자기 화면의 시험 장수로 계산. 24장이면 약 4.2%p(100 ÷ 24).")
    write_box(doc, "공통: 실험 ①-A에서 점수가 달라졌습니다. 한 번의 점수만으로 실력 차이를 단정하기 어려운 이유와 더 확인할 것은?",
              height_cm=2.4 if key else 3.0)
    A("시험 사진이 적어 한두 장 차이가 크게 보일 수 있음. 같은 시험 사진에서 무엇을 맞히고 틀렸는지 비교하고, 반복 실험 결과도 함께 확인. 데이터 양을 줄이면 성능이 나빠질 수 있지만 한 번의 점수만으로 단정하지 않음.")
    bullet(doc, f"선택 심화: 1 ÷ √n ≈ {BLANK}  →  어림 폭 ± {BLANK} %p").paragraph_format.keep_with_next = True
    bullet(doc, f"내 홀드아웃 정확도 {BLANK} % 의 어림 범위: {BLANK} % ~ {BLANK} %")
    A("24장이면 1 ÷ √24 ≈ 0.20 → ± 약 20%p. 91%면 약 71% ~ 100%(0~100% 안으로 표시). 이는 계산 연습용 어림이며 두 모델의 차이를 검정하는 기준이 아님.")
    bullet(doc, f"실험 ①-A 점수 {BLANK} % 는 어림 범위 ( 안 / 밖 ). 이 결과만으로 성능 하락 여부를 O/X로 정하지 않습니다.")
    bullet(doc, f"선택 심화: 1 ÷ √n = 0.05가 되는 n은? {BLANK} 장")
    A("400장. √n = 20 → n = 400. 이 계산만으로 오차 ±5%p나 95% 포함 확률을 보장하지 않음.")

    step_head(doc, "실험 ② · 판단보류 기준")   # 웹 ⑦, 같은 화면 아래 실험 ③
    # hold.png 는 "실험 ② · 판단보류 기준" 문항 바로 위로(FIX-SPEC r2 §2-SHEET-10). 그림의
    # 작은 글자가 읽히도록 폭 15cm로 배치하고 문항과 붙인다.
    guide_figure(doc, "hold.png", 15.0, before=14,
                 label="확신이 낮으면 판정 미루기").paragraph_format.keep_with_next = True
    bullet(doc, "기준을 올린 뒤 판정한 비율은 ( 같음 / 줄어듦 ),\n"
                "판정한 것 중 정확도는 ( 오름 / 같음 / 내림 / 판정 없음 )")
    A("같은 사진·모델이면 판정한 비율은 같거나 줄어듦. 정확도는 자기 화면의 변화대로 답함. 높은 확신이 정답을 보장하지 않아 정확도가 내려갈 수도 있고, 모두 보류면 비교할 정확도가 없음.")
    bullet(doc, f"[선택] 실험 ③ · 상대 반응이 높은 곳 {BLANK}(잎 안 / 배경 / 차이 없음). "
                "이 색만으로 판단 근거를 확정할 수 있을까요? 이유를 적으세요.")
    A("확정할 수 없음. 기본 히트맵은 위치별 특징을 따로 넣은 상대 점수로 표준 CAM·Grad-CAM이 아님. 빨간 곳이 병든 위치·판단 원인을 증명하지 않음. 배경을 바꾼 사진 등으로 추가 확인. 다른 사진의 색과 절댓값을 비교하지 않음.")
    term_note(doc, "라벨(정답표): 사진마다 붙인 정답(건강/병해)")
    write_box(doc, "실험 ①-A(데이터 양)와 ②에서 알게 된 것 (①-B 라벨 오염은 실험하거나 시연을 본 경우 함께 쓰기)", height_cm=2.4)
    A("‘데이터가 적거나 라벨(정답표)이 틀리면 실력이 떨어질 수 있다’ 또는 ‘기준을 높이면 덜 판정한다’면 정답.")

    # 웹 ⑦ 판단보류 기준 슬라이더로 다시 돌아가 점 다섯 개를 찍는다.
    deeper(doc, "판정 기준 고르기")
    _p_sweep = para(doc, "① 기준을 옮기며 점 다섯 개를 찍습니다. "
              "보류 장수는 화면의 「n/N장 판정 · m장 판단보류」에서 읽습니다. 모두 보류면 정확도 칸은 ‘판정 없음’, 틀림은 0으로 적고 그래프 점은 찍지 않습니다",
         size=11, after=8, indent=0.35)
    _p_sweep.paragraph_format.keep_with_next = True   # 안내문이 쪽 끝에 홀로 남고 표만 다음 쪽으로 넘어가지 않게
    # 비용 칸(②)은 같은 다섯 점에서 바로 나온다. 표를 따로 두지 않고 열을 늘려 슬라이더를 한 번만 옮기게 한다.
    term_note(doc, "틀림(장) = (시험 장수 − 보류) × (100 − 판정한 것 중 정확도) ÷ 100, 반올림 · "
                   "비용(점) = 틀림 × 10 + 보류 × 3")
    grid(doc, ["기준 신뢰도", "판정한 비율(%)", f"판정한 것 중 정확도{WJ}(%)", "보류(장)", "틀림(장)", "비용(점)"],
         [[f"{v} %", "", "", "", "", ""] for v in (50, 60, 75, 85, 95)],
         widths=[2.4, 3.0, 3.6, 2.6, 2.6, 3.4])
    # 빈 좌표축: 위 표를 채운 다섯 점을 손으로 직접 찍어 곡선을 눈으로 본다(FIX-SPEC r2 §2-SHEET-11).
    _f_axes = figure(doc, "axes.png", 8.0 if key else 10.4, before=14, label="판정 기준과 정확도")
    A("같은 사진·모델에서 기준을 올리면 판정 비율은 같거나 내려가고, 보류는 같거나 늘며 틀림은 같거나 줄어듦. 정확도는 실제 관찰대로 기록하며 상승을 성공 조건으로 삼지 않음. "
      f"5{WJ}0%에서도 학습 범위 밖 사진은 보류로 남을 수 있음. 점을 이은 선이 울퉁불퉁해도 정상.")
    _f_axes.paragraph_format.keep_with_next = False   # 답지: 그림이 답 줄에 묶여 다음 쪽으로 가면 앞 쪽 아래 절반이 비었다
    _p_cost = para(doc, "② 비용으로 기준 고르기",
         size=11, before=14, after=8, indent=0.35)
    _p_cost.paragraph_format.keep_with_next = True
    bullet(doc, f"비용이 가장 작은 기준: {BLANK} %  ·  앱 기준 75%와 ( 같다 / 다르다 )")
    A("자기 표에서 비용이 가장 작은 기준이면 정답. "
      "예(가정한 숫자): 보류 0·1·4·9·16장, 틀림 6·5·3·1·0장 → 비용 60·53·42·37·48점 → 85%. "
      "다섯 칸이 모두 같으면 ‘어느 기준이든 같다’.")
    write_box(doc, "보류 1장을 6점으로 바꿔 다시 계산하세요. 최소 비용 기준이 달라졌나요? 같거나 달라진 이유는?",
              height_cm=2.4 if key else 3.0)
    A("자기 표에서 틀림 × 10 + 보류 × 6을 계산해 최소 비용 기준을 고름. 보류 비용이 커지면 덜 보류하는 기준이 유리해지지만 최소 기준이 그대로거나 동률일 수도 있음. 위 예는 60·56·54·64·96점으로 75%.")
    bullet(doc, f"신뢰도가 실제로 맞힐 확률과 같다고 치면, 신뢰도가 p인 사진을 판정할 때 예상 손해는 (1 − p) × 10점, 보류하면 3점. 둘이{NBSP}같아지는{NBSP}p{NBSP}={NBSP}{BLANK}{NBSP}%  ·  "
                f"기준 75%는 보류{NBSP}1장을{NBSP}{BLANK}{NBSP}점으로 본 셈")
    A("70% · 2.5점. (1 − p) × 10 = 3 → p = 0.7, (1 − 0.75) × 10 = 2.5. 표에서 고른 기준과 달라도 정상.")

    # 웹 ⑨ 데이터 편향 찾기(잎 모드만). 잎 모델의 마지막 단계라 활동 1 맨 끝에 둔다.
    # 앱에서 정답을 열기 전에 적는 칸.
    step_head(doc, "데이터 편향 찾기")
    _p_bias_note = para(doc, "건강한 잎 10장을 판정해 본 뒤, 정답을 보기 전에 적습니다",
                        size=11, after=8, indent=0.35)
    _p_bias_note.paragraph_format.keep_with_next = True
    write_box(doc, "건강한 잎을 AI가 병해라고 했다면 왜 그럴까요? 견본 두 상자는 병 말고 무엇이 다를까요?",
              height_cm=3.0 if key else 4.0)
    A("각도·거리·배경처럼 찍은 방식의 차이를 하나라도 짚으면 정답. 건강 견본은 잎 한 장을 가운데에 반듯하게, "
      "병해 견본은 병든 부분을 가까이·비스듬히 찍은 사진이 많음(데이터 편향). "
      "여러 모양의 건강한 잎을 학습에 더하면 찍은 방식에 치우친 판단을 줄이는 데 도움이 될 수 있음. 평가 사진을 학습에 넣지 않으며 개선 여부는 별도 사진으로 확인.")

    # ── 활동 2 ─────────────────────────────────────────
    # 웹 순서: 딸기 익음 모델 ①~⑤ → ⑥ 두 모델 카메라 판정(익음 분류 지수와 신뢰도, 학습 범위 밖).
    section_icon(section(doc, act_title(2, "활동 2. STEP 2: 딸기 익음 모델과 카메라 판정"),
            page_break=True),
        "icon-camera.png")
    term_note(doc, "공통 ①~③. 웹캠이 안 되면 「견본 사진으로 판정」을 사용합니다. 화면도 열리지 않으면 슬라이드 23~25장의 예시로 답합니다.")
    # 웹 딸기 ⑤ 홀드아웃 평가의 정확도부터. ②·③ 쓰기 칸 물음과 같은 꼴(가운뎃점 없음)로 둔다
    para(doc, f"① 각 답을 똑같은 확률로 무작위로 고를 때, 평균적으로 맞히는 비율은\n"
              f"두 가지 중 고르기 {BLANK} %, 세 가지 중 고르기 {BLANK} % 입니다",
         size=11, before=20, after=8, indent=0.35)
    bullet(doc, "두 모델의 정확도가 똑같이 60%라면 찍기 점수보다 더 많이 앞선 모델은? ( 잎 2가지 / 딸기 3단계 )",
           indent=0.7)
    A("50% · 약 33%. 딸기 3단계(60 − 33 = 약 27%p, 잎은 60 − 50 = 10%p).")
    # 웹 ⑥ 카메라 판정: 딸기 사진은 「반쯤 익음 96% · 익음 분류 지수 약 50/100」처럼 두 수가 함께 뜬다
    write_box(doc, "② 「익음 분류 지수 70/100」와 「신뢰도 70%」는 같은 말일까요? ( 같다 / 다르다 )\n"
                   "다르다면 무엇이 다를까요?", height_cm=2.2 if key else 3.6)
    A("다르다. 신뢰도는 모델의 최고 분류 점수(실제 정답 확률 보장 아님). 익음 분류 지수는 세 단계 점수(0~1)에 0·50·100을 곱해 더한 값"
      "(0~100, 실제 숙도·당도 측정값 아님). 예: 「반쯤 익음」을 96% 확신하면 신뢰도 96%, 익음 분류 지수 약 50/100.")
    write_box(doc, "③ 딸기 모델에 학습 범위 밖인 잎 사진을 보여 주면 "
                   "어떤 일이 생길 수 있을까요?", height_cm=2.2 if key else 3.6)
    A("「판단보류 · 학습 범위 밖」(학습한 사진들과 많이 달라 판단하지 않음)으로 답하거나, 배운 세 단계 가운데 하나로 "
      "잘못 답할 수 있음. 「배운 범위 밖이라 믿을 수 없다」는 취지면 정답.")

    # ── 활동 3 ─────────────────────────────────────────
    # 27~30장. LCD·SQL 셀프체크, GPIO 관찰표, 입김·급수 값, SELECT 결과 값, 반응 초는 뺐다(plan150 3-2).
    # GPIO 관찰표 자리는 개념 문항(핀이 하는 일은 배선·프로그램이 정하고 칩 한계도 있음, 골든벨 7번)으로 바꿨다.
    section_icon(section(doc, act_title(3, "활동 3. STEP 3: 실물 보드(SQL · 입출력 핀 · 센서)"),
            page_break=True),
        "icon-sensor.png")
    term_note(doc, "오늘 관찰: □ 실물 보드 □ 체험 모드 □ 슬라이드. 보드가 응답하지 않으면 화면 아래 「체험 모드로 전환」을 누릅니다. 체험 모드에 없는 LCD·GPIO는 슬라이드 28~29장으로 설명합니다.")
    write_box(doc, "실물 실험 또는 슬라이드에서 26·27번 핀에 신호를 보내도 반응이 없는 까닭은 무엇이고, "
                   "핀마다 하는 일은 무엇이 정할까요?", height_cm=2.2 if key else 3.0)
    A("26·27번에는 아무것도 연결하지 않았음(미배선). 핀이 하는 일은 무엇을 연결했는지(배선)와 프로그램이 그 핀을 "
      "어떻게 쓰는지가 정함. 다만 35번처럼 읽기만 할 수 있는 핀도 있어 칩이 정해 둔 한계도 있음. "
      "골든벨 7번과 같은 내용. 참고: 18 = LED 조명 · 19 = 환기팬 · 23 = 물 펌프.")
    write_box(doc, "버튼을 누르면 실물은 몇 초 뒤에 반응합니다. 왜 바로가 아닐까요? (명령이 거치는 곳)",
              height_cm=2.2 if key else 3.0)
    A("보통 10초 안팎. 명령이 데이터베이스를 거치고 보드가 주기적으로 읽어 가기 때문(폴링).")
    # 앱 순서(⑤ 원격 제어 → ⑥ SELECT)대로 폴링 문항 뒤에 둔다. 한 걸음 더 COUNT(*)도 이 그림을 쓴다.
    guide_figure(doc, "sql.png", 13.0 if key else 16.8, label="SQL 문장 읽는 법")

    deeper(doc, "보드와 데이터베이스의 속사정")
    term_note(doc, "실물 보드의 측정값으로만 속도를 잽니다. 체험 모드의 전송은 실물 보드와 다르므로 아래 예시 300 → 310으로 계산하거나 이 심화를 생략합니다.")
    # 한 줄로 이으면 「초당 ⏎ ___ 개」로 갈렸다. 계산 줄을 직접 내린다
    bullet(doc, f"COUNT(*) 두 번 세기: 처음 {BLANK} 줄 → 30초 뒤 {BLANK} 줄\n"
           f"→ 늘어난 수 ÷ 30 = 초당 {BLANK} 개")
    write_box(doc, "설정은 2초에 한 번(0.5/초)인데 실측이 더 느린 이유", height_cm=1.6 if key else 2.4, indent=0.7)
    A("예) 300 → 310이면 10 ÷ 30 ≈ 0.3/초. 처음 줄 수는 초기화 여부와 보드 가동 시간에 따라 다르므로 차이를 계산. "
      "보드가 데이터를 보낸 뒤 답을 기다리고, 보낼 때마다 서버와 새로 연결하는 시간도 걸려 설정 간격보다 느려질 수 있음. ‘보낼 때마다 새로 연결’ 또는 ‘답을 기다리는 방식’이 "
      "있으면 정답(‘한 번에 한 가지 일만 한다’만 써도 정답). 체험 모드는 「측정값 1회 전송」이나 「자동측정 시작」을 눌러 기록을 만듦. 체험의 전송 간격을 실물 보드의 속도로 해석하지 않음.")
    # 표가 두 개인 이유 · 폴링 이름 · 푸시 · PWM 은 웹 화면에 없는 이야기라 뺐다(2026-10-22).

    # ── 활동 4 ─────────────────────────────────────────
    # 미니 캡스톤 자동화. 수치는 펌웨어(firmware/src/main.cpp autoStep, include/config_edu.h PUMP_RUN_MS)와 같다:
    # 펌프 4초(1·6·9·14번 보드는 10초) 뒤 180초 쉼·연속 3회 한도.
    # 한 걸음 더 「켜는 기준과 끄는 기준」(AUTO_HYST 3%p)은 웹 STEP 4 에 이중 경계 칸이 없어져(c64c0a8) 뺐다(2026-10-22).
    section_icon(section(doc, act_title(4, "활동 4. STEP 4: 미니 캡스톤 자동화"),
            page_break=True),
        "icon-rule.png")
    term_note(doc, "공통 ①②. 오늘 관찰: □ 실물 □ 체험 모드 □ 슬라이드 31~33장. 체험 모드는 화면의 예시이며 실제 보드를 움직이지 않습니다. 아래는 실물 자동화의 원리를 묻습니다.")
    write_box(doc, "① 실물 자동화를 켜면 LED·팬·펌프를 켤지 말지 판단하는 곳은? ( 내 PC의 앱 / 보드 )\n"
                   "그쪽이 판단하면 좋은 점은?", height_cm=2.2 if key else 3.0)
    A("보드. 앱 창을 닫아도, 인터넷이 잠깐 끊겨도 보드는 마지막으로 받은 기준값과 자기 센서값으로 "
      "조명·환기·급수를 계속 판단함. 다만 기준값은 보드 메모리에만 있어서, 전원이 꺼졌다 켜지면 인터넷으로 "
      "다시 받아야 자동화가 돌아감. 참고: 와이파이가 5분 넘게 끊기면 보드가 스스로 다시 켜져, 인터넷이 돌아올 때까지 "
      "자동화가 멈춤.")
    write_box(doc, "② 펌프는 물을 4초(1·6·9·14번은 10초) 준 뒤 3분 쉽니다.\n"
                   "보드가 쉬지 않고 바로 다시 판단하면 무슨 일이 생길까요?", height_cm=2.2 if key else 3.0)
    A("물이 스며 센서 값이 오르기까지 시간이 걸림. 그사이 보드는 마른 값을 보고 물을 또 줌(물이 넘침). "
      "참고: 흙이 젖지 않은 채 연속 3번 주면 보드가 자동 급수를 멈춤(센서가 빠졌거나 물통이 빈 경우의 안전장치).")

    # ── 활동 5 ─────────────────────────────────────────
    # 34장 AI 성능 대결(맞힘 10 · 판단보류 7 · 틀림 0, 학습에 쓰지 않은 잎 10장 · 딸기 9장) · 34-a장 내 AI 성능 검토하기(③④).
    section_icon(section(doc, act_title(5, "활동 5. AI 성능 대결"),
            page_break=True),
        "icon-ai.png")
    term_note(doc, "공통 ①~④. 검토에서 설정 한 번을 바꿔 비교하고 추가 반복·대결 재도전은 선택합니다. 학습은 견본·예비·촬영 사진으로, 채점은 따로 둔 평가 사진으로 합니다.")
    A("자리 코드가 없으면 대결은 생략. 4/4 뒤에는 「내 AI 성능 검토하기」에서 같은 모델의 변경 전후를 비교할 수 있음. 이것도 안 되면 STEP 2 결과나 슬라이드 34·34-a장으로 토의. 다른 사진으로 평가한 방별 점수에 등수를 매기지 않음. 마지막에는 허브 「마무리 퀴즈」 사용.")
    write_box(doc, "① 틀리면 0점인데 판단보류는 7점입니다. 판단보류를 틀림보다 높게 치는 까닭은?",
              height_cm=3.6 if key else 4.5)
    A("AI가 확신이 낮을 때 보류하면 사람이 다시 확인할 수 있음. 판정했다가 틀려서 생기는 손해(병든 잎을 건강하다고 해 약을 안 침, "
      "덜 익은 딸기를 땀)를 막음. 맞힘(10점)보다 낮은 까닭은 사람이 다시 봐야 하는 품이 들기 때문.")
    write_box(doc, "② 대결 시험지는 학습에 쓰지 않은 사진으로만 만들었습니다.\n"
                   "학습에 쓴 사진으로 시험하면 무엇이 문제일까요?", height_cm=3.6 if key else 4.5)
    A("외운 사진으로 시험하면 점수가 실력보다 높게 나옴(홀드아웃 평가와 같은 이유).")
    # 34-a장: 견본·예비·촬영 사진으로 재학습하고 별도 평가 묶음(잎20·딸기15장)으로 채점.
    write_box(doc, "③ 「내 AI 성능 검토하기」에서 평가 사진 점수만 보고 설정을 여러 번 바꿔 가장 높은 판을 골랐습니다.\n"
                   "대결 점수가 평가 사진 점수만큼 오르지 않을 수 있는 까닭은?", height_cm=3.2 if key else 6.0,
              page_break=True)  # ①②와 한 쪽에 넣으면 ④ 하나만 다음 쪽으로 넘어가 검토 두 문항을 한 쪽에 모은다
    A("평가 사진 점수에 맞춰 설정을 고르면 평가 사진에만 맞춘 모델이 되어, 처음 보는 대결 시험지에서는 점수가 덜 나옴(②와 같은 원리). "
      "평가 사진이 잎 20장 · 딸기 15장뿐이라 한두 장 차이로 점수가 크게 움직이는 것도 까닭.")
    write_box(doc, "④ 예비 사진을 더 넣거나 epoch를 늘려도 점수가 계속 오르지는 않습니다. 까닭은?",
              height_cm=3.2 if key else 6.0)
    A("이미 배운 내용이 많으면 epoch를 늘려도 점수가 거의 오르지 않을 수 있음. 너무 오래 학습하면 학습 사진에만 맞춰지는 "
      "과적합이 생길 수도 있음. 예비 사진도 이미 가진 사진과 비슷하면 새로 배울 게 적고, 흰 가루가 잘 안 보이는 병해 잎처럼 "
      "헷갈리는 사진은 오히려 점수를 낮출 수 있음. 평가 사진을 이미 대부분 맞히면 더 오를 자리도 적음.")

    # 수업 전·후 셀프체크(O/X)는 2026-10-21 본인 결정으로 활동지·답지에서 뺐다(활동지는 중요한 이론만).


def emit(key: bool, out: Path, *, page_map: dict[int, str] | None = None,
         tight: dict[str, int] | None = None):
    doc = new_doc()
    start_page_numbering_at_one(doc)
    build_footer(doc)
    build_header(doc)
    build(doc, key=key, page_map=page_map)
    tighten_tails.glue_number_units(doc)     # 숫자와 단위(16초·18번)가 줄 끝에서 갈리지 않게
    tighten_tails.condense(doc, tight or {})   # 렌더해서 찾은 꼬리 문단만 자간을 살짝 좁힌다
    doc.save(out)
    print(f"  wrote {out.relative_to(ROOT)}")
    return out


def to_pdf(paths: list[Path]):
    bundled = Path("/Users/henna/.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/override/soffice")
    soffice = Path(os.environ.get("SMARTFARM_SOFFICE", str(bundled))).expanduser()
    if soffice != bundled or not soffice.is_file():
        raise RuntimeError(f"SMARTFARM_SOFFICE는 번들 LibreOffice 경로여야 합니다: {bundled}")
    for p in paths:
        with document_environment() as font_env:
            subprocess.run(
            [str(soffice), "--headless", "--convert-to", "pdf", "--outdir", str(DOCS), str(p)],
            check=True, capture_output=True, env=font_env,
            )
        print(f"  wrote {(DOCS / (p.stem + '.pdf')).relative_to(ROOT)}")


def extract_activity_pages(pdf_path: Path) -> dict[int, str]:
    """학생 활동지 PDF 에서 활동 N 이 차지하는 쪽 범위("1~7", 한 쪽이면 "8")를 찾는다.
    답지 절 제목 옆 "(활동지 1~7쪽)" 을 달 때 쓴다(FIX-SPEC r2 §2-SHEET-14). 시작 쪽만 달면
    답지 머리글이 활동 1 답 내내 「(활동지 1쪽)」으로 남았다."""
    page_map: dict[int, int] = {}
    reader = pypdf.PdfReader(str(pdf_path))
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        for n in range(1, 6):
            if n in page_map:
                continue
            # 제목은 칩 「활동 N」 + 「 · 」 + 「STEP …」 꼴(마침표 없음, 가운뎃점을 빼먹으면 답지 쪽 표시가 통째로 빠진다). 「활동지 활동 1 칸」 같은 본문 언급과 가르려고 뒤 낱말까지 본다.
            if re.search(rf"활동 {n}[.·\s\u2060]+(STEP|AI 성능 대결)", text):
                page_map[n] = i
    last = len(reader.pages)
    starts = sorted(page_map.items(), key=lambda kv: kv[1])
    ranges: dict[int, str] = {}
    for k, (n, s) in enumerate(starts):
        e = starts[k + 1][1] - 1 if k + 1 < len(starts) else last
        ranges[n] = f"{s}~{e}" if e > s else str(s)
    return ranges


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", action="store_true", help="LibreOffice 로 PDF 도 만든다")
    args = ap.parse_args()

    if not LOGO.exists():
        print(f"경고: 로고가 없어 글자로 대체합니다({LOGO})", file=sys.stderr)

    student_path = DOCS / "스마트팜실습실_활동지.docx"
    key_path = DOCS / "스마트팜실습실_활동지_답지.docx"

    def pdf_of(docx: Path) -> Path:
        to_pdf([docx])
        return DOCS / (docx.stem + ".pdf")

    student = emit(False, student_path)
    page_map: dict[int, str] = {}
    if args.pdf:
        # 꼬리 줄 끌어올리기는 렌더해 봐야 하므로 PDF 를 만들 때만 한다. 활동지를 먼저 다듬어야
        # 그 쪽수로 답지에 활동마다 몇 쪽인지를 채울 수 있다.
        tighten_tails.tighten_loop(lambda t: emit(False, student_path, tight=t), pdf_of)
        page_map = extract_activity_pages(DOCS / "스마트팜실습실_활동지.pdf")

    key = emit(True, key_path, page_map=page_map)
    if args.pdf:
        tighten_tails.tighten_loop(lambda t: emit(True, key_path, page_map=page_map, tight=t), pdf_of)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
