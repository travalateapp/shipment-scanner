#!/bin/sh
# Opens a finished page in a real browser before it is installed: a page that breaks while starting must never reach the phones.
#   tools/page-opens.sh travalbook
set -e; cd "$(dirname "$0")/.."; dir=$(mktemp -d); cp -r "apps/$1/public/." "$dir"
printf '%s' "<script>setTimeout(function(){document.documentElement.setAttribute('data-screens',screensState())},4000)</script>" >> "$dir/index.html"
python3 -m http.server 8123 --bind 127.0.0.1 --directory "$dir" >/dev/null 2>&1 & server=$!
trap 'kill $server' EXIT; sleep 1
state=$("${CHROME:-google-chrome}" --headless=new --no-sandbox --disable-gpu --user-data-dir="$dir/.chrome" --virtual-time-budget=9000 --dump-dom http://127.0.0.1:8123/ 2>/dev/null | grep -o 'data-screens="[^"]*"' | head -1)
[ "$state" = 'data-screens="ok"' ] || { echo "::error::The new $1 page does not open properly: ${state:-no answer}"; exit 1; }
echo "The $1 page opens properly."
