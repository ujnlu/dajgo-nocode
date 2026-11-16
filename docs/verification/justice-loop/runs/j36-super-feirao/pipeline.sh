#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/feirao; N="node /home/ubuntu/lhs/dajago/wt-justice-feirao/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
echo "=== ROUND 12 (hero title break-words) $(date -u +%T)" >> $R/timing.txt
fuser -k -n tcp 4335 >/dev/null 2>&1; sleep 1
$N redomain ./app --stdin --allow-trpc-only-api < $R/payload.json > $R/redomain11.out 2> $R/redomain11.err; mark "redomain11 rc=$?"
rm -f $A/industry/fixture-plan.json $A/industry/planning-response.json; rm -rf $A/industry/fixture-review
$N fixtures ./app --apply > $R/fixtures7.out 2> $R/fixtures7.err; mark "fixtures-apply7 rc=$?"
$N fixtures ./app --review --split > $R/freview7.out 2> $R/freview7.err; mark "fixtures-review7 rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review > $R/review-shards6.out 2>&1; mark "review-script6 rc=$?"
$N fixtures ./app --apply --reviewed > $R/fxr12.out 2> $R/fxr12.err; mark "fixtures-reviewed12 rc=$?"
$N verify ./app > $R/verify23.out 2> $R/verify23.err; mark "verify23 rc=$?"
rm -f $A/.data/app.sqlite $A/.data/app.sqlite-shm $A/.data/app.sqlite-wal
(nohup $N preview ./app > $R/preview12.out 2> $R/preview12.err < /dev/null &)
for i in $(seq 1 90); do URL=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' $R/preview12.out | head -1); [ -n "$URL" ] && curl -sf -o /dev/null "$URL/" && break; sleep 2; done
echo "URL12 $URL" >> $R/timing.txt; mark "preview12-up"
( $N smoke $R/app --url $URL > $R/smoke12.out 2> $R/smoke12.err; mark "smoke12 rc=$?" ) &
( $N judge $R/app --url $URL --viewports desktop,tablet,mobile,compactMobile > $R/ju12.out 2> $R/ju12.err; mark "judge-url12 rc=$?" ) &
wait
$N verify ./app > $R/verify24.out 2> $R/verify24.err; mark "verify24 rc=$?"
$N judge ./app --business > $R/jb12.out 2> $R/jb12.err; mark "judge-business12 rc=$?"
$N handover ./app > $R/handover12.out 2> $R/handover12.err; mark "handover12 rc=$?"
echo STAGE13_DONE >> $R/timing.txt
