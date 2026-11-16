#!/bin/bash
NC=/home/ubuntu/lhs/dajago/wt-justice-r14/no-code/dajgo-nocode/nocode.mjs
IN=/home/ubuntu/lhs/dajago/wt-justice-r14/docs/verification/justice-loop/inputs/complex-saas-07-crockpay
D=/tmp/j41; R=$D/app
cd $D
for pid in $(ps aux | grep "$R/generated-app" | grep -v grep | awk '{print $2}'); do kill $pid 2>/dev/null; done
sleep 1
rm -rf $R; mkdir -p $R/forge; cp $D/prompt.md $R/forge/user-prompt.md
step() { local name=$1; shift; local s=$(date +%s); "$@" > $D/$name.out 2>&1; local rc=$?; echo "$name rc=$rc $(( $(date +%s)-s ))s"; [ $rc -ne 0 ] && [ "$name" != "verify" ] && { tail -c 1200 $D/$name.out; exit 1; }; return 0; }
step brief bash -c "node $NC brief $R --prompt-stdin < $D/prompt.md"
step delivery node $NC delivery $R --file $D/decision.json
step derive bash -c "node $NC derive $R --stdin --allow-trpc-only-api --allow-unwired-payment --allow-single-language < $D/payload.json"
step scaffold node $NC scaffold $R
step fixtures node $NC fixtures $R --apply
step review node $NC fixtures $R --review --split
step seeds node $D/review-seeds.mjs $R
step reviewed node $NC fixtures $R --apply --reviewed
cp $D/business-rules.ts $R/generated-app/server/manus-domain/business-rules.ts
step verify node $NC verify $R
