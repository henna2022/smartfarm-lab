#!/usr/bin/env python3
"""Build/check enlarged training samples and a frozen final exam.

python scripts/make_transfer_dataset.py build [--source-root PATH]
python scripts/make_transfer_dataset.py check

Selections and provenance are frozen in transfer_dataset.json. No augmentation,
copying training photos into tests, or classifier-generated labels are used.
Check runs without access to the original archives.
"""
import argparse
import hashlib
import json
import zipfile
from collections import Counter
from pathlib import Path
from PIL import Image, ImageStat, ImageChops
from make_train_samples import CURATED_RIPENESS, EXTRA_LEAVES, CURATED_BIAS, square_crop
from make_battle_sheet import LEAF, FRUIT

ROOT = Path(__file__).resolve().parent.parent
SELECTION = ROOT / 'scripts/transfer_dataset.json'
FRUITS = {'unripe', 'half', 'ripe'}
CLASSES = ['healthy', 'diseased', 'unripe', 'half', 'ripe']

def source_key(label, stem):
    return stem.removesuffix('_S01_1').removesuffix('_S01_2')

def previous_sources():
    used = set()
    for c, items in CURATED_RIPENESS.items(): used.update(source_key(c, s) for s, _ in items)
    for c, (_, _, items) in EXTRA_LEAVES.items(): used.update(source_key(c, s) for s in items)
    for items in CURATED_BIAS.values(): used.update(source_key('healthy', s) for s in items)
    used.update(source_key(c, s) for c, s in LEAF + FRUIT)
    tune = json.loads((ROOT / 'scripts/tune_photos.json').read_text())
    for c, items in tune['reserve'].items(): used.update(source_key(c, s) for s in items)
    for items in tune['eval'].values(): used.update(source_key(c, s) for c, s in items)
    return used

def entries():
    spec = json.loads(SELECTION.read_text()); counts = Counter()
    for item in spec['items']:
        role, label = item['role'], item['label']; mode = 'ripeness' if label in FRUITS else 'leaf'
        counter = (role, label) if role == 'train' else (role, mode)
        counts[counter] += 1
        file = f'/train-samples/{label}/expanded_{counts[counter]:02d}.jpg' if role == 'train' else f'/final-exam/{mode}_{counts[counter]:03d}.jpg'
        yield {**item, 'file': file, 'sourceId': item['source'], 'mode': mode}

def fingerprint(path):
    im = Image.open(path).convert('RGB')
    g = list(im.convert('L').resize((9, 8)).getdata())
    bits = sum(int(g[y*9+x+1] > g[y*9+x]) << (y*8+x) for y in range(8) for x in range(8))
    return bits, im.resize((16,16))

def near(a,b):
    bits, thumb = a; other, image = b
    diff = ImageStat.Stat(ImageChops.difference(thumb,image))
    rms = (sum(x*x for x in diff.rms)/3)**.5
    return rms < 8 or ((bits ^ other).bit_count() <= 2 and rms < 22)

def build(source_root):
    manifest_path = ROOT/'public/train-samples/manifest.json'
    manifest = json.loads(manifest_path.read_text())
    for c in CLASSES: manifest[c] = [f for f in manifest[c] if not f.startswith('expanded_')]
    tasks = {'leaf':[], 'ripeness':[]}; archives = {}
    for item in entries():
        key = (item['split'], item['kind'])
        if key not in archives:
            z = zipfile.ZipFile(source_root/item['split']/f"원천데이터/04.딸기/04.딸기_{item['kind']}.zip")
            archives[key] = (z, {n.split('/')[-1]:n for n in z.namelist()})
        z, names = archives[key]
        im = Image.open(z.open(names[item['source']])).convert('RGB'); w,h=im.size
        x0,y0,x1,y1=item['box']
        image = square_crop(im,(x0+x1)/2/w,(y0+y1)/2/h,(x1-x0)/w,(y1-y0)/h,False)
        dest = ROOT/'public'/item['file'].lstrip('/'); dest.parent.mkdir(parents=True,exist_ok=True)
        image.save(dest,'JPEG',quality=82)
        if item['role']=='train': manifest[item['label']].append(dest.name)
        else: tasks[item['mode']].append({k:item[k] for k in ['file','label','sourceId']})
    manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
    (ROOT/'public/final-exam/manifest.json').write_text(json.dumps({'version':json.loads(SELECTION.read_text())['version'],'tasks':tasks},ensure_ascii=False,indent=2)+'\n')
    for z,_ in archives.values():z.close()
    check()

def check():
    items=list(entries()); used=previous_sources(); seen=set()
    counts=Counter((i['role'],i['label']) for i in items)
    for c in CLASSES:
        assert counts['train',c]==50
        assert counts['final',c]==(40 if c in FRUITS else 50)
    for i in items:
        key=source_key(i['label'],i['stem'])
        assert key not in used, f'Original source overlaps existing lessons: {key}'
        assert key not in seen, f'Duplicate source: {key}'
        seen.add(key)
    manifest=json.loads((ROOT/'public/train-samples/manifest.json').read_text())
    # 딸기 익음은 2026-11-04부터 원래 견본 100장 + 검수 사진(scripts/make_sample_embeddings.mjs 참고)
    assert all(len(set(manifest[c]))==len(manifest[c]) and (len(manifest[c])==100 or c in FRUITS and len(manifest[c])>100) for c in CLASSES)
    exam=json.loads((ROOT/'public/final-exam/manifest.json').read_text())
    assert exam['version']==json.loads(SELECTION.read_text())['version']
    for mode,n in [('leaf',100),('ripeness',120)]:
        assert len(exam['tasks'][mode])==n
        assert exam['tasks'][mode]==[{k:i[k] for k in ['file','label','sourceId']} for i in items if i['role']=='final' and i['mode']==mode]
    paths=[ROOT/'public'/i['file'].lstrip('/') for i in items]
    originals=[p for d in ['train-samples','tune','battle'] for p in (ROOT/'public'/d).rglob('*.jpg') if not p.name.startswith('expanded_')]
    fingerprints=[(p,fingerprint(p)) for p in originals]
    hashes={hashlib.sha256(p.read_bytes()).digest() for p in originals}
    for p in paths:
        h=hashlib.sha256(p.read_bytes()).digest(); assert h not in hashes, f'Duplicate file: {p}'; hashes.add(h)
        fp=fingerprint(p)
        matches=[str(q.relative_to(ROOT)) for q,other in fingerprints if near(fp,other)]
        assert not matches,f'Near duplicate: {p}: {matches}'
        fingerprints.append((p,fp))
    print('PASS: 250 added training photos; final exam leaf=100, ripeness=120; source/file/near-pixel overlap=0')

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('command',choices=['build','check'])
    parser.add_argument('--source-root',type=Path,default=Path('/Users/henna/Desktop/개발/_데이터셋/071.시설 작물 질병 진단/01.데이터'))
    args=parser.parse_args()
    build(args.source_root) if args.command=='build' else check()
