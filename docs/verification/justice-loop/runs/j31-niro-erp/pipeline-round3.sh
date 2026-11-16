#!/bin/bash
R=/home/ubuntu/lhs/jt-runs/niro11; N="node /home/ubuntu/lhs/dajago/wt-justice-niro/no-code/dajgo-nocode/nocode.mjs"; A=$R/app/generated-app
T0=$(date -d "$(sed -n 's/^T0 \([^ ]*\).*/\1/p' $R/timing.txt)" +%s)
mark(){ echo "$1 $(date -u +%T) +$(( $(date +%s) - T0 ))s" >> $R/timing.txt; }
cd $R || exit 1
echo "=== ROUND 3 (terminalType, 6 variants, blanks) $(date -u +%T)" >> $R/timing.txt
$N redomain ./app --stdin --allow-trpc-only-api < $R/payload.json > $R/redomain3.out 2> $R/redomain3.err; mark "redomain3 rc=$?"
cp $R/business-rules.ts $A/server/manus-domain/business-rules.ts; cp $R/acceptance.niro.test.ts $A/server/manus-domain/acceptance.niro.test.ts
rm -f $A/industry/fixture-plan.json $A/industry/planning-response.json; rm -rf $A/industry/fixture-review
$N fixtures ./app --apply > $R/fixtures4.out 2> $R/fixtures4.err; mark "fixtures-apply4 rc=$?"
$N fixtures ./app --review --split > $R/freview4.out 2> $R/freview4.err; mark "fixtures-review4a rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review --patch-plan > $R/review-shards.out 2>&1; mark "review-script3a rc=$?"
$N fixtures ./app --review --split > $R/freview5.out 2> $R/freview5.err; mark "fixtures-review4b rc=$?"
python3 $R/review-shards.py $A/industry/fixture-review > $R/review-shards2.out 2>&1; mark "review-script3b rc=$?"
$N fixtures ./app --apply --reviewed > $R/fxr3.out 2> $R/fxr3.err; mark "fixtures-reviewed3 rc=$?"
$N verify ./app > $R/verify3.out 2> $R/verify3.err; mark "verify3 rc=$?"
echo STAGE5_DONE >> $R/timing.txt
