---
target: scripts/make_worksheet.py
total_score: 24
max_score: 36
na_heuristics: 
p0_count: 0
p1_count: 5
target_identity: "file:/Users/henna/Desktop/개발/과학관/smartfarm-lab/scripts/make_worksheet.py"
target_fingerprint: "sha256:7f3f492164be238f0d65353cb3327f17dafd44e368010c8030b3274a67c1e012"
target_path: /Users/henna/Desktop/개발/과학관/smartfarm-lab/scripts/make_worksheet.py
timestamp: 2026-09-22T03-28-14Z
slug: scripts-make-worksheet-py
---
Method: dual-agent (A: design review · B: measured evidence). 잣대: 고등학생이 연필로 막힘없이 채울 수 있는가. MODE Operate.
## 점수 24/36 (Acceptable) · 1 가시2 · 2 현실3 · 3 통제3 · 4 일관2 · 5 예방2 · 6 인지3 · 7 유연3 · 8 미니멀3 · 9 n/a · 10 도움3
## 우선 이슈
P1 표 11개 칸 너비 전부 등분(tblGrid 미설정, make_worksheet.py:300-303) — 결합 규칙 칸 10→5.7cm. 지정 합 17.4~17.6cm > 본문 17.0cm. A·B 교차.
P1 답 누출: 활동 2 제목 「(전이학습)」 + 같은 쪽 「이 방식의 이름: ___」(B). 인증키 값을 종이에 쓰게 함(L363).
P1 순환도 쓰기 칸 12.3×3.36mm, 글자 3.36pt(loop.png 10cm 배치).
P1 흑백 복사: 혼동행렬 음영 E8F3EC 잉크 6.3% → 92% 문턱에서 흰색. 1차 수정이 복사기에선 성립하지 않음. 낱말 풀이·한 걸음 더 띠도 사라짐.
P1 검증 정확도·홀드아웃 정확도 혼용(p3 두 열 vs p4 「검증(홀드아웃)」), loss·GPIO·라벨 풀이 없음.
P2 빈칸이 이름표와 다른 줄로 떨어짐 10곳, 11쪽 80% 빔, 「이번 활동에서 하는 일」 8.5pt 회색, hold.png 과대, rule.png 가 표 괘선을 가림.
