#!/bin/bash
# start.sh SLUG W H [fps] [extra]: start detached, wait until READY
cd /tmp/kit/mc; mkdir -p runs/$1/rec; [ -f runs/$1/options.txt ] || cp opt.txt runs/$1/options.txt; rm -f runs/$1/saves/film/session.lock
setsid nohup ./go2.sh $1 $2 $3 9$((RANDOM%8+1)) ${4:-30} $5 >/dev/null 2>&1 < /dev/null &
for i in $(seq 85); do sleep 2; grep -qaE 'BUILD FAILED|READY|crash report' runs/$1/out.log 2>/dev/null && [ $i -gt 6 ] && break; done
grep -aE 'REC\]|went wrong|Mod resolution|Crash|Caused by|requires' runs/$1/out.log | cut -c1-230 | tail -${6:-8}
