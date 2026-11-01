"""Package the reviewed canonical PDF/DOCX files and current slides.

Regenerate and visually review documents first. This does not render sources.
The older make_bundle.sh builds the numbered classroom folder; this builds
the complete ZIP, including editable DOCX files and the RAIM manual.
"""
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

from check_ai_education import main as check

ROOT = Path(__file__).resolve().parent.parent
NAMES = {
    '스마트팜실습실_시작안내.pdf': '00_먼저 읽어주세요.pdf',
    '스마트팜실습실_사용설명서.pdf': '01_사용설명서(교사용).pdf',
    '스마트팜실습실_수업_가이드라인.pdf': '02_수업교안(상세).pdf',
    '스마트팜실습실_활동지.pdf': '03_활동지(학생배부용).pdf',
    '스마트팜실습실_활동지_답지.pdf': '04_활동지_답지(교사용).pdf',
    '스마트팜실습실_방배정표_인쇄용.pdf': '05_방배정표(인쇄용).pdf',
    '스마트팜실습실_수업대본.docx': '07_수업대본.docx',
    '스마트팜실습실_수업대본.pdf': '07_수업대본.pdf',
    '스마트팜실습실_문제해결카드.pdf': '08_수업중_1분_문제해결카드.pdf',
    '스마트팜실습실_딸기익음_사진.pdf': '09_딸기익음_사진(예비).pdf',
    '스마트팜실습실_바뀐점_한눈에.pdf': '10_바뀐 점 한눈에(9월판 대비).pdf',
    '스마트팜실습실_웹페이지_지도.pdf': '11_웹 페이지 지도.pdf',
    'smartfarm-lab-raim_수업안내서.pdf': '부록_RAIM_수업안내서.pdf',
    **{name: '부록_편집용_DOCX/' + name for name in (
        '스마트팜실습실_수업_가이드라인.docx',
        '스마트팜실습실_활동지.docx', '스마트팜실습실_활동지_답지.docx')},
}


def main():
    check()
    actual = {p.name for p in (ROOT / 'docs').iterdir() if p.suffix in ('.pdf', '.docx')}
    assert actual == set(NAMES), f'Update artifact mapping: {actual ^ set(NAMES)}'
    entries = [(ROOT / 'docs' / name, target) for name, target in NAMES.items()]
    entries.extend((p, '06_수업슬라이드/' + p.relative_to(ROOT / 'deck').as_posix())
                   for p in sorted((ROOT / 'deck').rglob('*'))
                   if p.is_file() and '_sections' not in p.parts and p.name != '.DS_Store')
    prefix = f'스마트팜_수업자료_{date.today().isoformat()}/'
    manifest = [{'source': p.relative_to(ROOT).as_posix(), 'archive': prefix + target,
                 'sha256': sha256(p.read_bytes()).hexdigest()} for p, target in entries]
    destination = ROOT / 'docs/스마트팜_수업자료_수정본.zip'
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        pending = Path(temp) / destination.name
        with ZipFile(pending, 'w', ZIP_DEFLATED) as archive:
            for p, target in entries:
                archive.write(p, prefix + target)
            archive.writestr(prefix + '파일대조표.json', json.dumps(manifest, ensure_ascii=False, indent=2))
        with ZipFile(pending) as archive:
            assert archive.testzip() is None, 'ZIP integrity failed'
            for item in manifest:
                assert sha256(archive.read(item['archive'])).hexdigest() == item['sha256'], item['archive']
                assert sha256((ROOT / item['source']).read_bytes()).hexdigest() == item['sha256'], item['source']
        pending.replace(destination)
    print(f'PASS: ZIP integrity and {len(entries)} source/payload SHA-256 comparisons; {destination}')


if __name__ == '__main__':
    main()
