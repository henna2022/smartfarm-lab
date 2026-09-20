#!/usr/bin/env python3
"""교안 PDF 에서 부록 D(좌석·방 배정표) 한 쪽을 배부용 PDF 로 뽑는다.

  python3 scripts/make_roomsheet.py

왜 스크립트인가
  · 이 추출은 지금까지 문서화되지 않은 수작업이었다. make_guideline.py 머리말이
    「본문을 고쳐 쪽이 밀리면 이 PDF 도 다시 추출해야 한다」고 경고만 해 두었는데,
    실제로 쪽이 밀린 회차에 사람이 그걸 기억해야 했다.
  · 쪽 번호를 박아 두면 다음에 또 어긋난다. 그래서 절 제목(「17. 부록 D」)으로 찾는다.
    목차와 준비 체크리스트에도 「부록 D」라는 글자가 있어 그 둘과 구별하려면 절 번호가 필요하다.

바닥글 가리기
  · 부모 문서의 바닥글이 그대로 따라 나와 1장짜리 배부물에 「41 / 47」이 찍힌다.
    교사가 「나머지 46장은 어디 갔지」라고 묻게 되는 자리라 흰 사각형으로 덮는다.
  · 글자 자체는 PDF 안에 남는다(검색하면 잡힌다). 인쇄물에서 안 보이면 되는 문제라
    이 정도로 충분하고, 이것 때문에 새 의존성(reportlab·pymupdf)을 들이지 않는다.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

import pypdf
from pypdf.generic import ArrayObject, DecodedStreamObject, NameObject

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "스마트팜실습실_수업_가이드라인.pdf"
DST = ROOT / "docs" / "스마트팜실습실_방배정표_인쇄용.pdf"

SECTION = re.compile(r"17\.\s*부록\s*D")
# 바닥글 쪽번호 자리 — A4(595x842pt) 오른쪽 아래. 표는 이 위에서 끝난다.
MASK = (498.0, 20.0, 66.0, 26.0)  # x, y, w, h


def find_page(reader: pypdf.PdfReader) -> int:
    hits = [
        i
        for i, page in enumerate(reader.pages)
        if SECTION.search(re.sub(r"\s+", " ", page.extract_text() or ""))
    ]
    if len(hits) != 1:
        sys.exit(f"부록 D 쪽을 하나로 특정하지 못했습니다: {[h + 1 for h in hits]}")
    return hits[0]


def mask_footer(page) -> None:
    x, y, w, h = MASK
    rect = DecodedStreamObject()
    rect.set_data(f"q 1 1 1 rg {x} {y} {w} {h} re f Q".encode("ascii"))
    contents = page.get(NameObject("/Contents"))
    if isinstance(contents, ArrayObject):
        contents.append(rect.indirect_reference or rect)
    else:
        page[NameObject("/Contents")] = ArrayObject([contents, rect])


def main() -> None:
    if not SRC.exists():
        sys.exit(f"교안 PDF 가 없습니다: {SRC}\n먼저 python3 scripts/make_guideline.py --pdf")
    reader = pypdf.PdfReader(str(SRC))
    idx = find_page(reader)

    writer = pypdf.PdfWriter()
    writer.add_page(reader.pages[idx])
    mask_footer(writer.pages[0])
    with open(DST, "wb") as fh:
        writer.write(fh)

    # 내용이 교안 해당 쪽과 같은지 확인한다 — 엉뚱한 쪽을 뽑는 것이 제일 나쁘다
    want = re.sub(r"\s+", "", reader.pages[idx].extract_text() or "")
    got = re.sub(r"\s+", "", pypdf.PdfReader(str(DST)).pages[0].extract_text() or "")
    print(f"  부록 D {idx + 1}쪽 → {DST.relative_to(ROOT)}")
    print(f"  내용 일치: {want == got}")


if __name__ == "__main__":
    main()
