// 一道只写 stderr 的门等于没有门。
//
// R14 造的 `declarationGaps()` 校准得很好——误报率 rollup 12% / formula 15% / category 1% /
// colorField 18%,363 条散在 138/417 个包。它报出来的每一条都对,而它报到 stderr 里,
// 于是**下一次授权迭代看不见它**:`derive` 在一个子进程里被调起来,它的 stderr 是这一轮的
// 终端回滚,不是下一轮的输入。
//
// R14 Lane B 自己诚实地写下了上限:`payload-help` 早就详述了 `rollup` 与 `formula`,
// 作者照样在 61 个字段上只写 1 个声明键。**文档已经被证明改变不了行为,而 stderr 警告
// 比文档更弱。** 这份测试钉住把它变成行为的那两件事:
//
//   1. findings 落到盘上(`forge/declaration-gap.json`),下一次迭代读得回来
//   2. 结构证据最硬的那一类(`category`,误报率 1%)升级成 block,带显式放行开关
//
// 为什么只有 `category` 升级:它的误报率是 1%——882 个声明了 `transitions` 的字段里,不带
// `category` 的只有 16 个 / 5 包。而 `rollup` 12% / `formula` 15% / `colorField` 18%,
// 一份不带这三个声明的域**是能工作的**,拒绝它就是拿 12–18% 的假红换一个可选能力。
//
// 为什么门在 `derive`:那是声明**还能被加上**的最后时刻。scaffold 之后声明已经进了契约、
// fixture 计划和播种记录,而 `derive` 拒绝在已 scaffold 的根上跑——唯一剩下的路是整轮重来。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import {
  clearDeclarationGap, declarationGapNote, readDeclarationGap, recordDeclarationGap,
} from '../scripts/lib/declaration-gap.mjs';
import { scratchDir } from './paths.mjs';

const CODE = 'NOCODE_DECLARATION_STRUCTURAL_GAP';

// 一个缺 `category` 的最小域:一条带 `transitions` 的状态列,三个取值,一个 `category` 都没有。
// 这就是 R13 最差那道题(frappe-complex-03,0.046)全域唯一一个带 options 的字段的形状,
// 连 `label` 都没有——`待处理 → 已交付 → 已取消`,终态是「已取消」。
const MISSING_CATEGORY = Object.freeze({
  entities: [{
    name: 'Entity4',
    fields: [
      { name: 'title', type: 'text' },
      {
        name: 'status',
        type: 'status',
        options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }],
        transitions: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
      },
    ],
  }],
});

const findingsFor = (payload, options) =>
  derivePrecheck('/nonexistent-root', JSON.stringify(payload), options);

const gapFinding = async (payload, options) =>
  (await findingsFor(payload, options)).find(entry => entry.code === CODE) ?? null;

// ── 一、`category` 缺席是拒绝,不是警告 ─────────────────────────────────────────

test('缺 category 的域被拒绝,而且逐条说出缺的是哪个实体的哪一列', async () => {
  const finding = await gapFinding(MISSING_CATEGORY);
  assert.ok(finding, '这份域结构上蕴含极性而没有声明,门必须出声');
  assert.equal(finding.severity, 'block', '误报率 1% 的那一类是拒绝,不是 stderr 里的一句话');

  // 「有缺陷」没法动手,「Entity4.status 有 3 个取值和一张转移图、一个 category 都没有」可以。
  const category = finding.gaps.filter(gap => gap.declaration === 'category');
  assert.equal(category.length, 1);
  assert.equal(category[0].entity, 'Entity4');
  assert.equal(category[0].field, 'status');
  assert.match(category[0].because, /3 option\(s\)/u);

  // 拒绝要说得出放行的那个开关叫什么,否则读的人只能去翻源码。
  assert.match(finding.fix, /--allow-unstated-polarity/u);
});

test('放行开关加上之后,同一份域通过', async () => {
  const finding = await gapFinding(MISSING_CATEGORY, { allowUnstatedPolarity: true });
  // 放行不是消音:缺口照旧报出来,只是不再拦。承认过的省略是一个决定,而一个决定要留下痕迹。
  assert.ok(finding, '放行开关不该让缺口消失——它让缺口不再拦路');
  assert.equal(finding.severity, 'warn');
  assert.equal(finding.acknowledged, true);
});

test('rollup / formula / colorField 缺席仍然只是警告', async () => {
  // 它们的误报率是 12% / 15% / 18%,而一个没有这些声明的域是能工作的。
  // 拿 12–18% 的假红换一个可选能力,那道门第一次被撞上就会被永久绕过。
  const finding = await gapFinding({
    entities: [
      {
        name: 'Line',
        fields: [
          { name: 'order', type: 'relation', relationEntity: 'Order' },
          { name: 'amount', type: 'currency' },
        ],
      },
      {
        name: 'Order',
        fields: [
          { name: 'openedOn', type: 'date' },
          { name: 'closedOn', type: 'date' },
        ],
      },
    ],
  });
  assert.ok(finding, 'rollup 与 formula 两条缺口都在这份结构里');
  assert.equal(finding.severity, 'warn', '误报率 12–18% 的那三类不许升级成拒绝');
  assert.deepEqual(
    [...new Set(finding.gaps.map(gap => gap.declaration))].sort(),
    ['formula', 'rollup'],
  );
});

test('一份带齐 category 的域不被拦', async () => {
  const finding = await gapFinding({
    entities: [{
      name: 'E',
      fields: [{
        name: 's',
        type: 'status',
        options: [{ value: 'a', category: 'open' }, { value: 'b', category: 'done' }],
        transitions: [{ from: 'a', to: 'b' }],
      }],
    }],
  });
  assert.equal(finding, null, '作者已经写了极性,这道门没有话可说');
});

// 只读结构这条纪律,在升级成 block 之后要重新钉一遍:一道**拒绝**的门读错了名字,
// 代价从「一条读不懂的警告」变成「一份合法的域跑不起来」。
test('把名字全部打乱,拒绝与否逐位不变', async () => {
  const scrambled = {
    entities: [{
      name: 'q7x',
      fields: [
        { name: 'f0a', type: 'text' },
        {
          name: 'f0b',
          type: 'status',
          options: [{ value: 'v1' }, { value: 'v2' }, { value: 'v3' }],
          transitions: [{ from: 'v1', to: 'v2' }, { from: 'v2', to: 'v3' }],
        },
      ],
    }],
  };
  const original = await gapFinding(MISSING_CATEGORY);
  const shuffled = await gapFinding(scrambled);
  assert.equal(shuffled.severity, original.severity);
  assert.equal(shuffled.gaps.length, original.gaps.length);
  assert.equal(shuffled.gaps[0].because, original.gaps[0].because,
    '换掉名字后判据的理由变了,说明它在读名字');
});

// ── 二、findings 落到盘上,下一次迭代读得回来 ───────────────────────────────────

test('缺口落在 forge/declaration-gap.json,读回来的是同一份', async () => {
  const root = await scratchDir('decl-gap-');
  const findings = await findingsFor(MISSING_CATEGORY);
  const recorded = await recordDeclarationGap(root, findings);
  assert.ok(recorded, '有缺口就该有一份记录');
  assert.equal(recorded.blocked, true);
  assert.equal(recorded.byDeclaration.category, 1);

  const onDisk = JSON.parse(
    await readFile(path.join(root, 'forge/declaration-gap.json'), 'utf8'));
  assert.deepEqual(onDisk, recorded, '下一次迭代读到的,就是这一次报出来的');
  assert.deepEqual(await readDeclarationGap(root), recorded);
  await rm(root, { recursive: true, force: true });
});

test('下一次迭代读回上一次的缺口,而且知道那是上一次的', async () => {
  const root = await scratchDir('decl-gap-');
  await recordDeclarationGap(root, await findingsFor(MISSING_CATEGORY));
  const carried = await readDeclarationGap(root);
  const note = declarationGapNote(carried);
  assert.equal(note.attempt, 1);
  assert.match(note.note, /上一次/u);
  // 读回来的缺口要能被逐条读出来,不是一个计数。
  assert.equal(note.gaps[0].field, 'status');
  await rm(root, { recursive: true, force: true });
});

test('同一处缺口连报两次时,记录说得出这是第几次', async () => {
  // 这是把 stderr 换成盘的全部意义:一次授权循环里同一处缺口被报了两轮,
  // 说明上一轮的答复没有落到这一处——而这件事只有跨轮的记录看得见。
  const root = await scratchDir('decl-gap-');
  const findings = await findingsFor(MISSING_CATEGORY);
  await recordDeclarationGap(root, findings);
  const second = await recordDeclarationGap(root, findings);
  assert.equal(second.attempt, 2, '同一处缺口再报一次,计数要往上走');
  assert.deepEqual(second.unanswered, ['Entity4.status'],
    '上一轮报过、这一轮还在的那几处要单独点出来');
  await rm(root, { recursive: true, force: true });
});

test('缺口答完之后记录被清掉,不留下一份过期的账', async () => {
  const root = await scratchDir('decl-gap-');
  await recordDeclarationGap(root, await findingsFor(MISSING_CATEGORY));
  assert.ok(await readDeclarationGap(root));
  // 作者补上了 category:这一轮一条缺口都没有,那份记录就该消失,
  // 而不是把上一轮的缺口留在盘上拦住这一轮。
  const cleared = await recordDeclarationGap(root, []);
  assert.equal(cleared, null);
  assert.equal(await readDeclarationGap(root), null);
  await rm(root, { recursive: true, force: true });
});

test('clearDeclarationGap 在没有记录的根上也不炸', async () => {
  const root = await scratchDir('decl-gap-');
  assert.equal(await clearDeclarationGap(root), null);
  await rm(root, { recursive: true, force: true });
});

test('declarationGapNote 收到空值时返回空,不返回一句空话', () => {
  assert.equal(declarationGapNote(null), null);
  assert.equal(declarationGapNote({}), null);
});

// ── 三、不自动注入 ──────────────────────────────────────────────────────────────

test('这条路径一个声明都不写进 payload', async () => {
  // 猜错 `where` 整列静默变 0;猜反 `category` 让「已取消」渲染成绿色。
  // 这道门指的是**哪里缺一句话**,那句话的内容只有作者知道。
  const before = JSON.stringify(MISSING_CATEGORY);
  const payload = JSON.parse(before);
  await derivePrecheck('/nonexistent-root', JSON.stringify(payload));
  assert.equal(JSON.stringify(payload), before, 'precheck 不许动 payload');
  const finding = await gapFinding(MISSING_CATEGORY);
  assert.equal(finding.doNot.includes('不要为了让这道门安静而补一个猜的值'), true);
});
