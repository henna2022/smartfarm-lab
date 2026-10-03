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
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
LOGO = ROOT / "public" / "img_sig02.png"
IMG = ROOT / "docs" / "worksheet-img"   # scripts/make_worksheet_figs.mjs 가 만든다
GUIDE_IMG = ROOT / "docs" / "guide-img"  # scripts/make_guide_figs.mjs 가 만든다(FIG 담당, 공유 그림)
TINT = "E8F3EC"                          # 한 걸음 더 띠·맞힌 칸
# LibreOffice 가 인라인 그림을 문단 왼쪽 끝보다 실측 3.16mm(8.95pt) 안쪽에 앉힌다(pdfplumber 로
# 실측: 본문 x0=56.8pt, 그림 x0=65.75pt, 폭과 무관하게 고정폭). 그림 문단에 이만큼 음수 들여쓰기를
# 줘서 본문 왼쪽 끝과 맞춘다(FIX-SPEC r2 §2-SHEET-13).
IMG_LEFT_FIX = Cm(-0.316)

FONT = "Paperlogy"   # 덱과 같은 서체. ~/Library/Fonts 에 설치돼 있어야 LibreOffice PDF 에 그대로 실린다
GREEN = RGBColor(0x2C, 0x5F, 0x2D)
GREY = RGBColor(0x66, 0x66, 0x66)
RED = RGBColor(0xB0, 0x30, 0x20)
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
         원래 공백이 있던 자리는 NBSP(보이는 공백 유지), 없던 자리는 WJ(폭 0)를 쓴다.
    이미 NBSP/WJ 를 손으로 넣어 둔 자리를 다시 통과해도 그 위치에서는 새로 매치되지 않아
    안전하다(WJ/NBSP 는 이 함수가 찾는 글자 집합에 없다)."""
    if not text:
        return text
    text = _LETTERDIGIT_RE.sub(WJ, text)

    def repl(m):
        word, sp, particle = m.group(1), m.group(2), m.group(3)
        return word + (NBSP if sp else WJ) + particle

    return _PARTICLE_RE.sub(repl, text)


# ─────────────────────────────────────────────────────── 기본 서식
def new_doc() -> Document:
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = FONT
    st.font.size = Pt(10)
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
    st.paragraph_format.space_after = Pt(4)
    st.paragraph_format.line_spacing = 1.15

    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)     # A4
    # 손으로 쓰는 활동지라 여백을 넉넉히 둔다(사용자 지시). 아래는 로고를 키운 만큼 더 넓힌다.
    sec.top_margin = Cm(1.6)
    sec.bottom_margin = Cm(1.8)
    sec.left_margin = sec.right_margin = Cm(2.0)
    sec.footer_distance = Cm(0.55)   # 로고(1.1cm)가 본문과 겹치지 않도록 쪽 아래 여백 안에서 더 낮춘다
    sec.header_distance = Cm(0.7)    # 위 여백(1.6cm) 안에서 머리글이 본문과 겹치지 않을 만큼만

    # 활동 제목 스타일 — 머리글의 STYLEREF 가 이 스타일이 붙은 문단을 찾아 지금 쪽의
    # 활동 이름을 보여준다(FIX-SPEC r2 §2-SHEET-12). section() 이 모든 절 제목에 붙인다.
    if "활동 제목" not in [s.name for s in doc.styles]:
        act_style = doc.styles.add_style("활동 제목", WD_STYLE_TYPE.PARAGRAPH)
        act_style.base_style = doc.styles["Normal"]
    doc._fig_n = 0   # 그림 이름표(§1-1) 순번 — 문서 안에서 1부터, figure()/guide_figure() 가 올린다
    return doc


def _page_field(run):
    """쪽 번호 필드(PAGE)를 문단 run 에 삽입"""
    for kind, text in (("begin", None), (None, " PAGE "), ("end", None)):
        if kind:
            fld = OxmlElement("w:fldChar")
            fld.set(qn("w:fldCharType"), kind)
            run._r.append(fld)
        else:
            instr = OxmlElement("w:instrText")
            instr.set(qn("xml:space"), "preserve")
            instr.text = text
            run._r.append(instr)


def _fill_footer_para(sec, p):
    """하단 중앙 = 과학관 시그니처, 오른쪽 = 쪽 번호(1부터). 한 문단에 가운데 탭·오른쪽 탭을 두어
    로고와 쪽 번호를 같은 줄에 나란히 놓는다. sec.footer 와 sec.first_page_footer 양쪽에 같은
    내용을 넣을 때 재사용한다(지휘자 지시: 1쪽도 쪽 번호·로고는 그대로 나와야 한다)."""
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    usable = sec.page_width - sec.left_margin - sec.right_margin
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
    scripts/make_guideline.py 의 같은 함수와 같은 방식(w:fldSimple) — LibreOffice 가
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
    _styleref_field(p, "활동 제목", 8)


# ─────────────────────────────────────────────────────── 문단 도우미
def para(doc, text="", *, size=10, bold=False, color=None, before=0, after=5,
         align=None, italic=False, indent=None):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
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


def title(doc, text, sub=None):
    para(doc, text, size=17, bold=True, color=GREEN, after=1)
    if sub:
        para(doc, sub, size=9, color=GREY, after=8)


ACT_NOTE_LABEL = "이번 활동에서 하는 일"


def section(doc, text, note=None, *, page_break=False):
    p = para(doc, text, size=12, bold=True, color=GREEN, before=18, after=4)
    p.style = doc.styles["활동 제목"]   # 머리글 STYLEREF 가 이 스타일로 지금 절 이름을 찾는다
    if page_break:
        # 활동 1~7 은 새 쪽에서 시작한다(지휘자 지시). 이러면 "제목만 앞 쪽에 남고 내용은
        # 다음 쪽" 문제와 "STYLEREF 가 그 쪽 첫 제목을 집어 머리글이 한 활동 앞서 보이는"
        # 문제가 함께 풀린다. 활동이 끝난 쪽에 남는 여백은 그대로 둔다(사용자가 넉넉한 여백을 원함).
        p.paragraph_format.page_break_before = True
    if note:
        prefix = ACT_NOTE_LABEL + ":"
        if note.startswith(prefix):
            # "이번 활동에서 하는 일" 줄: 이름표만 굵게, 나머지는 본문색 9.5pt(FIX-SPEC r2 §2-SHEET-9)
            q = doc.add_paragraph()
            q.paragraph_format.space_after = Pt(7)
            r1 = q.add_run(prefix)
            r1.font.size, r1.font.bold, r1.font.color.rgb = Pt(9.5), True, INK
            r2 = q.add_run(fix_line_breaks(note[len(prefix):]))
            r2.font.size, r2.font.bold, r2.font.color.rgb = Pt(9.5), False, INK
        else:
            para(doc, note, size=8.5, color=GREY, after=7)
    return p


def section_icon(p, name, height_cm=0.5):
    """활동 제목 앞에 작은 아이콘을 붙인다(스펙 6-3: 활동 첫머리에 필요한 곳엔 작은 그림).
    cell_icon 과 같은 방식: 그림 run 을 만든 뒤 제목 run 앞으로 옮긴다."""
    path = IMG / name
    if not path.exists():
        return p
    first = p.runs[0]._r
    pic = p.add_run()
    pic.add_picture(str(path), height=Cm(height_cm))
    gap = p.add_run("  ")
    first.addprevious(pic._r)
    first.addprevious(gap._r)
    return p


def shade(p, hex_fill):
    """문단 배경색 (w:shd)"""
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
    옅은 띠로 본문과 구분하고, 앱과 같은 문장으로 '건너뛰어도 된다'를 알린다."""
    p = para(doc, f"한 걸음 더: {text}", size=10.5, bold=True, color=GREEN, before=18, after=0, indent=0.0)
    shade(p, TINT)
    n = para(doc, "심화 · 전원이 같이 하지만 시간이 없으면 건너뛰어도 돼요. 이 칸을 채우지 않아도 다음 단계는 잠기지 않아요.",
             size=8.5, color=GREY, after=6)
    shade(n, TINT)
    # 띠 두 줄이 쪽 끝에 홀로 남지 않게 다음 문단과 붙여 둔다
    p.paragraph_format.keep_with_next = True
    n.paragraph_format.keep_with_next = True
    return p


def write_box(doc, prompt, height_cm=2.2, indent=0.35):
    """서술형 답: 물음 한 줄 + 손으로 두세 줄 쓸 수 있는 상자(기본 높이 2.2cm 이상, 사용자 지시)"""
    p = para(doc, prompt, size=9.5, before=5, after=4, indent=indent)
    p.paragraph_format.keep_with_next = True
    return draw_box(doc, height_cm=height_cm, label="")


def fig_label(doc, name):
    """그림 바로 위 이름표 "그림 N · 이름"(스펙 §1-1). N 은 문서 안 순번(doc._fig_n).
    문서 소제목(12pt)보다 작은 9pt 굵게·g1 색. 본문에서는 이 번호로 「그림 N」이라 부른다."""
    doc._fig_n = getattr(doc, "_fig_n", 0) + 1
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(f"그림 {doc._fig_n} · {name}")
    r.font.size, r.font.bold, r.font.color.rgb = Pt(9), True, G1
    return doc._fig_n


def figure(doc, name, width_cm, after=4, before=0, label=None):
    """docs/worksheet-img 의 그림 한 장. label 을 주면 그림 위에 이름표를 단다(스펙 §1-1)."""
    if label:
        fig_label(doc, label)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.keep_with_next = False
    p.paragraph_format.left_indent = IMG_LEFT_FIX
    p.add_run().add_picture(str(IMG / name), width=Cm(width_cm))
    return p


def guide_figure(doc, name, width_cm, after=8, before=0, label=None):
    """docs/guide-img 의 공유 그림(FIG 담당, scripts/make_guide_figs.mjs) 한 장.
    답이 드러나는 confusion.png 는 여기서 쓰지 않는다(스펙 §6-3). label 을 주면 이름표를 단다(§1-1)."""
    if label:
        fig_label(doc, label)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.keep_with_next = False
    p.paragraph_format.left_indent = IMG_LEFT_FIX
    p.add_run().add_picture(str(GUIDE_IMG / name), width=Cm(width_cm))
    return p


def term_note(doc, text):
    """낱말 풀이 띠: 전문용어가 처음 나오는 자리에 학생 말 한 줄 풀이(스펙 §2-2·§6-3).
    표 안에 넣기 어려운 낱말은 표 바로 위에 이 띠로 둔다. 배경 틴트만, 테두리는 추가하지 않는다.
    본문과 같은 크기(9.5pt)·g1 색으로 올려 배경(TINT) 대비 4.5:1 이상을 낸다. 「낱말 풀이」만 굵게."""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(9)
    p.paragraph_format.keep_with_next = True
    label = p.add_run("낱말 풀이")
    label.font.size, label.font.bold, label.font.color.rgb = Pt(9.5), True, G1
    body = p.add_run(fix_line_breaks(f" · {text}"))
    body.font.size, body.font.color.rgb = Pt(9.5), G1
    shade(p, TINT)
    return p


def cell_icon(cell, name, height_cm=0.55):
    """표 칸의 글 앞에 작은 그림을 붙인다"""
    p = cell.paragraphs[0]
    pic = p.add_run()
    pic.add_picture(str(IMG / name), height=Cm(height_cm))
    gap = p.add_run("  ")
    if len(p.runs) > 2:
        first = p.runs[0]._r
        first.addprevious(pic._r)
        first.addprevious(gap._r)


def bullet(doc, text, size=9.5, indent=0.35):
    return para(doc, f"· {text}", size=size, after=7, indent=indent)


def answer(doc, text):
    """답지 전용 정답/채점 포인트 줄"""
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(0.35)
    p.paragraph_format.space_after = Pt(3)
    r = p.add_run(fix_line_breaks("▶ " + text))
    r.font.size, r.font.bold, r.font.color.rgb = Pt(9), True, RED
    return p


def draw_box(doc, height_cm=5.0, label="여기에 그려요"):
    """손으로 그리는 칸. 표 한 칸에 최소 높이를 줘서 실제로 그릴 공간을 만든다"""
    tb = doc.add_table(rows=1, cols=1)
    tb.style = "Table Grid"
    tb.alignment = WD_TABLE_ALIGNMENT.LEFT
    c = tb.rows[0].cells[0]
    c.text = ""
    r = c.paragraphs[0].add_run(label)
    r.font.size, r.font.color.rgb = Pt(8.5), GREY
    trh = OxmlElement("w:trHeight")
    trh.set(qn("w:val"), str(int(height_cm * 567)))   # cm → twip
    trh.set(qn("w:hRule"), "atLeast")
    tb.rows[0]._tr.get_or_add_trPr().append(trh)
    return tb


WIDE = 17.0   # 본문 폭(cm) = 페이지 21.0 − 좌우 여백 2.0×2


def _scale(widths, total=WIDE):
    """호출부에 적힌 cm 값을 비율로만 읽어 본문 폭에 딱 맞춘다(scripts/make_guideline.py 와 같은 방식).
    이러면 호출부 숫자는 대충 적어도 표는 항상 17.0cm 로 맞는다."""
    s = sum(widths)
    return [w * total / s for w in widths]


def _fixed_layout(t, widths_cm):
    """지정한 칸 너비를 그대로 쓰게 한다 — w:tblLayout fixed 가 없으면 LibreOffice 가 PDF 에서
    tblGrid 를 등분해 버린다(FIX-SPEC r2 §2-SHEET-1, scripts/make_guideline.py 의 같은 처리 참고)."""
    tbl = t._tbl
    tblPr = tbl.tblPr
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


def grid(doc, headers, rows, widths=None):
    t = doc.add_table(rows=1 + len(rows), cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    if widths:
        widths = _scale(widths)
    for j, h in enumerate(headers):
        c = t.rows[0].cells[j]
        c.text = ""
        r = c.paragraphs[0].add_run(fix_line_breaks(h))
        r.font.size, r.font.bold, r.font.size = Pt(9), True, Pt(9)
        r.font.color.rgb = GREEN
    for i, row in enumerate(rows, start=1):
        for j, v in enumerate(row):
            c = t.rows[i].cells[j]
            c.text = ""
            r = c.paragraphs[0].add_run(fix_line_breaks(v))
            r.font.size = Pt(9)
    if widths:
        for row in t.rows:
            for j, w in enumerate(widths):
                row.cells[j].width = Cm(w)
        _fixed_layout(t, widths)
    for row in t.rows:
        # 칸 하나가 쪽 경계에서 반으로 잘리지 않게 한다
        pr = row._tr.get_or_add_trPr()
        pr.append(OxmlElement("w:cantSplit"))
        # 손으로 숫자·글자를 쓰는 칸이라 행 높이를 최소 0.85cm 이상 확보한다(사용자 지시)
        trh = OxmlElement("w:trHeight")
        trh.set(qn("w:val"), str(int(0.85 * 567)))
        trh.set(qn("w:hRule"), "atLeast")
        pr.append(trh)
        for c in row.cells:
            for p in c.paragraphs:
                p.paragraph_format.space_before = Pt(1)
                p.paragraph_format.space_after = Pt(1)
    # 표가 쪽을 넘어가면 머리글 줄을 다음 쪽에도 다시 그린다
    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
    return t


# ─────────────────────────────────────────────────────── 본문
BLANK = "_________"   # 손글씨가 들어갈 길이로 늘렸다(사용자 지시, 6칸 → 9칸)


def build(doc: Document, *, key: bool, page_map: dict[int, int] | None = None):
    """key=False → 학생 배포용 활동지 / key=True → 교사용 답지.
    page_map: {활동 번호: 활동지 쪽 번호} — 답지 절 제목 옆에 "(활동지 N쪽)" 을 달 때 쓴다
    (FIX-SPEC r2 §2-SHEET-14). 학생 활동지 PDF 를 먼저 뽑아 실측한 값을 받는다."""
    A = (lambda text: answer(doc, text)) if key else (lambda text: None)

    def act_title(n: int, text: str) -> str:
        if key and page_map and n in page_map:
            return f"{text} (활동지 {page_map[n]}쪽)"
        return text

    if key:
        title(doc, "스마트팜 실습실 · 활동지 답지 (교사용)",
              "학생 활동지와 문항 순서가 같습니다. ▶ 표시 줄이 정답·채점 포인트입니다. 학생에게 배부하지 않습니다.")
    else:
        title(doc, "스마트팜 실습실 · 활동지",
              "서울로봇인공지능과학관 · 나만의 스마트팜 앱으로 진짜 보드까지 움직이기")
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(6)
        r = p.add_run("이름 ______________________            방 번호(= 보드 번호) ________ 번")
        r.font.size, r.font.bold = Pt(11), True
        guide_figure(doc, "room.png", 16.8, after=8, label="방 번호와 보드 스티커")

    # ── 수업 전 셀프체크 ────────────────────────────────
    section(doc, "수업 전 셀프체크 (O / X)")
    bullet(doc, "① 공공데이터를 쓰려면 인증키(사이트가 발급하는 접속 열쇠)가 필요하다 ( O / X )")
    bullet(doc, "② AI 학습을 무한정 반복하면 정확도도 끝없이 올라간다 ( O / X )")
    bullet(doc, "③ 좋은 AI는 확신이 없을 때도 반드시 답을 내놓아야 한다 ( O / X )")
    A("① O   ② X (수확체감·과적합)   ③ X (판단보류가 있어야 좋은 AI)\n"
      "수업 전에는 정답을 공개하지 않고, 마무리 퀴즈 채점 뒤 1분간 스스로 비교하게 합니다.")

    # ── 오늘의 지도 (슬라이드 3·4) ──────────────────────
    #   도입 이론(4가지 기술의 조합 → 캡스톤)이 활동지에 한 칸도 없었다. 이 그림이 오늘 한 일의 뼈대다.
    section(doc, "오늘의 지도: 네 가지 기술을 연결해요",
            "슬라이드 3·4를 보고 상자 안에 기술 이름을 적습니다. 수업이 끝나면 이 그림이 오늘 한 일 전체입니다.")
    figure(doc, "map.png", 16.8, label="오늘의 지도")
    bullet(doc, f"농장에 사람 대신 데이터가 필요한 이유 한 가지 (슬라이드 2에서 들은 것): {BLANK*8}")
    A("공공데이터 날씨 · AI 비전 · IoT 센서 · 카메라(영상) → 캡스톤(자동화 규칙). "
      "이유는 고령화·일손 부족·기후 변화 중 하나를 자기 말로 쓰면 정답.")

    # ── 활동 1 ─────────────────────────────────────────
    section_icon(section(doc, act_title(1, "활동 1. STEP 1: 공공데이터 날씨 연결"),
            "이번 활동에서 하는 일: 기상청 사이트에서 받은 인증키로 오늘 날씨 값을 내 앱에 가져옵니다.",
            page_break=True),
        "icon-weather.png")
    # 인증키 값은 학생 개인 발급 값이라도 종이에 남기지 않는다 — 이름 칸만 채우게 한다(FIX-SPEC r2 §2-SHEET-3).
    bullet(doc, f"내가 {ENV_LOCAL}(비밀 값을 적는 설정 파일) 에 쓴 한 줄:{NBSP} {BLANK*3} = (값은 비밀이라 여기에 적지 않습니다)")
    A("이름은 KMA_SERVICE_KEY, 전부 대문자·밑줄. 값(발급받은 인증키)은 안전을 위해 이 칸에 적지 않고 "
      "이름만 정확히 썼는지 확인합니다. 등호 양옆에 빈칸 없음, 따옴표·세미콜론 없음. "
      "이름이 한 글자라도 다르면 weather.js 가 값을 찾지 못한다는 점이 이 문항의 핵심.")
    bullet(doc, f"기상청 답장에서 찾은 값:   T1H = {BLANK} °C  ·  REH = {BLANK} %")
    A("그날 그 자리의 실측값이라 정답이 고정되어 있지 않습니다. T1H=기온, REH=습도로 "
      "짝을 맞게 적었는지만 봅니다. 창밖·휴대폰 날씨와 비슷하면 통과.")
    para(doc, "지역별 기온 비교: 다섯 지역 버튼을 모두 눌러 적습니다", size=9.5, before=4, after=3)
    grid(doc,
         ["지역", "기온(°C)", "내 위치(권한이 없으면 서울)와의 차이"],
         [[r, "", ""] for r in ("서울", "양평", "광주", "부산", "제주")],
         widths=[2.6, 3.0, 12.0])
    write_box(doc, "가장 따뜻한 지역과 그렇게 생각한 이유", indent=0.0)
    A("보통 남쪽(광주·부산·제주)이 높지만 그날 날씨에 따라 뒤집힙니다. 서울과 양평은 40km밖에 안 떨어졌는데도 값이 다릅니다. 격자 칸이 다르기 때문입니다. "
      "‘위도가 낮아서’·‘바다 가까워서’처럼 이유를 붙였으면 정답으로 인정.")

    deeper(doc, "공공데이터를 해부하기")
    para(doc, "㉠ 답장의 나머지 여섯 칸을 “응답 원문 보기”에서 찾아 적고, 아래에서 뜻을 골라 적습니다",
         size=9.5, after=2, indent=0.35)
    para(doc, "뜻 고르기: 강수형태 · 1시간 강수량 · 동서 바람 성분 · 남북 바람 성분 · 풍향 · 풍속  (힌트 열의 영어 약자에서 찾습니다)",
         size=8.5, color=GREY, after=3, indent=0.35)
    # 여섯 칸의 뜻은 수업 어디에서도 가르치지 않는다. 약자 힌트가 없으면 고등학생이 UUU·VVV·VEC 를 가를 수 없다.
    grid(doc, ["원문 이름", "힌트 (영어 약자)", "오늘 값", "무슨 뜻일까"],
         [["PTY", "Precipitation TYpe", "", ""],
          ["RN1", "RaiN, 1 hour", "", ""],
          ["UUU", "wind U = east-west 성분", "", ""],
          ["VVV", "wind V = north-south 성분", "", ""],
          ["VEC", "VECtor = 방향", "", ""],
          ["WSD", "Wind SpeeD", "", ""]],
         widths=[2.4, 5.6, 2.8, 6.8])
    A("PTY=강수형태(0이면 없음) · RN1=1시간 강수량(mm) · UUU=동서 바람 성분(m/s) · "
      "VVV=남북 바람 성분(m/s) · VEC=풍향(도, 270=서풍) · WSD=풍속(m/s). "
      "기상청은 여덟 칸을 한꺼번에 보내고 앱은 T1H·REH 두 개만 골라 씁니다. 필요한 것만 골라 쓰는 게 API 사용의 기본입니다.")
    # 지시 순서를 실제로 하는 순서(화면에서 먼저 → 종이에 옮겨 적기)에 맞춘다(FIX-SPEC r2 §2-SHEET-13).
    para(doc, "㉡ 요청 주소를 네 부위로 자릅니다. 그림 3의 색 밑줄 네 개가 그 부위입니다. "
              "먼저 화면의 “한 걸음 더: 요청 URL 해부” 셀에 직접 넣어 통과시킨 뒤, 그 값을 여기에 옮겨 적습니다",
         size=9.5, after=2, indent=0.35)
    figure(doc, "url.png", 16.8, after=2, label="요청 URL 해부")
    bullet(doc, f"① 프로토콜{NBSP}{BLANK*2}")
    bullet(doc, f"② 호스트{NBSP}{BLANK*5}")
    bullet(doc, f"③ 경로의 마지막 조각{NBSP}{BLANK*5}")
    bullet(doc, f"④ 쿼리스트링을 여는 글자{NBSP}{BLANK}")
    bullet(doc, "화면에 「찾은 부위 4/4」가 떴나?  ( O / X )")
    A("https / apis.data.go.kr / getUltraSrtNcst / ? (대학에서는 이 형식을 REST API 라고 부릅니다.) "
      "앱 셀은 정답을 알려주지 않고 어디가 어긋났는지만 짚습니다(호스트에 경로를 붙이면 ‘첫 슬래시 앞까지’라고 되돌려 줍니다).")
    para(doc, "㉢ 서버가 답장에 붙이는 상태 번호를 “응답 원문 보기” 맨 위에서 찾아, 오늘 번호를 적습니다",
         size=9.5, after=2, indent=0.35)
    bullet(doc, f"오늘 내 화면의 응답 상태 번호 ={NBSP}{BLANK*2}")
    bullet(doc, f"200 ={NBSP}{BLANK*3}    ·    401 ={NBSP}{BLANK*3}    ·    404 ={NBSP}{BLANK*3}")
    A("오늘 화면에 뜨는 것은 200. 200 = 성공 · 401 = “누구세요?”(인증키 문제) · 404 = “그런 주소 없음”.")
    write_box(doc, f"㉣ 열쇠를 코드가 아니라 {ENV_LOCAL} 에 둔 이유")
    A("키가 코드에 있으면 코드를 보는 사람 모두가 키를 갖게 됩니다. 코드를 공개 저장소에 올리는 순간이 곧 유출입니다. "
      "이름은 코드에, 값은 코드 바깥 파일에. ‘비밀을 코드에서 떼어 놓는다’는 뜻이 들어가면 정답.")

    # ── 활동 2 ─────────────────────────────────────────
    # 제목에서 "(전이학습)" 을 뺀다 — 같은 쪽 빈칸 "이 방식의 이름: ___" 의 답을 제목이 미리
    # 밝히고 있었다(FIX-SPEC r2 §2-SHEET-2). 개념은 뒤에서 그림·빈칸으로 여전히 배운다.
    section_icon(section(doc, act_title(2, "활동 2. STEP 2: AI 비전 학습"),
            "이번 활동에서 하는 일: 내가 찍은 사진으로 AI를 가르치고, 따로 떼어 둔 시험 사진으로 실력을 확인합니다.",
            page_break=True),
        "icon-ai.png")
    guide_figure(doc, "ai-flow.png", 16.8, label="AI를 가르치는 다섯 단계")
    bullet(doc, f"내가 웹캠으로 직접 찍은 사진:  건강 {BLANK} 장 · 병해 {BLANK} 장")
    A("클래스마다 2장 이상이면 통과(게이트 조건). 견본 32장과 별개로 '내가 만든 데이터'가 "
      "학습에 들어갔다는 사실을 확인시키는 칸입니다.")
    term_note(doc, "홀드아웃: 공부에 안 쓰고 따로 떼어 둔 시험지(클래스마다 약 25%)")
    bullet(doc, f"내가 고른 시험 문제(홀드아웃):  건강 {BLANK} 장 · 병해 {BLANK} 장")
    A("클래스마다 1장 이상, 학습용은 3장 이상 남아야 다음이 열립니다. "
      "'공부한 문제로 시험 보면 반칙'이라 학습 전에 고른다는 것이 핵심.")
    bullet(doc, f"사진 서른 몇 장으로도 되는 이유(슬라이드 12): 이미 사진의 {BLANK*2}을 뽑을 줄 아는 모델(MobileNet) 위에 "
                f"내 {BLANK*2}만 얹어 배웁니다. 이 방식의 이름: {BLANK*2}")
    A("특징 / 판별기 / 전이학습. 슬라이드 12의 두 상자 그대로. ‘처음부터 다 배우지 않는다’가 들어가면 정답.")

    term_note(doc, "loss: 학습 중 정답과 실제가 얼마나 다른지 나타내는 값(낮을수록 좋음) · "
                   "epoch(학습 한 바퀴): 사진 전체를 처음부터 끝까지 도는 것. 여러 바퀴 반복하면 epochs(복수형) · "
                   "learningRate: 학습 한 번에 값을 얼마나 크게 바꿀지 정하는 보폭")
    term_note(doc, "검증 정확도: 학습 바퀴(epoch)마다 매기는 점수(회차 표에 실시간으로 나옴) · "
                   "홀드아웃 정확도: 학습이 끝난 뒤 시험 문제를 다시 채점해 낸 최종 점수")
    _p_exp4 = para(doc, "실험 ④ · loss를 더 낮춰 보기 (전원 필수). 학습 셀의 epochs·learningRate를 "
               "바꿔 세 번 이상 다시 학습합니다. 화면 표에 새로 쌓인 값을 그대로 옮겨 적습니다",
         size=9.5, before=4, after=3)
    _p_exp4.paragraph_format.keep_with_next = True   # 안내문이 표와 떨어져 쪽 끝에 홀로 남지 않게
    grid(doc, ["회차", "epochs", "learningRate", "훈련 loss", "검증 정확도(%)", "홀드아웃 정확도(%)"],
         [[str(i), "", "", "", "", ""] for i in (1, 2, 3)],
         widths=[1.6, 2.6, 3.2, 3.2, 3.4, 3.4])
    bullet(doc, f"가장 낮은 loss는 얼마였나요? {BLANK}")
    A("표에서 훈련 loss가 가장 작은 값을 그대로 옮기면 정답입니다. 학생마다 다릅니다.")
    bullet(doc, "그때 검증 점수도 가장 높았나요? ( 예 / 아니요 )")
    A("정해진 답은 없습니다. 화면 표에서 최저 loss 배지와 최고 검증 정확도 배지가 다른 줄에 있으면 "
      "‘아니요’(반전을 발견한 것, 곧 과적합), 같은 줄이면 ‘예’입니다. 세 번으로 안 갈렸다면 "
      "epochs나 learningRate를 더 다르게 바꿔 몇 번 더 학습해 봅니다.")
    # 그림은 학생이 표를 채우고 반전을 스스로 찾은 뒤, 정리 상자 앞에서 확인하는 순서로 둔다
    # (교안 설계: 실험 ④는 학생이 먼저 발견하게 한다 — 그림을 표보다 앞에 두면 정답을 먼저 보여준다).
    guide_figure(doc, "overfit.png", 16.8, label="외우기와 실력은 다르다")
    write_box(doc, "이 실험에서 알게 된 것 한 줄", height_cm=2.2)
    A("‘훈련 loss가 낮다고 실력(검증 정확도)이 항상 좋은 건 아니다’, ‘epochs를 늘려도 "
      "어느 지점부터는 검증 점수가 따라 오르지 않는다(과적합)’, ‘learningRate를 너무 크게 "
      "잡으면 학습 자체가 무너진다’ 중 하나라도 자기 말로 쓰면 정답.")

    term_note(doc, "TN: 정상을 정상이라 함(맞음) · FP(오탐): 정상인데 병이라 함(틀림) · "
                   "FN(놓침): 병인데 정상이라 함(틀림) · TP(정탐): 병을 병이라 함(맞음)")
    para(doc, "홀드아웃 테스트 혼동행렬: 화면의 표를 그대로 옮겨 적습니다", size=9.5, before=4, after=3)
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
    # 캡션은 색·음영이 아니라 구조(대각선)로 답한다 — 흑백 인쇄에서도 그대로 성립한다(FIX-SPEC r2 §2-SHEET-5).
    para(doc, "맞힌 두 칸은 대각선입니다. 어느 쪽 틀림이 농장에 더 비싼 실수인지는 아래 ‘한 걸음 더 ②’에서 생각합니다",
         size=8.5, color=GREY, after=3, indent=0.35)
    term_note(doc, "정밀도(precision): AI가 '병이다'라고 한 것 중 진짜 병이었던 비율 · "
                   "판단보류: 확신이 부족하면 억지로 답하지 않고 모른다고 인정하는 것(기준 75%)")
    bullet(doc, f"검증(홀드아웃) 정확도 {BLANK} %")
    bullet(doc, f"정밀도 = TP ÷ (TP + FP) = {BLANK} %")
    bullet(doc, f"판단보류가 나온 장수 {BLANK} 장")
    A("정확도 = (TP+TN) ÷ 전체 시험 장수, 정밀도 = TP ÷ (TP+FP). 세는 범위가 다르다는 것을 "
      "말로 설명할 수 있으면 완전 정답. 판단보류는 화면에 안 보이면 0장.")
    term_note(doc, "%p(퍼센트포인트): 두 퍼센트의 차이. 80%에서 90%가 되면 10%p")
    bullet(doc, f"실험 A(데이터 양): 전체 학습 {BLANK} % → 클래스당 4장 {BLANK} % (변화 {BLANK} %p)")
    A("대체로 떨어집니다(실측 예: 75% → 62.5%). 오르거나 그대로인 판도 정상입니다. 시험이 8장이면 "
      "한 장에 12.5%p씩 움직이는 무작위 추첨의 성질입니다. 방향이 아니라 '이유를 설명하는가'로 봅니다.")
    term_note(doc, "라벨(정답표): 사진마다 붙여 둔 정답 표시(건강/병해)")
    bullet(doc, f"실험 B(라벨 오염): {BLANK} 장 오염 시 {BLANK} % (라벨이 전부 맞을 때 {BLANK} %)")
    A("정답표가 틀리면 대체로 떨어집니다. '데이터의 양과 정답표의 정확함이 곧 AI의 실력'으로 "
      "정리되면 통과. 이 실험은 연습판에서 돌아 저장된 내 모델을 건드리지 않습니다.")
    # hold.png 는 "판단보류 기준 실험" 문항 바로 위로(FIX-SPEC r2 §2-SHEET-10). 폭도 그림의
    # 실제 내용에 맞춰 약 11cm 로 줄인다(16.8cm 는 옆 여백만 늘려 그림이 작아 보였다).
    guide_figure(doc, "hold.png", 11.0, before=4, label="모르면 모른다고 하기")
    bullet(doc, f"판단보류 기준 실험: 기준을 {BLANK} % 로 올리니 판정한 비율 {BLANK} %, "
                f"판정한 것 중 정확도 {BLANK} %")
    A("기준을 올릴수록 판정한 비율은 줄고 판정한 것 중 정확도는 대체로 오릅니다(트레이드오프). "
      "끝까지 올리면 '전부 보류라 매길 점수가 없어요'가 뜹니다. 아무 말도 못 하는 AI는 쓸모가 없습니다.")
    bullet(doc, f"(시간 되면) 실험 ③ · AI가 가장 크게 본 자리 {BLANK}(잎 안 / 배경)  ·  "
                f"배경이었다면 이 판정을 믿어도 될까? ( O / X )")
    A("잎 안이면 O, 배경이면 X가 자연스러운 답입니다. 배경이 빨갛게 나온다는 것은 판정 근거가 "
      "어긋났다는 뜻입니다. 판단보류를 두는 이유와 같은 태도로 그 판정을 의심하면 됩니다. 히트맵은 "
      "CAM(특징맵) 또는 가림 실험 중 하나로 그려집니다. 어느 쪽이든 빨간 곳일수록 이 판정에 크게 "
      "쓴 자리라는 뜻입니다.")
    term_note(doc, "신뢰도(confidence): AI가 자기 판정에 얼마나 확신이 있는지 보여주는 값(%). 높을수록 확신이 큽니다")
    bullet(doc, f"진단한 사진의 판정 {BLANK*2}  ·  신뢰도 {BLANK} %")
    A("건강한 잎 / 병해 의심 / 판단보류 중 하나. 신뢰도 75% 미만이면 판단보류가 뜹니다.")
    write_box(doc, "실험에서 알게 된 것 한 줄", height_cm=2.2)
    A("‘데이터가 적으면·정답표가 틀리면 실력이 떨어진다’, ‘기준을 높이면 말을 덜 한다’ 중 "
      "하나라도 자기 말로 쓰면 정답.")

    deeper(doc, "점수를 의심하기")
    _p_metric_cells = para(doc, "① 화면 아래 “성적 지표 코드 셀 3개”에 내 손으로 식을 칩니다. 앞 셀을 통과해야 다음 셀이 열립니다",
         size=9.5, after=3, indent=0.35)
    _p_metric_cells.paragraph_format.keep_with_next = True
    term_note(doc, "recall(재현율): 실제 병인 것 중 AI가 찾아낸 비율 · "
                   f"F{WJ}1: 정밀도와 재현율을 둘 다 반영한 점수, 둘 중 하나가 0이면 F{WJ}1{WJ}도 0")
    grid(doc, ["셀", "내가 친 식", "나온 값(%)"],
         [["precision.js", "const precision =", ""],
          ["recall.js", "const recall =", ""],
          ["f1.js", "const f1 =", ""]],
         widths=[3.6, 9.0, 4.8])
    A("const precision = tp / (tp + fp); · const recall = tp / (tp + fn); · const f1 = 2 * precision * recall / (precision + recall); "
      "정밀도는 ‘병해라고 말한 것 중’, 재현율은 ‘실제 병해 중’입니다. 세는 바닥이 다릅니다. "
      "셀은 값이 아니라 식의 형태를 보고, 통과하면 내 실측값으로 계산한 %가 뜹니다.")
    write_box(doc, "② 농장에서는 오탐과 놓침 중 무엇이 더 비쌀까? 이유도 한 줄", height_cm=2.2)
    A("어느 쪽이든 근거가 성립하면 정답입니다. 오탐 = 농약·물 낭비, 놓침 = 병이 번짐. "
      "재현율 셀이 알려 준 ‘진짜 병 N장 중 M장을 찾아냈어요’를 근거로 쓰면 더 좋습니다.")
    write_box(doc, "③ F1을 그냥 평균으로 바꾸면 무엇이 달라질까?", height_cm=2.2)
    A(f"둘 중 하나가 0이면 F{WJ}1{WJ}도 0이 됩니다. 산술평균은 한쪽이 0이어도 높게 나올 수 있습니다. "
      "‘한쪽만 좋은 모델에 속지 않기 위한 식’이라는 요지가 나오면 정답.")
    para(doc, "④ 기준을 옮기며 점 다섯 개를 찍습니다. 이어 보면 곡선이 됩니다",
         size=9.5, after=3, indent=0.35)
    grid(doc, ["기준 신뢰도", "판정한 비율(%)", "판정한 것 중 정확도(%)"],
         [[f"{v} %", "", ""] for v in (50, 60, 75, 85, 95)],
         widths=[4.0, 6.8, 6.8])
    # 빈 좌표축: 위 표를 채운 다섯 점을 손으로 직접 찍어 곡선을 눈으로 본다(FIX-SPEC r2 §2-SHEET-11).
    figure(doc, "axes.png", 9.5, before=4, label="판정 기준과 정확도")
    A("기준을 올릴수록 판정한 비율은 내려가고 정확도는 대체로 올라갑니다(왼쪽 위로 움직임). "
      "다섯 점이 매끈하지 않아도 정상입니다. 시험이 8장이라 한 칸이 12.5%p입니다. 대학에서 배우는 ROC 곡선의 사촌.")
    bullet(doc, f"⑤ learningRate 를 0.1 로 올려 다시 학습했을 때 loss 는?{NBSP}{BLANK*6}")
    A("큰 값에서 더 안 내려가고 그대로 평평해집니다. 검증 점수도 50%에 붙습니다. 이게 성공입니다. "
      "내리막을 내려가는 보폭이 너무 커서 골짜기를 아예 건너뛴 것. "
      "(실측: 견본 24장·12회 반복에서 요동치는 곡선은 한 번도 나오지 않았습니다. 「널뛴다」로 채점하지 말 것.) "
      "실력 판정은 언제나 검증 점수로 합니다.")
    bullet(doc, f"⑥ 시험이 8장이면 한 장이 몇 %p 일까? {BLANK} %p  ·  87.5%와 75%의 차이는 {BLANK} 장 차이")
    A("12.5%p · 한 장. ‘표본이 작으면 점수가 거칠다’는 대학 통계의 신뢰구간으로 이어집니다.")

    # ── 활동 3 ─────────────────────────────────────────
    section_icon(section(doc, act_title(3, "활동 3. STEP 3: 실물 보드 (SQL · GPIO(입출력 핀) · 센서)"),
            "이번 활동에서 하는 일: SQL 문장을 직접 써서 진짜 보드의 센서값을 읽고 부품을 움직입니다.",
            page_break=True),
        "icon-sensor.png")
    bullet(doc, f"LCD 에 띄운 내 이름(영문){NBSP}{BLANK*2}  ·  SQL 이 한 번에 통과했나? ( O / X )  "
                f"·  틀렸던 곳{NBSP}{BLANK*2}")
    A("update public.devices set lcd_name = '내이름' where id = 'esp32-NN'; "
      "자주 틀리는 곳: 대문자 키워드, 등호 양옆 빈칸, 마지막 세미콜론, 남의 보드 번호. "
      "지우기는 따옴표 없는 null.")
    term_note(doc, "GPIO(범용 입출력 핀): 보드에서 센서·부품과 신호를 주고받는 통로. 핀마다 번호가 있습니다")
    para(doc, "GPIO 관찰 기록표: 다섯 핀을 하나씩 모두 시험합니다", size=9.5, before=4, after=3)
    grid(doc,
         ["핀 번호", "관찰한 것", "내 추측(무엇이 연결됐을까?)"],
         [[p, "", ""] for p in ("18", "19", "23", "26", "27")],
         widths=[2.4, 7.4, 7.8])
    A("18 = LED 조명 · 19 = 환기팬 · 23 = 물 펌프 · 26 · 27 = 미배선(아무 일 없음). "
      "미리 공개하지 말 것. 앱에서 채점하면 화면이 정답을 공개합니다. "
      "‘변화가 없었다’도 훌륭한 관찰 결과입니다.")
    bullet(doc, f"입김 불기 전 습도 {BLANK} % → 입김 뒤 {BLANK} % (변화 {BLANK} %p)")
    bullet(doc, f"물 주기(펌프 4초) 전 토양수분(흙 속 물기 비율) {BLANK} % → 급수 뒤 {BLANK} % (변화 {BLANK} %p)")
    A("입김은 습도가 눈에 띄게 오릅니다. 토양수분은 흙 상태에 따라 변화 폭이 작을 수 있습니다. "
      "값이 조금 흔들리는 것은 센서 노이즈이고, 실물이라 생기는 현상입니다.")
    guide_figure(doc, "sql.png", 16.8, label="SQL 문장 읽는 법")
    bullet(doc, f"내 SELECT(고르는 명령) 가 돌려준 행 수 {BLANK} 줄  ·  맨 윗줄 습도 {BLANK} %  "
                f"·  가장 최근 시각 {BLANK*2}")
    A("select hum, soil, created_at from public.sensor_readings "
      "where device_id = 'esp32-NN' order by created_at desc limit 5; "
      "행 수는 limit 에 쓴 숫자와 같습니다. 맨 윗줄이 방금 입김을 분 그 값인지 확인시킬 것.")
    bullet(doc, f"버튼을 누르고 실물이 반응할 때까지 {BLANK} 초")
    write_box(doc, "왜 바로가 아닐까? (명령이 어디를 거쳐서 가는지)", height_cm=2.2)
    A("보통 10초 안팎. 명령이 기계로 직접 가지 않고 데이터베이스를 거치며, "
      "보드가 주기적으로 그 값을 읽어 가기 때문(폴링). 이 구조가 실제 IoT 와 같습니다.")

    deeper(doc, "보드와 데이터베이스의 속사정")
    bullet(doc, f"① count(*) 두 번 세기: 처음 {BLANK} 줄 → 30초 뒤 {BLANK} 줄 "
                f"→ 늘어난 수 ÷ 30 = 초당 {BLANK} 개")
    write_box(doc, "설정은 2초에 한 번(0.5/초)인데 실측이 더 느린 이유", height_cm=2.2, indent=0.7)
    A("예) 11,300 → 11,310이면 (11310−11300)÷30 ≈ 0.33/초. 0.5/초보다 느린 것이 정상이고, "
      "이유에 ‘보드가 한 번에 한 가지 일만 한다(블로킹)’가 들어가면 정답.")
    bullet(doc, f"② 표가 두 개인 이유: sensor_readings 는{NBSP}{BLANK*3}, devices 는{NBSP}{BLANK*3}")
    A("측정값은 역사라서 쌓고(sensor_readings), 상태는 현재라서 덮어씁니다(devices). "
      "성격이 다른 데이터를 다른 표에 두는 것이 데이터베이스 설계(정규화)의 출발점입니다. 용어 암기는 요구하지 않습니다.")
    bullet(doc, f"③ 앱이 2초마다 ‘새 거 있어요?’ 하고 묻는 방식의 이름{NBSP}{BLANK*2}  ·  서버가 먼저 알려주는 방식의 이름{NBSP}{BLANK*2}")
    bullet(doc, f"먼저 알려주는 쪽이 좋은 점 하나:{NBSP}{BLANK*6}", indent=0.7)
    A("폴링 / 푸시. 좋은 점 = 즉시 알 수 있음·헛질문이 없음 중 하나. "
      "(대신 연결을 계속 붙들어야 해서 서버가 복잡해집니다. 오늘은 단순한 폴링을 썼습니다. 대본 슬라이드 24 멘트에 있습니다.)")
    bullet(doc, f"④ 같은 핀, 다른 신호. 켜고 끄기를 1초에 수백 번 반복해 밝기를 만드는 신호의 이름: {BLANK*2}")
    A("PWM. 개념만 다룹니다. 오늘 보드 펌웨어는 PWM을 쓰지 않습니다. 임베디드 수업의 단골 첫 실습입니다.")

    # ── 활동 4 ─────────────────────────────────────────
    section_icon(section(doc, act_title(4, "활동 4. STEP 4: 웹캠 촬영과 AI 판정"),
            "이번 활동에서 하는 일: 웹캠으로 잎을 직접 찍어 내가 가르친 AI로 바로 판정을 받아 봅니다.",
            page_break=True),
        "icon-camera.png")
    bullet(doc, f"가까이·밝게 찍었을 때 신뢰도 {BLANK} %  ·  멀리·어둡게 찍었을 때 {BLANK} %")
    A("대체로 가까이·밝게 쪽이 높습니다. 같은 잎인데 숫자가 달라지는 것을 보며 "
      "데이터 품질이 곧 판정 품질이라는 것을 실물로 확인하는 칸입니다.")
    bullet(doc, f"‘판단보류’가 나온 적이 있나? ( O / X )  ·  어떻게 했더니 판정이 됐나 {BLANK*4}")
    A("신뢰도 75% 미만이면 판단보류. 더 가까이·밝게·초점을 맞춰 다시 찍으면 대개 판정됩니다.")
    # (한 걸음 더, 선택): 이 칸은 저장·채점 기준(75%)을 바꾸지 않는 손쉬운 실험이라 본 활동과 구분한다.
    bullet(doc, f"(한 걸음 더, 선택) 화면 아래 “한 걸음 더” 칸의 HOLD 를{NBSP}{BLANK} 로 바꿔 실행했더니, 방금 찍은 그 사진의 "
                f"판정이{NBSP}{BLANK*3} 로 달라졌습니다")
    # "STEP 2 ⑦" 은 앱 내부 세부 단계 번호일 뿐 활동지 어디에도 나오지 않는다 — 활동지에 있는
    # 이름(판단보류 기준 실험)으로 바꿔 부른다(FIX-SPEC r2 §2-SHEET-14).
    A("HOLD = 0.75 가 기본입니다. 숫자만 고쳐 실행하면(예: 0.6) 기준이 낮아져 보류였던 사진이 판정되고, "
      "높이면(예: 0.9) 판정되던 사진이 보류로 넘어갑니다. 다시 학습하는 게 아니라 같은 답안을 채점 기준만 "
      "바꿔 매기는 것입니다. 활동 2의 판단보류 기준 실험의 threshold 와 같은 원리입니다. 저장·채점에 쓰이는 실제 기준 75%는 그대로입니다.")
    write_box(doc, "오늘 우리 농장은 …… 했다. (판정 로그 타임라인을 시간순으로 읽고 한 문장으로)", indent=0.0)
    A("판정 로그 타임라인을 시간순으로 읽고 한 문장으로 정리했으면 정답. "
      "숫자(신뢰도·정확도)나 사건(급수·판단보류)이 들어가면 더 좋습니다.")

    # ── 활동 5 ─────────────────────────────────────────
    section_icon(section(doc, act_title(5, "활동 5. 캡스톤: 변수에 이름 붙이고 규칙 쓰기"),
            "이번 활동에서 하는 일: 값에 이름을 붙이고 “만약 이러면 이렇게 해라” 규칙을 써서 자동화를 만듭니다.",
            page_break=True),
        "icon-rule.png")
    para(doc, "① farm_data.py: 내가 붙인 아홉 개 이름", size=9.5, before=3, after=3)
    grid(doc,
         ["뜻", "내가 쓴 이름", "뜻", "내가 쓴 이름"],
         [["토양수분(%)", "", "비 예보(참/거짓)", ""],
          ["공기 습도(%)", "", "병해 의심(참/거짓)", ""],
          ["센서 온도(°C)", "", "해충 흔적(참/거짓)", ""],
          ["바깥 기온(°C)", "", "열매 감지(참/거짓)", ""],
          ["(없음)", "", "잎 시듦(참/거짓)", ""]],
         widths=[4.2, 4.2, 4.6, 4.6])
    A("soil · hum · temp · outside_temp / rain_forecast · disease · pest · fruit · wilting. "
      "전부 소문자, 두 단어는 밑줄(_). 이름을 못 맞히면 답을 불러 주지 말고 판서의 표를 "
      "다시 보게 합니다. 앱이 어긋난 지점을 한국어로 짚어 줍니다.")
    # 위 표와 괘선이 겹치지 않게 그림 앞에 간격을 준다(FIX-SPEC r2 §2-SHEET-10).
    guide_figure(doc, "rule.png", 16.8, before=10, label="자동화 규칙 한 줄")
    para(doc, "② farm_rules.py: 내가 타이핑한 대표 규칙", size=9.5, before=5, after=3)
    grid(doc,
         ["대표 규칙 코드 한 줄 (if 조건: 행동())", "왜 그 조건에 그 행동인가 (근거 한 줄)"],
         [["", ""], ["", ""], ["", ""]],
         widths=[9.0, 8.6])
    # "예) if soil < 40…" 줄은 뺀다 — 바로 위 rule.png 그림이 같은 예시를 이미 보여 준다(FIX-SPEC r2 §2-SHEET-10).
    # "SQL은" 처럼 라틴 낱말과 조사 사이에 공백이 없으면 그 사이에서 줄이 갈리기도 한다
    # ("F1도" 와 같은 문제, FIX-SPEC r2 §2-SHEET-7) — SQL 뒤에만 WJ 를 끼운다.
    bullet(doc, f"오늘 친 세 언어의 끝맺음 (슬라이드 32): 자바스크립트는{NBSP}{BLANK*2} · SQL{WJ}은{NBSP}{BLANK*3} · 파이썬은{NBSP}{BLANK*3}")
    A("자바스크립트 = 문장 끝 세미콜론 · SQL = 완성된 문장에 세미콜론 · 파이썬 = 콜론과 들여쓰기(세미콜론 없음). "
      "‘끝맺음만 다르고 컴퓨터에게 정확히 말하기는 같다’가 슬라이드 32의 요지.")
    A("if 조건: 행동() 형태이고 조건·행동 이름이 판서와 같으면 정답. 파이썬이라 세미콜론을 "
      "붙이지 않습니다. 물 주기는 공기 습도(hum)가 아니라 토양수분(soil)으로 판단하는 것이 "
      "실제 농업 기준입니다. 근거 칸에서 이걸 짚어 주면 좋습니다.")
    bullet(doc, "내 규칙이 실물을 움직였다면 체크:  □ LED   □ 환기팬   □ 펌프(급수 1회)")
    A("실물로 움직이는 행동은 LED·환기팬·급수 세 가지뿐입니다. 날씨·AI·카메라 조건으로 만든 "
      "규칙은 화면 시뮬레이터에서 확인합니다. 고장이 아닙니다.")

    deeper(doc, "시스템으로 보기")
    bullet(doc, f"① 같은 잎, 다른 조건: 가까이·밝게 {BLANK} % vs 멀리·어둡게 {BLANK} % (활동 4에서 적은 값)")
    write_box(doc, "왜 달라질까?", height_cm=2.2, indent=0.7)
    A("대체로 가까이·밝게가 높습니다(견본 촬영 조건과 비슷해서). 반대가 나와도 "
      "‘조건이 달라지면 성능이 달라진다’를 확인했으면 성공. 학습 데이터와 운영 데이터가 다를 때 "
      "성능이 떨어지는 것을 대학에서는 도메인 시프트라고 부릅니다.")
    term_note(doc, "채터링(chattering): 경계값 근처에서 짧은 시간에 켜짐·꺼짐이 반복되는 현상")
    bullet(doc, "② 40% 근처에서 물 주기가 켜졌다 꺼졌다 반복하면? 화면의 “채터링과 이중 경계” "
                "칸에 직접 넣고 옮겨 적습니다")
    bullet(doc, f"켜는 경계 {BLANK} %", indent=0.7)
    bullet(doc, f"끄는 경계 {BLANK} %", indent=0.7)
    bullet(doc, f"완충 구간 {BLANK} %p", indent=0.7)
    bullet(doc, f"이렇게 경계를 두 개 두는 설계의 이름: {BLANK*2}", indent=0.7)
    A("히스테리시스. 켜는 경계 < 끄는 경계면 통과(수치는 자유), 완충 구간이 3%p 미만이면 앱이 좁다고 되돌려 줍니다. "
      "두 경계 사이가 완충 구간이라는 설명이 나오면 충분합니다. 보일러 온도 조절기가 쓰는 그 방법.")
    write_box(doc, "③ 펌프는 왜 앱이 아니라 보드가 스스로 멈출까?", height_cm=2.2)
    bullet(doc, f"이 설계의 이름:{NBSP}{BLANK*2}", indent=0.7)
    A("fail-safe. ‘앱·인터넷이 죽어도 보드가 스스로 멈춘다’가 요점입니다. 4초 급수·60초 쿨다운·연동당 5회 상한·자가 리셋이 그 장치입니다.")
    para(doc, "④ “습도도 높고 그리고 온도도 높으면”처럼 조건 두 개를 and 로 묶어 직접 만들어 적습니다",
         size=9.5, after=2, indent=0.35)
    bullet(doc, f"if {BLANK*3} and {BLANK*3}: {BLANK*2}")
    bullet(doc, f"같은 내용을 규칙 두 개로 나눠 만들면 {BLANK} 가 됩니다", indent=0.7)
    write_box(doc, "무엇이 달라지나요?", height_cm=2.2, indent=0.7)
    A("예) if hum > 80 and temp > 30: fan_on(). 조건 두 개를 한 규칙 안에 묶으면 둘 다 참일 때만 발동합니다(AND). "
      "규칙 두 개로 나누면 어느 한쪽만 참이어도 발동하므로 OR 이 됩니다. 이 차이를 설명할 수 있으면 합격.")
    _p_loop_diagram = para(doc, "⑤ 오늘의 순환도: 화살표마다 무엇이 흐르는지 점선 칸에 적습니다 (측정값? 조회? 사진? 판정? 명령?)",
         size=9.5, after=3, indent=0.35)
    _p_loop_diagram.paragraph_format.keep_with_next = True
    # 16.8cm 로 앉혀야 빈 칸이 인쇄 34×10mm 이상 된다(FIX-SPEC r2 §2-SHEET-4, scripts/make_worksheet_figs.mjs 실측).
    figure(doc, "loop.png", 16.8, label="오늘의 순환도")
    A("보드→DB: 측정값(INSERT) · DB→앱: 조회한 값(SELECT) · 앱→모델: 사진 · 모델→규칙: 판정(disease 등) · 규칙→보드: 명령(pump_on 등). "
      "낱말이 달라도 흐름의 종류가 맞으면 정답. 규칙이 보드를 움직이고 그 결과를 센서가 다시 재서 조건이 거짓이 되는 ‘닫힌 루프’까지 말하면 완전 정답.")

    # ── 활동 6: 심화 모듈(학생 실습) ────────────────────
    #   활동 5 의 순환도 상자 바로 뒤에 이어 붙인다. 예전에는 새 쪽에서 시작했지만,
    #   활동 6 이 실습 기록표로 커지면서 상자 하나만 남은 빈 쪽이 생겼다.
    #   이제는 활동마다 새 쪽에서 시작하므로(지휘자 지시) 이 사정은 더 안 맞는다 — page_break=True 로 새 쪽을 연다.
    section(doc, act_title(6, "활동 6. 두 데이터를 합쳐 결합 규칙을 직접 만들어요"),
            "이번 활동에서 하는 일: 잎 판정과 흙 상태, 두 데이터를 합쳐서 캡스톤 화면에 결합 규칙을 만듭니다.",
            page_break=True)
    term_note(doc, "결합 진단: 조건 두 개를 and 로 묶어 함께 보고 판단하는 것")
    bullet(doc, f"① 잎만 보면 {BLANK*3} 만 알고, 흙만 보면 {BLANK*3} 만 압니다. "
                f"둘을 합치면 {BLANK*2} 라고 말할 수 있습니다")
    A("잎만 보면 ‘노랗다(황화)’만, 흙만 보면 ‘젖었다’만. 둘을 합치면 ‘과습’. "
      "각각은 절반의 정보라는 것이 이 장의 요지입니다.")
    _p_leaf_matrix = para(doc, "② 같은 노란 잎인데 흙 상태만 바뀌면 결론이 달라집니다", size=9.5, before=4, after=3, indent=0.35)
    _p_leaf_matrix.paragraph_format.keep_with_next = True
    t6 = grid(doc, ["잎 판정", "흙 상태", "결론은?"],
         [["노란 잎(황화)", "젖어 있음", ""],
          ["노란 잎(황화)", "적정", ""],
          ["노란 잎(황화)", "말라 있음", ""]],
         widths=[5.0, 4.6, 8.0])
    for i, soil_img in enumerate(("soil-wet.png", "soil-ok.png", "soil-dry.png"), start=1):
        cell_icon(t6.rows[i].cells[0], "leaf.png")
        cell_icon(t6.rows[i].cells[1], soil_img)
    A("젖음 → 과습 · 적정 → 영양·기타 의심 · 마름 → 판단보류(신호가 엇갈려 단정하지 않음). "
      "사진은 하나도 안 바뀌었는데 결론이 셋으로 갈린다는 것이 핵심. 세 번째 줄은 STEP 2의 판단보류와 같은 원칙입니다.")
    para(doc, "③ 이제 캡스톤 화면의 “심화: 결합 진단” 미션 두 개를 직접 만듭니다",
         size=9.5, before=4, after=2, indent=0.35)
    para(doc, "조건 두 개를 and 로 묶습니다. 변수 이름은 판서의 표에서 찾아 씁니다.",
         size=8.5, color=GREY, after=3, indent=0.35)
    grid(doc, ["미션", "내가 친 규칙 한 줄", "완성?"],
         [["① 젖은 흙 + 병해 의심", "if", "O / X"],
          ["② 마른 흙 + 시든 잎", "if", "O / X"]],
         widths=[4.6, 10.0, 2.8])
    A("if soil > 60 and disease: notify()  ·  if soil < 40 and wilting: give_water()  (행동은 자유). "
      "화면 아래에 「결합 규칙 2/2」가 뜨면 통과. 규칙 두 개로 나눠 만들면 어느 한쪽만 참이어도 발동하는 OR 이 됩니다.")
    bullet(doc, "④ 만든 규칙이 진짜 반응하나? 시뮬레이터에서 “폭우”와 “병해 발생”을 둘 다 눌러 보고 체크: "
                "□ 하나만 눌렀을 때  □ 둘 다 눌렀을 때")
    A("둘 다 눌러야 발동합니다. 하나만으로는 움직이지 않습니다. 그게 and 의 뜻입니다. "
      "여기서 학생이 직접 눌러 보게 하는 것이 이 활동의 핵심 장면.")
    bullet(doc, f"⑤ 슬라이드의 두 칸(실제 서비스라면 이렇게 보인다는 예시입니다)에서 "
                f"💧 수분 상태 판정은{NBSP}{BLANK*3} 로 계산한 답입니다. "
                f"🌿 AI 종합 소견은{NBSP}{BLANK*3} 가 사람의 말로 써 준 것입니다")
    A("정해진 조합표(규칙) / 생성형 AI. 규칙은 같은 입력이면 늘 같은 답이라 설명하기 쉽지만 딱딱합니다. "
      "생성형은 유연하지만 검증이 필요합니다. 그래서 둘을 나란히 보여 줍니다. "
      "오늘 친 if soil < 40: give_water() 가 왼쪽 칸의 축소판입니다.")
    bullet(doc, "⑥ AI를 믿을 수 있게 만드는 규칙 세 가지")
    bullet(doc, f"모를 땐 {BLANK*2}      · 없는 값은 {BLANK*2}      · 오래된 센서값은 {BLANK*2}", indent=0.7)
    A("① 판단보류한다\n② 지어내지 않는다(환각 방지)\n③ 밝힌다(마지막 측정 후 50초가 지나면 ‘오래된 값’ 표시)\n"
      "마무리 한 줄: “AI를 믿을 수 있게 만드는 규칙도 결국 사람이 정한다.”")

    # ── 활동 7: 마지막 장(덱 46-a)의 열린 질문 ──────────────
    #   과학관 모티브 「이야기가 시작되는 곳」으로 여는 정답 없는 질문 두 개. 수업 마지막
    #   3분(예비 시간)에 혼자 1분 → 짝과 1분 → 발표. 답지에는 정답 대신 채점 포인트만 둔다.
    #   제목·안내·Q1 물음을 keep_with_next 로 묶어 두므로 상자가 쪽 경계에서 갈라져도 물음과는
    #   떨어지지 않는다. 활동마다 새 쪽에서 시작하기로 하면서(지휘자 지시) 앞 쪽에 남는 여백은
    #   사용자가 원한 넉넉한 여백으로 그대로 둔다.
    _p_q = section(doc, act_title(7, "활동 7. 이야기가 시작되는 곳: AI가 틀리면 누구 책임일까"),
                   "이번 활동에서 하는 일: 정답 없는 질문에 내 생각을 두세 줄로 적고, 짝과 이야기해 봅니다.",
                   page_break=True)
    _p_q.paragraph_format.keep_with_next = True   # 제목은 안내문과만 붙인다(Q1까지 묶으면 앞쪽에 큰 빈 자리가 생긴다)
    _p_q1 = para(doc, "Q1. 여러분이 가르친 AI가 ‘건강한 잎’이라고 했는데 사실은 병이었다면, 책임은 누구에게 있을까요? "
                 "(사진을 찍고 가르친 사람 · 규칙을 쓴 사람 · 그 판정을 믿고 약을 안 친 농부)",
                 size=9.5, before=2, after=2, indent=0.35)
    _p_q1.paragraph_format.keep_with_next = True
    draw_box(doc, height_cm=4.0, label="내 생각 (누구에게, 왜)")
    A("정답 없음. 누구를 골랐든 ‘왜’가 한 줄이라도 있으면 통과. 생각의 방향: 책임은 만든 사람·쓰는 사람·데이터 사이에 나뉩니다. "
      "놓친 병(재현율)과 멀쩡한 잎을 병이라 한 것(정밀도) 중 어느 실수가 더 나쁜지는 계산이 아니라 가치 판단이었습니다(활동 2 한 걸음 더).")
    _p_q2 = para(doc, "Q2. 신뢰도 75% 아래면 ‘판단보류’. 기계가 ‘모르겠어요’라고 말하게 만든 건 잘한 일일까요? "
                 "그 순간 결정은 다시 사람에게 돌아옵니다. 사람 없는 농장을 만든 건 오늘 우리입니다.",
                 size=9.5, before=6, after=2, indent=0.35)
    _p_q2.paragraph_format.keep_with_next = True
    draw_box(doc, height_cm=4.0, label="내 생각 (잘한 일인지, 그러면 누가 결정하는지)")
    # "STEP 2 ⑦" 은 앱 내부 세부 단계 번호일 뿐 활동지 어디에도 나오지 않는다 — 활동지에 있는
    # 이름(활동 2의 판단보류 기준 실험)으로 바꿔 부른다(FIX-SPEC r2 §2-SHEET-14).
    A("정답 없음. ‘모르겠다고 말하게 한 것’과 ‘그 뒤 결정을 누가 하는지’ 둘 다 건드렸으면 통과. "
      "판단보류(활동 2의 판단보류 기준 실험·활동 4의 HOLD)는 학생이 직접 만든 장치라는 점, 슬라이드 2의 ‘사람 없는 농장’으로 되돌아온다는 점을 짚습니다.\n"
      "마무리 한 문장: “오늘 여러분이 쓴 규칙 한 줄이 누군가의 밭에서 일하게 되는 날, 이 질문을 다시 꺼내 보세요.”")

    # ── 수업 후 셀프체크 ────────────────────────────────
    # 마지막 쪽이 80% 가까이 비어 있었다 — 1쪽 세 문항을 그대로 다시 물어 배운 뒤 달라진 것을
    # 스스로 보게 한다(FIX-SPEC r2 §2-SHEET-8). 답지 채점 포인트는 1쪽과 같은 정답을 다시 쓴다.
    section(doc, "수업 후 셀프체크 (O / X)",
            "1쪽에서 답한 세 문항을 다시 풀어 보고, 달라진 것을 적습니다.")
    bullet(doc, "① 공공데이터를 쓰려면 인증키(사이트가 발급하는 접속 열쇠)가 필요하다 ( O / X )")
    bullet(doc, "② AI 학습을 무한정 반복하면 정확도도 끝없이 올라간다 ( O / X )")
    bullet(doc, "③ 좋은 AI는 확신이 없을 때도 반드시 답을 내놓아야 한다 ( O / X )")
    A("정답은 1쪽과 같습니다.   ① O   ② X (수확체감·과적합)   ③ X (판단보류가 있어야 좋은 AI)\n"
      "오늘 배운 뒤 답이 달라졌는지, 왜 달라졌는지를 봅니다.")
    write_box(doc, "수업 전과 비교해 달라진 것 한 줄", indent=0.0)
    A("1쪽 답과 다르게 고친 문항이 있고 그 이유가 오늘 배운 내용과 이어지면 정답. "
      "그대로였어도 ‘처음부터 알고 있었다’는 이유가 있으면 인정.")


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
    """학생 활동지 PDF 에서 "활동 N." 이 처음 나오는 쪽 번호를 찾는다(1부터).
    답지 절 제목 옆 "(활동지 N쪽)" 을 달 때 쓴다(FIX-SPEC r2 §2-SHEET-14)."""
    page_map: dict[int, int] = {}
    reader = pypdf.PdfReader(str(pdf_path))
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        for n in range(1, 8):
            if n in page_map:
                continue
            if f"활동 {n}." in text:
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
