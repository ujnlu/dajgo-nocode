// redomain 会把 business-rules.ts 恢复成模板，这个脚本把手写规则再贴回去。
import { readFileSync, writeFileSync } from 'node:fs';
const target = '/home/ubuntu/lhs/dajago/justice-apps/jt-admin-hdr/app/generated-app/server/manus-domain/business-rules.ts';
const snippet = readFileSync('/home/ubuntu/lhs/dajago/justice-apps/jt-admin-hdr/keep/business-rules.snippet.ts', 'utf8').trim();
let source = readFileSync(target, 'utf8');
const empty = 'export const businessRules: BusinessRules = {};';
if (source.includes(empty)) {
  writeFileSync(target, source.replace(empty, `${snippet}\n`));
  console.log('rules re-applied');
} else if (source.includes('CONTRACT_PATH')) {
  console.log('rules already present');
} else {
  throw new Error('business-rules.ts 既不是模板也不含手写规则，先看一眼再说');
}
