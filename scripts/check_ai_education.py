"""Check current educational PDF/DOCX theory terms and text preservation.

Run with the bundled Python runtime (pypdf and python-docx). This supplements
human source and rendered-page review; it cannot prove all prose correct.
"""
from pathlib import Path
from collections import Counter
import re
from html import unescape
from pypdf import PdfReader
from docx import Document
from sync_ai_speaker_notes import synchronize

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / 'docs'

def normalize(text):
    return re.sub(r'[\s\u2060\u200b\ufeff]', '', text)

def main():
    synchronize(check=True)
    rejected = ['익음 정도', '검증 점수가 50%에 붙', '고칠 방향(기울기)이 거의 사라',
                '상한(약 16)', 'ROC 곡선의 사촌', '배경이 빨갛다면', '견본 100장 +',
                '클래스마다 딸기 잎 50장', '이 범위 안이에요', '두 AI가 함께 판정',
                '두 모델이 다 있어야', '두 모델이 모두 ⑤ 평가', '판정이 나란히 떠',
                '딸기 150장', '이 100장은', '오늘 견본은 epoch 15 근처부터']
    texts = {}; page_count = 0
    deck = (ROOT / 'deck/slides-0912.dc.html').read_text()
    for phrase in rejected:
        assert normalize(phrase) not in normalize(unescape(deck)), f'Old statement in deck: {phrase}'
    for pdf in sorted(DOCS.glob('*.pdf')):
        pages = [p.extract_text() or '' for p in PdfReader(pdf).pages]
        assert all(len(p.strip()) > 10 for p in pages), f'Empty page: {pdf.name}'
        text = '\n'.join(pages); texts[pdf.stem] = text; page_count += len(pages)
        for phrase in rejected:
            assert normalize(phrase) not in normalize(text), f'Old statement in {pdf.name}: {phrase}'
    required = ['최종 시험', '실제 숙도', 'F1', '표준 CAM']
    for stem in ['스마트팜실습실_수업_가이드라인','스마트팜실습실_수업대본',
                 '스마트팜실습실_활동지_답지','스마트팜실습실_사용설명서','smartfarm-lab-raim_수업안내서']:
        for phrase in required:
            assert normalize(phrase) in normalize(texts[stem]), f'Missing qualification: {stem}: {phrase}'
    for docx in DOCS.glob('*.docx'):
        doc = Document(docx); paragraphs = list(doc.paragraphs); seen = set()
        for table in doc.tables:
            for row in table.rows:
                for cell in row.cells:
                    if cell._tc in seen: continue
                    seen.add(cell._tc); paragraphs.extend(cell.paragraphs)
        # Count Korean glyphs without counting a merged cell repeatedly. PDF
        # headers/footers add characters, but no source glyph may disappear.
        source = Counter(re.findall('[가-힣]', ''.join(p.text for p in paragraphs)))
        rendered = Counter(re.findall('[가-힣]', texts[docx.stem]))
        assert not source-rendered, f'Korean text missing from PDF: {docx.name}: {source-rendered}'
    a = texts['스마트팜실습실_사용설명서']; b = texts['smartfarm-lab-raim_수업안내서']
    assert normalize(a) == normalize(b), 'Manual variants disagree'
    print(f'PASS: {len(texts)} PDFs, {page_count} pages, 4 DOCX/PDF pairs, 15 AI slide notes; no rejected phrases.')

if __name__ == '__main__': main()
