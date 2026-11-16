#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/niro11; N="node /home/ubuntu/lhs/dajago/wt-justice-niro/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
echo "=== ROUND 4 (kanban columns) $(date -u +%T)" >> $R/timing.txt
fuser -k -n tcp 4347 >/dev/null 2>&1; sleep 1
$N redomain ./app --stdin --allow-trpc-only-api < $R/payload.json > $R/redomain4.out 2> $R/redomain4.err; mark "redomain4 rc=$?"
cp $R/business-rules.ts $A/server/manus-domain/business-rules.ts; cp $R/acceptance.niro.test.ts $A/server/manus-domain/acceptance.niro.test.ts
$N fixtures ./app --apply --reviewed > $R/fxr4.out 2> $R/fxr4.err; mark "fixtures-reviewed4 rc=$?"
$N verify ./app > $R/verify5.out 2> $R/verify5.err; mark "verify5 rc=$?"
$N evidence ./app --manifest $R/evidence-manifest.json > $R/evidence2.out 2> $R/evidence2.err; mark "evidence2 rc=$?"
rm -f $A/.data/app.sqlite $A/.data/app.sqlite-shm $A/.data/app.sqlite-wal
(nohup $N preview ./app > $R/preview2.out 2> $R/preview2.err < /dev/null &)
for i in $(seq 1 90); do URL=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' $R/preview2.out | head -1); [ -n "$URL" ] && curl -sf -o /dev/null "$URL/login" && break; sleep 2; done
echo "URL2 $URL" >> $R/timing.txt; mark "preview2-up"
( $N smoke $R/app --url $URL > $R/smoke2.out 2> $R/smoke2.err; mark "smoke2 rc=$?" ) &
( $N judge $R/app --url $URL --viewports desktop,tablet,mobile,compactMobile > $R/ju2.out 2> $R/ju2.err; mark "judge-url2 rc=$?" ) &
wait
$N verify ./app > $R/verify6.out 2> $R/verify6.err; mark "verify6 rc=$?"
$N judge ./app --business > $R/jb2.out 2> $R/jb2.err; mark "judge-business2 rc=$?"
$N handover ./app > $R/handover2.out 2> $R/handover2.err; mark "handover2 rc=$?"
timeout 280 node $R/probe-rubric.mjs $URL > $R/probe/probe2.log 2>&1; mark "probe2 rc=$?"
echo STAGE8_DONE >> $R/timing.txt
