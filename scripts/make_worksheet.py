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
  · 심화(E-1~E-4)는 **별도 기록지로 빼지 않고** 각 활동 안에 '한 걸음 더'로 들어가 있다.
    수업의 한 부분이지 부록이 아니다. 전원이 같은 종이에 같은 칸을 채운다.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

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
ENV_LOCAL = f".{WJ}env.{WJ}local"    # ".env.local" 이 마침표 뒤에서 줄바꿈되지 않도록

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
        "떨어졌다」고", "north-south 성분", "말한 것 →",
        "□ 하나만 눌렀을 때", "□ 둘 다 눌렀을 때", "「수분 상태 판정」은",
        "「AI 종합 소견」은", "(값은 적지 않습니다)",
        "(활동 4에서 적은 값)", "판정? 명령?)", "(강수 형태)",
        "비용(점) = 틀림 × 10 + 보류 × 3", "비용(점) =", "÷ 30 = 초당", "2 * precision * recall",
        "병해 (+과습 경고)",
    ):
        text = text.replace(phrase, bind(phrase))
    text = re.sub(r"\((?:변화|라벨이 전부 맞을 때) [^()]+\)",
                  lambda m: bind(m.group()), text)
    text = re.sub(r"\b(?:200|401|404) =", lambda m: bind(m.group()), text)
    # 짧은 라벨과 쓰기 칸은 함께 이동하되 긴 문장 전체를 묶지는 않는다.
    text = re.sub(r"(?:가장 최근 시각|자바스크립트는|파이썬은|오래된 센서값은)[ \u00a0]+_{3,}",
                  lambda m: bind(m.group()), text)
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
        # 「활동 2 · STEP 2: …」로 찍힌다(칩 없이 「활동 2 STEP 2」로 붙어 읽히던 것).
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
        # 활동 1~8 은 새 쪽에서 시작한다(지휘자 지시). 이러면 "제목만 앞 쪽에 남고 내용은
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


def deeper(doc, text):
    """활동 안의 '한 걸음 더' 소제목. 부록이 아니라 그 활동의 마지막 칸이다.
    왼쪽 세로 막대로 본문과 구분하고, 앱(「한 걸음 더 (심화 · 전원)」)·교안처럼 전원이 한다고 알린다."""
    p = para(doc, f"한 걸음 더: {text}", size=12, bold=True, color=INK, before=20, after=8, indent=0.0)
    _heading_border(p, "left", ACCENT, 12)
    n = para(doc, "심화 · 전원이 합니다. 시간이 끝나면 못 한 칸은 비워 둡니다.",
             size=10, color=GREY, after=10)
    # 소제목과 안내가 쪽 끝에 홀로 남지 않게 다음 문단과 붙여 둔다
    p.paragraph_format.keep_with_next = True
    n.paragraph_format.keep_with_next = True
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


def cell_icon(cell, name, height_cm=0.55):
    """표 칸의 글 앞에 작은 그림을 붙인다"""
    p = cell.paragraphs[0]
    p.paragraph_format.line_spacing = Pt(21)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.AT_LEAST
    pic = p.add_run()
    pic.add_picture(str(IMG / name), height=Cm(height_cm))
    gap = p.add_run("  ")
    if len(p.runs) > 2:
        first = p.runs[0]._r
        first.addprevious(pic._r)
        first.addprevious(gap._r)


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


def build(doc: Document, *, key: bool, page_map: dict[int, int] | None = None):
    """key=False → 학생 배포용 활동지 / key=True → 교사용 답지.
    page_map: {활동 번호: 활동지 쪽 번호} · 답지 절 제목 옆에 "(활동지 N쪽)" 을 달 때 쓴다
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
    guide_figure(doc, "room.png", 16.8, after=8, label="방 번호와 보드 스티커")

    _intro_start = len(doc.paragraphs)

    # ── 수업 전 셀프체크 ────────────────────────────────
    section(doc, "수업 전 셀프체크 (O / X)")
    bullet(doc, "① 공공데이터 API(기상청 날씨)를 부르려면 인증키(접속 열쇠)가 필요하다 ( O / X )")
    bullet(doc, "② AI 학습을 무한정 반복하면 정확도도 끝없이 올라간다 ( O / X )")
    bullet(doc, "③ 좋은 AI는 확신이 없어도 반드시 답해야 한다 ( O / X )")
    A("① O   ② X (수확체감·과적합)   ③ X (판단보류가 있어야 좋은 AI)\n"
      "정답은 수업 전에 공개하지 않음.")

    # ── 오늘의 지도 (슬라이드 3·4) ──────────────────────
    #   도입 이론(4가지 기술의 조합 → 캡스톤)이 활동지에 한 칸도 없었다. 이 그림이 오늘 한 일의 뼈대다.
    section(doc, "오늘의 지도: 네 가지 기술을 연결합니다",
            "슬라이드 3·4를 보고 상자에 기술 이름을 적습니다.", page_break=True)
    _intro_map = figure(doc, "map.png", 16.8, label="오늘의 지도")
    bullet(doc, f"농장에 사람 대신 데이터가 필요한 이유 한 가지 (슬라이드 2-a·2-b): {BLANK*8}")
    A("공공데이터 날씨 · AI 비전 · IoT 센서 · 카메라 → 캡스톤(자동화 규칙). "
      "이유: 고령화·일손 부족·기후 변화 중 하나.")

    # 지도 제목부터 둘째 쪽에 모아 그림만 넘어간 짧은 쪽을 없앤다.
    # 도입의 짧은 체크 문항에 적용한 5차 간격은 유지한다.
    for p in doc.paragraphs[_intro_start:]:
        if p.text.startswith("· "):
            p.paragraph_format.space_before = Pt(18)
            p.paragraph_format.space_after = Pt(4)
    # 지도와 마지막 이유 문항은 공간이 모자라면 함께 다음 쪽으로 이동한다.
    _intro_map.paragraph_format.keep_with_next = True

    # ── 활동 1 ─────────────────────────────────────────
    section_icon(section(doc, act_title(1, "활동 1. STEP 1: 공공데이터 날씨 연결"),
            page_break=True),
        "icon-weather.png")
    # 인증키 값은 학생 개인 발급 값이라도 종이에 남기지 않는다 · 이름 칸만 채우게 한다(FIX-SPEC r2 §2-SHEET-3).
    bullet(doc, f"내가 {ENV_LOCAL}(비밀 설정 파일)에 쓴 한 줄:{NBSP} {BLANK*3} = (값은 적지 않습니다)")
    A("KMA_SERVICE_KEY(전부 대문자·밑줄). 등호 양옆 빈칸·따옴표·세미콜론 없음.")
    bullet(doc, f"기상청 답장의 값:   T1H = {BLANK} °C  ·  REH = {BLANK} %")
    A("실측값이라 정답 없음. 휴대폰 날씨와 비슷하면 통과.")
    para(doc, "지역별 기온: 다섯 지역 버튼을 모두 눌러 적습니다", size=11, before=14, after=8)
    grid(doc,
         ["지역", "기온(°C)", "내 위치(권한이 없으면 서울)와의 차이"],
         [[r, "", ""] for r in ("서울", "양평", "광주", "부산", "제주")],
         widths=[2.6, 3.0, 12.0])
    write_box(doc, "가장 따뜻한 지역과 그 이유", indent=0.0)
    A("보통 남쪽(광주·부산·제주). 날씨에 따라 뒤집혀도 이유가 있으면 정답.")

    deeper(doc, "공공데이터를 해부하기")
    _p_weather = para(doc, "㉠ 「응답 원문 보기」에서 나머지 여섯 칸의 값과 뜻을 적습니다",
         size=11, after=8, indent=0.35)
    _p_weather.paragraph_format.keep_with_next = True
    para(doc, "뜻 고르기: 강수형태 · 1시간 강수량 · 동서 바람 성분 · 남북 바람 성분 · 풍향 · 풍속",
         size=10, color=GREY, after=8, indent=0.35)
    # 여섯 칸의 뜻은 수업 어디에서도 가르치지 않는다. 약자 힌트가 없으면 고등학생이 UUU·VVV·VEC 를 가를 수 없다.
    grid(doc, ["원문 이름", "힌트 (영어 약자)", "오늘 값", "무슨 뜻일까"],
         [["PTY", "Precipitation TYpe", "", ""],
          ["RN1", "RaiN, 1 hour", "", ""],
          ["UUU", "wind U = east-west 성분", "", ""],
          ["VVV", "wind V = north-south 성분", "", ""],
          ["VEC", "VECtor = 방향", "", ""],
          ["WSD", "Wind SpeeD", "", ""]],
         widths=[2.4, 5.6, 2.8, 6.8])
    # 「성분(m/s)」처럼 괄호 앞에서 줄이 갈리지 않게 WJ 로 붙인다(어절 중간 줄바꿈 금지)
    A(f"PTY=강수형태{WJ}(0이면 없음) · RN1=1시간 강수량{WJ}(mm) · UUU=동서 바람 성분{WJ}(m/s) · "
      f"VVV=남북 바람 성분{WJ}(m/s) · VEC=풍향{WJ}(도, 270=서풍) · WSD=풍속{WJ}(m/s). "
      "여섯 칸은 원문 여덟 칸 중 화면이 풀어 준 T1H·REH를 뺀 나머지. "
      "날씨 카드의 하늘 상태는 PTY가 비·눈이면 그것으로, 아니면 초단기예보 SKY로 정함.")
    # 지시 순서를 실제로 하는 순서(화면에서 먼저 → 종이에 옮겨 적기)에 맞춘다(FIX-SPEC r2 §2-SHEET-13).
    _p_url = para(doc, "㉡ 요청 주소를 네 부위로 자릅니다. "
              "화면의 「한 걸음 더: 요청 URL 해부」 셀에서 통과시킨 뒤 옮겨 적습니다",
         size=11, after=8, indent=0.35)
    _p_url.paragraph_format.keep_with_next = True
    # 활동지에는 밑줄·번호 없는 원문만 싣는다(그림을 옮겨 적으면 끝나지 않게). 밑줄 그림은 답지에만.
    figure(doc, "url.png" if key else "url-plain.png", 16.8, after=8, label="요청 URL 해부")
    # 네 부위는 한 묶음이다. 쪽 경계에서 ①~③과 ④가 갈리지 않게 서로 붙이고 간격을 좁힌다.
    # 답지는 답을 사이사이에 넣으면 묶음이 길어지므로 ④ 뒤에 한 줄로 모은다.
    url_parts = [bullet(doc, f"① 프로토콜{NBSP}{BLANK*2}"),
                 bullet(doc, f"② 호스트{NBSP}{BLANK*5}"),
                 bullet(doc, f"③ 경로의 마지막 조각{NBSP}{BLANK*5}"),
                 bullet(doc, f"④ 쿼리스트링을 여는 글자{NBSP}{BLANK}")]
    for p in url_parts[1:]:
        p.paragraph_format.space_before = Pt(4)
    for p in url_parts[:-1]:
        p.paragraph_format.keep_with_next = True
    A("① https  ·  ② apis.data.go.kr  ·  ③ getUltraSrtNcst  ·  ④ ?")
    bullet(doc, "화면에 「찾은 부위 4/4」가 떴나요?  ( O / X )")
    para(doc, "㉢ 응답 상태 번호: 「응답 원문 보기」 맨 위에 있습니다",
         size=11, after=8, indent=0.35).paragraph_format.keep_with_next = True   # 쪽 끝에 홀로 남지 않게
    bullet(doc, f"오늘 내 화면의 번호 ={NBSP}{BLANK*2}")
    # 한 줄에 셋을 늘어놓으면 404 칸만 다음 줄로 떨어졌다. 번호마다 한 칸씩 표로 둔다.
    grid(doc, ["번호", "뜻"], [["200", ""], ["401", ""], ["404", ""]], widths=[3.0, 14.6])
    A("오늘은 200. 200 = 성공 · 401 = 인증키 문제 · 404 = 주소 없음.")
    write_box(doc, f"㉣ 열쇠를 코드가 아니라 {ENV_LOCAL} 에 둔 이유", height_cm=2.2 if key else 3.2)
    A("‘비밀을 코드에서 떼어 놓는다’는 뜻이면 정답(코드를 공개하면 키도 유출됨).")

    # ── 활동 2 ─────────────────────────────────────────
    # 제목에서 "(전이학습)" 을 뺀다 · 같은 쪽 빈칸 "이 방식의 이름: ___" 의 답을 제목이 미리
    # 밝히고 있었다(FIX-SPEC r2 §2-SHEET-2). 개념은 뒤에서 그림·빈칸으로 여전히 배운다.
    section_icon(section(doc, act_title(2, "활동 2. STEP 2: AI 비전 학습"),
            page_break=True),
        "icon-ai.png")
    guide_figure(doc, "ai-flow.png", 16.8, label="AI를 가르치는 다섯 단계")
    # 수업 순서대로 슬라이드 12(전이학습) → 슬라이드 13(내 사진·시험 문제)
    bullet(doc, f"사진 100장 정도로도 되는 이유(슬라이드 12): 이미 사진의 {BLANK*2}을 뽑을 줄 아는 모델{WJ}(MobileNet) 위에 "
                f"내 {BLANK*2}만 얹어 배웁니다.\n이 방식의 이름:{NBSP}{BLANK*2}")
    # 「이 방식의 이름:」 앞은 줄을 직접 바꾼다. 저절로 갈리게 두면 「이름:」 뒤에서 빈칸만 다음 줄로
    # 떨어졌다(밑줄 칸 앞은 NBSP·WJ 로도 LibreOffice 가 줄을 가른다)
    A("특징 / 판별기 / 전이학습.")
    bullet(doc, f"내 딸기 모종을 건강한 잎으로 찍은 사진:  {BLANK} 장")
    A("잎 모드는 건강한 잎 4장이면 통과(병해 잎은 견본으로 배움). 익음 모드는 단계마다 2장부터 다음이 열림(수업 권장 4장).")
    bullet(doc, f"내가 고른 시험 문제(홀드아웃, 클래스마다 약 25%):  건강 {BLANK} 장 · 병해 {BLANK} 장")
    # 앱 기본 선택: defaultHoldCount(50) = floor(50 × 0.25) = 12 (app/control/yolo/parseCells.ts)
    A("기본 선택은 견본 50장의 약 25%로 건강 12장 · 병해 12장(합계 24장). 학생이 직접 바꿨으면 그 장수. "
      "클래스마다 1장 이상, 학습용은 3장 이상 남아야 다음이 열림.")

    term_note(doc, "loss: 정답과 다른 정도(낮을수록 좋음) · "
                   "epochs: 사진 전체를 몇 바퀴 돌며 배울지 · "
                   "learningRate: 한 번에 값을 바꾸는 보폭")
    # 실험 ④(15-a)가 ⑤보다 먼저라 앱 기록표의 홀드아웃 칸은 실험 중 모두 「-」다. 빈칸을 오류로 여기지 않게
    # 여기서 알린다(표 아래 따로 두면 줄이 늘어 표가 다음 쪽으로 밀렸다).
    _t_acc = term_note(doc, "검증 정확도: 학습 중 바퀴마다 시험 문제로 매기는 점수 · "
                   "홀드아웃 정확도: 학습 뒤 시험 문제로 매긴 최종 점수. 아래 표에는 ⑤ 채점 뒤 마지막 회차만(앞 회차는 -)")
    # 답지는 답 줄이 더해져 낱말 풀이~실험 ④ 표 묶음이 통째로 다음 쪽으로 넘어가며 두 쪽이 60%씩만 찼다.
    # 답지에서만 낱말 풀이를 앞 쪽에 남긴다(학생 활동지는 한 쪽에 다 들어가 그대로).
    _t_acc.paragraph_format.keep_with_next = not key
    _p_exp4 = para(doc, "실험 ④ · loss를 더 낮춰 보기 (전원). epochs·learningRate를 "
               "바꿔 세 번 이상 다시 학습합니다",
         size=11, before=14, after=8)
    _p_exp4.paragraph_format.keep_with_next = True   # 안내문이 표와 떨어져 쪽 끝에 홀로 남지 않게
    grid(doc, ["회차", "epochs", "learningRate", "훈련 loss", "검증 정확도(%)", "홀드아웃 정확도(%)"],
         [[str(i), "", "", "", "", ""] for i in (1, 2, 3)],
         widths=[1.2, 1.9, 3.0, 2.1, 3.4, 3.4])
    A("채워진 홀드아웃 값은 검증 정확도와 같은 시험 사진으로 매겨 같을 수 있음. "
      "이 수업은 검증과 최종 시험에 같은 홀드아웃 한 묶음을 씀(실무에서는 학습·검증·시험 셋으로 나눔).")
    bullet(doc, f"가장 낮은 loss {BLANK}")
    A("표의 훈련 loss 최솟값(학생마다 다름).")
    bullet(doc, "그때 검증 점수도 가장 높았나요? ( 예 / 아니요 )")
    A("최저 loss 배지와 최고 검증 정확도 배지가 같은 줄이면 ‘예’, 다른 줄이면 ‘아니요’. "
      "다른 줄이면 훈련 loss만으로 실력을 알 수 없다는 증거(과적합이거나 시험 24장의 오차, 한 장이 약 4.2%p).")
    # 그림은 학생이 표를 채우고 반전을 스스로 찾은 뒤, 정리 상자 앞에서 확인하는 순서로 둔다
    # (교안 설계: 실험 ④는 학생이 먼저 발견하게 한다 · 그림을 표보다 앞에 두면 정답을 먼저 보여준다).
    guide_figure(doc, "overfit.png", 16.8, label="외우기와 실력은 다르다")
    write_box(doc, "이 실험에서 알게 된 것 한 줄", height_cm=1.5)
    A("‘loss가 낮아도 검증 정확도가 늘 높지는 않다’ 또는 "
      "‘learningRate가 너무 크면 학습이 무너진다’면 정답.")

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
    bullet(doc, f"정밀도 = TP ÷ (TP + FP) = {BLANK} %")
    bullet(doc, f"판단보류가 나온 장수 {BLANK} 장")
    A("홀드아웃 정확도 = (TP+TN) ÷ 전체 시험 장수, 정밀도 = TP ÷ (TP+FP). 판단보류는 화면에 없으면 0장. "
      "판단보류 사진도 정확도에서는 AI가 가장 높게 본 칸으로 맞음·틀림을 셈.")
    term_note(doc, "%p(퍼센트포인트): 두 퍼센트의 차이(80% → 90%는 10%p)")
    bullet(doc, f"실험 ①-A(데이터 양): 전체 학습 {BLANK} % → 클래스당 4장 {BLANK} % (변화 {BLANK} %p)")
    A("대체로 떨어짐(실측 90번 평균: 91.0% → 67.4%, 한 번 돌리면 ±6~9%p 흔들림). 오르거나 그대로여도 정상(시험 24장이면 한 장에 약 4%p).")
    term_note(doc, "라벨(정답표): 사진마다 붙인 정답(건강/병해)")
    bullet(doc, f"실험 ①-B(라벨 오염): {BLANK} 장 오염 시 {BLANK} % (라벨이 전부 맞을 때 {BLANK} %)")
    A("대체로 떨어짐. 연습판 실험이라 저장된 내 모델은 바뀌지 않음.")
    # hold.png 는 "실험 ② · 판단보류 기준" 문항 바로 위로(FIX-SPEC r2 §2-SHEET-10). 폭도 그림의
    # 작은 글자가 읽히도록 폭 15cm로 배치한다.
    guide_figure(doc, "hold.png", 15.0, before=14, label="모르면 모른다고 하기")
    # 한 줄로 이으면 마지막 「___ %」만 다음 줄로 떨어졌다. 둘째 줄을 직접 연다
    bullet(doc, f"실험 ② · 판단보류 기준: 기준을 {BLANK} % 로 올리니\n"
                f"판정한 비율 {BLANK} %, 판정한 것 중 정확도 {BLANK} %")
    A("기준을 올리면 판정한 비율은 줄고 판정한 것 중 정확도는 대체로 오름.")
    bullet(doc, f"(시간 되면) 실험 ③ · AI가 가장 크게 본 자리 {BLANK}(잎 안 / 배경)  ·  "
                f"배경이면 믿어도 될까요? ( O / X )")
    A("잎 안이면 O, 배경이면 X(판정 근거가 어긋남).")
    bullet(doc, f"진단한 사진의 판정 {BLANK*2}  ·  신뢰도 {BLANK} %")
    A("건강한 잎 / 병해 의심 / 판단보류 중 하나(신뢰도 75% 미만이면 판단보류, 학습 범위 밖은 퍼센트 없이 판단보류).")
    write_box(doc, "실험에서 알게 된 것 한 줄", height_cm=1.5)
    A("‘데이터가 적거나 정답표가 틀리면 실력이 떨어진다’ 또는 ‘기준을 높이면 덜 판정한다’면 정답.")

    deeper(doc, "점수를 의심하기")
    _p_metric_cells = para(doc, "① 화면 아래 「성적 지표 코드 셀 3개」에 식을 칩니다",
         size=11, after=8, indent=0.35)
    _p_metric_cells.paragraph_format.keep_with_next = True
    term_note(doc, "recall(재현율): 실제 병 중 AI가 찾아낸 비율 · "
                   f"F{WJ}1: 정밀도와 재현율을 함께 반영한 점수(둘 중 하나가 0이면 F{WJ}1{WJ}도 0)")
    grid(doc, ["셀", "내가 친 식", "나온 값(%)"],
         [["precision.js", "const precision =", ""],
          ["recall.js", "const recall =", ""],
          ["f1.js", "const f1 =", ""]],
         widths=[3.6, 9.0, 4.8])
    A("const precision = tp / (tp + fp); · const recall = tp / (tp + fn); · const f1 = 2 * precision * recall / (precision + recall);")
    write_box(doc, "② 농장에서는 오탐과 놓침 중 무엇이 더 비쌀까요? 이유도 한 줄", height_cm=1.5)
    A("근거가 있으면 어느 쪽이든 정답. 오탐 = 농약·물 낭비, 놓침 = 병이 번짐.")
    write_box(doc, "③ F1을 그냥 평균으로 바꾸면 무엇이 달라질까요?", height_cm=2.2)
    A(f"평균은 한쪽이 0이어도 높게 나오지만 F{WJ}1{WJ}은 0. ‘한쪽만 좋은 모델에 속지 않는다’는 요지면 정답.")
    _p_sweep = para(doc, "④ 기준을 옮기며 점 다섯 개를 찍습니다. "
              "보류 장수는 화면의 「n/N장 판정 · m장 판단보류」에서 읽습니다",
         size=11, after=8, indent=0.35)
    _p_sweep.paragraph_format.keep_with_next = True   # 안내문이 쪽 끝에 홀로 남고 표만 다음 쪽으로 넘어가지 않게
    # 비용 칸(⑤)은 같은 다섯 점에서 바로 나온다. 표를 따로 두지 않고 열을 늘려 슬라이더를 한 번만 옮기게 한다.
    term_note(doc, "틀림(장) = (시험 장수 − 보류) × (100 − 판정한 것 중 정확도) ÷ 100, 반올림 · "
                   "비용(점) = 틀림 × 10 + 보류 × 3")
    grid(doc, ["기준 신뢰도", "판정한 비율(%)", f"판정한 것 중 정확도{WJ}(%)", "보류(장)", "틀림(장)", "비용(점)"],
         [[f"{v} %", "", "", "", "", ""] for v in (50, 60, 75, 85, 95)],
         widths=[2.4, 3.0, 3.6, 2.6, 2.6, 3.4])
    # 빈 좌표축: 위 표를 채운 다섯 점을 손으로 직접 찍어 곡선을 눈으로 본다(FIX-SPEC r2 §2-SHEET-11).
    figure(doc, "axes.png", 11.2, before=14, label="판정 기준과 정확도")   # 11.2cm 면 표 아래 빈 자리에 함께 든다(10쪽 아래 절반이 비었음)
    A("기준을 올리면 판정한 비율은 내려가고 정확도는 대체로 오름(왼쪽 위로). 보류는 늘고 틀림은 줄어듦. "
      f"5{WJ}0%에서도 학습 범위 밖 사진은 보류로 남을 수 있음. 점이 매끈하지 않아도 정상.")
    _p_cost = para(doc, "⑤ 비용으로 기준 고르기",
         size=11, before=14, after=8, indent=0.35)
    _p_cost.paragraph_format.keep_with_next = True
    bullet(doc, f"비용이 가장 작은 기준: {BLANK} %  ·  앱 기준 75%와 ( 같다 / 다르다 )")
    A("자기 표에서 비용이 가장 작은 기준이면 정답. "
      "예(가정한 숫자): 보류 0·1·4·9·16장, 틀림 6·5·3·1·0장 → 비용 60·53·42·37·48점 → 85%. "
      "다섯 칸이 모두 같으면 ‘어느 기준이든 같다’.")
    write_box(doc, "보류 1장이 6점이면 가장 좋은 기준은 ( 올라간다 / 내려간다 ). 이유 한 줄",
              height_cm=2.2)
    A("내려간다. 보류가 비싸지면 기준을 낮춰야 비용이 줄어듦. 위 예로는 60·56·54·64·96점 → 75%.")
    bullet(doc, f"(도전) 신뢰도가 p인 사진을 판정하면 예상 손해는 (1 − p) × 10점, 보류하면 3점. 둘이 같아지는 p = {BLANK} %  ·  "
                f"기준 75%는 보류 1장을 {BLANK} 점으로 본 셈")
    A("70% · 2.5점. (1 − p) × 10 = 3 → p = 0.7, (1 − 0.75) × 10 = 2.5. 표에서 고른 기준과 달라도 정상.")
    # ⑥ 앞 강제 나눔을 없애 앞의 도전 문항만 별도 쪽에 남지 않게 한다.
    bullet(doc, f"⑥ learningRate 를 0.1 로 올려 다시 학습했을 때 loss는 어떻게 되나요?{NBSP}{BLANK*6}")
    # 「7.8」이 줄 끝 소수점 뒤에서 갈렸다(ko-KR 줄바꿈이라 WJ 로도 못 막음). 실측 줄을 직접 내린다
    A("큰 값에서 내려가지 않고 조금 오른 뒤 평평해짐(검증 점수 50%). 「널뛴다」는 정답 아님.\n"
      "실측 30번 평균: loss 6.3 → 7.8 → 8.0, 검증 점수 30번 모두 50%.")
    _p_err = para(doc, "⑦ 점수의 오차 범위",
         size=11, before=14, after=8, indent=0.35)
    # 활동지는 ⑥과 ⑦을 자연스럽게 이어 한두 줄짜리 넘침 쪽을 흡수한다.
    # 답지는 실험 ①-A 해석 앞 나눔만 유지해 범위 계산과 뒤 해석의 분량을 나눈다.
    _p_err.paragraph_format.keep_with_next = True
    term_note(doc, "오차 범위: 시험 사진이 적어 생기는 점수의 흔들림. 어림식 ± 1 ÷ √n (n = 시험 장수). "
                   "시험 사진을 새로 뽑으면 100번 중 95번쯤 이 폭 안에 듭니다")
    bullet(doc, f"내 시험 장수 n = {BLANK} 장  →  한 장 = 100 ÷ n ≈ {BLANK} %p")
    A("24장이면 약 4.2%p(100 ÷ 24).")
    bullet(doc, f"1 ÷ √n ≈ {BLANK}  →  오차 범위 ± {BLANK} %p")
    bullet(doc, f"내 홀드아웃 정확도 {BLANK} % 의 범위: {BLANK} % ~ {BLANK} %")
    A("24장이면 √24 ≈ 4.9, 1 ÷ 4.9 ≈ 0.20 → ± 약 20%p. 75%면 55% ~ 95%(100%를 넘으면 100%에서 자름).")
    write_box(doc, f"· 실험 ①-A 점수 {BLANK} % 는 이 범위 ( 안 / 밖 ). 이 한 번으로 「데이터가 줄어 실력이 떨어졌다」고 "
                   f"단정할 수 있을까요? ({NBSP}O{NBSP}/{NBSP}X{NBSP}) 이유 한 줄", height_cm=2.2,
              page_break=key)
    A("범위 안이면 X, 밖이면 O. ‘이 시험지로는 판정할 수 없다’는 이유면 정답. 참고: 90번 평균은 91.0% → 67.4%로 실제로 떨어짐(여러 번 재야 보임).")
    bullet(doc, f"범위를 ± 5%p 로 좁히려면 시험 사진이 몇 장 필요할까요? {BLANK} 장")
    A("400장. 1 ÷ √n = 0.05 → √n = 20 → n = 400.")

    # ⑨ 데이터 편향 찾기(슬라이드 19-a, 잎 모드만). 수업에서는 19장 '한 걸음 더' 뒤에 오므로 활동 2 맨 끝에 둔다.
    # 위 '한 걸음 더' 띠와 섞이지 않게 전원 활동 소제목을 따로 단다. 앱에서 정답을 열기 전에 적는 칸.
    _p_bias = para(doc, "데이터 편향 찾기 (전원)", size=12, bold=True, color=GREEN, before=18, after=8, indent=0.0)
    _p_bias.paragraph_format.keep_with_next = True
    _p_bias_note = para(doc, "건강한 잎 10장을 판정해 본 뒤, 정답을 보기 전에 적습니다",
                        size=11, after=8, indent=0.35)
    _p_bias_note.paragraph_format.keep_with_next = True
    bullet(doc, f"10장 중 건강으로 맞힌 장수 {BLANK} 장 → 다시 학습 뒤 {BLANK} 장", indent=0.7)
    A("대체로 늘어남(측정 평균 0.5장 → 9.5장).")
    write_box(doc, "왜 그럴까요? 견본 두 상자는 병 말고 무엇이 다를까요?", height_cm=2.2)
    A("각도·거리·배경처럼 찍은 방식의 차이를 하나라도 짚으면 정답. 건강 견본은 잎 한 장을 가운데에 반듯하게, "
      "병해 견본은 병든 부분을 가까이·비스듬히 찍은 사진이 많음(데이터 편향).")

    # ── 활동 3 ─────────────────────────────────────────
    section_icon(section(doc, act_title(3, "활동 3. STEP 3: 실물 보드(SQL · 입출력 핀 · 센서)"),
            page_break=True),
        "icon-sensor.png")
    # 셋을 한 줄로 이으면 「틀렸던 ⏎ 곳 ___」으로 갈렸다. 셋째 칸은 줄을 직접 바꾼다
    bullet(doc, f"LCD 에 띄운 내 이름(영문){NBSP}{BLANK*2}  ·  SQL 이 한 번에 통과했나요? ( O / X )\n"
                f"틀렸던 곳{NBSP}{BLANK*2}")
    A("update public.devices set lcd_name = '내이름' where id = 'esp32-NN'; "
      "자주 틀리는 곳: 키워드 소문자(수업 약속), 등호 양옆 한 칸씩 띄기(.env 줄과 반대), 마지막 세미콜론, 남의 보드 번호.")
    para(doc, "GPIO 관찰 기록표: 다섯 핀을 모두 시험합니다", size=11, before=14, after=8)
    grid(doc,
         ["핀 번호", "관찰한 것", "내 추측(무엇이 연결됐을까요?)"],
         [[p, "", ""] for p in ("18", "19", "23", "26", "27")],
         widths=[2.4, 7.4, 7.8])
    A("18 = LED 조명 · 19 = 환기팬 · 23 = 물 펌프 · 26 · 27 = 미배선(아무 일 없음). "
      "미리 공개하지 않음(앱 채점 뒤 화면에 나옴).")
    bullet(doc, f"입김 불기 전 습도 {BLANK} % → 입김 뒤 {BLANK} % (변화 {BLANK} %p)")
    bullet(doc, f"물 주기(펌프 4초) 전 토양수분 {BLANK} % → 급수 뒤 {BLANK} % (변화 {BLANK} %p)")
    A("입김 뒤 습도는 뚜렷이 오름. 토양수분은 변화가 작을 수 있음. 작은 흔들림은 센서 노이즈.")
    guide_figure(doc, "sql.png", 16.8, label="SQL 문장 읽는 법")
    bullet(doc, f"내 SELECT가 돌려준 행 수 {BLANK} 줄  ·  맨 윗줄 습도 {BLANK} %  "
                f"·  가장 최근 시각 {BLANK*2}")
    A("행 수 = limit 숫자(limit 5면 5줄). 맨 윗줄이 가장 최근 값.")
    bullet(doc, f"버튼을 누르고 실물이 반응할 때까지 {BLANK} 초")
    write_box(doc, "왜 바로가 아닐까요? (명령이 거치는 곳)", height_cm=1.6)
    A("보통 10초 안팎. 명령이 데이터베이스를 거치고 보드가 주기적으로 읽어 가기 때문(폴링).")

    deeper(doc, "보드와 데이터베이스의 속사정")
    # 한 줄로 이으면 「초당 ⏎ ___ 개」로 갈렸다. 계산 줄을 직접 내린다
    bullet(doc, f"① count(*) 두 번 세기: 처음 {BLANK} 줄 → 30초 뒤 {BLANK} 줄\n"
                f"→ 늘어난 수 ÷ 30 = 초당 {BLANK} 개")
    write_box(doc, "설정은 2초에 한 번(0.5/초)인데 실측이 더 느린 이유", height_cm=1.6, indent=0.7)
    A("예) 11,300 → 11,303이면 3 ÷ 30 ≈ 0.1/초(8~10초에 한 줄). 이유에 ‘보드가 한 번에 한 가지 일만 한다(블로킹)’ "
      "또는 ‘보낼 때마다 서버와 새로 연결한다’가 있으면 정답.")
    bullet(doc, f"② 표가 두 개인 이유: sensor_readings 는{NBSP}{BLANK*3}, devices 는{NBSP}{BLANK*3}")
    A("sensor_readings = 측정값을 계속 쌓음 · devices = 현재 상태를 덮어씀.")
    bullet(doc, f"③ 앱이 2초마다 ‘새 거 있어요?’ 하고 묻는 방식의 이름{NBSP}{BLANK*2}  ·  서버가 먼저 알려주는 방식의 이름{NBSP}{BLANK*2}")
    bullet(doc, f"먼저 알려주는 쪽이 좋은 점 하나:{NBSP}{BLANK*6}", indent=0.7)
    A("폴링 / 푸시. 좋은 점: 즉시 알 수 있음 또는 헛질문이 없음.")
    bullet(doc, f"④ 켜고 끄기를 1초에 수백 번 반복해 밝기를 만드는 신호의 이름: {BLANK*2}")
    A("PWM(오늘 보드 펌웨어는 PWM을 쓰지 않음).")

    # ── 활동 4 ─────────────────────────────────────────
    section_icon(section(doc, act_title(4, "활동 4. STEP 4: 웹캠 촬영과 AI 판정"),
            page_break=True),
        "icon-camera.png")
    # 활동 4는 칸이 셋뿐이라 한 쪽의 30%만 차고 나머지가 비었다. 칸 수는 그대로 두고
    # 손으로 쓸 자리를 넓힌다: 신뢰도 둘은 표로, 「어떻게 했더니」는 쓰기 칸으로.
    grid(doc, ["찍은 방법", "신뢰도(%)"],
         [["가까이 · 밝게 찍었을 때", ""], ["멀리 · 어둡게 찍었을 때", ""]],
         widths=[8.5, 8.5])
    para(doc, "학습 범위 밖이면 퍼센트 대신 「범위 밖」으로 적습니다",
         size=10, color=GREY, after=8, indent=0.35)
    A("대체로 가까이·밝게 쪽이 높음.")
    bullet(doc, "「판단보류」가 나온 적이 있나요? ( O / X )")
    write_box(doc, "어떻게 했더니 판정이 됐나요?", height_cm=2.2 if key else 3.2, indent=0.7)
    A("신뢰도 75% 미만이면 판단보류. 가까이·밝게·초점을 맞춰 다시 찍으면 대개 판정됨. 학습 범위 밖이면 잎이 화면을 가득 채우게 찍음.")
    # (한 걸음 더, 전원): 앱 STEP 4 「한 걸음 더 (심화 · 전원)」 칸. 34장 「한 걸음 더」 3분에 전원이 한다(2026-10-18 본인 결정).
    bullet(doc, f"(한 걸음 더, 전원) 「한 걸음 더」 칸의 HOLD 를{NBSP}{BLANK} 로 바꾸니 같은 사진의 "
                f"판정이{NBSP}{BLANK*3} 로 달라졌습니다")
    # "STEP 2 ⑦" 은 앱 내부 세부 단계 번호일 뿐 활동지 어디에도 나오지 않는다 · 활동지에 있는
    # 이름(판단보류 기준 실험)으로 바꿔 부른다(FIX-SPEC r2 §2-SHEET-14).
    A("낮추면(예: 0.6) 보류였던 사진이 판정되고, 높이면(예: 0.9) 판정되던 사진이 보류로 넘어감. 기본 HOLD = 0.75.")
    A("참고: 학습 범위 밖 사진은 HOLD 를 낮춰도 보류. 저장·채점에 쓰는 기준 75%는 그대로.")

    # ── 활동 5 ─────────────────────────────────────────
    section_icon(section(doc, act_title(5, "활동 5. 캡스톤: 변수에 이름 붙이고 규칙 쓰기"),
            page_break=True),
        "icon-rule.png")
    para(doc, "① farm_data.py: 내가 붙인 아홉 개 이름", size=11, before=3, after=8, indent=0.35)
    grid(doc,
         ["뜻", "내가 쓴 이름", "뜻", "내가 쓴 이름"],
         [["토양수분(%)", "", "비 예보(참/거짓)", ""],
          ["공기 습도(%)", "", "병해 의심(참/거짓)", ""],
          ["센서 온도(°C)", "", "해충 흔적(참/거짓)", ""],
          ["바깥 기온(°C)", "", "열매 감지(참/거짓)", ""],
          ["(없음)", "", "잎 시듦(참/거짓)", ""]],
         widths=[4.2, 4.2, 4.6, 4.6])
    A("soil · hum · temp · outside_temp / rain_forecast · disease · pest · fruit · wilting. "
      "전부 소문자, 두 단어는 밑줄(_).")
    # 위 표와 괘선이 겹치지 않게 그림 앞에 간격을 준다(FIX-SPEC r2 §2-SHEET-10).
    guide_figure(doc, "rule.png", 16.8, before=10, label="자동화 규칙 한 줄")
    para(doc, "② farm_rules.py: 내가 타이핑한 대표 규칙", size=11, before=20, after=8, indent=0.35)
    grid(doc,
         ["대표 규칙 코드 한 줄 (if 조건: 행동())", "왜 그 조건에 그 행동인가 (근거 한 줄)"],
         [["", ""], ["", ""], ["", ""]],
         widths=[9.0, 8.6])
    A("② 표: if 조건: 행동() 형태(세미콜론 없음)이고 이름이 판서와 같으면 정답. 물 주기 조건은 hum이 아니라 soil.")
    # "예) if soil < 40…" 줄은 뺀다 · 바로 위 rule.png 그림이 같은 예시를 이미 보여 준다(FIX-SPEC r2 §2-SHEET-10).
    # "SQL은" 처럼 라틴 낱말과 조사 사이에 공백이 없으면 그 사이에서 줄이 갈리기도 한다
    # ("F1도" 와 같은 문제, FIX-SPEC r2 §2-SHEET-7) · SQL 뒤에만 WJ 를 끼운다.
    bullet(doc, f"오늘 친 세 언어의 끝맺음 (슬라이드 32): 자바스크립트는{NBSP}{BLANK*2} · SQL{WJ}은{NBSP}{BLANK*3} · 파이썬은{NBSP}{BLANK*3}")
    A("자바스크립트 = 문장 끝 세미콜론 · SQL = 완성된 문장에 세미콜론 · 파이썬 = 콜론과 들여쓰기(세미콜론 없음).")
    bullet(doc, "내 규칙이 실물을 움직였다면 체크:  □ LED   □ 환기팬   □ 펌프(급수 1회)")
    A("실물 행동은 LED·환기팬·급수 세 가지. 실물 연동에서 fruit·wilting·pest는 늘 거짓이라 "
      "그 규칙은 「대기」로 남음(고장 아님, 시뮬레이터에서 확인). 나머지 조건은 실제로 평가됨.")

    deeper(doc, "시스템으로 보기")
    bullet(doc, f"① 같은 잎, 다른 조건: 가까이·밝게 {BLANK} % vs 멀리·어둡게 {BLANK} % (활동 4에서 적은 값)")
    _same_leaf_box = write_box(doc, "왜 달라질까요?", height_cm=2.2, indent=0.7)
    if key:
        _keep_block(_same_leaf_box._tbl, doc)
    A("대체로 가까이·밝게가 높음(견본 촬영 조건과 비슷해서). 반대여도 ‘조건이 바뀌면 성능이 바뀐다’를 짚으면 정답.")
    term_note(doc, "채터링(chattering): 경계값 근처에서 켜짐·꺼짐이 짧게 반복되는 현상")
    # 「한 걸음 더」는 전원이지만 ② 이중 경계는 38장 결합 미션 ①을 마친 학생만 한다(앱·교안·대본과 같은 기준).
    _p_hyst = para(doc, "② 이중 경계: 결합 미션 ①을 마친 학생만", size=10, color=GREY, before=20, after=4, indent=0.35)
    _p_hyst.paragraph_format.keep_with_next = True
    bullet(doc, "② 40% 근처의 채터링 막기: 화면의 「채터링과 이중 경계」 칸에 넣고 옮겨 적습니다").paragraph_format.space_before = Pt(4)
    bullet(doc, f"켜는 경계 {BLANK} %", indent=0.7)
    bullet(doc, f"끄는 경계 {BLANK} %", indent=0.7)
    bullet(doc, f"완충 구간 {BLANK} %p", indent=0.7)
    bullet(doc, f"경계를 두 개 두는 설계의 이름: {BLANK*2}", indent=0.7)
    A("히스테리시스. 켜는 경계 < 끄는 경계면 통과(수치는 자유, 완충 구간 3%p 미만이면 앱이 되돌림). "
      "② 이중 경계는 결합 미션 ①을 마친 학생만(못 했으면 빈칸).")
    # 활동지는 ③부터 다음 쪽으로 보내 ④만 남던 짧은 쪽에 함께 배치한다.
    write_box(doc, "③ 펌프는 왜 앱이 아니라 보드가 스스로 멈출까요?", height_cm=2.2,
              page_break=not key)
    bullet(doc, f"이 설계의 이름:{NBSP}{BLANK*2}", indent=0.7)
    A("fail-safe. ‘앱·인터넷이 끊겨도 보드가 스스로 멈춘다’면 정답.")
    A("참고: 보드는 4초 뒤 스스로 끄기 · 55초 안 재급수 거부 · 명령 자가 리셋. 앱은 60초 간격 · 연동 한 번에 5회.")
    _p_and = para(doc, "④ 조건 두 개를 and 로 묶은 규칙 (예: 습도도 높고 온도도 높으면)",
         size=11, after=8, indent=0.35)
    _p_and.paragraph_format.keep_with_next = True
    bullet(doc, f"if {BLANK*2} and {BLANK*2}: {BLANK*2}", indent=0.7)
    bullet(doc, f"같은 내용을 규칙 두 개로 나눠 만들면 {BLANK} 가 됩니다", indent=0.7)
    write_box(doc, "무엇이 달라지나요?", height_cm=2.2, indent=0.7)
    A("예) if hum > 80 and temp > 30: fan_on(). 빈칸은 OR. and는 둘 다 참일 때만, 두 규칙은 한쪽만 참이어도 발동.")
    _p_loop_diagram = para(doc, "⑤ 오늘의 순환도: 화살표마다 흐르는 것을 점선 칸에 적습니다 (측정값? 조회? 사진? 판정? 명령?)",
         size=11, after=8, indent=0.35)
    _p_loop_diagram.paragraph_format.keep_with_next = True
    # 좌우 2cm 여백에 맞춰 본문 폭 17cm 안에 배치한다. 빈 칸의 인쇄 크기는 렌더 때 확인한다.
    figure(doc, "loop.png", 16.8, label="오늘의 순환도")
    # 「규칙→보드」가 화살표 뒤에서 갈리지 않게 화살표 양옆을 WJ 로 붙인다
    A(("보드→DB: 측정값(INSERT) · DB→앱: 조회한 값(SELECT) · 앱→모델: 사진 · 모델→규칙: 판정(disease 등) · 규칙→보드: 명령(pump_on 등, 데이터베이스를 거쳐). "
       "낱말이 달라도 흐름의 종류가 맞으면 정답.").replace("→", f"{WJ}→{WJ}"))

    # ── 활동 6: 심화 모듈(학생 실습) ────────────────────
    #   활동 5 의 순환도 상자 바로 뒤에 이어 붙인다. 예전에는 새 쪽에서 시작했지만,
    #   활동 6 이 실습 기록표로 커지면서 상자 하나만 남은 빈 쪽이 생겼다.
    #   이제는 활동마다 새 쪽에서 시작하므로(지휘자 지시) 이 사정은 더 안 맞는다 · page_break=True 로 새 쪽을 연다.
    section(doc, act_title(6, "활동 6. 두 데이터를 합쳐 결합 규칙을 직접 만듭니다"),
            page_break=True)
    # 한 줄로 이으면 「만 압니다」만 다음 줄로 떨어졌다. 둘째 문장 앞에서 줄을 직접 바꾼다
    bullet(doc, f"① 잎만 보면 {BLANK*2} 만 알고, 흙만 보면 {BLANK*2} 만 압니다.\n"
                f"둘을 합치면 {BLANK*2} 라고 말할 수 있습니다.")
    A("잎만 보면 ‘노랗다(황화)’만, 흙만 보면 ‘젖었다’만. 둘을 합치면 ‘과습’.")
    _p_leaf_matrix = para(doc, "② 같은 노란 잎, 흙 상태에 따라 달라지는 결론", size=11, before=14, after=8, indent=0.35)
    _p_leaf_matrix.paragraph_format.keep_with_next = True
    t6 = grid(doc, ["잎 판정", "흙 상태", "결론은?"],
         [["노란 잎(황화)", "젖어 있음", ""],
          ["노란 잎(황화)", "적정", ""],
          ["노란 잎(황화)", "말라 있음", ""]],
         widths=[5.0, 4.6, 8.0])
    for i, soil_img in enumerate(("soil-wet.png", "soil-ok.png", "soil-dry.png"), start=1):
        cell_icon(t6.rows[i].cells[0], "leaf.png")
        cell_icon(t6.rows[i].cells[1], soil_img)
    A("젖음 → 과습 · 적정 → 영양·기타 의심 · 마름 → 판단보류(신호가 엇갈려 단정하지 않음).")
    # 활동지는 ③ 앞 나눔을 해제해 두 짧은 쪽을 합친다.
    # 답지는 해설 분량이 있으므로 ③ 앞 나눔을 유지한다.
    para(doc, "③ 캡스톤 「한 걸음 더: 결합 진단」 미션 ①을 만듭니다(②는 다 한 학생만). 변수 이름은 판서의 표에 있습니다",
         size=11, before=14, after=8, indent=0.35, page_break=key)
    grid(doc, ["미션", "내가 친 규칙 한 줄", "완성?"],
         [["① 젖은 흙 + 병해 의심", "if", "O / X"],
          ["② 마른 흙 + 시든 잎", "if", "O / X"]],
         widths=[4.6, 10.0, 2.8])
    A("if soil > 60 and disease: notify()  ·  if soil < 40 and wilting: give_water()  (행동은 자유). "
      "미션 ①이 되면 통과.")
    A("참고: 미션 ① 「흙이 젖었는데 AI가 병해를 의심하면 → 과습을 의심한다」는 교안 결합 판정 매트릭스 첫 줄 "
      "「병해 (+과습 경고)」의 과습 경고. ②까지 하면 화면 아래에 「결합 규칙 2/2」.")
    bullet(doc, "④ 시뮬레이터의 「폭우」·「병해 발생」을 눌러 봅니다. 규칙이 반응한 쪽에 체크: "
                "□ 하나만 눌렀을 때  □ 둘 다 눌렀을 때")
    A("둘 다 눌렀을 때만 발동(and).")
    # 한 줄로 이으면 「계산한 ⏎ 답,」으로 갈렸다. 둘째 칸 앞에서 줄을 직접 바꾸고, 첫 줄이 넘치지 않게 첫 빈칸을 한 칸 줄인다
    bullet(doc, f"⑤ 슬라이드의 두 칸(실제 서비스 예시): "
                f"「수분 상태 판정」은{NBSP}{BLANK*2} 로 계산한 답,\n"
                f"「AI 종합 소견」은{NBSP}{BLANK*3} 가 사람의 말로 쓴 것입니다")
    A("정해진 조합표(규칙) / 생성형 AI.")
    bullet(doc, "⑥ AI를 믿을 수 있게 만드는 규칙 세 가지")
    bullet(doc, f"모를 땐 {BLANK*2}      · 없는 값은 {BLANK*2}      · 오래된 센서값은 {BLANK*2}", indent=0.7)
    A("판단보류한다 · 지어내지 않는다(환각 방지) · 밝힌다(STEP 3 화면도 50초 넘게 새 값이 없으면 "
      "「50초 넘게 새 값이 없어요. 보드의 전원과 화면(LCD)을 확인해 보세요.」를 띄움)")

    # ── 활동 7: 캡스톤 대결(덱 40-a ③ AI 공통 시험 · 40-b ④·⑤ 자동 스마트팜 대결) ──
    #   점수는 방마다 달라 답지에 예시 숫자를 쓰지 않는다. 2시간판은 대결을 한 판만 하므로
    #   학생 문구는 「하지 않은 대결은 비워 둡니다」로 둔다(학생은 몇 시간판인지 모른다).
    #   칸 머리는 번호 대신 낱말로 쓴다: 캡스톤 화면의 ③·④·⑤ 번호와 섞이지 않게(교안 12절과 같은 이름).
    section_icon(section(doc, act_title(7, "활동 7. 캡스톤 대결: AI 공통 시험과 자동 스마트팜 대결"),
            page_break=True),
        "icon-rule.png")
    para(doc, "공통 시험", size=11, before=3, after=8, indent=0.35)
    bullet(doc, f"내 점수 {BLANK} 점", indent=0.7)
    bullet(doc, f"맞힘 {BLANK} 장  ·  판단보류 {BLANK} 장  ·  틀림 {BLANK} 장", indent=0.7)
    A("점수 = 맞힘 × 10 + 판단보류 × 7 (틀림 0점). 세 장수의 합 = 시험 사진 장수. "
      "점수는 선생님이 시험을 마감한 뒤 화면에 나옴.")
    write_box(doc, "판단보류 7점의 까닭: 틀림(0점)보다 높은 까닭 한 줄", height_cm=2.2 if key else 3.2)
    A("모를 때 보류하면 잘못된 판단(예: 병든 잎을 건강하다고 해 약을 안 침)으로 생기는 손해를 막음. "
      "결정이 사람에게 돌아가 다시 확인할 수 있음. 활동 6 ⑥ 「모를 땐 판단보류」와 같은 원칙.")
    para(doc, "대결 점수 (하지 않은 대결은 비워 둡니다)", size=11, before=14, after=8, indent=0.35)
    bullet(doc, f"병해 대결 {BLANK} 점", indent=0.7)
    bullet(doc, f"생육 대결 가상 순수익 {BLANK} 원", indent=0.7)
    A("병해 대결 = 병 없이 지킨 포기 − 헛걸음 · 전기 · 마른 흙 시간(100점 만점). 생육 대결 = 수확 × 품질 − 물 · 전기 · 헛걸음 인건비. "
      "2시간판은 대결을 한 판만 하므로 한 칸이 빈칸이어도 정상.")
    para(doc, "바꾼 규칙: 점수를 올리려고 바꾸거나 더한 규칙 한 줄", size=11, before=14, after=8, indent=0.35)
    bullet(doc, f"if {BLANK*4}: {BLANK*2}", indent=0.7)
    write_box(doc, "다시 돌리니 점수가 어떻게 달라졌나요?", height_cm=2.2 if key else 3.2, indent=0.7)
    A("예) if hum > 80: fan_on() 으로 병든 포기가 줄어듦, if disease: notify() 로 병을 일찍 찾음. "
      "물을 항상 주거나 LED를 항상 켜면 비용 때문에 순수익이 줄어듦. 점수는 방마다 다르니 규칙과 결과가 맞으면 정답.")

    # ── 활동 8: 마지막 장(덱 46-a)의 열린 질문 ──────────────
    #   과학관 모티브 「이야기가 시작되는 곳」으로 여는 정답 없는 질문 두 개. 수업 마지막
    #   3분(기본판 예비 시간, 3시간판은 시간표 안 3분)에 각자 적는다(짝 활동·발표 없음). 답지에는 정답 대신 채점 포인트만 둔다.
    #   제목·안내·Q1 물음을 keep_with_next 로 묶어 두므로 상자가 쪽 경계에서 갈라져도 물음과는
    #   떨어지지 않는다. 활동마다 새 쪽에서 시작하기로 하면서(지휘자 지시) 앞 쪽에 남는 여백은
    #   사용자가 원한 넉넉한 여백으로 그대로 둔다.
    _p_q = section(doc, act_title(8, "활동 8. 이야기가 시작되는 곳: AI가 틀리면 누구 책임일까 (3시간판)"),
                   page_break=True)
    _p_q.paragraph_format.keep_with_next = True   # 제목은 안내문과만 붙인다(Q1까지 묶으면 앞쪽에 큰 빈 자리가 생긴다)
    _p_q1 = para(doc, "Q1. 내가 가르친 AI가 「건강한 잎」이라 했는데 사실은 병이었다면, 책임은 누구에게 있을까요? "
                 "(가르친 사람 · 규칙을 쓴 사람 · 판정을 믿고 약을 안 친 농부)",
                 size=11, before=2, after=8, indent=0.35)
    _p_q1.paragraph_format.keep_with_next = True
    draw_box(doc, height_cm=3.0, label="내 생각 (누구에게, 왜)")
    A("정답 없음. 누구를 골랐든 이유가 한 줄이라도 있으면 통과.")
    _p_q2 = para(doc, "Q2. 신뢰도 75% 아래면 「판단보류」입니다. AI가 ‘모르겠어요’라고 말하게 한 것은 잘한 일일까요? "
                 "그때 결정은 다시 사람에게 돌아옵니다.",
                 size=11, before=20, after=8, indent=0.35)
    _p_q2.paragraph_format.keep_with_next = True
    draw_box(doc, height_cm=3.0, label="내 생각 (잘한 일인지, 그러면 누가 결정하는지)")
    # "STEP 2 ⑦" 은 앱 내부 세부 단계 번호일 뿐 활동지 어디에도 나오지 않는다 · 활동지에 있는
    # 이름(활동 2의 판단보류 기준 실험)으로 바꿔 부른다(FIX-SPEC r2 §2-SHEET-14).
    A("정답 없음. ‘모르겠다고 말하게 한 것’과 ‘그 뒤 누가 결정하는지’를 둘 다 다루면 통과.")

    # ── 수업 후 셀프체크 ────────────────────────────────
    # 마지막 쪽이 80% 가까이 비어 있었다 · 1쪽 세 문항을 그대로 다시 물어 배운 뒤 달라진 것을
    # 스스로 보게 한다(FIX-SPEC r2 §2-SHEET-8). 답지 채점 포인트는 1쪽과 같은 정답을 다시 쓴다.
    _check_start = len(doc.element.body) - 1
    section(doc, "수업 후 셀프체크 (O / X)",
            "1쪽 세 문항을 다시 풉니다.")
    bullet(doc, "① 공공데이터 API(기상청 날씨)를 부르려면 인증키(접속 열쇠)가 필요하다 ( O / X )")
    bullet(doc, "② AI 학습을 무한정 반복하면 정확도도 끝없이 올라간다 ( O / X )")
    bullet(doc, "③ 좋은 AI는 확신이 없어도 반드시 답해야 한다 ( O / X )")
    A("① O   ② X   ③ X (1쪽과 같음)")
    write_box(doc, "수업 전과 비교해 달라진 것 한 줄", height_cm=1.5, indent=0.0)
    A("바뀐 답의 이유가 오늘 배운 내용과 이어지면 정답. 그대로여도 이유가 있으면 인정.")

    # 마지막 셀프체크 전체를 한 묶음으로 둔다. 마지막 쓰기 칸만 남는 쪽을 막는다.
    check_blocks = [e for e in list(doc.element.body)[_check_start:]
                    if e.tag != qn("w:sectPr")]
    for element in check_blocks[:-1]:
        _keep_block(element, doc)


def emit(key: bool, out: Path, *, page_map: dict[int, int] | None = None,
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
    soffice = "/Applications/LibreOffice.app/Contents/MacOS/soffice"
    if not Path(soffice).exists():
        soffice = "soffice"
    for p in paths:
        subprocess.run(
            [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(DOCS), str(p)],
            check=True, capture_output=True,
        )
        print(f"  wrote {(DOCS / (p.stem + '.pdf')).relative_to(ROOT)}")


def extract_activity_pages(pdf_path: Path) -> dict[int, int]:
    """학생 활동지 PDF 에서 활동 N 제목이 처음 나오는 쪽 번호를 찾는다(1부터).
    답지 절 제목 옆 "(활동지 N쪽)" 을 달 때 쓴다(FIX-SPEC r2 §2-SHEET-14)."""
    page_map: dict[int, int] = {}
    reader = pypdf.PdfReader(str(pdf_path))
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        for n in range(1, 9):
            if n in page_map:
                continue
            # 제목은 칩 「활동 N」 + 「STEP …」 꼴(마침표 없음). 「활동지 활동 1 칸」 같은 본문 언급과 가르려고 뒤 낱말까지 본다.
            if re.search(rf"활동 {n}[.\s\u2060]+(STEP|캡스톤|두 데이터|이야기)", text):
                page_map[n] = i
    return page_map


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
    page_map: dict[int, int] = {}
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
