#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# flash_edu.sh — 수업용 간이 스마트팜 키트 16대 일괄 플래시 (macOS)
#
# 사용법 (doctor-green-edu/firmware 에서 실행):
#   ./scripts/flash_edu.sh          # 1번부터 시작
#   ./scripts/flash_edu.sh 7        # 7번부터 시작 (중간 재개)
#   ./scripts/flash_edu.sh 7 12     # 7번~12번만
#   (어느 위치에서 호출해도 스크립트가 firmware/ 를 스스로 찾아 동작)
#
# 흐름: 보드 1대를 USB에 꽂는다 → Enter → 포트 자동 감지 →
#       pio run -e eduNN -t upload → 성공하면 LCD에 "esp32-NN" 표시됨 →
#       스티커 붙이고 뽑은 뒤 다음 번호로.
#
# 사전 조건: firmware/include/config_edu.h 에 WiFi·교육용 Supabase 값 채워져 있을 것.
# ─────────────────────────────────────────────────────────────
set -u

FIRST="${1:-1}"
LAST="${2:-16}"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# pio 실행 파일 찾기 (PATH → PlatformIO 기본 설치 위치)
if command -v pio >/dev/null 2>&1; then
  PIO=pio
elif [ -x "$HOME/.platformio/penv/bin/pio" ]; then
  PIO="$HOME/.platformio/penv/bin/pio"
else
  echo "오류: pio(PlatformIO CLI)를 찾을 수 없습니다."
  echo "VSCode PlatformIO 확장을 설치했거나, 'pipx install platformio' 후 다시 실행하세요."
  exit 1
fi

# ESP32로 보이는 시리얼 포트 목록 (macOS)
list_ports() {
  ls /dev/cu.usbserial* /dev/cu.wchusbserial* /dev/cu.SLAB* /dev/cu.usbmodem* 2>/dev/null
}

# 포트가 잡힐 때까지 대기 (최대 30초)
wait_for_port() {
  local waited=0
  while [ "$waited" -lt 30 ]; do
    local ports
    ports=$(list_ports)
    if [ -n "$ports" ]; then
      echo "$ports"
      return 0
    fi
    sleep 1
    waited=$((waited + 1))
  done
  return 1
}

if ! [[ "$FIRST" =~ ^[0-9]+$ ]] || ! [[ "$LAST" =~ ^[0-9]+$ ]] || \
   [ "$FIRST" -lt 1 ] || [ "$LAST" -gt 16 ] || [ "$FIRST" -gt "$LAST" ]; then
  echo "사용법: $0 [시작번호 1-16] [끝번호 1-16]"
  exit 1
fi

if ! grep -q "SUPABASE_URL" "$REPO_DIR/include/config_edu.h" 2>/dev/null; then
  echo "오류: include/config_edu.h 가 없습니다."
  echo "include/config_edu.example.h 를 복사해 값을 채운 뒤 다시 실행하세요."
  exit 1
fi
if grep -q "xxxxxxxxxxxx.supabase.co\|YOUR_CLASSROOM_WIFI" "$REPO_DIR/include/config_edu.h"; then
  echo "경고: include/config_edu.h 에 아직 자리표시자 값이 남아 있습니다."
  read -r -p "그래도 계속할까요? [y/N] " yn
  [ "$yn" = "y" ] || [ "$yn" = "Y" ] || exit 1
fi

echo "════════════════════════════════════════════"
echo " 간이 스마트팜 키트 일괄 플래시: ${FIRST}번 → ${LAST}번"
echo " (중단: Ctrl+C / 나중에 '$0 N' 으로 재개)"
echo "════════════════════════════════════════════"

N="$FIRST"
while [ "$N" -le "$LAST" ]; do
  NN=$(printf "%02d" "$N")
  ENV="edu${NN}"
  echo
  echo "──── ${N}번 보드 (device_id: esp32-${NN}) ────"
  read -r -p "▶ ${N}번 보드를 USB에 연결하고 Enter (건너뛰기: s + Enter): " ans
  if [ "${ans:-}" = "s" ] || [ "${ans:-}" = "S" ]; then
    echo "  ${N}번 건너뜀."
    N=$((N + 1))
    continue
  fi

  echo "  시리얼 포트 감지 중..."
  PORTS=$(wait_for_port)
  if [ -z "${PORTS:-}" ]; then
    echo "  포트를 찾지 못했습니다 (30초 초과)."
    echo "  → 데이터 케이블인지, CH340/CP210x 드라이버가 설치됐는지 확인:"
    echo "    docs/edu-provisioning.md ① 참고"
    read -r -p "  다시 시도할까요? [Y/n] " retry
    if [ "${retry:-Y}" = "n" ] || [ "${retry:-Y}" = "N" ]; then
      N=$((N + 1))   # 이 번호는 포기하고 다음 번호로
    fi
    continue         # (기본) 같은 번호로 재시도
  fi

  PORT_COUNT=$(echo "$PORTS" | wc -l | tr -d ' ')
  PORT=$(echo "$PORTS" | head -n 1)
  if [ "$PORT_COUNT" -gt 1 ]; then
    echo "  포트가 ${PORT_COUNT}개 감지됐습니다. 보드는 한 번에 1대만 꽂아 주세요:"
    echo "$PORTS" | sed 's/^/    /'
    read -r -p "  첫 번째 포트(${PORT})로 진행할까요? [y/N] " yn
    [ "$yn" = "y" ] || [ "$yn" = "Y" ] || continue
  fi

  echo "  포트: $PORT → '${ENV}' 업로드 시작"
  if (cd "$REPO_DIR" && "$PIO" run -e "$ENV" -t upload --upload-port "$PORT"); then
    echo
    echo "  ✔ ${N}번 완료! LCD 1행에 'esp32-${NN}' 가 몇 초간 표시됩니다."
    echo "    스티커('esp32-${NN}')를 붙이고 보드를 뽑아 주세요."
    N=$((N + 1))
  else
    echo
    echo "  ✘ ${N}번 업로드 실패."
    read -r -p "  같은 번호로 재시도할까요? [Y/n] " retry
    if [ "${retry:-Y}" = "n" ] || [ "${retry:-Y}" = "N" ]; then
      N=$((N + 1))
    fi
  fi
done

echo
echo "════════════════════════════════════════════"
echo " 완료: ${FIRST}~${LAST}번 처리 끝."
echo " 다음 단계: docs/edu-provisioning.md ③ 라벨링·매핑표 확인"
echo "════════════════════════════════════════════"
