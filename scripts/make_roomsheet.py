#!/usr/bin/env python3
"""배부용 방배정표(한 쪽)를 만든다.

  python3 scripts/make_roomsheet.py

교안 부록 D 와 같은 본문(make_guideline.room_sheet_body)을 머리글·바닥글 없는 새 문서에 싣고,
장 번호 없는 제목을 단다. 예전처럼 교안 PDF 에서 쪽을 떼어 머리글을 흰 사각형으로 덮으면
「17. 부록 D」 장 번호와 가린 머리글 글자가 PDF 에 남았다.
"""
from __future__ import annotations

import re
import shutil
import sys
import tempfile
from pathlib import Path

import pypdf

import make_guideline as g
import tighten_tails

DST = g.DOCS / "스마트팜실습실_방배정표_인쇄용.pdf"


def main() -> None:
    doc = g.new_doc()
    g.room_sheet_title(doc)
    g.room_sheet_body(doc)
    # 표 뒤 간격 문단(14pt)만 다음 쪽으로 넘쳐 빈 둘째 쪽이 생긴다. 교안에선 다음 장 제목이 이 문단을 지운다.
    tail = doc.paragraphs[-1]
    tail.paragraph_format.line_spacing = g.Pt(1)
    g.protect_wraps(doc)
    tighten_tails.glue_number_units(doc)
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / f"{DST.stem}.docx"
        doc.save(str(src))
        pdf = g.to_pdf(src, Path(tmp))
        if pdf is None:
            sys.exit("LibreOffice 가 없어 PDF 를 만들 수 없습니다.")
        shutil.move(str(pdf), DST)

    out = pypdf.PdfReader(str(DST))
    text = re.sub(r"\s+", "", out.pages[0].extract_text() or "")
    print(f"  wrote {g.rel(DST)} · {len(out.pages)}쪽")
    if len(out.pages) != 1 or "15" not in text or "부록" in text:
        sys.exit("방배정표가 한 쪽이 아니거나 내용이 어긋났습니다.")


if __name__ == "__main__":
    main()
