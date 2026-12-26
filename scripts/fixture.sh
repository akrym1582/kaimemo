#!/usr/bin/env bash
set -euo pipefail
# Synthetic Japanese text fixture. No photograph or real receipt is needed.
convert -size 910x1150 xc:white -fill '#111111' -font /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc -pointsize 56 \
 -annotate +70+110 'みどりマート' \
 -annotate +70+222 '2026/12/26 09:32' \
 -annotate +70+338 '牛乳500ml2個400円' \
 -annotate +70+448 '値引20円' \
 -annotate +70+558 '内税8%' \
 -annotate +70+668 '洗剤1個200円' \
 -annotate +70+778 '外税10%' \
 -annotate +70+888 '合計600円' \
 -annotate +70+1020 '会員番号 000000' \
 -strip -depth 8 fixtures/Receipt.png
