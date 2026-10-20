#!/usr/bin/env bash
# 배포 꾸러미(경기공유학교) 00~09 를 저장소 원본에서 한 번에 다시 만든다.
#
#   scripts/make_bundle.sh <꾸러미 폴더> [--no-backup]
#
# 꾸러미 폴더는 미리 있어야 하고, 맨 위에는 00~09 로 시작하는 꾸러미 파일만 있어야 한다(빈 폴더는 됨).
# 덮어쓰기 전에 상위 폴더의 _백업/ 아래 「<폴더>_날짜-시각」으로 통째 복사해 둔다. 성공하면 지워도 된다.
# --no-backup 은 시험 빌드(빈 폴더·스크래치 폴더)에만 쓴다. 실제 꾸러미 폴더에 쓰면 중간에 실패했을 때
# 되돌릴 곳이 없다.
# 폴더 이름이 「…_YYYY-MM-DD」로 끝나면, 성공한 뒤 오늘 날짜로 이름을 바꾼다(안 파일의 판과 이름을 맞춤).
#
# 꾸러미 ← 원본
#   00_먼저 읽어주세요.pdf          ← docs/delivery/00_먼저 읽어주세요.md       (make_docpdf.mjs)
#   01_사용설명서(교사용).pdf        ← docs/스마트팜실습실_사용설명서.pdf
#   02_수업교안(상세).pdf            ← docs/스마트팜실습실_수업_가이드라인.pdf
#   03_활동지(학생배부용).pdf        ← docs/스마트팜실습실_활동지.pdf
#   04_활동지_답지(교사용).pdf       ← docs/스마트팜실습실_활동지_답지.pdf
#   05_방배정표(인쇄용).pdf          ← docs/스마트팜실습실_방배정표_인쇄용.pdf
#   06_수업슬라이드/                 ← deck/ (_sections 빼고 그대로, 원본에 없는 파일·_sections 는 지움)
#   06_수업슬라이드/README.md        ← deck/README.md 의 「## 6-a」 앞까지(교사용 판, 수정 이력·개발 메모 뺌)
#   07_수업대본.docx                 ← docs/스마트팜실습실_수업대본.md            (make_daebon_docx.py, 낱말 대조)
#   08_수업중_1분_문제해결카드.pdf    ← docs/delivery/08_수업중_1분_문제해결카드.md (make_docpdf.mjs)
#   09_딸기익음_사진(3시간판).pdf     ← docs/스마트팜실습실_딸기익음_사진.pdf
#
# 01~05·09 PDF 는 여기서 다시 만들지 않고 복사만 한다. 원본을 고쳤으면 docs/README.md 의
# 생성 명령으로 docs/ 의 PDF 부터 다시 만든 뒤 이 스크립트를 돌린다.
# 생성물(00·07·08)은 임시 폴더에 먼저 만들어, 생성이 실패하면 꾸러미는 건드리지 않는다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${PYTHON:-python3}"
BACKUP=1
DEST=""
for a in "$@"; do
  case "$a" in
    --no-backup) BACKUP=0 ;;
    -*) echo "모르는 옵션: $a" >&2; exit 2 ;;
    *) [ -z "$DEST" ] || { echo "꾸러미 폴더는 하나만 줍니다." >&2; exit 2; }; DEST="$a" ;;
  esac
done
die() { echo "멈춤: $*" >&2; exit 1; }
[ -n "$DEST" ] || die "사용법: scripts/make_bundle.sh <꾸러미 폴더> [--no-backup]"
[ -d "$DEST" ] || die "꾸러미 폴더가 없습니다: $DEST (새로 만들 때는 빈 폴더를 먼저 만듭니다)"
DEST="$(cd "$DEST" && pwd -P)"
case "$DEST/" in "$(cd "$ROOT" && pwd -P)/"*) die "꾸러미 폴더가 저장소 안입니다: $DEST" ;; esac
odd=""
for e in "$DEST"/* "$DEST"/.[!.]*; do
  [ -e "$e" ] || continue
  case "$(basename "$e")" in 0[0-9]_*|.DS_Store) ;; *) odd="$odd\n  $(basename "$e")" ;; esac
done
[ -z "$odd" ] || die "꾸러미가 아닌 것이 들어 있습니다(00~09 로 시작하지 않음):$(printf '%b' "$odd")"

# 꾸러미 이름|원본(저장소 기준). 복사만 하는 것들.
COPIES="01_사용설명서(교사용).pdf|docs/스마트팜실습실_사용설명서.pdf
02_수업교안(상세).pdf|docs/스마트팜실습실_수업_가이드라인.pdf
03_활동지(학생배부용).pdf|docs/스마트팜실습실_활동지.pdf
04_활동지_답지(교사용).pdf|docs/스마트팜실습실_활동지_답지.pdf
05_방배정표(인쇄용).pdf|docs/스마트팜실습실_방배정표_인쇄용.pdf
09_딸기익음_사진(3시간판).pdf|docs/스마트팜실습실_딸기익음_사진.pdf"
DOC00="docs/delivery/00_먼저 읽어주세요.md"
DOC08="docs/delivery/08_수업중_1분_문제해결카드.md"
DAEBON="docs/스마트팜실습실_수업대본.md"
GENERATED="00_먼저 읽어주세요.pdf
07_수업대본.docx
08_수업중_1분_문제해결카드.pdf"

cd "$ROOT"
while IFS='|' read -r _ src; do [ -f "$src" ] || die "원본이 없습니다: $src"; done <<< "$COPIES"
for src in "$DOC00" "$DOC08" "$DAEBON"; do [ -f "$src" ] || die "원본이 없습니다: $src"; done
[ -f deck/index.html ] || die "deck/index.html 이 없습니다"
conflict="$(find deck docs/delivery -name '* [0-9].*' -o -name '* [0-9]' | head -5)"
[ -z "$conflict" ] || die "iCloud 충돌 사본이 있습니다(정리 뒤 다시):
$conflict"

echo "▶ 원본: $(git rev-parse --short HEAD 2>/dev/null || echo '?') ($ROOT)"
dirty="$(git status --porcelain -- docs deck 2>/dev/null || true)"
[ -z "$dirty" ] || printf '  주의: 커밋 안 된 원본 변경이 그대로 들어갑니다:\n%s\n' "$dirty"

TMP="$(mktemp -d)"
touched=0; bk=""
cleanup() {
  local s=$?
  rm -rf "$TMP"
  if [ "$s" != 0 ] && [ "$touched" = 1 ]; then
    echo "멈춤: 꾸러미가 반쯤 바뀌었거나 원본과 다릅니다: $DEST" >&2
    if [ -n "$bk" ]; then echo "  되돌리기: rsync -a --delete \"$bk/\" \"$DEST/\"" >&2
    else echo "  백업 없음(--no-backup). 꾸러미를 원본에서 다시 만듭니다." >&2; fi
  fi
}
trap cleanup EXIT
echo "▶ 생성: 00·08 PDF, 07 docx, 06 README (임시 폴더)"
grep -q '^## 6-a' deck/README.md || die "deck/README.md 에 「## 6-a」 머리글이 없어 06 교사용 README 를 자를 수 없습니다"
awk '/^## 6-a/{exit} /^\*\*덱 원본 주의\*\*/{next} {print}' deck/README.md \
  | sed 's/`deck` 폴더를 통째로/`06_수업슬라이드` 폴더를 통째로/' > "$TMP/06_README.md"
devword="$(grep -nE 'Codex|gpt-|수정 이력|_sections|docs/|`deck` 폴더' "$TMP/06_README.md" || true)"
[ -z "$devword" ] || die "06 교사용 README 에 개발 메모가 남았습니다(deck/README.md 1~6절 확인):
$devword"
node scripts/make_docpdf.mjs "$DOC00" "$TMP/00_먼저 읽어주세요.pdf"
node scripts/make_docpdf.mjs "$DOC08" "$TMP/08_수업중_1분_문제해결카드.pdf"
"$PY" scripts/make_daebon_docx.py --src "$DAEBON" --out "$TMP/07_수업대본.docx" \
  || die "07 수업대본 대조 실패(빠진 낱말·표 수 위 출력 참고)"

if [ "$BACKUP" = 1 ] && [ -n "$(ls -A "$DEST")" ]; then
  mkdir -p "$(dirname "$DEST")/_백업"
  bk="$(dirname "$DEST")/_백업/$(basename "$DEST")_$(date +%Y%m%d-%H%M%S)"
  cp -R "$DEST" "$bk"
  echo "▶ 백업: $bk (성공하면 지워도 됩니다)"
fi
touched=1

echo "▶ 복사: $DEST"
while IFS='|' read -r name src; do cp "$src" "$DEST/$name"; done <<< "$COPIES"
while read -r name; do cp "$TMP/$name" "$DEST/$name"; done <<< "$GENERATED"
SLIDES="$DEST/06_수업슬라이드"
if [ -d "$SLIDES" ]; then
  gone="$(diff -rq -x _sections -x .DS_Store deck "$SLIDES" | grep -F "Only in $SLIDES" || true)"
  [ ! -e "$SLIDES/_sections" ] || gone="$gone${gone:+
}_sections/"
  [ -z "$gone" ] || printf '  06 에서 지움(덱 원본에 없음):\n%s\n' "$gone"
fi
mkdir -p "$SLIDES"
rsync -a --delete --delete-excluded --exclude _sections --exclude .DS_Store --exclude README.md deck/ "$SLIDES/"
cp "$TMP/06_README.md" "$SLIDES/README.md"

echo "▶ 검사"
fail=0
same() { if cmp -s "$1" "$2"; then echo "  같음  $3"; else echo "  다름  $3"; fail=1; fi; }
while IFS='|' read -r name src; do same "$src" "$DEST/$name" "$name ← $src"; done <<< "$COPIES"
while read -r name; do same "$TMP/$name" "$DEST/$name" "$name ← 생성"; done <<< "$GENERATED"
if d="$(diff -rq -x _sections -x .DS_Store -x README.md deck "$SLIDES")" && [ ! -e "$SLIDES/_sections" ]; then
  echo "  같음  06_수업슬라이드/ ← deck/ ($(find "$SLIDES" -type f | wc -l | tr -d ' ')개 파일, _sections 없음)"
else
  echo "  다름  06_수업슬라이드/ ← deck/"; echo "$d"; [ ! -e "$SLIDES/_sections" ] || echo "  _sections/ 가 남아 있음"; fail=1
fi
same "$TMP/06_README.md" "$SLIDES/README.md" "06_수업슬라이드/README.md ← deck/README.md 1~6절"
for f in "$DEST"/0*.pdf; do
  echo "  $(pdfinfo "$f" 2>/dev/null | awk '/^Pages:/{print $2}')쪽  $(basename "$f")"
done
for e in "$DEST"/0*; do
  known=0
  while IFS='|' read -r name _; do if [ "$e" -ef "$DEST/$name" ]; then known=1; fi; done <<< "$COPIES
$GENERATED
06_수업슬라이드"
  [ "$known" = 1 ] || { echo "  원본 없음(지우지 않음, 옮기거나 지운 뒤 다시)  $(basename "$e")"; fail=1; }
done
[ "$fail" = 0 ] || { echo "▶ 실패: 위 「다름」·「원본 없음」을 확인하세요." >&2; exit 1; }

# 폴더 이름의 날짜를 오늘(안 파일의 판)로 맞춘다. 같은 이름이 이미 있으면 바꾸지 않는다.
today="$(date +%Y-%m-%d)"
name="$(basename "$DEST")"
if [[ "$name" =~ ^(.*_)[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [ "$name" != "${BASH_REMATCH[1]}$today" ]; then
  new="$(dirname "$DEST")/${BASH_REMATCH[1]}$today"
  if [ -e "$new" ]; then
    echo "  주의: $new 가 이미 있어 폴더 이름을 바꾸지 않았습니다($name 그대로)."
  else
    mv "$DEST" "$new"; DEST="$new"
    echo "▶ 폴더 이름: $name → $(basename "$new")"
  fi
fi
echo "▶ 끝: 꾸러미가 원본과 같습니다: $DEST"
