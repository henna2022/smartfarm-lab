#!/usr/bin/env python3
# ━━━ 「AI 성능 대결」 시험지 사진 (2026-10-21) ━━━
#
# 2026-11-03: 시험지마다 끝에 잎·딸기가 아닌 키트 사진(학습 범위 밖) 1장을 붙였다(leaf_11·fruit_10, 정답 "none").
#   이 스크립트는 아래 잎 10·딸기 9장만 만든다. 다시 돌리면 그 두 장과 정답을 app/api/battle/answers.ts 주석대로 다시 붙인다.
#
# 출처: AI Hub 데이터셋 153 「시설 작물 질병 진단」 1.Training 원천 04.딸기 (학습 견본과 같은 데이터셋, 다른 사진)
#   잎 10장 = 건강한 잎 5(0.정상, 부위 03) + 병해 잎 5(1.질병 흰가루병 질병 코드 8, 부위 03)
#   딸기 9장 = 덜 익음·반쯤 익음·다 익음 3장씩(0.정상, 부위 01). 익음 단계는 견본과 같은 기준으로 눈으로 나눴다
#     (다 익음 = 전체가 빨강, 반쯤 = 빨강과 흰 부분이 함께 넓게, 덜 익음 = 초록·흰빛).
#
# 학습 견본(public/train-samples, scripts/make_train_samples.py)과 겹치지 않게:
#   ▸ 견본·⑨ 편향 사진이 쓴 촬영 묶음(농장_날짜)은 피했다. 피할 수 없는 곳(흰가루병은 포기 8개뿐, 익은 딸기는
#     드묾)은 같은 포기의 다른 날, 또는 같은 묶음에서 견본 번호와 40 넘게 떨어진 사진만 골랐다.
#   ▸ 측정(2026-10-21, MobileNet 특징 코사인 유사도): 시험지 19장이 학습에 쓰는 견본 180장 중 가장 닮은 사진과도
#     0.68~0.86(같은 사진을 다시 자른 것이면 1에 가깝다). e2e/battle.spec.ts 가 견본 전체와 픽셀 지문으로 다시 본다.
#   ▸ 견본으로 학습한 모델(학생 흐름과 같은 설정, 10번씩): 잎 ⑨ 전 90~97점, ⑨ 뒤 77~97점(평균 91), 딸기 81~90점(평균 87),
#     만점은 잎 100점·딸기 90점. 점수 차는 주로 판단보류에서 난다.
#
# 파일 이름에는 정답을 넣지 않는다(leaf_01…, fruit_01…). 정답은 서버 전용 app/api/battle/answers.ts 에만 있다.
# 순서를 바꾸면 그 파일의 정답 순서도 같이 고친다(아래 실행 끝에 출력되는 배열을 그대로 붙인다).
#
# 실행: python3 scripts/make_battle_sheet.py  (PIL 필요, 원본 zip 이 있는 맥에서만)

import json
import zipfile
from pathlib import Path

from PIL import Image

from make_train_samples import OUT_SIZE, square_crop

SRC = Path("/Users/henna/Desktop/개발/_데이터셋/071.시설 작물 질병 진단/01.데이터/1.Training")
DST = Path(__file__).resolve().parent.parent / "public" / "battle"

# (정답 클래스, 원본 파일명 9번째 칸부터): 시험지에 나오는 순서 그대로
LEAF = [
    ("diseased", "2653w_20201209_129"),
    ("healthy", "a04_20201027_0033_S01_1"),
    ("healthy", "c16_20201027_0049_S01_1"),
    ("diseased", "6135w_20201209_132"),
    ("healthy", "c17_20201026_0036_S01_1"),
    ("diseased", "3248b_20201207_111"),
    ("diseased", "3742w_20201203_69"),
    ("healthy", "c36_20201208_0200_S01_1"),
    ("diseased", "6135w_20201207_123"),
    ("healthy", "c14_20201027_0030_S01_1"),
]
FRUIT = [
    ("half", "c15_20201201_0005_S01_1"),
    ("ripe", "c16_20201201_0071_S01_1"),
    ("unripe", "c15_20201201_0007_S01_1"),
    ("ripe", "c14_20201203_0068_S01_1"),
    ("unripe", "c15_20201201_0015_S01_1"),
    ("half", "c15_20201201_0010_S01_1"),
    ("unripe", "c16_20201201_0035_S01_1"),
    ("half", "c16_20201201_0049_S01_1"),
    ("ripe", "c14_20201215_0072_S01_1"),
]


def boxes(kind: str, part: str):
    """키 → (zip 안 원본 파일명, 라벨 박스). part: 01 열매, 03 잎"""
    labels = zipfile.ZipFile(SRC / f"라벨링데이터/04.딸기/[라벨]04.딸기_{kind}.zip")
    out = {}
    for n in labels.namelist():
        img = n.split("/")[-1][:-5]
        if not n.endswith(".json") or img.split("_")[5] != part:
            continue
        p = json.loads(labels.read(n))["annotations"]["points"][0]
        out["_".join(img[:-4].split("_")[8:])] = (img, (p["xtl"], p["ytl"], p["xbr"], p["ybr"]))
    return out


def crop(raw: zipfile.ZipFile, names: dict, item):
    img_name, (x0, y0, x1, y1) = item
    img = Image.open(raw.open(names[img_name])).convert("RGB")
    W, H = img.size
    return square_crop(img, (x0 + x1) / 2 / W, (y0 + y1) / 2 / H, (x1 - x0) / W, (y1 - y0) / H, enforce_min=False)


def main():
    DST.mkdir(parents=True, exist_ok=True)
    jobs = {
        "0.정상": [("leaf", i, k) for i, (c, k) in enumerate(LEAF) if c == "healthy"]
        + [("fruit", i, k) for i, (_, k) in enumerate(FRUIT)],
        "1.질병": [("leaf", i, k) for i, (c, k) in enumerate(LEAF) if c == "diseased"],
    }
    for kind, items in jobs.items():
        raw = zipfile.ZipFile(SRC / f"원천데이터/04.딸기/04.딸기_{kind}.zip")
        names = {n.split("/")[-1]: n for n in raw.namelist()}
        leaf_boxes, fruit_boxes = boxes(kind, "03"), (boxes(kind, "01") if kind == "0.정상" else {})
        for prefix, i, key in items:
            box = (leaf_boxes if prefix == "leaf" else fruit_boxes)[key]
            out = crop(raw, names, box)
            assert out.size == (OUT_SIZE, OUT_SIZE)
            out.save(DST / f"{prefix}_{i + 1:02d}.jpg", "JPEG", quality=82)
    print("leaf:", json.dumps([c for c, _ in LEAF]))
    print("ripeness:", json.dumps([c for c, _ in FRUIT]))


if __name__ == "__main__":
    main()
