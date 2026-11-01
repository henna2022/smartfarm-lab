"""Keep the AI slides' teacher notes in sync with the reviewed teaching script.

Run normally to update, or with --check for a read-only consistency check.
Historical _sections fragments are intentionally not used.
"""
from pathlib import Path
import argparse
import html
import re

ROOT = Path(__file__).resolve().parent.parent

def synchronize(check=False):
    source = (ROOT / 'docs/스마트팜실습실_수업대본.md').read_text()
    headings = list(re.finditer(r'^## 슬라이드 (\d+)[^\n]*\n', source, re.M))
    notes = {int(m[1]): source[m.end():headings[i+1].start() if i+1 < len(headings) else len(source)].strip()
             for i,m in enumerate(headings) if 11 <= int(m[1]) <= 25}
    path = ROOT / 'deck/slides-0912.dc.html'
    original = path.read_text()
    seen = set()
    def replace(match):
        tag = match[0]
        number = re.search(r'data-label="(\d+)(?=\s)', tag)
        if number and int(number[1]) in notes:
            n = int(number[1]); seen.add(n)
            escaped = html.escape(notes[n], quote=True).replace('\n', '&#10;')
            tag = re.sub(r'data-speaker-notes="[^"]*"', lambda _: 'data-speaker-notes="' + escaped + '"', tag)
        return tag
    updated = re.sub(r'<section\b[^>]*>', replace, original)
    if seen != set(notes):
        raise RuntimeError(f'Missing AI slide numbers: {set(notes)-seen}')
    if check and updated != original:
        raise SystemExit('AI speaker notes differ from the reviewed script; run this script to synchronize.')
    if not check:
        path.write_text(updated)
    print(f'AI speaker notes: {len(seen)} numbered slides matched.')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    synchronize(parser.parse_args().check)
