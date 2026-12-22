#!/bin/bash
# prog.sh SLUG list secs
cd /tmp/kit/mc/runs/$1; e=$((SECONDS+$3)); while [ $SECONDS -lt $e ] && [ ! -f rec/$2.done ]; do sleep 2; pgrep -f 'fabric.dli.main=net.fabricmc.loader' >/dev/null || { echo OYUN KAPALI; break; }; done
grep -aE 'REC\] (ERR|DONE|\?)|Unknown|Incorrect|Expected|crash' out.log | cut -c40-230 | sort | uniq -c | tail -12; grep -aE 'REC\] BEGIN' out.log | tail -1 | cut -c40-; [ -f rec/$2.done ] && echo BITTI
