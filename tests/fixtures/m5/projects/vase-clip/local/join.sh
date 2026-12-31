# The three shots, one after another, as one clip. Nothing is made anew: the pictures are taken over as they are.  join.sh <work> <out>
set -eu
for shot in around neck away; do echo "file '$1/shots/$shot/$shot.mp4'"; done > "$2/list.txt"
"$TOUCHSTONE_FFMPEG" -hide_banner -loglevel error -nostdin -y -f concat -safe 0 -i "$2/list.txt" -c copy -movflags +faststart -map_metadata -1 -fflags +bitexact "$2/vase.mp4"
echo "done 1"
