#!/bin/sh
# 설계안 md → docx(맑은 고딕, 어절 줄바꿈) → PDF. 사용: sh build.sh
set -e; cd "$(dirname "$0")"
pandoc 선생님화면_정리안.md -o 선생님화면_정리안.docx --resource-path=.
python3 - <<'PY'
from docx import Document
from docx.shared import Pt, Cm
from docx.oxml.ns import qn
d=Document("선생님화면_정리안.docx")
for s in d.styles:
    try:
        rpr=s.element.get_or_add_rPr(); rf=rpr.find(qn('w:rFonts'))
        if rf is None: rf=rpr.makeelement(qn('w:rFonts'),{}); rpr.append(rf)
        for a in ('w:ascii','w:hAnsi','w:eastAsia','w:cs'): rf.set(qn(a),"Malgun Gothic")
    except Exception: pass
d.styles['Normal'].font.size=Pt(10.5)
for sec in d.sections: sec.left_margin=sec.right_margin=Cm(2); sec.top_margin=sec.bottom_margin=Cm(2)
for sh in d.inline_shapes:
    r=sh.height/sh.width; w=min(Cm(17), int(Cm(22)/r)); sh.width=w; sh.height=int(w*r)
d.save("선생님화면_정리안.docx")
PY
python3 ~/.claude/projects/-Users-henna-Desktop/memory/post.py 선생님화면_정리안.docx
soffice --headless --convert-to pdf 선생님화면_정리안.docx >/dev/null 2>&1
