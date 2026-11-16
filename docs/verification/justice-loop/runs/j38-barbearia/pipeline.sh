#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/barbearia; N="node /home/ubuntu/lhs/dajago/wt-justice-barbearia/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
echo "=== ROUND 3 (two-key relation lookup) $(date -u +%T)" >> $R/timing.txt
fuser -k -n tcp 4318 >/dev/null 2>&1; sleep 1
rm -f $A/.data/app.sqlite $A/.data/app.sqlite-shm $A/.data/app.sqlite-wal
$N verify ./app > $R/verify5.out 2> $R/verify5.err; mark "verify5 rc=$?"
(nohup $N preview ./app > $R/preview3.out 2> $R/preview3.err < /dev/null &)
for i in $(seq 1 90); do URL=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' $R/preview3.out | head -1); [ -n "$URL" ] && curl -sf -o /dev/null "$URL/" && break; sleep 2; done
echo "URL3 $URL" >> $R/timing.txt; mark "preview3-up"
( $N smoke $R/app --url $URL > $R/smoke3.out 2> $R/smoke3.err; mark "smoke3 rc=$?" ) &
( $N judge $R/app --url $URL --viewports desktop,tablet,mobile,compactMobile > $R/ju3.out 2> $R/ju3.err; mark "judge-url3 rc=$?" ) &
wait
$N verify ./app > $R/verify6.out 2> $R/verify6.err; mark "verify6 rc=$?"
$N judge ./app --business > $R/jb3.out 2> $R/jb3.err; mark "judge-business3 rc=$?"
$N handover ./app > $R/handover3.out 2> $R/handover3.err; mark "handover3 rc=$?"
timeout 200 node /tmp/fail-probe.mjs $URL > $R/probe/fail-probe.log 2>&1; mark "fail-probe rc=$?"
timeout 280 node $R/probe-rubric.mjs $URL > $R/probe/probe2.log 2>&1; mark "probe2 rc=$?"
echo STAGE4_DONE >> $R/timing.txt
