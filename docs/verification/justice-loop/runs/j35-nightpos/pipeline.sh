#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/nightpos; N="node /home/ubuntu/lhs/dajago/wt-justice-nightpos/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
echo "=== ROUND 5 (referrer snapshot, merchant/limit/overlap rules) $(date -u +%T)" >> $R/timing.txt
fuser -k -n tcp 4366 >/dev/null 2>&1; sleep 1
$N redomain ./app --stdin --allow-trpc-only-api < $R/payload.json > $R/redomain5.out 2> $R/redomain5.err; mark "redomain5 rc=$?"
cp $R/business-rules.ts $A/server/manus-domain/business-rules.ts; cp $R/acceptance.nightpos.test.ts $A/server/manus-domain/acceptance.nightpos.test.ts
rm -f $A/industry/fixture-plan.json $A/industry/planning-response.json; rm -rf $A/industry/fixture-review
$N fixtures ./app --apply > $R/fixtures5.out 2> $R/fixtures5.err; mark "fixtures-apply5 rc=$?"
$N fixtures ./app --review --split > $R/freview7.out 2> $R/freview7.err; mark "fixtures-review7 rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review --patch-plan > $R/review-shards.out 2>&1; mark "review-script-g rc=$?"
$N fixtures ./app --review --split > $R/freview8.out 2> $R/freview8.err; mark "fixtures-review8 rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review > $R/review-shards2.out 2>&1; mark "review-script-h rc=$?"
$N fixtures ./app --apply --reviewed > $R/fxr5.out 2> $R/fxr5.err; mark "fixtures-reviewed5 rc=$?"
$N verify ./app > $R/verify6.out 2> $R/verify6.err; mark "verify6 rc=$?"
rm -f $A/.data/app.sqlite $A/.data/app.sqlite-shm $A/.data/app.sqlite-wal
(nohup $N preview ./app > $R/preview3.out 2> $R/preview3.err < /dev/null &)
for i in $(seq 1 90); do URL=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' $R/preview3.out | head -1); [ -n "$URL" ] && curl -sf -o /dev/null "$URL/login" && break; sleep 2; done
echo "URL3 $URL" >> $R/timing.txt; mark "preview3-up"
( $N smoke $R/app --url $URL > $R/smoke3.out 2> $R/smoke3.err; mark "smoke3 rc=$?" ) &
( $N judge $R/app --url $URL --viewports desktop,tablet,mobile,compactMobile > $R/ju3.out 2> $R/ju3.err; mark "judge-url3 rc=$?" ) &
wait
$N verify ./app > $R/verify7.out 2> $R/verify7.err; mark "verify7 rc=$?"
$N judge ./app --business > $R/jb3.out 2> $R/jb3.err; mark "judge-business3 rc=$?"
$N handover ./app > $R/handover3.out 2> $R/handover3.err; mark "handover3 rc=$?"
timeout 280 node $R/probe-rubric.mjs $URL > $R/probe/probe3.log 2>&1; mark "probe3 rc=$?"
echo STAGE5_DONE >> $R/timing.txt
