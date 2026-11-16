#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/rdw17; N="node /home/ubuntu/lhs/dajago/wt-justice-rdw/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
python3 $R/review-shards.py $A/industry/fixture-review --patch-plan > $R/review-shards.out 2>&1; mark "review-script-c rc=$?"
$N fixtures ./app --review --split > $R/freview4.out 2> $R/freview4.err; mark "fixtures-review4 rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review > $R/review-shards2.out 2>&1; mark "review-script-d rc=$?"
$N fixtures ./app --apply --reviewed > $R/fxr2.out 2> $R/fxr2.err; mark "fixtures-reviewed2 rc=$?"
$N verify ./app > $R/verify2.out 2> $R/verify2.err; mark "verify2 rc=$?"
rm -f $A/.data/app.sqlite $A/.data/app.sqlite-shm $A/.data/app.sqlite-wal
(nohup $N preview ./app > $R/preview.out 2> $R/preview.err < /dev/null &)
for i in $(seq 1 90); do URL=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' $R/preview.out | head -1); [ -n "$URL" ] && curl -sf -o /dev/null "$URL/login" && break; sleep 2; done
echo "URL $URL" >> $R/timing.txt; mark "preview-up"
( $N smoke $R/app --url $URL > $R/smoke.out 2> $R/smoke.err; mark "smoke rc=$?" ) &
( $N judge $R/app --url $URL --viewports desktop,tablet,mobile,compactMobile > $R/ju.out 2> $R/ju.err; mark "judge-url rc=$?" ) &
wait
timeout 280 node $R/probe-rubric.mjs $URL > $R/probe/probe.log 2>&1; mark "probe rc=$?"
echo STAGE3_DONE >> $R/timing.txt
