#!/usr/bin/env bash
# 수업 전 기술 점검 원커맨드: npm run preflight
# 교안 3절(사전 준비 체크리스트)의 기술 항목을 자동으로 확인한다.
set -uo pipefail

PROD_URL="https://doctor-green-edu.vercel.app"
FAIL=0
step() { printf "\n\033[1m▶ %s\033[0m\n" "$1"; }
ok()   { printf "  [통과] %s\n" "$1"; }
bad()  { printf "  [실패] %s\n" "$1"; FAIL=1; }

step "1/6 lint"
npm run lint --silent && ok "lint 0건" || bad "lint 실패"

step "2/6 build"
npm run build --silent >/dev/null && ok "빌드 통과" || bad "빌드 실패"

step "3/6 서버 기상청 키 (KMA_SERVICE_KEY): 실제 날씨 응답 확인"
RESP=$(curl -s -m 15 -X POST "$PROD_URL/api/kma" -H 'Content-Type: application/json' -d '{"nx":60,"ny":127}')  # 서울 격자
if echo "$RESP" | grep -q '"source":"KMA"'; then
  ok "실제 기상청 응답 수신: $(echo "$RESP" | head -c 80)…"
else
  bad "실제 날씨 미수신. 서버 키(KMA_SERVICE_KEY)·재배포 확인 필요. 응답: $(echo "$RESP" | head -c 120)"
fi

step "4/6 프로덕션 회귀 (전 STEP)"
npm run test:e2e:prod --silent && ok "프로덕션 회귀 통과 (test:e2e 전체, 서버 검증 시험 3개는 운영에 보내지 않아 뺌)" || bad "프로덕션 회귀 실패"

step "5/6 접근성 (critical/serious 0 기준)"
npm run test:a11y --silent >/dev/null 2>&1 && ok "접근성 통과" || bad "접근성 위반 발생. npm run test:a11y로 상세 확인"

step "6/6 375px 모바일 폭"
npm run test:mobile --silent >/dev/null 2>&1 && ok "375px 통과" || bad "375px 실패. npm run test:mobile로 상세 확인"

printf "\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
if [ "$FAIL" -eq 0 ]; then
  printf "기술 점검 전부 통과. 수업 준비 완료\n"
  printf "   남은 수동 항목(교안 3절): 학생 PC 접속 테스트 · 학생 PC 브라우저 저장(IndexedDB) 점검 · 방 배정표(부록 D) · 견본 키 게시 · 프로젝터 확인\n"
else
  printf "실패 항목이 있습니다. 위 [실패]를 교안 3절·13절 트러블슈팅과 함께 확인하세요.\n"
  exit 1
fi
