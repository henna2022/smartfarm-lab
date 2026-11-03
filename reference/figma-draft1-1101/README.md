# 피그마 1차 시안 (11/1, 박수민) 정리

- 원본: https://www.figma.com/design/UwvvKHvTywJeEWM1USpzvt/Untitled (페이지 「디자인 보드」 → 섹션 「1차 시안 (11/1)」, node 7-1834)
- 읽은 날: 2026-11-03, 보기 권한(Properties 패널)으로 읽음. 1차 최종은 11/13이라 아래 값은 바뀔 수 있다.
- 그림(PNG, 1x, 2026-11-03 피그마 Export): `dashboard-A.png`·`dashboard-B.png`·`dashboard-C.png`(1440×900), `iot-sensor.png`(1440×925), `ai-vision-1.png`·`ai-vision-2.png`(1440×1577). AI 비전 1안은 진행 중 단계 검정, 2안은 파랑.

## 화면과 신버전 파일 짝

| 시안 화면 | 피그마 프레임(node) | 크기 | 신버전 파일 |
|---|---|---|---|
| 대시보드 A안: 큰 카드 연두, 진행 중 단계 검정, 완료 단계 연파랑 | A (7-1835) | 1440×900 | `app/control/page.tsx` |
| 대시보드 B안: 큰 카드 연두, 진행 중 단계 파랑 | B (7-2516) | 1440×900 | 〃 |
| 대시보드 C안: 큰 카드 검정 | C (7-2387) | 1440×900 | 〃 |
| IoT 센서 연결 (SQL 조회 단계) | A (7-2258) | 1440×925 | `app/control/sensor/page.tsx` |
| AI 비전 학습 1안 | A (7-2648) | 1440×1577 | `app/control/transfer/page.tsx`, `charts.tsx` |
| AI 비전 학습 2안 | B (7-1964) | 1440×1577 | 〃 |

같은 섹션의 image 6·7·8은 기존 화면 캡처로 보임. 섹션 「작업공간」「레퍼런스」「대상」은 아직 안 열어 봄.

## 글자 (전부 Pretendard)

| 쓰임 | 굵기 | 크기 | 줄 간격 | 자간 | 색 토큰 |
|---|---|---|---|---|---|
| 페이지 제목 「대시보드」, 큰 카드 제목 | Bold 700 | 24 | 140% | -2% | Label/Strong |
| 큰 버튼 「STEP 3 시작하기」 | SemiBold 600 | 20 | 140% | -2% | Lime/80 (검정 바탕 위) |
| 카드 제목 「IoT 센서 연결」 | Bold 700 | 16 | 140% | -2% | Label/Strong |
| 사이드바 현재 항목, 목록 항목, 버튼 글자 | SemiBold 600 | 14 | 140% | -2% | Label/Normal |
| 사이드바 다른 항목 | Medium 500 | 14 | 140% | -2% | Label/Neutral |
| 코드 칸 | Regular 400 | 13 | 150% | 0% | Inverse/Label (어두운 칸) |
| 부제·설명 | SemiBold 600 / Medium 500 | 12 | 140% | -2% | Label/Alternative / Label/Neutral |
| 단계 번호 「STEP 1」 | SemiBold 600 (Pretendard JP로 잡힌 곳 있음) | 12 | 140% | 0% | Primary/Normal |
| 칩 「단계 4/4」 | SemiBold 600 | 12 | 140% | -2% | Lime/80 (검정 칩) |

## 색 (토큰 이름은 피그마에 붙은 그대로)

| 토큰 | 값 | 쓰인 곳 |
|---|---|---|
| Semantic/Label/Strong | #000000 | 제목 |
| Semantic/Label/Normal | #171719 | 본문 강조, 목록 |
| Semantic/Label/Neutral | #2E2F33, 88% | 설명, 사이드바 |
| Semantic/Label/Alternative | #37383C, 61% | 부제 |
| Semantic/Background/Normal/Alternative | #F7F7F8 | 화면 바탕 |
| Semantic/Background/Elevated/Normal | #FFFFFF | 카드 |
| Semantic/Inverse/Background | #1B1C1E | 진행 중 단계 카드, 실행 버튼, 다음 버튼 |
| Semantic/Inverse/Label | #F7F7F8 | 어두운 칸 위 글자 |
| Semantic/Fill/Normal | #70737C, 8% | 아직 안 한 단계 카드 |
| Semantic/Primary/Normal | #0066FF | 단계 번호, 파랑 강조 |
| Atomic/Blue/95 | #EAF2FE | 완료 단계 카드(A안) |
| Atomic/Lime/80 | #AEF779 | 큰 카드, 검정 위 강조 글자 |
| Atomic/Lime/95 | #E6FFD4 | 안내 상자(Callout) |

이름 체계(Semantic/Label/Alternative 37383C 61% 등)가 원티드 디자인 시스템(Montage)과 같아 보인다. 시안을 그 라이브러리로 그렸을 가능성이 크다(수민에게 확인).

## 모양

- 카드: 모서리 12, 안쪽 여백 20, 칸 사이 24, 테두리는 오른쪽·아래 1px만
- 버튼(실행): 모서리 8, 높이 40, 여백 위 10 · 오른쪽 16 · 아래 10 · 왼쪽 12, 아이콘과 글자 사이 8
- 안내 상자: 모서리 12, 여백 12, 사이 8
- 단계 카드: 모서리 12, 여백 20, 높이 157

## 컴포넌트 이름 (IoT 센서 연결 프레임 레이어)

`Upper Step / done·cur·todo / 이름`(날씨 연결 → AI 비전 학습 → IoT 센서 연결 → 자동화 → 최종 성능 대결), `Callout / 읽기만`, `Task / 1 SQL 타이핑`, `Code / farm.sql`(Tab + Code Lines), `Button / 실행 (enabled)`, `Run Hint`, `Tip / 한 걸음 더`, `Step Navigation`(`Button / 이전`, `Button / 다음 · 실습실로`)

## 지금 신버전과 다른 점 (적용 전에 정할 것)

1. **색 방향**: 신버전은 스마트팜 그린(g1 #0F4636 ~ g5 #E8F8F0, 강조 #4ECAA0)인데, 시안은 연두 #AEF779 + 검정 #1B1C1E + 파랑 #0066FF.
2. **글꼴**: 신버전은 Paperlogy, 시안은 Pretendard 하나.
3. **코드 칸 글꼴**: 시안은 Pretendard. 신버전은 고정폭이라 빈칸 `___`과 들여쓰기가 맞는데, 비례폭이면 줄이 어긋난다. 고정폭 유지를 권함.
4. **어느 안**: 대시보드 A·B·C, AI 비전 학습 1·2안 중 11/13 1차 최종에서 고르는 것.

## 와이어프레임 (2026-11-03 추가, `wireframe/` 폴더)

피그마 「wr」 페이지의 회색 와이어프레임(1440 폭)과 「디자인 보드」에 붙은 구버전 와이어프레임.

| 파일 | 내용 | 신버전 파일 |
|---|---|---|
| `wr-dashboard-A.png`, `wr-dashboard-A1.png` | 대시보드 회색판 2가지 | `app/control/page.tsx` |
| `wr-weather-1of3-key.png` | STEP 1 공공데이터 날씨 연결, 단계 1/3 인증키 발급 받기 | `app/control/weather/page.tsx` |
| `wr-weather-2of3-frame64/67/71.png` | 단계 2/3 코드가 찾는 이름 확인하기(.env 만들기) | 〃 |
| `wr-weather-3of3-frame90-locked.png` | 단계 3/3 실제 내 위치 날씨 확인, 잠긴 상태(「이전 단계(.env 만들기)에서 인증키를 저장하면 열려요」) | 〃 |
| `wr-weather-3of3-frame105-done.png` | 단계 3/3 날씨 받아 온 뒤(weather_cache 표 채움, 지역 탭, 「STEP 2 시작하기」) | 〃 |
| `wr-weather-3of3-frame95/100/111/116.png` | 단계 3/3 중간 상태들 | 〃 |
| `wireframe-old-1028.png` | 구버전(doctor-green-edu) 전체 화면 흐름 와이어프레임, 학생 11·선생님 5 화면 (10/28, 피그마 「디자인 보드」 맨 위 그림과 같은 그림의 2배 원본) | 흐름 참고만 |
| `_raw-wr-page-85layers.zip` | 「wr」 페이지 아래 줄 85개 레이어 원본(머리줄·카드 같은 조각 포함) | |

- 날씨 단계(STEP 1)는 1차 시안(컬러)에 없는 화면이라, 컬러는 1차 시안 토큰을 쓰고 배치는 이 와이어프레임을 따른다.
- 회색 와이어프레임의 위쪽 단계 표시는 STEP 1 날씨 → STEP 2 AI 비전 학습 → STEP 3 IoT 센서 연결 → STEP 4 자동화 → FINAL 최종 성능 대결 순이다.
- 「디자인 보드」의 「작업공간」(1029·1030 초안, 「C-2 · 홈 (데이터 랩 구조)」, 「1030-B 블랙 베이스」·「1030-C 블랙 패널」, 「상태 · 학습 중 (2회차 실행 · 중복 실행 방지)」, 「주석 · 학습 화면 (실행 중 상태 / 확인 사항)」)과 「레퍼런스」(참고 그림 10장), 「대상」(그림 1장)은 아직 받지 않았다.

## 작업공간: AI 비전 학습 화면 상태·주석 (2026-11-03 추가, `workspace/` 폴더)

| 파일 | 내용 | 신버전 파일 |
|---|---|---|
| `state-training-run2.png` (1197×884) | 「상태 · 학습 중 (2회차 실행 · 중복 실행 방지)」: 다시 실행 직후. 실행 버튼 자리에 「학습 중 · 7 / 20 epoch」 진행 표시, 슬라이더 설정·학습 코드 보기 잠김, 학습 결과 칸 「학습 중 · 7 / 20 epoch」, 「설정 바꿔 보기」 표에 2회차 줄 「학습 중」, 과제 탭 「잎 질병 · 2가지 분류」 / 「딸기 익음 · 3단계 분류」 | `app/control/transfer/page.tsx` |
| `note-training-screen.png` (520×559) | 「주석 · 학습 화면 (실행 중 상태 / 확인 사항)」 글 메모, 아래에 옮겨 적음 | 〃 |

### 주석 원문 (디자이너 메모)

**주석 · 실행 중 상태**
- 대표 화면은 15 epoch 학습이 끝난 완료 상태예요. 학습 중 상태는 왼쪽 '상태 · 학습 중' 보드에 그렸어요.
- 실행 중: '다시 실행'을 진행 표시(7 / 20 epoch)와 비활성 상태로 바꾸고, 코드·슬라이더·과제 전환·기록 지우기를 잠가 중복 실행을 막아요.
- 다시 실행하면 실험 기록에 회차가 자동으로 추가되고, 끝나면 값이 채워져요. 최대 보관 횟수는 미정이라 표시하지 않았어요.
- 학습 로그는 epoch마다 한 줄씩 추가하고 마지막 줄로 자동 스크롤해요.

**데이터 표기**
- 그래프 중간값과 로그는 원본 이미지의 추세를 참고한 시각화용 예시 데이터예요. 실제 실행 기록이 아니에요.
- 끝점은 지표와 맞췄어요: 훈련 loss 0.008, 검증 loss 0.071(예시), 훈련 정확도 100%, 검증 정확도 96.7%.
- 학습 중 보드의 2회차 설정(epochs 20, learning_rate 0.01)은 예시예요.

**반영한 결정**
- 상태 표시는 'AI 준비 완료'만 사용해요.
- 세부 과정은 실제 잠금이 있어요. 도달하지 않은 5~10단계는 자물쇠 없이 비활성화로 표시했어요.
- 방·보드 표기는 기존 '15번방 · 보드 ESP32-15'를 유지해요.
- 실험 기록은 잎 질병 / 딸기 익음 과제별로 따로 저장해요.

→ 화면 숫자(96.7%, loss 등)는 예시라 실제 학습 값으로 그려야 한다. 「AI 준비 완료」는 e2e가 기대하는 문구(`getByText("AI 준비 완료")`)와 같다.
