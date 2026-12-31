#!/bin/sh
# A small copy to look at, with a grey band over its foot: it is no picture anybody can use. $1 the folder of the job · $2 where to · $3 which picture
set -e
"$DOTLINE_FFMPEG" -hide_banner -loglevel error -nostdin -y -i "$1/make/$3/$3.png" -vf "scale=640:-1,drawbox=x=0:y=ih-26:w=iw:h=26:c=0x222222@0.6:t=fill" -frames:v 1 "$2/$3-look.png"
echo "done 1"
