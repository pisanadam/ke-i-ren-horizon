#!/bin/bash
p=$(pgrep -f 'fabric.dli.main=net.fabricmc.loader'); [ -n "$p" ] && kill $p; for i in 1 2 3 4 5 6 7 8; do pgrep -f 'fabric.dli.main=net.fabricmc.loader' >/dev/null || break; sleep 1; done; pgrep -f 'fabric.dli.main=net.fabricmc.loader' | xargs -r kill -9; sleep 2; echo stopped
