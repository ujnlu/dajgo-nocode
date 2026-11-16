// redomain 会把 business-rules.ts 恢复成模板；把手写规则贴回去。
// 两条教训：锚点用 `lastIndexOf`（模板的文档注释里有一句同形的示例声明，按 indexOf 取会把
// 文件切乱并复制一份），import 放进文件顶部的导入区（夹在文档注释后面时 tsc 报 TS1005）。
import { readFileSync, writeFileSync } from 'node:fs';
const target = '/home/ubuntu/lhs/dajago/justice-apps/jt-nightpos/app/generated-app/server/manus-domain/business-rules.ts';
const body = readFileSync('/home/ubuntu/lhs/dajago/justice-apps/jt-nightpos/keep/business-rules.snippet.ts', 'utf8');
let source = readFileSync(target, 'utf8');
if (source.includes('// ── NightPOS：§19')) { console.log('rules already present'); process.exit(0); }
const decl = 'export const businessRules: BusinessRules = {};';
const at = source.lastIndexOf(decl);
if (at < 0) throw new Error('既不是模板也不含手写规则，先看一眼再说');
source = source.slice(0, at) + body.trimEnd() + '\n';
const anchor = "import type { DomainActor, StoredDomainRecord } from './types';";
if (!source.includes("import { domainDatabase } from './database';")) {
  source = source.replace(anchor, `${anchor}\nimport { domainDatabase } from './database';`);
}
writeFileSync(target, source);
console.log('rules re-applied');
