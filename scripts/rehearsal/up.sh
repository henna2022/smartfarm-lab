#!/bin/bash
# 로컬 DB → Next(차단기 포함) → 가짜 키트 차례로 띄우고, 이 스크립트를 끝내면(TERM) 셋을 함께 내린다. 먼저 npm run build.
#   켜진 PID 만 다룬다. 포트가 이미 쓰이면 남의 서버일 수 있으므로 멈춘다.
set -eu
cd "$(dirname "$0")/../.."
: "${GUARD_LOG:?}"
for p in 4310 4311; do if lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1; then echo "포트 $p 를 이미 쓰고 있다"; exit 1; fi; done
: > "$GUARD_LOG"
D=$(dirname "$GUARD_LOG")
node scripts/rehearsal/db.mjs > "$D/db.log" 2>&1 & A=$!
NODE_OPTIONS="--require $PWD/scripts/rehearsal/guard.cjs" node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 4310 > "$D/next.log" 2>&1 & B=$!
K=
trap 'kill $K $B $A 2>/dev/null; wait; exit 0' TERM INT
until curl -sf http://127.0.0.1:4311/__stats >/dev/null && curl -sf http://127.0.0.1:4310/k/hana >/dev/null; do kill -0 $A && kill -0 $B; sleep 0.3; done
node scripts/rehearsal/kits.mjs > "$D/kits.log" 2>&1 & K=$!
echo "준비됨 db=$A next=$B kits=$K"
wait
