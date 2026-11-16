#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/hydro12; N="node /home/ubuntu/lhs/dajago/wt-justice-hydro/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
echo "=== ROUND 3b (full replan) $(date -u +%T)" >> $R/timing.txt
fuser -k -n tcp 4339 >/dev/null 2>&1; sleep 1
rm -f $A/industry/fixture-plan.json $A/industry/planning-response.json; rm -rf $A/industry/fixture-review
$N fixtures ./app --apply > $R/fixtures5.out 2> $R/fixtures5.err; mark "fixtures-apply5 rc=$?"
$N fixtures ./app --review --split > $R/freview6.out 2> $R/freview6.err; mark "fixtures-review6 rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review > $R/review-shards.out 2>&1; mark "review-script5 rc=$?"
$N fixtures ./app --apply --reviewed > $R/fxr4.out 2> $R/fxr4.err; mark "fixtures-reviewed5 rc=$?"
$N verify ./app > $R/verify9.out 2> $R/verify9.err; mark "verify9 rc=$?"
$N evidence ./app --manifest $R/evidence-manifest.json > $R/evidence4.out 2> $R/evidence4.err; mark "evidence4 rc=$?"
(nohup $N preview ./app > $R/preview4.out 2> $R/preview4.err < /dev/null &)
for i in $(seq 1 90); do URL=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' $R/preview4.out | head -1); [ -n "$URL" ] && curl -sf -o /dev/null "$URL/login" && break; sleep 2; done
echo "URL4 $URL" >> $R/timing.txt; mark "preview4-up"
( $N smoke $R/app --url $URL > $R/smoke4.out 2> $R/smoke4.err; mark "smoke4 rc=$?" ) &
( $N judge $R/app --url $URL --viewports desktop,tablet,mobile,compactMobile > $R/ju4.out 2> $R/ju4.err; mark "judge-url4 rc=$?" ) &
wait
$N verify ./app > $R/verify10.out 2> $R/verify10.err; mark "verify10 rc=$?"
$N judge ./app --business > $R/jb4.out 2> $R/jb4.err; mark "judge-business4 rc=$?"
$N handover ./app > $R/handover4.out 2> $R/handover4.err; mark "handover4 rc=$?"
echo STAGE9_DONE >> $R/timing.txt
