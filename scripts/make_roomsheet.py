#!/usr/bin/env python3
"""교안 PDF 에서 부록 D(좌석·방 배정표) 쪽(지금은 두 쪽)을 배부용 PDF 로 뽑는다.

  python3 scripts/make_roomsheet.py

왜 스크립트인가
  · 이 추출은 지금까지 문서화되지 않은 수작업이었다. make_guideline.py 머리말이
    「본문을 고쳐 쪽이 밀리면 이 PDF 도 다시 추출해야 한다」고 경고만 해 두었는데,
    실제로 쪽이 밀린 회차에 사람이 그걸 기억해야 했다.
  · 쪽 번호를 박아 두면 다음에 또 어긋난다. 그래서 절 제목(「17. 부록 D」)으로 찾는다.
    목차와 준비 체크리스트에도 「부록 D」라는 글자가 있어 그 둘과 구별하려면 절 번호가 필요하다.

머리글·바닥글 가리기
  · 부모 문서의 머리글(「…수업 가이드라인 · 17. 부록 D…」)과 바닥글(「53 / 57」)이 그대로 따라 나와
    배부물에 찍힌다. 교사가 「나머지 쪽은 어디 갔지」라고 묻게 되는 자리라 흰 사각형으로 덮는다.
  · 덮을 자리는 교안 PDF 에서 쪽마다 잰다(pdfplumber). 예전엔 좌표를 박아 두었는데 바닥글이
    옮겨 가자 쪽 번호가 사각형 위로 비어져 나왔다.
  · 글자 자체는 PDF 안에 남는다(검색하면 잡힌다). 인쇄물에서 안 보이면 되는 문제라
    이 정도로 충분하고, 이것 때문에 새 의존성(reportlab·pymupdf)을 들이지 않는다.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

import pdfplumber
import pypdf
from pypdf.generic import ArrayObject, DecodedStreamObject, NameObject

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "스마트팜실습실_수업_가이드라인.pdf"
DST = ROOT / "docs" / "스마트팜실습실_방배정표_인쇄용.pdf"

SECTION = re.compile(r"17\.\s*부록\s*D")
# 머리글·바닥글로 볼 띠(pt). 머리글 글자·밑줄은 위에서 42~57pt, 바닥글은 아래에서 45~53pt 에 앉고
# 본문(절 제목·표)은 위에서 70pt 아래부터 시작한다.
BAND = 65.0
PAD = 4.0


def find_pages(reader: pypdf.PdfReader) -> list[int]:
    """부록 D 는 배정 행을 두 쪽에 나눠 싣는다(머리글에도 절 이름이 찍힌다). 이어진 쪽만 받는다."""
    hits = [
        i
        for i, page in enumerate(reader.pages)
        if SECTION.search(re.sub(r"\s+", " ", page.extract_text() or ""))
    ]
    if not hits or hits != list(range(hits[0], hits[0] + len(hits))):
        sys.exit(f"부록 D 쪽을 이어진 묶음으로 특정하지 못했습니다: {[h + 1 for h in hits]}")
    return hits


def margin_boxes(page) -> list[tuple[float, float, float, float]]:
    """pdfplumber 쪽에서 머리글 띠·바닥글 띠의 글자와 선을 감싸는 사각형(PDF 좌표 x, y, w, h)을 잰다."""
    h = float(page.height)
    objs = page.extract_words() + page.lines
    head = [o for o in objs if o["bottom"] <= BAND]
    foot = [o for o in objs if o["top"] >= h - BAND]
    # 띠에 걸친 본문이 있으면 그 본문까지 덮게 되니 멈춘다
    cross = [o for o in objs if o["top"] < BAND < o["bottom"] or o["top"] < h - BAND < o["bottom"]]
    if cross:
        sys.exit(f"머리글·바닥글 띠에 걸친 본문이 있습니다: {[o.get('text', '선') for o in cross]}")
    boxes = []
    for group in (head, foot):
        if group:
            x0 = min(o["x0"] for o in group) - PAD
            x1 = max(o["x1"] for o in group) + PAD
            top = min(o["top"] for o in group) - PAD
            bottom = max(o["bottom"] for o in group) + PAD
            boxes.append((x0, h - bottom, x1 - x0, bottom - top))
    return boxes


def mask(page, boxes) -> None:
    rect = DecodedStreamObject()
    rect.set_data(" ".join(f"q 1 1 1 rg {x:.1f} {y:.1f} {w:.1f} {h:.1f} re f Q" for x, y, w, h in boxes).encode("ascii"))
    contents = page.get(NameObject("/Contents"))
    if isinstance(contents, ArrayObject):
        contents.append(rect.indirect_reference or rect)
    else:
        page[NameObject("/Contents")] = ArrayObject([contents, rect])


def main() -> None:
    if not SRC.exists():
        sys.exit(f"교안 PDF 가 없습니다: {SRC}\n먼저 python3 scripts/make_guideline.py --pdf")
    reader = pypdf.PdfReader(str(SRC))
    idxs = find_pages(reader)

    with pdfplumber.open(str(SRC)) as plumb:
        boxes = [margin_boxes(plumb.pages[i]) for i in idxs]

    writer = pypdf.PdfWriter()
    for idx, box in zip(idxs, boxes):
        writer.add_page(reader.pages[idx])
        mask(writer.pages[-1], box)
    with open(DST, "wb") as fh:
        writer.write(fh)

    # 내용이 교안 해당 쪽과 같은지 확인한다 — 엉뚱한 쪽을 뽑는 것이 제일 나쁘다
    out = pypdf.PdfReader(str(DST))
    same = all(
        re.sub(r"\s+", "", reader.pages[i].extract_text() or "") == re.sub(r"\s+", "", out.pages[k].extract_text() or "")
        for k, i in enumerate(idxs)
    )
    print(f"  부록 D {idxs[0] + 1}~{idxs[-1] + 1}쪽 → {DST.relative_to(ROOT)}")
    print(f"  내용 일치: {same} · 가린 머리글·바닥글 {sum(len(b) for b in boxes)}곳")


if __name__ == "__main__":
    main()
