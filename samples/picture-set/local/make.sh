#!/bin/sh
# One picture of a vase in a room, drawn by ffmpeg from plain shapes: no photo, no AI, no file is read.
# $1 where to · $2 which picture · $3 the glaze · $4 the side that stays empty for words (left or right)
# The first try of "window" lets a branch grow into the empty side on purpose, so that the check has something to find. Made again, it stays outside.
set -e
case "$3" in celadon) G=0x8FB3A0 ;; clay) G=0xB5673F ;; indigo) G=0x35506E ;; *) G=0xEDE7DB ;; esac
case "$2" in table) WALL=0xE9E2D6; FLOOR=0xB08A63 ;; window) WALL=0xDCE5E8; FLOOR=0x9C8266 ;; shelf) WALL=0xE4DCD0; FLOOR=0x8A6A4B ;; corner) WALL=0xD9D2C8; FLOOR=0xA79684 ;; *) WALL=0xEFE9DF; FLOOR=0xC2A27C ;; esac
X=780; [ "$4" = right ] && X=180
# the outline of the vase, three pixels at a time: a lip, a narrow neck and a round belly; the right side a little darker
VASE=$(awk -v x="$X" -v g="$G" 'BEGIN { for (y = 186; y < 512; y += 3) {
  if (y < 196) w = 31; else if (y < 262) w = 22 + ((y - 230) / 34) ^ 2 * 5; else { t = (y - 385) / 128; w = 98 * sqrt(1 - (t * t > 0.9 ? 0.9 : t * t)); if (y < 285) w = 27 + (y - 262) * 1.1 > w ? w : 27 + (y - 262) * 1.1 }
  printf "%sdrawbox=x=%d:y=%d:w=%d:h=3:c=%s:t=fill,drawbox=x=%d:y=%d:w=%d:h=3:c=0x000000@0.10:t=fill", (y > 186 ? "," : ""), x + 120 - w, y, 2 * w, g, x + 120 + w * 0.35, y, w * 0.65 } }')
VASE="$VASE,drawbox=x=$((X+58)):y=330:w=9:h=74:c=0xFFFFFF@0.30:t=fill"
EXTRA="null"
case "$2" in
  window) EXTRA="drawbox=x=$((X+70)):y=30:w=190:h=130:c=0xF7FBFC:t=fill,drawbox=x=$((X+160)):y=30:w=8:h=130:c=0xB9C4C8:t=fill"
    [ "${DOTLINE_AGAIN:-1}" = 1 ] && EXTRA="$EXTRA,drawbox=x=400:y=230:w=400:h=12:c=0x5E7A4E:t=fill,drawbox=x=470:y=200:w=60:h=34:c=0x6E8F5A:t=fill" ;;
  shelf) EXTRA="drawbox=x=$((X-20)):y=510:w=290:h=16:c=0x5F4630:t=fill" ;;
  corner) EXTRA="drawbox=x=$((X+250)):y=0:w=4:h=510:c=0xBDB4A8:t=fill" ;;
esac
"$DOTLINE_FFMPEG" -hide_banner -loglevel error -nostdin -y -f lavfi -i "color=c=$WALL:s=1200x675,format=rgb24" -vf "drawbox=x=0:y=510:w=1200:h=165:c=$FLOOR:t=fill,$EXTRA,$VASE" -frames:v 1 "$1/$2.png"
echo "done 1"
