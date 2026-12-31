#!/bin/sh
# Two rules, read off the file itself: its size, and that nothing stands in the space kept for words (above the floor, on the empty side). $1 the folder of the job · $2 where to · $3 which picture · $4 the empty side
set -e
P="$1/make/$3/$3.png"
SIZE=$("$DOTLINE_FFPROBE" -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x "$P")
[ "$SIZE" = 1200x675 ] && A=true || A=false
AT=40; [ "$4" = right ] && AT=680
S=$("$DOTLINE_FFMPEG" -hide_banner -nostdin -i "$P" -vf "crop=480:420:$AT:40,format=yuv444p,signalstats,metadata=print:file=-" -frames:v 1 -f null - 2>/dev/null)
get() { printf '%s\n' "$S" | sed -n "s/^lavfi.signalstats.$1=//p" | head -1; }
SPREAD=0; for c in Y U V; do hi=$(get ${c}MAX); lo=$(get ${c}MIN); [ -n "$hi" ] && [ -n "$lo" ] || { hi=255; lo=0; }; d=$((hi-lo)); [ "$d" -gt "$SPREAD" ] && SPREAD=$d; done
[ "$SPREAD" -le 6 ] && B=true || B=false
[ "$B" = true ] && SAID="ว่างทั้งช่วง" || SAID="มีบางอย่างอยู่ในที่ว่าง"
printf '{"rules":[{"rule":"ขนาด","ok":%s,"said":"%s"},{"rule":"ที่ว่างสำหรับข้อความ","ok":%s,"said":"%s"}]}\n' "$A" "$(printf %s "$SIZE" | sed 's/x/ × /')" "$B" "$SAID" > "$2/$3.json"
echo "done 1"
