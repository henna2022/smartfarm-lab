---
target: docs/manual/사용설명서.html
total_score: 29
max_score: 36
na_heuristics: 
p0_count: 0
p1_count: 4
target_identity: "file:/Users/henna/Desktop/개발/과학관/smartfarm-lab/docs/manual/사용설명서.html"
target_fingerprint: "sha256:44ef1e632445d03e4e4c33cbe13a2f5cbff0341c45f40100388a7a08ab4ae8af"
target_path: /Users/henna/Desktop/개발/과학관/smartfarm-lab/docs/manual/사용설명서.html
timestamp: 2026-09-20T10-30-26Z
slug: docs-manual-html
---
Method: dual-agent (A: design review · B: detector+browser)
## 점수 29/36 (Good, 3번 n/a) · MODE Read
1 가시성2 · 2 일치4 · 3 n/a · 4 일관성3 · 5 오류예방4 · 6 인지2 · 7 유연성3 · 8 심미3 · 9 복구4 · 10 문서4
## 고유성
고유 설계. make_guideline.py:736 "E5E5E5는 흑백에서 거의 안 보여", 분 배분에 실측 근거 첨부.
## 우선 이슈
P1 경고/팁 상자가 색조로만 구분 — A 휘도계산(배경차 1.7%·제목차 2.1%) + B computed style(테두리 0px·::before none·크기굵기 동일) 교차 확정. 내용물이 교안 22쪽 「안전: 물과 전기」.
P1 활동지 혼동행렬 맞힘 #E8F3EC(240.1) vs 틀림 #FBE9E7(236.7) 차 1.3%, 캡션은 "초록 칸/붉은 칸" 지시. make_worksheet.py:397-399.
P1 교안 47쪽 머리글이 46쪽 내내 동일 문자열(make_guideline.py:404-411). § 상호참조라 목차 왕복 3회. 쪽이동 없어 가장 안전한 수정.
P1 사용설명서 .flow-arrow 대비 1.95:1(line 216, 4개) — B 단독.
P2 41쪽 85% 공백(수업후체크 5줄). §12 로 이동 시 부록E만 당겨지고 부록D 40쪽 유지.
P2 STEP 요약 민트 블록이 18/19·23/24쪽에서 분할(deflist tint 가 cantSplit 보호 못 받음). 이 수정만 부록D 이동 → 방배정표 재추출 강제.
## 사소
방배정표 인쇄용 PDF 하단에 "40 / 47" 각인. 사용설명서 날짜 "2026년 8월" 하드코딩 16곳 vs 교안 date.today().
## 오탐 24건
line-length 13(라틴 2자/em 추정, 실측 40.5~73.3자) · nested-cards 10(투명 래퍼) · dark-glow 1(탐지기 자기 오버레이) · ai-color-palette 1(브랜드 민트).
tiny-text 20·undersized 9 는 인쇄 단위 환산 시 8.2~8.9pt 로 정상 범위, 결함 아님.
