// 可从仓库重算：只读 repo 里的 user-prompt.md + 配对 payload.json。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { objectSectionCandidates, statedFields } from
  '../../../../no-code/dajgo-nocode/scripts/prd-prose.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const ROOT = path.resolve(HERE, '../../../..');
const prompts = [];
const walk = d => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'user-prompt.md') prompts.push(p);
  }
};
walk(ROOT);
// 正样本 fixtures 就在仓库里，walk(ROOT) 已经收进来了。

// 候选规则：`<名词>[管理|设置|模块|配置]：a、b、c` —— 剥模块后缀取头，尾部拆字段
const MODULE_SUFFIX = /(管理|模块|配置|页|页面|视图)$/u;
const LINE = /^\s*(?:[-*]\s*)?(?:\*\*)?(?:REQ-[\d.]+\s*)?(?:\*\*)?\s*([^：:\n]{2,14}?)(?:\*\*)?\s*[：:]\s*(.{4,})$/u;

const groundTruth = file => {
  const dir = path.dirname(file);
  for (const n of ['payload.json', 'decision2.json']) {
    const p = path.join(dir, n);
    if (!fs.existsSync(p)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      const ents = j.entities ?? j.domain?.entities ?? j.app?.entities;
      if (Array.isArray(ents)) return ents.map(e => ({ name: e.name, label: e.label }));
    } catch {}
  }
  return null;
};

const rows = [];
for (const file of prompts) {
  const text = fs.readFileSync(file, 'utf8');
  const cands = objectSectionCandidates(text);
  const declaring = cands.filter(c => c.role === 'declaring').length;
  const elaborating = cands.filter(c => c.role === 'elaborating').length;
  const kind = declaring > 0 ? 'A:有声明段' : elaborating > 0 ? 'B:只有模块段' : 'C:两者皆无';

  // 候选提取：全文所有 `X管理：a、b、c` 行
  const hits = [];
  for (const raw of text.split('\n')) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const head = m[1].trim().replace(/\*\*/g, '');
    const tail = m[2];
    if (!MODULE_SUFFIX.test(head)) continue;
    const fields = statedFields(tail);
    hits.push({ head, stripped: head.replace(MODULE_SUFFIX, ''), fields: fields.length });
  }
  rows.push({ file: file.replace(ROOT + '/', ''), kind, hits, gt: groundTruth(file) });
}

for (const r of rows) {
  console.log(`\n[${r.kind}] ${r.file}`);
  console.log(`  候选行 ${r.hits.length}${r.gt ? ` · 交付实体 ${r.gt.length}` : ' · 无配对实体表'}`);
  if (r.hits.length) {
    console.log('  提取头：' + r.hits.map(h => `${h.stripped}(${h.fields}字段)`).join(' '));
  }
  if (r.hits.length && r.gt) {
    const labels = new Set(r.gt.flatMap(e => [e.name, e.label].filter(Boolean)));
    const ok = r.hits.filter(h => [...labels].some(l => l === h.stripped || l.includes(h.stripped) || h.stripped.includes(l)));
    console.log(`  命中交付实体 ${ok.length}/${r.hits.length}：` + ok.map(h => h.stripped).join('、'));
  }
}
console.log('\n=== 汇总 ===');
for (const k of ['A:有声明段', 'B:只有模块段', 'C:两者皆无']) {
  const g = rows.filter(r => r.kind === k);
  const fired = g.filter(r => r.hits.length > 0);
  console.log(`${k}: ${g.length} 份，规则会开火 ${fired.length} 份，共 ${g.reduce((n, r) => n + r.hits.length, 0)} 条候选`);
}
