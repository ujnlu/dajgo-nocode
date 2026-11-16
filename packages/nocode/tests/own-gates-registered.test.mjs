import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OWN_GATES } from '../scripts/lib/observation-evidence.mjs';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts');

// 每一道自有门都要登记在 `OWN_GATES` 上。
//
// `validObservation` 用那份清单判「这份报告完整吗」：少登记一个，`judge --business` 对
// **每一个**产品答 `unscored`，而 `verify` 自己是绿的 —— 读起来像评分器坏了。
// `observation-evidence.mjs` 上写着「新增一道自有门时这一行必须同时改」，而这件事已经漏过
// 两次：`visual-theme` 一次，`assignment-reachability` 一次（后者当场把
// `verify-machine-evidence` 打红）。一句注释拦不住第三次，所以这里改成机器比。
//
// 判据不看 import 名字（写法有好几种），看**门自己报出来的那个 `gate` 字段** —— 那才是进
// `verdict.results` 的字符串，也是 `validObservation` 要比的东西。
//
// 三个例外：`projection-reach` / `stated-rules` / `declared-kind` 报 `gate` 但不进
// `results`（它们只在 derive/redomain 的诊断里出现，`verify-machine-evidence` 实测过这三个
// 不在报告的门清单上）。它们列在这里而不是从判据里删掉，是为了让下一个新增的门必须在这
// 两条路里选一条，而不是默默地既不进 `OWN_GATES` 也不被任何人问起。
const NOT_IN_RESULTS = ['projection-reach', 'stated-rules', 'declared-kind'];

test('scripts 里每一道报 `gate` 的门，要么登记在 OWN_GATES 上，要么明写不进报告', async () => {
  const files = (await readdir(SCRIPTS)).filter(name => name.endsWith('.mjs'));
  const producedBy = new Map();
  for (const name of files) {
    const source = await readFile(path.join(SCRIPTS, name), 'utf8');
    for (const match of source.matchAll(/\bgate: '([\w-]+)'/gu)) {
      if (!producedBy.has(match[1])) producedBy.set(match[1], name);
    }
  }
  assert.ok(producedBy.size >= 10, `只找到 ${producedBy.size} 个门，判据本身失效了`);

  const unregistered = [...producedBy]
    .filter(([gate]) => !OWN_GATES.includes(gate) && !NOT_IN_RESULTS.includes(gate))
    .map(([gate, file]) => `${gate}（${file}）`);
  assert.deepEqual(unregistered, [],
    `这些门产出了 \`gate\` 却没登记在 OWN_GATES：${unregistered.join('、')} —— `
    + '不补上，`judge --business` 会对每一个产品答 unscored，而 `verify` 自己是绿的');
});

test('OWN_GATES 上没有已经不存在的门', async () => {
  // 反向的一半：一道门被删掉或改名之后，清单上留下的那个名字会让 `completeRows` 永远等不到
  // 它，同样是整份报告读成不完整。
  const files = (await readdir(SCRIPTS)).filter(name => name.endsWith('.mjs'));
  const sources = await Promise.all(files.map(name => readFile(path.join(SCRIPTS, name), 'utf8')));
  const produced = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/\bgate: '([\w-]+)'/gu)) produced.add(match[1]);
  }
  // `product-tests` 与 `seeding` 这类在 `verify.mjs` 里直接拼出来的行也算数。
  const orphans = OWN_GATES.filter(gate => !produced.has(gate));
  assert.deepEqual(orphans, [], `OWN_GATES 上这些门没有任何脚本产出：${orphans.join('、')}`);
});
