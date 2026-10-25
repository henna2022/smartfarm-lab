#!/usr/bin/env python3
"""Copy/check the personal Python examples. Requires Pillow, no original archives.

python3 scripts/personal/build-python-examples.py build
python3 scripts/personal/build-python-examples.py check
Only public/personal-python-examples is written. Existing lesson assets stay intact.
"""
import argparse
import hashlib
import json
import shutil
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from PIL import Image
from make_train_samples import EXTRA_LEAVES, CURATED_DISEASED
from make_transfer_dataset import entries, previous_sources, source_key, fingerprint, near

DEST = ROOT / 'public/personal-python-examples'
LABELS = {'healthy': 0, 'diseased': 1}
LIMITATION = ('교육용 딸기 잎 예제입니다. 원본 사진 기준으로 역할을 분리했지만 농장·개체·촬영일 독립 검증은 아닙니다. '
              '학습 100장은 독립 원본 100장을 뜻하지 않습니다. AI Hub 71451의 기존 32개 크롭에는 같은 원본에서 자른 잎이 포함되며, '
              '초기 정상 잎 16개는 개별 원본 매핑이 남아 있지 않아 하나의 legacy group으로 표시합니다. '
              '정상/병해의 잎 앞뒷면·배경 편향이 있으며 실제 농업 진단 성능을 보장하지 않습니다.')


def selection():
    manifest = json.loads((ROOT / 'public/train-samples/manifest.json').read_text())
    extra = {}
    for label, (_, prefix, stems) in EXTRA_LEAVES.items():
        start = 17 if label == 'healthy' else 1
        for number, stem in enumerate(stems, start):
            extra[label, f'{prefix}_{number:02d}.jpg'] = 'AIHub153:' + source_key(label, stem)
    legacy = {}
    counts = Counter()
    for split, stem, indexes, prefix in CURATED_DISEASED:
        for _ in indexes:
            counts[prefix] += 1
            legacy['diseased', f'{prefix}_{counts[prefix]:02d}.jpg'] = 'AIHub71451:' + stem
    result = []
    for label in LABELS:
        names = [n for n in manifest[label] if not n.startswith('expanded_')]
        assert len(names) == 50
        for name in names:
            sid = extra.get((label, name), legacy.get((label, name)))
            if sid is None:
                assert label == 'healthy' and name in {f'healthy_{n:02d}.jpg' for n in range(1, 17)}
                sid = 'AIHub71451:legacy-healthy-source-group-unmapped'
            result.append(('train', label, f'/train-samples/{label}/{name}', sid))
    selected = [i for i in entries() if i['mode'] == 'leaf']
    used, seen = previous_sources(), set()
    exam = json.loads((ROOT / 'public/final-exam/manifest.json').read_text())['tasks']['leaf']
    assert exam == [{k: i[k] for k in ('file', 'label', 'sourceId')} for i in selected if i['role'] == 'final']
    for item in selected:
        key = source_key(item['label'], item['stem'])
        assert key not in used and key not in seen, f'Original source overlap: {key}'
        seen.add(key)
        role = 'validation' if item['role'] == 'train' else 'test'
        result.append((role, item['label'], item['file'], 'AIHub153:' + key))
    return result


def expected():
    groups = {k: [] for k in ('train', 'validation', 'test')}
    copies_by_role = {k: [] for k in groups}
    for role, label, file, source in selection():
        name = f'{label}_{sum(i["label"] == LABELS[label] for i in groups[role]) + 1:03d}.jpg'
        relative = f'{role}/{name}'
        groups[role].append(dict(url='/personal-python-examples/' + relative, label=LABELS[label], name=name, sourceId=source))
        copies_by_role[role].append((ROOT / 'public' / file.lstrip('/'), DEST / relative))
    return dict(version='2026-10-25-v1', source='AI Hub 153 시설 작물 질병 진단 및 AI Hub 71451 시설작물 질병 진단 이미지의 기존 딸기 잎 크롭', limitation=LIMITATION, groups=groups), [pair for role in groups for pair in copies_by_role[role]]


def check():
    wanted, copies = expected()
    actual = json.loads((DEST / 'manifest.json').read_text())
    assert actual == wanted
    rows = [(role, item) for role, items in actual['groups'].items() for item in items]
    assert len(rows) == len({i['url'] for _, i in rows}) == 300
    assert Counter((role, i['label']) for role, i in rows) == Counter({(r, c): 50 for r in actual['groups'] for c in (0, 1)})
    byte_hashes, pixel_hashes, fingerprints = set(), set(), []
    size = 0
    for (role, item), (src, dst) in zip(rows, copies):
        assert dst.read_bytes() == src.read_bytes(), f'Copy differs: {dst}'
        raw = dst.read_bytes(); size += len(raw)
        im = Image.open(dst).convert('RGB'); assert im.size == (224, 224)
        byte_hashes.add(hashlib.sha256(raw).digest())
        pixel_hashes.add(hashlib.sha256(im.tobytes()).digest())
        fingerprints.append((role, dst, fingerprint(dst)))
    assert len(byte_hashes) == len(pixel_hashes) == 300
    for j, (role, path, fp) in enumerate(fingerprints):
        for other_role, other_path, other_fp in fingerprints[:j]:
            if role != other_role:
                assert not near(fp, other_fp), f'Cross-role near duplicate: {path} / {other_path}'
    assert len(list(DEST.rglob('*.jpg'))) == 300
    print(f'PASS: train/validation/test=100 each; class=50 each; 300 distinct URLs/bytes/decoded pixels; cross-role near duplicates=0; JPEG bytes={size}; manifest bytes={(DEST / "manifest.json").stat().st_size}')


def build():
    manifest, copies = expected()
    for src, dst in copies:
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
    (DEST / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    check()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['build', 'check'])
    args = parser.parse_args()
    build() if args.command == 'build' else check()
