// 自有门返回的状态词必须在 forge 的合法名单里，否则整份观测证据作废。
//
// `machine-evidence.mjs` 的 `completeRows` 把状态词写死成 `pass|fail|blocked|warn|skip|
// report`；`observation-evidence.mjs` 的 `validObservation` 逐行过它，任何一行不合法就整份
// 判假，于是 `judge --business` 对**每一个**产物答 `unscored`。
//
// 实测（2026-09-09，assignment-reachability 合入当天）：那道门三条失败分支用的都是合法词，
// 只有成功分支写了 `'ok'`。后果是全绿的产物反而拿不到分，而 `verify` 自己是绿的、门列表是
// 全的、摘要里那一行也印着 `assignment-reachability ok` —— 没有任何一处会说话。一个词的
// 笔误，静默作废掉打分链路。所以这条测试盯的是**整类**，不是那一个词。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OWN_GATES } from '../scripts/lib/observation-evidence.mjs';
import { forgeFile } from './paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 名单的权威在 forge，不在这里：从那份源码里读出来，而不是抄一份常量。抄一份的话，上游
// 放宽或收紧名单时这条测试会跟着骗人。
//
// 走 `forgeFile` 而不是 `../../new-sKills/...`：装好的技能里 forge 在 `vendor/dajgo-forge/`，
// 开发检出的相对路径在那边一条都解析不出来（`paths.mjs` 头注释记着 706 条红 33 条那次）。
const evidence = await readFile(await forgeFile('scripts/lib/machine-evidence.mjs'), 'utf8');
const legal = [...evidence.matchAll(/'(pass|fail|blocked|warn|skip|report)'/gu)].map(m => m[1]);
const LEGAL = new Set(legal);

test('合法状态词是从 forge 的 completeRows 读出来的，不是这里抄的', () => {
  assert.ok(LEGAL.size >= 6, `读不到名单就不能判别人：只解析出 ${[...LEGAL].join('、')}`);
  assert.match(evidence, /completeRows/u);
});

test('每个自有门返回的状态词都合法', () => {
  const offenders = [];
  for (const gate of OWN_GATES) {
    // 一道门可以住在与它同名的文件里，也可以住在别处；按门名在 scripts/ 下找它的字面量。
    for (const file of ['scripts', 'scripts/lib']) {
      let source = null;
      try {
        source = readFileSync(path.join(root, file, `${gate}.mjs`), 'utf8');
      } catch { continue; }
      const pattern = new RegExp(`gate: *'${gate}', *\\n? *status: *'([a-z]+)'`, 'gu');
      const inline = new RegExp(`gate: *'${gate}',[\\s\\S]{0,120}?status: *'([a-z]+)'`, 'gu');
      for (const match of [...source.matchAll(pattern), ...source.matchAll(inline)]) {
        if (!LEGAL.has(match[1])) offenders.push(`${gate}: '${match[1]}'`);
      }
    }
  }
  assert.deepEqual([...new Set(offenders)], [],
    '这些状态词会让 validObservation 整份判假，judge --business 一律 unscored');
});
