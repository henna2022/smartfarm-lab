#!/usr/bin/env python3
"""교안 조판을 고친 뒤 「글자는 그대로인가」를 기계로 확인한다.

  python3 scripts/check_guideline.py docs/backup/스마트팜실습실_수업_가이드라인.backup-XXXX.docx

  ① 글자 대조 — 개편 전 docx 와 지금 docx 의 본문 글자가 같은지.
     표를 정의 목록·질답으로 풀면 「용어 + 설명」이 한 문단으로 합쳐지고 순서도
     조금 바뀌므로, 조각을 1:1 로 맞추지 않고 한쪽 조각이 다른 쪽 전체 글자열
     안에 그대로 들어 있는지 본다(공백은 양쪽 다 지운다).
     표지 날짜와 목차 쪽수만 달라야 정상이다.

  ② 행 손실 — docx 의 표 행이 PDF 변환에서 사라지지 않았는지.
     LibreOffice 는 cantSplit 행이 여럿인 표가 쪽 경계를 넘으면 넘어간 행을
     다음 쪽으로 밀지 않고 통째로 버린다. docx 에는 다 있고 PDF 에서만
     없어져 눈으로는 못 잡는다 — 실제로 부록 E 표에서 5행이 사라진 적이 있다.

     한 칸의 글자는 PDF 에서 여러 열과 줄 단위로 섞여 나오므로 통째로는 못 찾는다.
     행마다 「가장 긴 칸의 앞부분」을 표식으로 삼는다 — 넓은 열의 첫 줄이라
     칸 안 줄바꿈에 걸릴 일이 적다. 그래도 좁은 열만 있는 행에서는 줄바꿈 때문에
     헛경보가 나므로, 걸린 행은 PDF 에서 눈으로 한 번 확인할 것.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parent.parent
DOCX = ROOT / "docs" / "스마트팜실습실_수업_가이드라인.docx"
PDF = ROOT / "docs" / "스마트팜실습실_수업_가이드라인.pdf"
MARK = 14
# 공백과 U+2060(word joiner). 생성기·tighten_tails 가 docx 에 넣는 word joiner 는
# pdftotext 출력에 없어서, 안 지우면 「1⁠회」 같은 행이 전부 헛경보로 걸린다.
WS = re.compile(r"[\s\u2060]+")


def _txt(el) -> str:
    """lxml 의 itertext 는 못 쓴다 — python-docx 가 CT_P·CT_R·CT_Text 의 .text 를
    「전체 텍스트」 프로퍼티로 덮어써 같은 글자가 세 번 나온다."""
    return WS.sub("", "".join(t.text or "" for t in el.iter(qn("w:t"))))


def chunks(path: Path) -> list[str]:
    out: list[str] = []
    for c in Document(str(path)).element.body.iterchildren():
        if c.tag == qn("w:p"):
            t = _txt(c)
            if t:
                out.append(t)
        elif c.tag == qn("w:tbl"):
            for tc in c.iter(qn("w:tc")):
                t = _txt(tc)
                if t:
                    out.append(t)
    return out


# 달라도 되는 것은 둘뿐이다 — 표지 날짜(생성 시각)와 목차 행(번호+절이름+쪽수).
# 목차 쪽수는 조판을 고치면 반드시 바뀌고, 절 이름 자체는 h1 에서 따로 검사된다.
EXPECTED = (
    re.compile(r"^\d{4}-\d{2}-\d{2}$"),
    re.compile(r"^\d{1,2}\D.*\d{1,3}$"),
)


def check_text(before: Path, after: Path) -> int:
    a, b = chunks(before), chunks(after)
    ja, jb = "".join(a), "".join(b)
    print(f"① 글자 대조 — 전 {len(a)}조각/{len(ja)}자 · 후 {len(b)}조각/{len(jb)}자")
    bad = 0
    for src, whole, label in ((a, jb, "개편 뒤에 없는 옛 조각"), (b, ja, "개편 전에 없던 새 조각")):
        miss = sorted({c for c in src if c not in whole}, key=len, reverse=True)
        real = [c for c in miss if not any(p.match(c) for p in EXPECTED)]
        print(f"   {label}: {len(real)}"
              f"{f' (날짜·목차 쪽수 {len(miss) - len(real)}건 제외)' if len(miss) != len(real) else ''}")
        for c in real:
            print(f"      {c[:140]}")
        bad += len(real)
    return bad


def check_rows(docx: Path, pdf: Path) -> int:
    body = WS.sub("", subprocess.run(["pdftotext", str(pdf), "-"],
                  check=True, capture_output=True, text=True).stdout)
    tables = rows = gone = 0
    for ti, tbl in enumerate(Document(str(docx)).element.body.iter(qn("w:tbl")), 1):
        tables += 1
        for ri, tr in enumerate(tbl.findall(qn("w:tr")), 1):
            cells = [c for c in (_txt(tc) for tc in tr.findall(qn("w:tc"))) if c]
            if not cells:
                continue
            rows += 1
            longest = max(cells, key=len)
            if longest[:MARK] not in body:
                gone += 1
                print(f"      표{ti} 행{ri}: {longest[:70]}")
    print(f"② 행 손실 — 표 {tables}개/행 {rows}개 검사, 못 찾은 행 {gone}"
          f"{' (PDF 에서 눈으로 확인할 것)' if gone else ''}")
    return gone


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    bad = check_text(Path(sys.argv[1]), DOCX)
    check_rows(DOCX, PDF)      # 헛경보가 섞이므로 실패로 치지 않는다
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
