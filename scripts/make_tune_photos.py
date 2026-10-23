#!/usr/bin/env python3
# ━━━ 「내 AI 성능 검토하기」(/control/battle/tune) 예비 사진·평가 묶음 (2026-10-23) ━━━
#
# 출처: AI Hub 데이터셋 153 「시설 작물 질병 진단」 1.Training 원천 04.딸기 (학습 견본·대결 시험지와 같은 데이터셋, 다른 사진)
#   예비 사진 = 학생이 다시 학습할 때 1~150장 더하는 사진. 클래스마다 150장, 목록 앞에서부터 쓴다.
#     건강한 잎(0.정상, 부위 03) · 병해 잎(1.질병 흰가루병 질병 코드 8, 부위 03) · 덜 익음·반쯤 익음·다 익음(0.정상, 부위 01)
#   평가 묶음 = 다시 학습한 모델을 대결과 같은 채점(맞힘 10·판단보류 7·틀림 0)으로 재는 고정 사진. 잎 20장(10·10), 딸기 15장(5·5·5).
#
# 고른 방법 (목록은 scripts/tune_photos.json, 이 스크립트는 그 목록을 자르기만 한다):
#   ▸ 익음 단계는 데이터에 라벨이 없어 견본과 같은 기준으로 나눴다(다 익음 = 전체가 빨강, 반쯤 = 빨강과 흰 부분이 함께
#     넓게, 덜 익음 = 초록·흰빛). 크롭 가운데의 빨간 면적(덜 익음 0.03 미만, 반쯤 0.10~0.50, 다 익음 0.55 이상)과 견본으로
#     학습한 분류기가 같은 단계라고 한 것만 후보로 두고, 전부 눈으로 보고 뺐다: 꼭지 쪽 흰 띠가 넓은 다 익음, 거의 빨간
#     반쯤·분홍빛 덜 익음, 잎·줄기에 가린 것, 옆에 다른 단계 딸기가 같이 잘린 것, 흐리고 작은 풋열매.
#   ▸ 병해 잎은 흰 가루가 크롭에서 보이는 것이 510장 중 58장뿐이다. 평가 묶음 10장은 모두 그중에서, 예비 150장은
#     보이는 것을 앞에(작은 장수를 더하면 또렷한 사진부터 들어간다) 두고 나머지는 데이터 라벨대로 채웠다.
#   ▸ 묶음마다 번갈아 골라 한 농장·한 날짜로 쏠리지 않게 했다. 다 익음은 b06_20201127 에 많아 뒤쪽은 그 묶음이 많다.
#
# 겹치지 않게 (check() 가 다시 본다. 견본·시험지 목록을 make_train_samples.py·make_battle_sheet.py 에서 읽는다):
#   ▸ 대결 시험지의 촬영 묶음(농장_날짜, 병해 잎은 포기_날짜)은 통째로 쓰지 않았다.
#   ▸ 견본·⑨ 편향 사진과는: 건강한 잎은 촬영 묶음을 통째로 피했다. 열매와 병해 잎은 견본이 쓰지 않은 묶음만으로는
#     장수가 모자라(쓰지 않은 열매 묶음은 11/10~11/12 의 흐린 풋열매 70장뿐) 같은 묶음에서 번호가 떨어진 것만 골랐다
#     (열매 2 이상, 병해 잎 3 이상. 병해 잎 번호는 포기마다 날짜를 건너 이어진다). 번호가 이웃한 열매 사진은 손에 든
#     다른 딸기였다(c17_20201218 100~129번 눈으로 확인, 이웃 번호끼리 16×16 지문 차이 최소 34비트·5% 선 87비트).
#     b07_20201127 은 Validation 견본과 같은 날이라 번호를 비교할 수 없어 예비에만 넣고 평가에는 쓰지 않았다.
#   ▸ 평가 묶음은 예비와도 떨어뜨렸다: 열매는 견본·예비와 번호 10 이상, 잎은 예비와 촬영 묶음부터 다르다.
#   ▸ 09 딸기 사진 시트(docs/print/딸기익음_사진.html)는 견본 파일이라 위 견본 규칙에 들어 있다.
#   ▸ 파일이 같은 사진인지는 e2e/battle.spec.ts 가 견본·시험지 전체와 픽셀 지문으로 다시 본다.
#
# 실행: python3 scripts/make_tune_photos.py          (자르기 + 검사, PIL 필요, 원본 zip 이 있는 맥에서만)
#       python3 scripts/make_tune_photos.py check    (검사만: 견본 목록이 바뀌면 이것부터 돌린다)

import json
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

from make_battle_sheet import FRUIT, LEAF, SRC, boxes, crop
from make_train_samples import CURATED_BIAS, CURATED_RIPENESS, EXTRA_LEAVES, OUT_SIZE

ROOT = Path(__file__).resolve().parent
DST = ROOT.parent / "public" / "tune"
LIST = json.loads((ROOT / "tune_photos.json").read_text())
FRUIT_KEYS = ("unripe", "half", "ripe")
EVAL_PREFIX = {"leaf": "leaf", "ripeness": "fruit"}


def group(stem: str) -> str:
    return "_".join(stem.split("_")[:2])


def num(stem: str) -> int:
    return int(stem.split("_")[2])


def check():
    """겹침 규칙 검사. 어기면 AssertionError"""
    reserve, ev = LIST["reserve"], LIST["eval"]
    ev_cls = defaultdict(list)
    for mode in ev:
        for cls, stem in ev[mode]:
            ev_cls[cls].append(stem)
    # 번호는 부위마다 따로 매겨져(같은 묶음의 잎 0024 와 열매 0024 는 다른 사진) 부위까지 붙여 센다
    part = lambda cls: "fruit" if cls in FRUIT_KEYS else cls
    every = [(part(c), s) for c, v in reserve.items() for s in v] + [(part(c), s) for c, v in ev_cls.items() for s in v]
    assert len(every) == len(set(every)), "예비·평가 안에 같은 사진이 두 번"
    every = [s for _, s in every]
    for cls in reserve:
        assert len(reserve[cls]) == 150, cls
    assert sorted(len(v) for k, v in ev_cls.items() if k in FRUIT_KEYS) == [5, 5, 5]
    assert len(ev_cls["healthy"]) == len(ev_cls["diseased"]) == 10

    # 대결 시험지 묶음은 통째로 금지
    battle_groups = {group(k) for _, k in LEAF + FRUIT}
    for s in every:
        assert group(s) not in battle_groups, f"대결 시험지 묶음: {s}"

    # 열매: 견본(Training 판)과 같은 묶음이면 번호 2 이상, 평가는 견본·예비와 10 이상
    used = defaultdict(list)
    for items in CURATED_RIPENESS.values():
        for stem, _ in items:
            if stem.endswith("_S01_1"):
                used[group(stem)].append(num(stem))
    val_groups = {group(stem) for items in CURATED_RIPENESS.values() for stem, _ in items if stem.endswith("_S01_2")}
    res_fruit = defaultdict(list)
    for cls in FRUIT_KEYS:
        for s in reserve[cls]:
            assert all(abs(num(s) - m) >= 2 for m in used[group(s)]), f"견본과 번호가 가까움: {s}"
            res_fruit[group(s)].append(num(s))
    for cls in FRUIT_KEYS:
        for s in ev_cls[cls]:
            assert group(s) != "b07_20201127", s
            assert all(abs(num(s) - m) >= 10 for m in used[group(s)] + res_fruit[group(s)]), f"평가가 견본·예비와 가까움: {s}"

    # 병해 잎: 견본(Validation, 번호는 포기마다 이어진다)과 번호 3 이상, 평가는 예비와 포기_날짜가 다르고 견본과 10 이상
    dis_used = defaultdict(list)
    for stem in EXTRA_LEAVES["diseased"][2]:
        dis_used[stem.split("_")[0]].append(num(stem))
    for s in reserve["diseased"]:
        assert all(abs(num(s) - m) >= 3 for m in dis_used[s.split("_")[0]]), f"병해 견본과 가까움: {s}"
    res_dis_groups = {group(s) for s in reserve["diseased"]}
    for s in ev_cls["diseased"]:
        assert group(s) not in res_dis_groups, f"평가 병해 잎이 예비와 같은 묶음: {s}"
        assert all(abs(num(s) - m) >= 10 for m in dis_used[s.split("_")[0]]), s

    # 건강한 잎: 견본·⑨ 편향 사진의 촬영 묶음은 통째로 금지, 평가는 예비와 묶음이 다르다
    heal_used = {group(s) for s in EXTRA_LEAVES["healthy"][2]} | {group(s) for v in CURATED_BIAS.values() for s in v}
    for s in reserve["healthy"] + ev_cls["healthy"]:
        assert group(s) not in heal_used, f"건강한 잎 견본 묶음: {s}"
    assert not {group(s) for s in reserve["healthy"]} & {group(s) for s in ev_cls["healthy"]}
    print("check ok:", {k: len(v) for k, v in reserve.items()}, {k: len(v) for k, v in ev.items()},
          "· 견본 Validation 묶음", sorted(val_groups))


def main():
    check()
    jobs = defaultdict(list)  # 원천 zip 종류 → (부위, stem, 저장 경로)
    manifest = {"reserve": {}, "eval": {}}
    for cls, stems in LIST["reserve"].items():
        (DST / cls).mkdir(parents=True, exist_ok=True)
        kind, part = ("1.질병", "03") if cls == "diseased" else ("0.정상", "03" if cls == "healthy" else "01")
        manifest["reserve"][cls] = []
        for i, stem in enumerate(stems, 1):
            name = f"{cls}_{i:03d}.jpg"
            jobs[kind].append((part, stem, DST / cls / name))
            manifest["reserve"][cls].append(name)
    (DST / "eval").mkdir(parents=True, exist_ok=True)
    for mode, items in LIST["eval"].items():
        manifest["eval"][mode] = []
        for i, (cls, stem) in enumerate(items, 1):
            kind, part = ("1.질병", "03") if cls == "diseased" else ("0.정상", "03" if cls == "healthy" else "01")
            name = f"{EVAL_PREFIX[mode]}_{i:02d}.jpg"
            jobs[kind].append((part, stem, DST / "eval" / name))
            manifest["eval"][mode].append({"file": name, "cls": cls})
    for kind, items in jobs.items():
        raw = zipfile.ZipFile(SRC / f"원천데이터/04.딸기/04.딸기_{kind}.zip")  # Training 정상은 31 GB 라 필요한 것만 연다
        names = {n.split("/")[-1]: n for n in raw.namelist()}
        by_part = {p: boxes(kind, p) for p in {p for p, _, _ in items}}
        for part, stem, out in items:
            img = crop(raw, names, by_part[part][stem])
            assert img.size == (OUT_SIZE, OUT_SIZE)
            img.save(out, "JPEG", quality=82)
    (DST / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n")
    print({k: len(v) for k, v in manifest["reserve"].items()}, {k: len(v) for k, v in manifest["eval"].items()})


if __name__ == "__main__":
    check() if sys.argv[1:] == ["check"] else main()
