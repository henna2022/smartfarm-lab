"""짧은 꼬리 줄 끌어올리기 — 배부 문서(교안·활동지·답지) 공통 조판 규칙.

문단 끝 한두 마디(「한다.」 같은 서너 글자)가 꽉 찬 앞 줄을 아주 조금 넘쳐 다음 줄에 혼자
떨어지면 읽기 흐름이 끊긴다. 그런 문단만 자간을 아주 살짝 좁혀 꼬리를 앞 줄로 끌어올린다.

조판은 LibreOffice 가 하므로 줄이 어디서 바뀌는지는 렌더된 PDF 를 재 봐야만 안다(글자 수로
어림하면 비례폭 한글에서 틀린다). 그래서
  1) PDF 에서 「꽉 찬 줄 바로 뒤에 짧은 꼬리 줄」을 찾고
  2) 그 두 줄 글자로 docx 문단을 찾아 그 문단의 글자 사이를 조금 좁히고(w:spacing)
  3) 다시 렌더해 꼬리가 사라졌는지 본다. 상한까지 좁혀도 안 사라지면 「아주 조금」이 아니므로
     원래대로 둔다(괜히 좁혀 두지 않는다).
"""
from __future__ import annotations

import re
from pathlib import Path

from docx.oxml.ns import qn
from docx.oxml import OxmlElement

# 꼬리로 볼 최대 글자 수(공백 빼고). 「한다.」=3, 「합니다.」=4.
MAX_TAIL = 6
# 좁히는 단계(1/20 pt). -14 ≈ 10pt 글자에서 -0.07em. 이보다 더 좁혀야 붙는 건 「아주 조금」이 아니다.
STEPS = (-6, -10, -14)


def _norm(s: str) -> str:
    # 공백·제로폭 문자·단어 결합자(U+2060)를 지운다. 생성기는 「F⁠1」「AI⁠가」처럼 줄이 갈리지 않게
    # 보이지 않는 단어 결합자를 끼우는데, PDF 에서 뽑은 글자에는 그게 없어 그대로 두면 문단이 안 맞는다.
    s = re.sub(r"[\s\u200b-\u200d\u2060\ufeff]+", "", s)
    return re.sub(r"_+", "_", s)     # 빈칸 밑줄은 렌더마다 글자 수가 달라진다 → 하나로


def _lines(page):
    """한 쪽의 글자를 줄로 묶는다. 같은 높이라도 큰 가로 틈(표 칸·단 사이)에서는 다른 줄로 가른다.
    → [{top,x0,x1,text,n,size}]"""
    chars = [c for c in page.chars if c["text"].strip()]
    bands: list[dict] = []
    for c in sorted(chars, key=lambda c: (round(c["top"]), c["x0"])):
        h = c["bottom"] - c["top"]
        b = next((b for b in bands if abs(b["top"] - c["top"]) < h * 0.5), None)
        if b is None:
            b = {"top": c["top"], "chars": []}
            bands.append(b)
        b["chars"].append(c)

    def mk(seg, top):
        return {"top": top, "x0": seg[0]["x0"], "x1": seg[-1]["x1"], "n": len(seg),
                "text": "".join(c["text"] for c in seg), "size": seg[0]["bottom"] - seg[0]["top"]}

    out = []
    for b in bands:
        cs = sorted(b["chars"], key=lambda c: c["x0"])
        h = cs[0]["bottom"] - cs[0]["top"]
        seg = [cs[0]]
        for a, c in zip(cs, cs[1:]):
            if c["x0"] - a["x1"] > max(6, 0.8 * h):     # 낱말 사이(~2pt)보다 훨씬 큰 틈 = 다른 단
                out.append(mk(seg, b["top"]))
                seg = [c]
            else:
                seg.append(c)
        out.append(mk(seg, b["top"]))
    out.sort(key=lambda l: (l["top"], l["x0"]))
    return out


def find_tails(pdf: Path, budget: float = 0.06) -> list[tuple[str, str]]:
    """「아주 조금 넘쳐 떨어진 꼬리 줄」을 (앞 줄 글자, 꼬리 글자)로 돌려준다.

    꼬리 = 글자 MAX_TAIL 이하의 짧은 줄. 그 바로 위 같은 단의 줄 끝에 빈칸 하나와 꼬리를
    이어 붙이면 단 오른쪽 끝을 넘는데(그래서 줄이 바뀌었다), 넘친 양이 앞 줄 글자 수 × 글자 크기
    × budget 안쪽이면 = 자간을 조금 좁혀 끌어올릴 수 있는 꼬리다. 줄 간격으로는 같은 문단인지
    가르지 않는다(글머리표끼리의 간격이 문단 안 줄 간격과 같다) — 같은 문단인지는 condense() 가
    docx 문단 글자로 맞춰 보며 확정한다."""
    import pdfplumber
    found = []
    with pdfplumber.open(str(pdf)) as doc:
        for page in doc.pages:
            ls = _lines(page)
            for cur in ls:
                if cur["n"] > MAX_TAIL:
                    continue
                above = [l for l in ls if 0 < cur["top"] - l["top"] < cur["size"] * 3
                         and l["x0"] <= cur["x0"] + 20 and l["x1"] >= cur["x0"] and l["n"] > MAX_TAIL]
                if not above:
                    continue
                prev = max(above, key=lambda l: l["top"])
                # 이 단의 오른쪽 끝 = 들여쓰기(±25pt)가 비슷한 긴 줄들의 가장 오른쪽
                left = min(prev["x0"], cur["x0"])
                col = [l["x1"] for l in ls if abs(l["x0"] - left) < 25 and l["n"] > 15]
                if not col:
                    continue
                margin = max(col)
                over = prev["x1"] + 0.3 * prev["size"] + (cur["x1"] - cur["x0"]) - margin
                if 0 < over <= prev["n"] * prev["size"] * budget:
                    found.append((prev["text"], cur["text"]))
    return found


def _all_paragraphs(doc):
    yield from doc.paragraphs
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                yield from cell.paragraphs


_NUM_UNIT = re.compile(r"(\d)(?=[가-힣])")


def glue_number_units(doc) -> int:
    """숫자와 바로 붙은 한글 단위(18번·2분·16초)가 줄 끝에서 갈리지 않게 단어 결합자(U+2060)를 끼운다.
    LibreOffice 는 숫자→한글 글자 경계에서 줄을 바꿀 수 있어 「10~16 ⏎ 초가」처럼 갈렸다.
    빌드한 문서에만 적용하므로 원본 글자는 그대로다. 코드 블록·고정폭(Menlo) 글자는 건드리지 않는다."""
    n = 0
    for p in _all_paragraphs(doc):
        if p.style is not None and p.style.name == "코드 블록":
            continue
        for r in p.runs:
            if (r.font.name or "") == "Menlo":
                continue
            t = r.text
            new = _NUM_UNIT.sub("\\1\u2060", t)
            if new != t:
                r.text = new
                n += 1
    return n


def _key(prev: str, tail: str) -> str:
    return _norm(prev) + _norm(tail)


def condense(doc, tight: dict[str, int]) -> int:
    """tight = {문단 식별 키: 좁힐 양(1/20pt)}. 키가 문단 글자 속에 있으면 그 문단 글자를 모두 좁힌다."""
    if not tight:
        return 0
    hit = 0
    for p in _all_paragraphs(doc):
        t = _norm(p.text)
        val = next((v for k, v in tight.items() if k and k in t), None)
        if val is None:
            continue
        for r in p.runs:
            rpr = r._r.get_or_add_rPr()
            sp = rpr.find(qn("w:spacing"))
            if sp is None:
                sp = OxmlElement("w:spacing")
                rpr.append(sp)
            sp.set(qn("w:val"), str(val))
        hit += 1
    return hit


def tighten_loop(build_and_save, to_pdf, log=print) -> dict[str, int]:
    """build_and_save(tight) → docx 경로, to_pdf(docx) → pdf 경로.
    꼬리를 찾아 단계적으로 좁히고, 상한에서도 안 붙는 문단은 되돌린다. 최종 tight 맵을 돌려준다."""
    tight: dict[str, int] = {}
    gave_up: set[str] = set()
    for step in STEPS:
        pdf = to_pdf(build_and_save(tight))
        tails = {_key(p, t) for p, t in find_tails(pdf)} - gave_up
        # 이미 좁혔는데 아직 꼬리가 있으면 한 단계 더. 처음 보는 꼬리는 첫 단계부터.
        todo = {k: step for k in tails}
        if not todo:
            break
        for k, v in todo.items():
            if tight.get(k, 0) <= STEPS[-1]:      # 상한까지 좁혔는데도 남음 → 포기, 되돌림
                gave_up.add(k)
                tight.pop(k, None)
            else:
                tight[k] = v
        log(f"  꼬리 줄 {len(tails)}곳 → 자간 {step/20:+.2f}pt")
    # 마지막 단계에서도 남은 꼬리는 되돌린다(괜히 좁혀 두지 않는다)
    pdf = to_pdf(build_and_save(tight))
    left = {_key(p, t) for p, t in find_tails(pdf)}
    for k in left & set(tight):
        tight.pop(k, None)
    pdf = to_pdf(build_and_save(tight))
    log(f"  꼬리 끌어올림 {len(tight)}곳 · 상한에서도 남아 손대지 않은 곳 {len(left)}곳")
    return tight


if __name__ == "__main__":     # 진단용: python3 scripts/tighten_tails.py <pdf>
    import sys
    for p, t in find_tails(Path(sys.argv[1])):
        print(f"…{p[-24:]} ⏎ {t}")
