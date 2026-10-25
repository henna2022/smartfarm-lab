#!/usr/bin/env python3
# ━━━ STEP 2 학습 견본 이미지 생성 스크립트 ━━━
#
# 출처: AI Hub 71451 「시설작물 질병 진단 이미지」 딸기(설향) 샘플 37장
#   (doctor_green 저장소 training/dataset_sample — 정규화된 중심 좌표와 크기 형식의 라벨(images/labels/data.yaml))
#   클래스: 0=정상, 1=역병, 2=시들음병, 3=잎끝마름, 4=황화
#
# 하는 일:
#   ▸ 대상 위치 라벨 박스를 정사각형으로 확장(여백 15%)해 잘라내고 224×224로 리사이즈
#   ▸ "건강한 잎"  = 정상(0) 박스 크롭 (자동 선별, 최대 16장) + 아래 EXTRA_LEAVES 34장
#   ▸ "병해 잎"    = 병해 박스 중 "증상이 눈에 보이는" 박스만 수작업 선별한 큐레이션
#     목록(CURATED_DISEASED) 크롭 — 초기 병해 박스는 크롭하면 건강한 잎과 구분이
#     안 되어(전 박스 검수 결과) 수업용 2클래스 학습이 무너지기 때문. + EXTRA_LEAVES 흰가루병 34장
#   ▸ public/train-samples/<healthy|diseased>/ 에 저장 + manifest.json 생성
#
# 실행: python3 scripts/make_train_samples.py  (PIL 필요)

import json
from pathlib import Path

from PIL import Image

SRC = Path("/Users/henna/Desktop/개발/개인/doctor_green/training/dataset_sample")
DST = Path(__file__).resolve().parent.parent / "public" / "train-samples"

MIN_BOX_PX = 70      # 너무 작은 박스(잎 조각)는 제외
MARGIN = 0.15        # 정사각형 크롭 여백
OUT_SIZE = 224       # MobileNet 입력 크기와 동일
MAX_HEALTHY = 16     # 건강한 잎 최대 장수

# 병해 잎 큐레이션: (split, 파일 stem, 라벨 파일의 박스 줄번호 목록, 접두어)
#   → 37장 전체 박스를 콘택트시트로 검수해 증상(회갈색 마름·갈변·황화)이
#     크롭에서도 또렷이 보이는 16박스만 채택 (2025-07 검수)
CURATED_DISEASED = [
    ("test",  "딸기_설향_역병_01_001_221015154643",   [0, 2, 3, 4, 5], "blight"),   # 역병
    ("train", "딸기_설향_시들음병_07_021_220813072855", [6, 7, 8],       "wilt"),     # 시들음병
    ("train", "딸기_설향_시들음병_07_021_220824152855", [2, 3, 5],       "wilt"),
    ("val",   "딸기_설향_시들음병_07_021_220803112855", [0],             "wilt"),
    ("train", "딸기_설향_잎끝마름_27_016_221017150521", [8, 11],         "tipburn"),  # 잎끝마름
    ("train", "딸기_설향_황화_23_006_220908093503",    [5],             "yellow"),   # 황화
    ("train", "딸기_설향_황화_23_006_220913073503",    [0],             "yellow"),
]


def normalized_boxes(label_path: Path):
    for line in label_path.read_text().splitlines():
        parts = line.split()
        if len(parts) != 5:
            continue
        yield int(parts[0]), *map(float, parts[1:])


def square_crop(img: Image.Image, cx, cy, w, h, enforce_min=True):
    W, H = img.size
    bw, bh = w * W, h * H
    if enforce_min and min(bw, bh) < MIN_BOX_PX:
        return None
    side = max(bw, bh) * (1 + MARGIN * 2)
    side = min(side, W, H)
    x0 = min(max(cx * W - side / 2, 0), W - side)
    y0 = min(max(cy * H - side / 2, 0), H - side)
    box = (round(x0), round(y0), round(x0 + side), round(y0 + side))
    return img.crop(box).resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS)


def main():
    for sub in ("healthy", "diseased"):
        (DST / sub).mkdir(parents=True, exist_ok=True)

    manifest: dict[str, list[str]] = {"healthy": [], "diseased": []}

    # ── 건강한 잎: 정상(0) 박스 자동 선별 ──
    n_healthy = 0
    for split in ("train", "val", "test"):
        for label_path in sorted((SRC / "labels" / split).glob("*.txt")):
            if "정상" not in label_path.stem:
                continue
            img_path = SRC / "images" / split / (label_path.stem + ".jpg")
            if not img_path.exists():
                continue
            img = Image.open(img_path).convert("RGB")
            for cls, cx, cy, w, h in normalized_boxes(label_path):
                if cls != 0 or n_healthy >= MAX_HEALTHY:
                    continue
                crop = square_crop(img, cx, cy, w, h)
                if crop is None:
                    continue
                n_healthy += 1
                name = f"healthy_{n_healthy:02d}.jpg"
                crop.save(DST / "healthy" / name, "JPEG", quality=82)
                manifest["healthy"].append(name)

    # ── 병해 잎: 큐레이션 목록 크롭 ──
    counts: dict[str, int] = {}
    for split, stem, line_idxs, prefix in CURATED_DISEASED:
        label_path = SRC / "labels" / split / (stem + ".txt")
        img_path = SRC / "images" / split / (stem + ".jpg")
        img = Image.open(img_path).convert("RGB")
        boxes = list(normalized_boxes(label_path))
        for idx in line_idxs:
            _, cx, cy, w, h = boxes[idx]
            crop = square_crop(img, cx, cy, w, h, enforce_min=False)
            counts[prefix] = counts.get(prefix, 0) + 1
            name = f"{prefix}_{counts[prefix]:02d}.jpg"
            crop.save(DST / "diseased" / name, "JPEG", quality=82)
            manifest["diseased"].append(name)

    extra_leaves(manifest)
    manifest["healthy"].sort()
    manifest["diseased"].sort()
    write_manifest(manifest)
    print("healthy:", len(manifest["healthy"]), "diseased:", len(manifest["diseased"]))


# ━━━ 딸기 익음 3단계 견본 (2026-10-16) ━━━
#   출처: AI Hub 「시설 작물 질병 진단」 Validation 원천 04.딸기_0.정상 중 부위 코드 1(열매)
#   28장. 데이터에 익음 라벨은 없어 28박스를 눈으로 보고 3단계로 나눴다.
#     다 익음 = 전체가 빨강(꼭지 둘레만 흰 것 포함) / 반쯤 = 빨강과 흰 부분이 함께 넓게 보임
#     / 덜 익음 = 초록·흰빛. 덜 익음은 15장 중 8장만 골라 단계별 장수를 맞춘다.
#     빼 둔 것: 흐린 c16, 분홍 끝물이라 덜 익음과 헷갈리는 c24_20201215_0000, 잘라 보면 빨간
#     딸기가 같이 들어오는 c24_20201210_0001 라벨 박스.
#   보탠 것: 데이터셋 153 Training 원천 04.딸기_0.정상 열매 3,432박스를 같은 기준으로 보고
#     다 익음 12 · 반쯤 15 · 덜 익음 12장 → 단계별 20장. 촬영 묶음(농장·날짜)을 단계마다 섞어
#     배경으로 외우지 않게 했고, 연속 촬영은 묶음당 번호가 멀리 떨어진 것만 골랐다. 기존 견본과
#     같은 날 찍은 b07_20201127 묶음은 같은 딸기가 겹칠 수 있어 뺐다.
#   단계별 50장 (2026-10-23): 시험 문제가 15장이라 정확도가 6.7%p 단위로만 움직여 같은 Training 3,432박스에서
#     같은 기준으로 단계마다 30장씩 더 골랐다(목록 끝에 붙여 01~20번 이름은 그대로, 인쇄물 9장도 그대로).
#     다 익음은 꼭지 쪽 흰 띠가 넓은 것, 반쯤은 빨강이 끝에만 조금이거나 분홍빛으로 흐린 것, 덜 익음은 분홍빛이
#     돌거나 옆에 빨간 딸기가 같이 잘려 들어오는 것을 뺐다. 같은 묶음의 같은 단계끼리는 번호가 5 이상 떨어진 것만.
#     AI 성능 대결 시험지(make_battle_sheet.py)의 c15·c16_20201201 묶음은 통째로, c14 두 장은 번호 ±40을 뺐고,
#     11/10~11/12 묶음(잎에 싸인 작은 풋열매, 흐림)은 쓰지 않았다.
RIPE_SRC = Path("/Users/henna/Desktop/개발/_데이터셋/071.시설 작물 질병 진단/01.데이터/2.Validation")
RIPE_TRAIN_SRC = RIPE_SRC.parent / "1.Training"
# (원본 파일명 9번째 칸부터, 박스 or None=라벨 박스). 박스는 원본 픽셀 (x0, y0, x1, y1)
#   끝이 _S01_2 = Validation, _S01_1 = Training
CURATED_RIPENESS = {
    "ripe": [
        ("b02_20201203_0000_S01_2", None), ("b07_20201127_0000_S01_2", None), ("b07_20201127_0005_S01_2", None),
        ("b07_20201127_0006_S01_2", None), ("b07_20201127_0014_S01_2", None), ("b07_20201127_0016_S01_2", None),
        ("c15_20201218_0001_S01_2", None),
        ("c24_20201210_0001_S01_2", (760, 1180, 1760, 2300)),  # 라벨 박스(흰 딸기) 아래 빨간 딸기
        ("b02_20201203_0014_S01_1", None), ("b02_20201203_0140_S01_1", None), ("b06_20201127_0013_S01_1", None),
        ("b06_20201127_0185_S01_1", None), ("b06_20201127_0342_S01_1", None), ("b07_20201111_0017_S01_1", None),
        ("c14_20201203_0015_S01_1", None), ("c15_20201215_0002_S01_1", None), ("c16_20201203_0059_S01_1", None),
        ("c17_20201218_0505_S01_1", None), ("c18_20201203_0019_S01_1", None), ("c18_20201203_0124_S01_1", None),
        # 2026-10-23 추가 30장 (ripe_21~50)
        ("b02_20201203_0039_S01_1", None), ("b02_20201203_0046_S01_1", None), ("b02_20201203_0053_S01_1", None),
        ("b02_20201203_0061_S01_1", None), ("b02_20201203_0068_S01_1", None), ("b02_20201203_0080_S01_1", None),
        ("b02_20201203_0169_S01_1", None), ("b06_20201127_0078_S01_1", None), ("b06_20201127_0090_S01_1", None),
        ("b06_20201127_0216_S01_1", None), ("b06_20201127_0222_S01_1", None), ("b06_20201127_0264_S01_1", None),
        ("b06_20201127_0300_S01_1", None), ("b06_20201127_0313_S01_1", None), ("b06_20201127_0383_S01_1", None),
        ("c18_20201203_0050_S01_1", None), ("c18_20201203_0059_S01_1", None), ("c18_20201203_0161_S01_1", None),
        ("c18_20201203_0171_S01_1", None), ("c18_20201203_0247_S01_1", None), ("c17_20201218_0049_S01_1", None),
        ("c17_20201218_0055_S01_1", None), ("c17_20201218_0298_S01_1", None), ("c17_20201218_0562_S01_1", None),
        ("c15_20201218_0019_S01_1", None), ("c15_20201218_0072_S01_1", None), ("c15_20201218_0138_S01_1", None),
        ("c16_20201203_0006_S01_1", None), ("c16_20201203_0015_S01_1", None), ("c16_20201203_0084_S01_1", None),
    ],
    "half": [
        ("b07_20201127_0004_S01_2", None), ("b07_20201127_0007_S01_2", None), ("b07_20201127_0009_S01_2", None),
        ("b07_20201127_0012_S01_2", None), ("c15_20201218_0002_S01_2", None),
        ("b02_20201203_0002_S01_1", None), ("b02_20201203_0110_S01_1", None), ("b02_20201203_0201_S01_1", None),
        ("b06_20201127_0048_S01_1", None), ("b06_20201127_0124_S01_1", None), ("b06_20201127_0146_S01_1", None),
        ("c14_20201201_0076_S01_1", None), ("c14_20201215_0015_S01_1", None), ("c15_20201203_0032_S01_1", None),
        ("c15_20201215_0052_S01_1", None), ("c17_20201218_0483_S01_1", None), ("c17_20201218_0606_S01_1", None),
        ("c18_20201203_0021_S01_1", None), ("c18_20201203_0102_S01_1", None), ("c18_20201203_0199_S01_1", None),
        # 2026-10-23 추가 30장 (half_21~50)
        ("c17_20201218_0028_S01_1", None), ("c17_20201218_0068_S01_1", None), ("c17_20201218_0273_S01_1", None),
        ("c17_20201218_0412_S01_1", None), ("c17_20201218_0440_S01_1", None), ("b02_20201203_0060_S01_1", None),
        ("b02_20201203_0071_S01_1", None), ("b02_20201203_0176_S01_1", None), ("b06_20201127_0080_S01_1", None),
        ("b06_20201127_0239_S01_1", None), ("b06_20201127_0257_S01_1", None), ("b06_20201127_0289_S01_1", None),
        ("b06_20201127_0316_S01_1", None), ("c25_20201216_0141_S01_1", None), ("c25_20201216_0162_S01_1", None),
        ("c18_20201203_0047_S01_1", None), ("c18_20201203_0070_S01_1", None), ("c18_20201203_0151_S01_1", None),
        ("c18_20201203_0158_S01_1", None), ("c15_20201218_0014_S01_1", None), ("c15_20201218_0030_S01_1", None),
        ("c15_20201218_0045_S01_1", None), ("c15_20201218_0063_S01_1", None), ("c14_20201215_0114_S01_1", None),
        ("c14_20201215_0125_S01_1", None), ("c14_20201215_0200_S01_1", None), ("c17_20201203_0112_S01_1", None),
        ("c17_20201203_0213_S01_1", None), ("c15_20201203_0005_S01_1", None), ("c14_20201201_0000_S01_1", None),
    ],
    "unripe": [
        ("c15_20201218_0000_S01_2", None), ("c24_20201210_0000_S01_2", None), ("c25_20201216_0011_S01_2", None),
        ("c24_20201215_0001_S01_2", None), ("c24_20201215_0006_S01_2", None), ("c25_20201210_0000_S01_2", None),
        ("c25_20201216_0003_S01_2", None), ("c25_20201216_0007_S01_2", None),
        ("b07_20201111_0002_S01_1", None), ("b07_20201111_0015_S01_1", None), ("c14_20201201_0034_S01_1", None),
        ("c14_20201215_0172_S01_1", None), ("c15_20201218_0110_S01_1", None), ("c16_20201203_0052_S01_1", None),
        ("c17_20201201_0136_S01_1", None), ("c17_20201203_0024_S01_1", None), ("c17_20201218_0149_S01_1", None),
        ("c18_20201203_0096_S01_1", None), ("c18_20201203_0222_S01_1", None), ("c25_20201216_0100_S01_1", None),
        # 2026-10-23 추가 30장 (unripe_21~50)
        ("c18_20201203_0063_S01_1", None), ("c18_20201203_0156_S01_1", None), ("c15_20201218_0005_S01_1", None),
        ("c15_20201218_0020_S01_1", None), ("c15_20201218_0025_S01_1", None), ("c15_20201218_0046_S01_1", None),
        ("c15_20201218_0070_S01_1", None), ("c14_20201215_0119_S01_1", None), ("c14_20201215_0131_S01_1", None),
        ("c14_20201215_0145_S01_1", None), ("c14_20201215_0208_S01_1", None), ("c14_20201215_0213_S01_1", None),
        ("c16_20201203_0000_S01_1", None), ("c16_20201203_0009_S01_1", None), ("c16_20201203_0022_S01_1", None),
        ("c25_20201216_0016_S01_1", None), ("c25_20201216_0033_S01_1", None), ("c25_20201216_0047_S01_1", None),
        ("c25_20201216_0058_S01_1", None), ("c17_20201203_0056_S01_1", None), ("c17_20201203_0072_S01_1", None),
        ("c17_20201203_0085_S01_1", None), ("c17_20201203_0103_S01_1", None), ("c17_20201201_0067_S01_1", None),
        ("c17_20201201_0094_S01_1", None), ("c17_20201218_0048_S01_1", None), ("c17_20201218_0186_S01_1", None),
        ("c17_20201218_0331_S01_1", None), ("c17_20201218_0390_S01_1", None), ("c14_20201201_0005_S01_1", None),
    ],
}


# ━━━ 잎 견본 추가분 (2026-10-16): 클래스당 16장 → 50장 ━━━
#   출처: 위 RIPE_SRC 와 같은 Validation 04.딸기 중 부위 코드 3(잎). 키는 원본 파일명 9번째 칸부터.
#     건강한 잎 = 0.정상 잎 108박스 중 촬영 날짜·장소가 고르게 섞이도록 34장
#     병해 잎   = 1.질병 흰가루병(질병 코드 8) 잎 83박스를 눈으로 보고, 흰 가루 반점이 크롭에서도
#                 보이는 34장 (반점이 안 보이는 초기 박스는 뺐다)
#   ※ 정상 잎은 거의 앞면, 흰가루병 잎은 거의 뒷면 사진이다. 모델이 "뒷면 = 병해"로 배울 수 있다.
EXTRA_LEAVES = {
    "healthy": ("0.정상", "healthy", [
        'b01_20201209_0002_S01_2', 'b01_20201209_0009_S01_2', 'b01_20201209_0016_S01_2', 'b01_20201209_0022_S01_2',
        'b01_20201209_0027_S01_2', 'b01_20201209_0031_S01_2', 'b01_20201209_0035_S01_2', 'c24_20201209_0005_S01_2',
        'c24_20201211_0001_S01_2', 'c24_20201211_0007_S01_2', 'c24_20201211_0010_S01_2', 'c24_20201211_0022_S01_2',
        'c25_20201207_0003_S01_2', 'c25_20201208_0008_S01_2', 'c25_20201210_0002_S01_2', 'b02_20201207_0007_S01_2',
        'c15_20201210_0002_S01_2', 'c15_20201210_0007_S01_2', 'c15_20201218_0005_S01_2', 'c15_20201218_0011_S01_2',
        'c15_20201218_0016_S01_2', 'c15_20201218_0020_S01_2', 'c18_20201207_0002_S01_2', 'c18_20201207_0009_S01_2',
        'c18_20201207_0015_S01_2', 'c18_20201208_0003_S01_2', 'c18_20201208_0013_S01_2', 'c24_20201210_0003_S01_2',
        'c25_20201215_0000_S01_2', 'c34_20201208_0005_S01_2', 'c35_20201208_0005_S01_2', 'c37_20201208_0000_S01_2',
        'c37_20201208_0004_S01_2', 'c37_20201208_0008_S01_2',
    ]),
    "diseased": ("1.질병", "mildew", [
        '6135w_20201116_3', '3742w_20201126_27', '3742w_20201207_117', '3742w_20201209_134',
        '3742w_20201210_143', '2653w_20201116_3', '3321w_20201116_5', '3742w_20201204_98',
        '1886w_20201126_29', '1886w_20201204_106', '3108w_20201127_36', '1886w_20201202_54',
        '1886w_20201203_73', '1886w_20201203_77', '2653w_20201202_57', '2653w_20201203_71',
        '2653w_20201204_100', '2653w_20201204_79', '2653w_20201204_88', '2653w_20201204_95',
        '3108w_20201126_26', '3108w_20201203_64', '3108w_20201203_70', '3248b_20201204_92',
        '3321w_20201203_67', '3321w_20201207_106', '3321w_20201207_108', '3742w_20201120_18',
        '3742w_20201204_101', '4660w_20201120_17', '6135w_20201120_16', '6135w_20201130_47',
        '3321w_20201202_53', '3321w_20201210_149',
    ]),
}


def extra_leaves(manifest: dict[str, list[str]]):
    import zipfile

    for key, (kind, prefix, stems) in EXTRA_LEAVES.items():
        labels = zipfile.ZipFile(RIPE_SRC / f"라벨링데이터/04.딸기/[라벨]04.딸기_{kind}.zip")
        raw = zipfile.ZipFile(RIPE_SRC / f"원천데이터/04.딸기/04.딸기_{kind}.zip")
        raw_names = {n.split("/")[-1]: n for n in raw.namelist()}
        boxes = {}  # 키 → (이미지 파일명, 라벨 박스)
        for n in labels.namelist():
            if not n.endswith(".json"):
                continue
            img = n.split("/")[-1][:-5]
            p = json.loads(labels.read(n))["annotations"]["points"][0]
            boxes["_".join(img[:-4].split("_")[8:])] = (img, (p["xtl"], p["ytl"], p["xbr"], p["ybr"]))
        start = sum(f.startswith(prefix + "_") for f in manifest[key])
        for i, stem in enumerate(stems, start + 1):
            img_name, (x0, y0, x1, y1) = boxes[stem]
            img = Image.open(raw.open(raw_names[img_name])).convert("RGB")
            W, H = img.size
            crop = square_crop(img, (x0 + x1) / 2 / W, (y0 + y1) / 2 / H, (x1 - x0) / W, (y1 - y0) / H, enforce_min=False)
            name = f"{prefix}_{i:02d}.jpg"
            crop.save(DST / key / name, "JPEG", quality=82)
            manifest[key].append(name)


def write_manifest(update: dict[str, list[str]]):
    """manifest.json 의 해당 키만 바꾼다. 잎·익음 견본을 따로 다시 만들어도 서로 안 지운다."""
    path = DST / "manifest.json"
    manifest = json.loads(path.read_text()) if path.exists() else {}
    manifest.update(update)
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


def ripeness():
    import zipfile

    fruit = {}  # 키 → (원본 zip, zip 안 경로, 라벨 박스)
    for src in (RIPE_SRC, RIPE_TRAIN_SRC):
        labels = zipfile.ZipFile(src / "라벨링데이터/04.딸기/[라벨]04.딸기_0.정상.zip")
        raw = zipfile.ZipFile(src / "원천데이터/04.딸기/04.딸기_0.정상.zip")  # Training 은 31 GB 라 필요한 것만 연다
        raw_names = {n.split("/")[-1]: n for n in raw.namelist()}
        for n in labels.namelist():
            img = n.split("/")[-1][:-5]  # 라벨 파일명 = 원본 파일명 + .json
            if not n.endswith(".json") or img.split("_")[5] != "01":  # 6번째 칸 01 = 열매
                continue
            d = json.loads(labels.read(n))
            if d["annotations"]["area"] != 1:  # 1 = 열매
                continue
            p = d["annotations"]["points"][0]
            fruit["_".join(img[:-4].split("_")[8:])] = (raw, raw_names[img], (p["xtl"], p["ytl"], p["xbr"], p["ybr"]))

    update: dict[str, list[str]] = {}
    for key, items in CURATED_RIPENESS.items():
        (DST / key).mkdir(parents=True, exist_ok=True)
        update[key] = []
        for i, (stem, box) in enumerate(items, 1):
            raw, path, label_box = fruit[stem]
            x0, y0, x1, y1 = box or label_box
            img = Image.open(raw.open(path)).convert("RGB")
            W, H = img.size
            crop = square_crop(img, (x0 + x1) / 2 / W, (y0 + y1) / 2 / H, (x1 - x0) / W, (y1 - y0) / H)
            name = f"{key}_{i:02d}.jpg"
            crop.save(DST / key / name, "JPEG", quality=82)
            update[key].append(name)
    write_manifest(update)
    print({k: len(v) for k, v in update.items()})


# ━━━ ⑨ 데이터 편향 찾기 사진 (2026-10-16): 비스듬히 찍힌 건강한 잎 ━━━
#   견본의 건강한 잎은 잎 한 장을 가운데 반듯하게 찍은 사진, 병해 잎은 병든 부분을 가까이·비스듬히
#   찍은 사진이 많다. 그래서 모델이 병의 흔적보다 찍은 모양을 기준으로 배운다.
#   출처: AI Hub 데이터셋 153 Training 원천 04.딸기 0.정상 중 잎(부위 03) 9,190박스.
#   견본 100장으로 학습한 모델 3개가 병해라고 한(확률 0.85 이상) 건강한 잎 169장에서 골랐다.
#     bias_test = 학생이 판정만 하는 새 사진 10장(촬영 묶음 b06·b07·a06·a03 10/29)
#     bias_fix  = 건강한 잎 상자에 더해 다시 학습하는 20장(촬영 묶음 a03 10/22·11/09, b02)
#   두 묶음은 촬영 묶음부터 달라 같은 잎이 겹치지 않는다. 실측(모델 5개 평균, 2026-10-16):
#   시험 10장 중 건강으로 맞힘 0 → 10, 보충에 안 쓴 건강한 잎 9,170장의 병해 오판 6.2% → 0.3%,
#   흰가루병 잎 663장을 병해로 찾는 비율 97.4% → 89.9%. 키는 원본 파일명 9번째 칸부터.
BIAS_SRC = Path("/Users/henna/Desktop/개발/_데이터셋/071.시설 작물 질병 진단/01.데이터/1.Training/원천데이터/04.딸기/04.딸기_0.정상.zip")
BIAS_LABELS = Path("/Users/henna/Desktop/개발/_데이터셋/071.시설 작물 질병 진단/01.데이터/1.Training/라벨링데이터/04.딸기/[라벨]04.딸기_0.정상.zip")
CURATED_BIAS = {
    "bias_test": [
        'b06_20201111_0021_S01_1', 'b06_20201111_0188_S01_1', 'b06_20201111_0312_S01_1', 'b06_20201111_0457_S01_1',
        'b07_20201111_0035_S01_1', 'b07_20201111_0147_S01_1', 'a06_20201027_0030_S01_1', 'a06_20201027_0159_S01_1',
        'a03_20201029_0014_S01_1', 'a03_20201029_0090_S01_1',
    ],
    "bias_fix": [
        'a03_20201022_0011_S01_1', 'a03_20201022_0356_S01_1', 'a03_20201022_0398_S01_1', 'a03_20201022_0416_S01_1',
        'a03_20201022_0437_S01_1', 'a03_20201022_0478_S01_1', 'a03_20201022_0558_S01_1', 'b02_20201030_0014_S01_1',
        'b02_20201030_0037_S01_1', 'b02_20201030_0350_S01_1', 'b02_20201030_0211_S01_1', 'b02_20201030_0264_S01_1',
        'b02_20201030_0328_S01_1', 'b02_20201030_0520_S01_1', 'a03_20201109_0000_S01_1', 'a03_20201109_0181_S01_1',
        'a03_20201109_0186_S01_1', 'a03_20201109_0251_S01_1', 'a03_20201109_0299_S01_1', 'a03_20201109_0309_S01_1',
    ],
}


def bias_leaves():
    import shutil
    import zipfile

    labels = zipfile.ZipFile(BIAS_LABELS)
    raw = zipfile.ZipFile(BIAS_SRC)
    raw_names = {n.split("/")[-1]: n for n in raw.namelist()}
    boxes = {}  # 키 → (이미지 파일명, 라벨 박스)
    for n in labels.namelist():
        img = n.split("/")[-1][:-5]
        if not n.endswith(".json") or img.split("_")[5] != "03":
            continue
        pt = json.loads(labels.read(n))["annotations"]["points"][0]
        boxes["_".join(img[:-4].split("_")[8:])] = (img, (pt["xtl"], pt["ytl"], pt["xbr"], pt["ybr"]))
    update: dict[str, list[str]] = {}
    for key, stems in CURATED_BIAS.items():
        shutil.rmtree(DST / key, ignore_errors=True)  # 예전 판 파일이 남지 않게
        (DST / key).mkdir(parents=True)
        update[key] = []
        for i, stem in enumerate(stems, 1):
            img_name, (x0, y0, x1, y1) = boxes[stem]
            img = Image.open(raw.open(raw_names[img_name])).convert("RGB")
            W, H = img.size
            crop = square_crop(img, (x0 + x1) / 2 / W, (y0 + y1) / 2 / H, (x1 - x0) / W, (y1 - y0) / H, enforce_min=False)
            name = f"leaf_{i:02d}.jpg"
            crop.save(DST / key / name, "JPEG", quality=82)
            update[key].append(name)
    write_manifest(update)
    print({k: len(v) for k, v in update.items()})


if __name__ == "__main__":
    import sys

    # 인자 없이 = 전부, "ripeness" = 익음 견본만, "bias" = ⑨ 편향 사진만 (다른 견본 파일은 그대로 둔다)
    if sys.argv[1:] == ["bias"]:
        bias_leaves()
    else:
        if sys.argv[1:] != ["ripeness"]:
            main()
        ripeness()
        if not sys.argv[1:]:
            bias_leaves()
