# 개인 Python 실습 기본 예제

딸기 잎을 정상(0) / 병해(1)로 분류하는 교육용 기본 사진입니다. 각 역할은 정상 50장 + 병해 50장으로 구성됩니다.

| 역할 | 장수 | 기존 자료 |
| --- | ---: | --- |
| train | 100 | public/train-samples의 expanded_ 이외 기존 잎 50장씩 |
| validation | 100 | public/train-samples의 expanded_ 잎 50장씩 |
| test | 100 | public/final-exam/manifest.json의 tasks.leaf |

expanded_는 기존 사진을 증강한 이미지라는 뜻이 아닙니다. scripts/transfer_dataset.json에 기록된 별도 원본 사진에서 만든 크롭이며, 이 개인 예제에서는 검증 역할에 배정했습니다. 기존 학교 자료의 파일이나 역할은 변경하지 않습니다. 모든 파일은 224 × 224 JPEG를 그대로 복사했습니다.

## 출처 및 식별자

저장소의 기존 생성 스크립트와 선정 메타데이터를 근거로 출처를 표시했습니다. 새 외부 다운로드는 없습니다.

- AI Hub 71451 「시설작물 질병 진단 이미지」: doctor_green/training/dataset_sample에서 가져온 초기 정상 16개 + 병해 16개 크롭. scripts/make_train_samples.py의 CURATED_DISEASED에 따라 병해 원본을 식별합니다. 같은 원본 사진에서 여러 박스를 자른 크롭이 포함됩니다.
- AI Hub 153 「시설 작물 질병 진단」: 학습 추가 정상 34장 + 흰가루병 34장(EXTRA_LEAVES), 검증 100장 및 시험 100장(transfer_dataset.json). 검증/시험은 원본 라벨의 정상/질병 구분을 유지합니다.
- manifest의 sourceId는 AIHub153:원본키 또는 AIHub71451:원본파일줄기입니다. 초기 정상 16개는 개별 원본 매핑이 저장되어 있지 않아 모두 AIHub71451:legacy-healthy-source-group-unmapped로 표시합니다. 독립 원본으로 추정해서 가짜 식별자를 부여하지 않습니다.

AI Hub 원자료의 이용 조건은 원자료 제공처의 조건을 따릅니다. 이 문서는 별도의 이용허락을 부여하지 않습니다.

## 검증과 한계

`python3 scripts/personal/build-python-examples.py build`는 이 폴더에만 기존 이미지를 복사하고 manifest를 만듭니다. `check`는 원본 대용량 압축파일 없이 저장소 자료만으로 검증합니다. Pillow가 필요합니다.

검사 항목: 역할별 100장·라벨별 50장, 총 300개 고유 URL, 복사 원본과 바이트 일치, 224 × 224 크기, JPEG SHA-256 및 디코딩 RGB 픽셀 SHA-256 각각 300개 고유값, 역할 간 근접 중복 0건. 근접 중복은 기존 make_transfer_dataset.py의 dHash + 16 × 16 RGB RMS 기준(8 미만, 또는 dHash 거리 2 이하이고 RMS 22 미만)을 그대로 사용합니다.

새 선정 원본 200개는 기존 previous_sources()의 원본 목록과 겹치지 않으며 서로도 겹치지 않는지 검사합니다. 71451 초기 사진은 별도 출처의 원본 이름 체계이고 153의 선정 목록과 섞이지 않습니다. 다만 초기 정상 잎은 개별 원본 역추적이 불완전하므로 모든 300장이 각각 독립 원본이라고 주장하지 않습니다. 사진 유사도 검사도 같은 잎·개체를 전부 찾아낸다는 보장은 없습니다.

이 역할 구분은 원본 사진 수준의 분리이며 농장·개체·촬영일 전체가 독립인 외부 검증을 뜻하지 않습니다. 정상 잎 앞면/병해 잎 뒷면과 배경의 편향이 있으며, 교육용 예제 정확도를 실제 농업 진단 성능으로 해석하면 안 됩니다.
