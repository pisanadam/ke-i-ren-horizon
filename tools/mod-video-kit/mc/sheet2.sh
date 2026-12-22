#!/bin/bash
# sheet.sh out cols everyN clips...
cd /tmp/kit/mc/runs/$1; shift; o=$1; c=$2; n=$3; shift 3; rm -rf sh_$o; mkdir sh_$o; for k in "$@"; do ffmpeg -y -v error -i rec/$k.mp4 -vf "select='not(mod(n,$n))',scale=480:-2,drawtext=text='$k %{n}':fontsize=20:box=1:x=4:y=4" -vsync 0 sh_$o/${k}_%03d.png & done; wait
montage sh_$o/*.png -tile ${c}x -geometry +2+2 $o.png 2>/dev/null || ffmpeg -y -v error -pattern_type glob -i "sh_$o/*.png" -vf "tile=${c}x8:padding=2" -frames:v 1 $o.png
