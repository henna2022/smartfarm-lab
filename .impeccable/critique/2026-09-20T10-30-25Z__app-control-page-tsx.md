---
target: app/control/page.tsx
total_score: 28
max_score: 40
na_heuristics: 
p0_count: 5
p1_count: 0
target_identity: "file:/Users/henna/Desktop/개발/과학관/smartfarm-lab/app/control/page.tsx"
target_fingerprint: "sha256:51f51ab0a396b80b563244d479faaf867321d3eb8d37115dc633fe93bdf3c3e0"
target_path: /Users/henna/Desktop/개발/과학관/smartfarm-lab/app/control/page.tsx
timestamp: 2026-09-20T10-30-25Z
slug: app-control-page-tsx
---
Method: dual-agent (A: design review · B: detector+browser)
## 점수 28/40 (Good 하단)
1 가시성3 · 2 일치3 · 3 통제2 · 4 일관성2 · 5 오류예방3 · 6 인지3 · 7 유연성2 · 8 심미3 · 9 복구4 · 10 문서3
## 고유성
동작·카피는 이 교실 전용(진행코드 R07-W1Y1S0C0, wrap=off 근거 주석). 화면 구성은 교체 가능(허브 rounded-3xl+shadow-sm+pill 4장).
## 탐지기 한계
impeccable detect 는 .tsx 를 스캔하지 않음(카나리로 증명). app/ exit 0 = 0개 파일. URL 스캔으로 대체.
## 우선 이슈
P1 STEP 1 탈출로가 {errorMsg &&} 안에만 렌더 — 인증 중단 학생은 errorMsg 를 못 만들어 영구 차단. sensor:2155 패턴 이식.
P1 방 선택 확인 없이 영구 고정(page.tsx:216-219), 경고는 그리드 아래 12px.
P1 실물/체험 완료 기록 미구분(lib/sim.ts:79 active:boolean 만).
P1 text-overflow shared.tsx:733 — DB 테이블명 64px 로 잘림(최대 95px 초과).
P2 first-viewport-column-overflow shared.tsx:189 — 10개 페이지 공유.
P2 STEP 2 세부단계 8개 / 캡스톤 비계 소실(위저드 0·Term 0) / 교사 리더보드 용무 불일치.
P3 tiny-text 11px sensor:2443 외 8곳, line-length 6건.
## 오탐 20건
fadeIn 중 대비 16 · disabled 버튼 4 · 브랜드그린을 cyan 8 · footer를 카드 4. em-dash 클린.
