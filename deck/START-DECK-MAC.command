#!/bin/bash
cd "$(dirname "$0")"
[ -f index.html ] || { echo "index.html not found"; read -n1 -s; exit 1; }
PY=$(command -v python3 || command -v python)
[ -n "$PY" ] || { echo "Python not installed. Double-click index.html instead (presenter view needs Python)."; read -n1 -s; exit 1; }
echo ""
echo "  Smart Farm Lab Deck"
echo "  F11 fullscreen / Right,Space next / Left prev / ESC close video"
echo "  Press Ctrl+C here after the class."
echo ""
( sleep 2; open "http://localhost:8800/" ) &
"$PY" -m http.server 8800 --bind 127.0.0.1 >/dev/null 2>&1
