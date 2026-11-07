# 피그마 3차 시안 (11/7, 최종) 정리

- 원본: https://www.figma.com/design/UwvvKHvTywJeEWM1USpzvt/Untitled , 페이지 「wr」 → 섹션 「3차 시안 (11/7)」(node 100:6546)
- 읽은 날: 2026-11-07, 피그마 플러그인 API(보기 권한)로 값과 그림을 직접 뽑음. 1차 시안(`../figma-draft1-1101/`)은 이 판으로 대체된다.

## 파일

| 파일 | 내용 |
|---|---|
| `sfl3-dashboard.png` | 대시보드 (node 100:8190, 1440×900) |
| `sfl3-ai-vision.png` | AI 비전 학습 (node 109:7980, 1440×1609) |
| `sfl3-iot-sensor.png` | IoT 센서 연결 (node 108:7653, 1440×1013) |
| `sfl3-sidebar-set.png` | 사이드바 컴포넌트 「-」(100:8296): 펼침 type=Default 243폭, 접힘 type=close 81폭 |
| `sfl3-color-system.png` | 「Makenew System · Color」 컬러 시스템 (node 110:17227) |
| `sfl3-handoff-spec.png` | 「3차 디자인 시안 Hand-off Spec」 디자이너 메모 |
| `sfl3-nodes.json` | 위 네 프레임의 레이어 전체(위치·크기·오토레이아웃 gap/pad·모서리·채움·선·그림자·글자 font/size/lh/ls/색). 값은 여기서 잰다 |
| `assets/hero-bg@2x.png`·`.webp` | 대시보드 히어로 카드 배경(323×765의 2배). 흐린 원 2개 + 사진 15% 스크린 혼합을 합성, 시안과 평균 차 0.5/255 |
| `assets/icons/*.svg` | 시안에 쓰인 원티드 Montage 아이콘 23개(원본 크기, 색은 #hex로 박혀 있음) |
| `assets/makenew-logo-frame.svg` | 머리 오른쪽 MAKENEW 글자(Spoqa Han Sans Neo Bold 20, #0C3A45)를 윤곽선으로 뽑은 것, 122×45 틀 포함 |

`sfl3-nodes.json` 찾는 법: `python3 -c "import json;d=json.load(open('sfl3-nodes.json'))"` 뒤 이름(name)이나 글자(text)로 찾는다. 키: `w,h,x,y`, `layout`(HORIZONTAL/VERTICAL), `gap`, `pad`[위,오,아,왼], `r` 모서리, `fill`·`stroke`(c=색, o=불투명도), `sw` 선 굵기([위,오,아,왼]이면 면마다), `fx` 그림자, `seg` 글자 구간(font·size·lh·ls·fill), `comp` 인스턴스 원본 컴포넌트 이름.

## 디자이너 메모 (Hand-off Spec 원문)

- 모든 개발코드창(검정색): 일부 8px → 12px로 r값 변경
- IOT 연결 화면 디자인 추가함
- 컬러 토큰 적용된 시스템 그대로 반영 부탁
- 사이드바 움직이는 속도 260ms
- 전체 프레임 고정, 사이드바 제외 내용이 구현되는 프레임은 크기 변경 시 fill로 차지 않고 절대값 그대로 움직이게 구현

## 컬러 시스템 (Makenew System · Color, 용도까지 원문)

| 토큰 | 값 | 쓰는 곳 |
|---|---|---|
| Primary / Normal | #156D75 | 현재 단계 카드 면 · 진행 중 하위 단계 면 · 현재 번호 원 |
| Primary / Strong | #0F535C | 완료 단계 STEP 라벨 · 완료 번호 · 완료 하위 단계 글자 |
| Primary / Deep | #0C3A45 | 사이드바 헤더 · 활성 메뉴 글자 · 로고 · STEP 배지 · 완료 체크 원 · 진행 바 · 히어로 강조 글자 |
| Sub / Normal | #E9F4F6 | 완료 단계 카드 면 · 완료 하위 단계 면 · 활성 메뉴 면 · 칩(저장 위치) 면 · 번호 원(완료) · 구분선 |
| Sub / Muted | #D9E5E9 | 빈 상태 아이콘·글자 · 점선 테두리 |
| Sub / Hero | #D3E1E5 | 히어로 패널 바탕 |
| Fill / Normal | #70737C 8% | 세그먼트 컨트롤 트랙 등 중립 컨테이너 면 |
| Label / Title | #141415 | 페이지 타이틀 · 카드 타이틀 |
| Label / Strong | #292A2D | 단계 카드 이름(완료) |
| Label / Menu | #37383C | 사이드바 메뉴 글자 |
| Label / Subtitle | #5A5C63 | 페이지 서브타이틀 · 카드 설명 · 파일명 |
| Label / Caption | #70737C | 칩 글자(저장 위치) |
| Label / On Dark | #F7F7F8 | 히어로 · 그라데이션 버튼 위 글자 |
| Label / On Primary | #FFFFFF | 현재 단계(Primary 면) 위 글자 |
| Icon / Default | #46474C | 사이드바 메뉴 아이콘 |
| Icon / Active | #0C3A45 | 활성 메뉴 아이콘 |
| Icon / Brand | #156D75 | 현재 단계 마크 안 화살표 · 폴더 아이콘 |
| Icon / On Primary | #FFFFFF | 완료 체크 · 미도달 마크 아이콘 |
| Icon / Muted | #D9E5E9 | 빈 상태 아이콘 |
| Disabled / Fill | #70737C 8% | 미도달 단계 카드 면 · 미도달 하위 단계 면 · 번호 원 |
| Disabled / Label | #C2C4C8 | 미도달 글자 · 미도달 마크 원 면 |
| Disabled / Line | #F4F4F5 | 미도달 단계 연결선 |
| Background / Page | #F7F7F8 | 페이지 바탕 |
| Background / Surface | #FFFFFF | 카드 · 사이드바 · 헤더 면 |
| Gradient / Button | #0C3A45 20% → #156D75 (왼→오) | 주요 버튼(STEP 3 시작하기) |
| Gradient / Hero Glow | #0C3A45 50% → #0F535C 85% (방사형) | 히어로 어두운 원형 빛 (배경 그림에 합성됨) |
| Gradient / Hero Light | #FFFFFF → #DFE4EA, 레이어 90% | 히어로 밝은 원형 빛 (배경 그림에 합성됨) |
| Dark / Background / Normal | #172326 | 다크 패널 바탕 (코드 창 · 학습 로그) |
| Dark / Background / Elevated | #222E31 | 다크 패널 위 바 (코드 창 상단 · 실행 바) |
| Dark / Background / Inset | #111A1C | 다크 패널 안 움푹한 면 (파일 탭) |
| Dark / Label / Normal | #FFFFFF | 다크 면 기본 글자 · 코드 본문 |
| Dark / Label / Assistive | #878A93 | 다크 면 보조 글자 · 코드 주석 · 표 헤더 |
| Dark / Accent / Normal | #7EC2C8 | 다크 면 강조 (코드 값 · 마지막 행 하이라이트) |
| Dark / Accent / Light | #B5DFE3 | 다크 면 보조 강조 (코드 키 · 파일명) |
| Dark / Icon / Normal | #FFFFFF | 다크 면 아이콘 |

단계 상태 조합(상위 STEP 카드 · 하위 단계 행에 같은 규칙):
- 완료: 면 Sub/Normal · 라벨 Primary/Strong · 이름 Label/Strong · 마크 Primary/Deep 원 + 흰 체크
- 현재: 면 Primary/Normal · 글자 흰색 · 마크 흰 원 + Icon/Brand 화살표(arrowUpRight)
- 미도달: 면 Disabled/Fill · 글자 Disabled/Label · 마크 Disabled/Label 원 + 흰 아이콘

## 글자

전부 Pretendard(시안의 「Pretendard JP」도 Pretendard로 본다), 코드는 JetBrains Mono 13/150%. 머리 오른쪽 MAKENEW만 Spoqa Han Sans Neo Bold 20(→ `public/lab/makenew-wordmark.svg`).
자주 쓰인 조합: 24 Bold 140% -2%(페이지 제목) · 20 SemiBold/Bold(큰 버튼, 히어로 제목은 JSON 참고) · 16 SemiBold/Bold 140% -2%(카드 제목, 단계 이름) · 14 SemiBold/Medium 140% -2%(메뉴, 버튼) · 12 Medium/SemiBold 140% -2%(설명, 라벨, STEP 표기는 0%) · 13 JetBrains Mono 150% 0%(코드·로그).

## 화면과 신버전 파일 짝

| 시안 | 신버전 파일 |
|---|---|
| 사이드바(펼침·접힘)·머리 | `app/control/shared.tsx` `LabShell`, `app/globals.css` `.lab-*` |
| 대시보드 | `app/control/page.tsx` |
| 위쪽 STEP 표시줄(STEP 1 날씨 연결 › … › FINAL 최종 성능 대결) | `app/control/teacherCheck.tsx` `ProgressBadge` |
| 하위 단계 카드(01~10)·「단계 4/10」 제목·이전/다음 | `app/control/stepWizard.tsx` |
| 코드 창(train_config.py, farm.sql) | `app/control/shared.tsx` `CodeCell`·`CodeView` |
| AI 비전 학습 | `app/control/transfer/page.tsx`, `charts.tsx` |
| IoT 센서 연결 | `app/control/sensor/page.tsx` |

## 시안끼리 어긋난 곳 (Claude가 정한 것, 본인 보고용)

1. 사이드바 메뉴: 대시보드·컴포넌트판은 위 2개(방·선생님 확인), 아래 순서 「언어 전환 → 선생님 모드 전환 → 데이터 초기화」. 나중에 그린 AI·IoT 화면은 위 3개(+마무리 퀴즈 도전하기), 아래 순서 「데이터 초기화 → 선생님 모드 전환 → 언어 전환」. → 나중 판(AI·IoT)으로 통일.
2. 대시보드 오른쪽 아래 「STEP 3 IoT 센서 연결」 칸의 하위 단계가 날씨 단계(인증키 발급·.env 만들기·실행 확인)와 weather_cache로 채워져 있음. → 자리와 모양만 시안대로, 내용은 지금 단계의 실제 하위 단계와 표.
3. 코드 글꼴: AI 화면은 JetBrains Mono, IoT farm.sql은 Pretendard. → 빈칸 `___` 줄 맞춤 때문에 둘 다 JetBrains Mono.
4. 머리 부제 「오늘도 한 단계 성장해봐요 뉴뉴님!」은 세 화면 모두 같은 글이라 그대로 씀(이름 자리인지 본인 확인).
