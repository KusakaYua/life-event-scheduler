#!/usr/bin/env bash
# app/icons/*.svg から PNG を書き出す（ホーム画面・古いブラウザ用）。SVG を直したら実行して PNG もコミットする。
# 必要なもの：Microsoft Edge か Google Chrome（ヘッドレスで SVG を描画する）。依存パッケージは入れない。
set -euo pipefail
cd "$(dirname "$0")/.."
BROWSER="${BROWSER:-}"
for c in "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" "/c/Program Files/Google/Chrome/Application/chrome.exe" \
         "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" google-chrome chromium; do
  [ -z "$BROWSER" ] && { [ -x "$c" ] || command -v "$c" >/dev/null 2>&1; } && BROWSER="$c"
done
[ -z "$BROWSER" ] && { echo "Edge か Chrome が見つかりません（BROWSER=パス で指定可）" >&2; exit 1; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
ICONS="$(cd app/icons && pwd -W 2>/dev/null || pwd)"
render() { # $1=元SVG名 $2=サイズ $3=出力名
  printf '<html><body style="margin:0"><img src="file:///%s/%s.svg" width="%s" height="%s" style="display:block"></body></html>' \
    "$ICONS" "$1" "$2" "$2" > "$TMP/r.html"
  "$BROWSER" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --window-size="$2,$2" --screenshot="$TMP/out.png" "file:///$(cd "$TMP" && pwd -W 2>/dev/null || pwd)/r.html" 2>/dev/null
  cp "$TMP/out.png" "app/icons/$3"; echo "app/icons/$3"
}
render icon 180 apple-touch-icon.png
render icon 192 icon-192.png
render icon 512 icon-512.png
render favicon 32 favicon-32.png
