#!/usr/bin/env bash
# 배포 꾸러미(경기공유학교) 00~11 을 저장소 원본에서 한 번에 다시 만든다.
#
#   scripts/make_bundle.sh <꾸러미 폴더> [--no-backup] [--allow-dirty]
#
# 꾸러미 폴더는 미리 있어야 하고, 맨 위에는 아래 꾸러미 이름(00~11)만 있어야 한다(빈 폴더는 됨).
# 다른 것(「05_… 2.pdf」 같은 iCloud 충돌 사본 포함)이 있으면 백업·복사 전에 멈춘다.
# docs·deck 에 커밋 안 된 변경이 있어도 멈춘다. 그대로 넣으려면 --allow-dirty.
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
#   (deck/README.md 는 교사용 판이다. 수정 이력·개발 메모가 들어가면 멈춘다)
#   07_수업대본.docx                 ← docs/스마트팜실습실_수업대본.md            (make_daebon_docx.py, 낱말 대조)
#   08_수업중_1분_문제해결카드.pdf    ← docs/delivery/08_수업중_1분_문제해결카드.md (make_docpdf.mjs)
#   09_딸기익음_사진(예비).pdf        ← docs/스마트팜실습실_딸기익음_사진.pdf (모종에 없는 익음 단계용 예비)
#   10_바뀐 점 한눈에(9월판 대비).pdf ← docs/스마트팜실습실_바뀐점_한눈에.pdf (원본 docs/delivery/10_…html, make_manual.mjs)
#   11_웹 페이지 지도.pdf           ← docs/스마트팜실습실_웹페이지_지도.pdf (원본 docs/delivery/11_…html, make_manual.mjs)
#
# 01~05·09~11 PDF 는 여기서 다시 만들지 않고 복사만 한다. 원본을 고쳤으면 docs/README.md 의
# 생성 명령으로 docs/ 의 PDF 부터 다시 만든 뒤 이 스크립트를 돌린다.
# 생성물(00·07·08)은 임시 폴더에 먼저 만들어, 생성이 실패하면 꾸러미는 건드리지 않는다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${PYTHON:-python3}"
BACKUP=1
DIRTY_OK=0
DEST=""
for a in "$@"; do
  case "$a" in
    --no-backup) BACKUP=0 ;;
    --allow-dirty) DIRTY_OK=1 ;;
    -*) echo "모르는 옵션: $a" >&2; exit 2 ;;
    *) [ -z "$DEST" ] || { echo "꾸러미 폴더는 하나만 줍니다." >&2; exit 2; }; DEST="$a" ;;
  esac
done
die() { echo "멈춤: $*" >&2; exit 1; }
[ -n "$DEST" ] || die "사용법: scripts/make_bundle.sh <꾸러미 폴더> [--no-backup] [--allow-dirty]"
[ -d "$DEST" ] || die "꾸러미 폴더가 없습니다: $DEST (새로 만들 때는 빈 폴더를 먼저 만듭니다)"
DEST="$(cd "$DEST" && pwd -P)"
case "$DEST/" in "$(cd "$ROOT" && pwd -P)/"*) die "꾸러미 폴더가 저장소 안입니다: $DEST" ;; esac
# 꾸러미 이름|원본(저장소 기준). 복사만 하는 것들.
COPIES="01_사용설명서(교사용).pdf|docs/스마트팜실습실_사용설명서.pdf
02_수업교안(상세).pdf|docs/스마트팜실습실_수업_가이드라인.pdf
03_활동지(학생배부용).pdf|docs/스마트팜실습실_활동지.pdf
04_활동지_답지(교사용).pdf|docs/스마트팜실습실_활동지_답지.pdf
05_방배정표(인쇄용).pdf|docs/스마트팜실습실_방배정표_인쇄용.pdf
09_딸기익음_사진(예비).pdf|docs/스마트팜실습실_딸기익음_사진.pdf
10_바뀐 점 한눈에(9월판 대비).pdf|docs/스마트팜실습실_바뀐점_한눈에.pdf
11_웹 페이지 지도.pdf|docs/스마트팜실습실_웹페이지_지도.pdf"
DOC00="docs/delivery/00_먼저 읽어주세요.md"
DOC08="docs/delivery/08_수업중_1분_문제해결카드.md"
DAEBON="docs/스마트팜실습실_수업대본.md"
GENERATED="00_먼저 읽어주세요.pdf
07_수업대본.docx
08_수업중_1분_문제해결카드.pdf"

# 맨 위 이름 대조는 덮어쓰기 전에 한다(-ef 는 한글 NFC·NFD 차이를 같은 파일로 본다).
odd=""
for e in "$DEST"/* "$DEST"/.[!.]*; do
  [ -e "$e" ] || continue
  [ "$(basename "$e")" = .DS_Store ] && continue
  known=0
  while IFS='|' read -r name _; do if [ "$e" -ef "$DEST/$name" ]; then known=1; fi; done <<< "$COPIES
$GENERATED
06_수업슬라이드"
  [ "$known" = 1 ] || odd="$odd\n  $(basename "$e")"
done
[ -z "$odd" ] || die "꾸러미 이름이 아닌 것이 들어 있습니다(옮기거나 지운 뒤 다시):$(printf '%b' "$odd")"

cd "$ROOT"
while IFS='|' read -r _ src; do [ -f "$src" ] || die "원본이 없습니다: $src"; done <<< "$COPIES"
for src in "$DOC00" "$DOC08" "$DAEBON"; do [ -f "$src" ] || die "원본이 없습니다: $src"; done
[ -f deck/index.html ] || die "deck/index.html 이 없습니다"
conflict="$(find deck docs/delivery -name '* [0-9].*' -o -name '* [0-9]' | head -5)"
[ -z "$conflict" ] || die "iCloud 충돌 사본이 있습니다(정리 뒤 다시):
$conflict"

echo "▶ 원본: $(git rev-parse --short HEAD 2>/dev/null || echo '?') ($ROOT)"
dirty="$(git status --porcelain -- docs deck 2>/dev/null || true)"
if [ -n "$dirty" ]; then
  [ "$DIRTY_OK" = 1 ] || die "docs·deck 에 커밋 안 된 변경이 있습니다(커밋한 뒤 다시, 그대로 넣으려면 --allow-dirty):
$dirty"
  printf '  주의: 커밋 안 된 원본 변경이 그대로 들어갑니다(--allow-dirty):\n%s\n' "$dirty"
fi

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
devword="$(grep -nE 'Codex|gpt-|수정 이력|_sections|docs/|`deck` 폴더' deck/README.md || true)"
[ -z "$devword" ] || die "deck/README.md(꾸러미 06 에 그대로 들어감)에 개발 메모가 있습니다:
$devword"
echo "▶ 생성: 00·08 PDF, 07 docx (임시 폴더)"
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
rsync -a --delete --delete-excluded --exclude _sections --exclude .DS_Store deck/ "$SLIDES/"

echo "▶ 검사"
fail=0
same() { if cmp -s "$1" "$2"; then echo "  같음  $3"; else echo "  다름  $3"; fail=1; fi; }
while IFS='|' read -r name src; do same "$src" "$DEST/$name" "$name ← $src"; done <<< "$COPIES"
while read -r name; do same "$TMP/$name" "$DEST/$name" "$name ← 생성"; done <<< "$GENERATED"
if d="$(diff -rq -x _sections -x .DS_Store deck "$SLIDES")" && [ ! -e "$SLIDES/_sections" ]; then
  echo "  같음  06_수업슬라이드/ ← deck/ ($(find "$SLIDES" -type f | wc -l | tr -d ' ')개 파일, _sections 없음)"
else
  echo "  다름  06_수업슬라이드/ ← deck/"; echo "$d"; [ ! -e "$SLIDES/_sections" ] || echo "  _sections/ 가 남아 있음"; fail=1
fi
for f in "$DEST"/[01][0-9]_*.pdf; do
  echo "  $(pdfinfo "$f" 2>/dev/null | awk '/^Pages:/{print $2}')쪽  $(basename "$f")"
done
[ "$fail" = 0 ] || { echo "▶ 실패: 위 「다름」을 확인하세요." >&2; exit 1; }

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
