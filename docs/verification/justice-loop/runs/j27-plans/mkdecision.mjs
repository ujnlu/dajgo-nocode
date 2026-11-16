// 通用:把 delivery 草稿标成 server 模式;匹配正则的跨度记 delivery/server,其余 other/null
import fs from 'node:fs';
const [,, draftPath, outPath, pattern] = process.argv;
const draft = JSON.parse(fs.readFileSync(draftPath, 'utf8')).draft;
const re = new RegExp(pattern);
let hits = 0;
draft.mode = 'server';
draft.evidence = draft.evidence.map(s => { const hit = re.test(s.text); if (hit) hits++; return { ...s, scope: 'current', purpose: hit ? 'delivery' : 'other', mode: hit ? 'server' : null }; });
fs.writeFileSync(outPath, JSON.stringify(draft, null, 1));
console.log('delivery spans:', hits);
