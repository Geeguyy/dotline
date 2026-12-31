# The frames of one shot as a clip.  shot.sh <work> <out> <shot> <seconds of the whole clip>
set -eu
"$TOUCHSTONE_FFMPEG" -hide_banner -loglevel error -nostdin -y -framerate "36/$4" -i "$1/frames/$3/%d.png" \
  -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -movflags +faststart -map_metadata -1 -fflags +bitexact "$2/$3.mp4"
echo "done 1"
