#!/bin/bash
# go2.sh SLUG W H DISPLAY [fps] [extramods]
cd "$(dirname "$0")"; mkdir -p runs/$1/rec
Xvfb :$4 -screen 0 1920x1440x24 +extension GLX +render -noreset >/dev/null 2>&1 & X=$!
sleep 1; export DISPLAY=:$4 ALSOFT_DRIVERS=null LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe LP_NATIVE_VECTOR_WIDTH=256
$(cat gpath) runClient --console=plain -Pw=$2 -Ph=$3 -Pfps=${5:-30} -Pmod=$1${6:+,$6} -Prd=runs/$1 > runs/$1/out.log 2>&1
kill $X
