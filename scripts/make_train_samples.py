#!/usr/bin/env python3
# ━━━ STEP 2 학습 견본 이미지 생성 스크립트 ━━━
#
# 출처: AI Hub 71451 「시설작물 질병 진단 이미지」 딸기(설향) 샘플 37장
#   (doctor_green 저장소 training/dataset_sample — YOLO 형식 images/labels/data.yaml)
#   클래스: 0=정상, 1=역병, 2=시들음병, 3=잎끝마름, 4=황화
#
# 하는 일:
#   ▸ YOLO 라벨 박스를 정사각형으로 확장(여백 15%)해 잘라내고 224×224로 리사이즈
#   ▸ "건강한 잎"  = 정상(0) 박스 크롭 (자동 선별, 최대 16장)
#   ▸ "병해 잎"    = 병해 박스 중 "증상이 눈에 보이는" 박스만 수작업 선별한 큐레이션
#     목록(CURATED_DISEASED) 크롭 — 초기 병해 박스는 크롭하면 건강한 잎과 구분이
#     안 되어(전 박스 검수 결과) 수업용 2클래스 학습이 무너지기 때문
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


def yolo_boxes(label_path: Path):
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
            for cls, cx, cy, w, h in yolo_boxes(label_path):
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
        boxes = list(yolo_boxes(label_path))
        for idx in line_idxs:
            _, cx, cy, w, h = boxes[idx]
            crop = square_crop(img, cx, cy, w, h, enforce_min=False)
            counts[prefix] = counts.get(prefix, 0) + 1
            name = f"{prefix}_{counts[prefix]:02d}.jpg"
            crop.save(DST / "diseased" / name, "JPEG", quality=82)
            manifest["diseased"].append(name)

    manifest["healthy"].sort()
    manifest["diseased"].sort()
    (DST / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    )
    print("healthy:", len(manifest["healthy"]), "diseased:", len(manifest["diseased"]))


if __name__ == "__main__":
    main()
