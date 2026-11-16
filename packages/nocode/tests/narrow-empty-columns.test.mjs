import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { narrowEmptyColumns } from '../scripts/fixtures.mjs';
import { scratchDir } from './paths.mjs';

// `fixture-integrity` reports "column no record fills" and names
// `industry/surface-projection.json` as one of its two repairs. Nobody was writing it: in
// forge's flow the page-authoring batch does, and this skill is the flow that has no
// authoring batch. Measured on this repo's fitness run — 12 such columns across 6 surfaces,
// against the gate's own calibration of 3 of 42 over four *pack-covered* products, because a
// pack carries its industry's vocabulary and a derive-authored domain carries none.
const definition = {
  app: {
    entities: [
      {
        name: 'Exercise',
        fields: [
          { name: 'name', label: '名称', type: 'text' },
          { name: 'category', label: '分类', type: 'text' },
          { name: 'muscleGroup', label: '肌肉群', type: 'text' },
          { name: 'contact', label: '联系方式', type: 'phone' },
        ],
      },
      { name: 'Draft', fields: [{ name: 'title', type: 'text' }, { name: 'note', type: 'text' }] },
    ],
    views: [
      {
        id: 'exercise-list',
        entity: 'Exercise',
        titleField: 'name',
        columns: ['name', 'category', 'muscleGroup', 'contact'],
      },
      { id: 'draft-list', entity: 'Draft', titleField: 'title', columns: ['title', 'note'] },
    ],
  },
};
const plan = {
  entities: [
    { entity: 'Exercise', mode: 'initial-data', records: [{ name: '深蹲' }, { name: '硬拉', category: '   ' }] },
    { entity: 'Draft', mode: 'empty-state', records: [] },
  ],
};

async function root(projection) {
  const dir = await scratchDir('narrow-');
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify(definition));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify(plan));
  if (projection) {
    await writeFile(path.join(dir, 'industry/surface-projection.json'), JSON.stringify(projection));
  }
  return dir;
}
const written = async dir => JSON.parse(
  await readFile(path.join(dir, 'industry/surface-projection.json'), 'utf8'),
);

test('computed totals remain on screen even though seed inputs omit their runtime values', async () => {
  const dir = await root(null);
  const computed = structuredClone(definition);
  computed.app.entities[0].fields.push({ name:'count', type:'number', rollup:{ entity:'Draft', relationField:'exercise', op:'count' } });
  computed.app.views[0].columns.push('count');
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify(computed));
  await narrowEmptyColumns(dir);
  assert.deepEqual((await written(dir)).surfaces['exercise-list'].columns,
    ['name','category','muscleGroup','count']);
});

// 「列上去，内容为空就为空」—— 用户 2026-09-01 的产品决定。这条判据钉的就是它的反面
// 曾经成立过:生成的演示数据一整列都没值时,这个函数会把整列摘掉。用户的理由是「藏列比
// 空列丢的信息更多」:空格子说「这个事实还没人写」,整列消失说「这个产品不记这件事」,
// 而创建表单仍然在收它。
//
// 留下的只有 provider 那一条 —— `contact` 是 `phone`,值过不了存储边界,页面上永远不可能
// 有东西,那不是「空」。
test('生成数据的空列留在列表上,只有 provider 存不下的那列离开', async () => {
  const dir = await root(null);
  const result = await narrowEmptyColumns(dir);
  assert.deepEqual(result.narrowed, [{ view: 'exercise-list', dropped: ['contact'] }]);
  assert.deepEqual((await written(dir)).surfaces['exercise-list'].columns,
    ['name', 'category', 'muscleGroup']);
});

test('用户导入数据的空列保持源结构,只移除 provider 永远存不下的列', async () => {
  const dir = await root(null);
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    ...plan,
    entities: plan.entities.map(entry => entry.entity === 'Exercise'
      ? { ...entry, source: 'imported' }
      : entry),
  }));
  const result = await narrowEmptyColumns(dir);
  assert.deepEqual(result.narrowed, [{ view: 'exercise-list', dropped: ['contact'] }]);
  assert.deepEqual((await written(dir)).surfaces['exercise-list'].columns,
    ['name', 'category', 'muscleGroup']);
});

// An entity the plan left `empty-state` has no records to read a column against, and its
// surface is empty by decision rather than by accident.
test('an empty-state surface is left whole — no records is no evidence', async () => {
  const dir = await root(null);
  await narrowEmptyColumns(dir);
  assert.equal((await written(dir)).surfaces['draft-list'], undefined);
});

// `open-shell.mjs` writes forge's computed `providerDeadColumnProjection` here during
// scaffold, so by the time this runs there is usually already an entry and it is not a
// human's. Treating every untagged entry as authored and stepping around it left one surface
// of six keeping an empty column on the measured run.
test('an entry already on disk is narrowed further, not stepped around', async () => {
  // 盘上这条还留着 `contact`,所以这一轮确实有东西可收 —— 要测的正是它会在这条的基础上
  // 继续收,而不是因为「已经有人写过条目」就绕开。`muscleGroup` 是上游拿掉的,这一轮不还它。
  const prior = {
    schemaVersion: 1,
    surfaces: {
      'exercise-list': { columns: ['name', 'category', 'contact'], reason: 'upstream took muscleGroup.' },
    },
  };
  const dir = await root(prior);
  const result = await narrowEmptyColumns(dir);
  assert.deepEqual(result.narrowed, [{ view: 'exercise-list', dropped: ['contact'] }]);
  const entry = (await written(dir)).surfaces['exercise-list'];
  // `category` 空着但留下 —— 上游拿掉的 `muscleGroup` 这一轮也不还它。
  assert.deepEqual(entry.columns, ['name', 'category']);
  // Kept so a recompute starts where this run did rather than from its own output.
  assert.deepEqual(entry.basedOn.columns, ['name', 'category', 'contact']);
});

// The sticky direction that matters: a reviewer fills the values `--review` exists to fill,
// and the column must come back rather than stay hidden because a previous run hid it.
test('a reviewed apply gives the column back once records carry it', async () => {
  const dir = await root(null);
  await narrowEmptyColumns(dir);
  const filled = {
    entities: [
      {
        entity: 'Exercise',
        mode: 'initial-data',
        records: [{ name: '深蹲', category: '下肢', muscleGroup: '股四头肌' }],
      },
    ],
  };
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify(filled));
  await narrowEmptyColumns(dir);
  // `contact` stays gone — the provider strips it however well a reviewer fills it.
  assert.deepEqual((await written(dir)).surfaces['exercise-list'].columns, ['name', 'category', 'muscleGroup']);
});

// Mirrored from `surface-projection.mjs` rather than re-decided: a View that showed nothing
// would satisfy every field check by having no fields.
test('the identifying column is never dropped and a surface is never emptied', async () => {
  const dir = await scratchDir('narrow-');
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{ name: 'Bare', fields: [{ name: 'title', type: 'text' }] }],
      views: [{ id: 'bare-list', entity: 'Bare', titleField: 'title', columns: ['title'] }],
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{ entity: 'Bare', mode: 'initial-data', records: [{}] }],
  }));
  assert.equal(await narrowEmptyColumns(dir), null);
});

test('a root with no contract or no plan is left alone rather than emptied', async () => {
  const dir = await scratchDir('narrow-');
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  assert.equal(await narrowEmptyColumns(dir), null);
});

// The narrowing that stops at `industry/` changes nothing anybody sees, and worse than
// nothing: browser QA builds its expected projection from that same file, so a column
// dropped there and still drawn on the page is reported as `has unexpected visible
// fields` -- 8 of them across two bench lanes, every one the narrowing arguing with
// itself. `client/src/contract.ts` is the array `entity-list-view.tsx` actually renders.
const CONTRACT_TAIL = 'export type AppContract = typeof CONTRACT;\n';
const contractSource = views => 'import type { Something } from "./types";\n\n'
  + `export const CONTRACT: AppContract = ${JSON.stringify({ views }, null, 2)} as const;\n\n`
  + CONTRACT_TAIL;

async function rootWithContract(views) {
  const dir = await root(null);
  await mkdir(path.join(dir, 'client/src'), { recursive: true });
  await writeFile(path.join(dir, 'client/src/contract.ts'), contractSource(views));
  return dir;
}
const contractViews = async dir => {
  const source = await readFile(path.join(dir, 'client/src/contract.ts'), 'utf8');
  return JSON.parse(source.match(/AppContract\s*=\s*([\s\S]*?\n\})\s*as const;/u)[1]).views;
};

test('a narrowed surface is narrowed in the contract the renderer reads, not only in industry/', async () => {
  const dir = await rootWithContract([
    { id: 'exercise-list', archetype: 'EntityList', columns: ['name', 'category', 'muscleGroup', 'contact'] },
    { id: 'draft-list', archetype: 'EntityList', columns: ['title', 'note'] },
  ]);
  const report = await narrowEmptyColumns(dir);
  assert.deepEqual(report.rendered.applied, [{
    view: 'exercise-list',
    columns: ['name', 'category', 'muscleGroup'],
    dropped: ['contact'],
  }]);
  const views = await contractViews(dir);
  assert.deepEqual(views[0].columns, ['name', 'category', 'muscleGroup'],
    'the provider-dead column is gone; the merely-empty ones stay on the page');
  assert.deepEqual(views[1].columns, ['title', 'note'], 'a surface nothing narrowed is untouched');
});

test('the rewrite touches the columns and nothing else in the file', async () => {
  const dir = await rootWithContract([
    { id: 'exercise-list', archetype: 'EntityList', columns: ['name', 'category', 'muscleGroup', 'contact'] },
  ]);
  const before = await readFile(path.join(dir, 'client/src/contract.ts'), 'utf8');
  await narrowEmptyColumns(dir);
  const after = await readFile(path.join(dir, 'client/src/contract.ts'), 'utf8');
  assert.ok(after.startsWith('import type { Something } from "./types";'), 'the head survives');
  assert.ok(after.endsWith(CONTRACT_TAIL), 'so does everything after the literal');
  assert.equal(
    before.replace(/\n\s*"contact",?/gu, '').replace(/,\n(\s*)\]/gu, '\n$1]'),
    after,
    'the only difference is the provider-dead column entry',
  );
});

// A projection can only take a column away. Widening from here would hand back exactly what
// forge's provider rule removed -- `surfaceProjectionFor` lets an authored entry win per
// View, so a contract rewritten from a wider projection would put a stripped column on screen.
test('a projection naming a column the contract does not declare adds nothing', async () => {
  const dir = await rootWithContract([
    { id: 'exercise-list', archetype: 'EntityList', columns: ['name', 'category', 'muscleGroup', 'contact'] },
  ]);
  await writeFile(path.join(dir, 'industry/surface-projection.json'), JSON.stringify({
    schemaVersion: 1,
    surfaces: { 'exercise-list': { columns: ['name', 'category', 'muscleGroup', 'contact', 'invented'] } },
  }));
  await narrowEmptyColumns(dir);
  assert.deepEqual((await contractViews(dir))[0].columns, ['name', 'category', 'muscleGroup']);
});

// "The file was not there" and "the columns were rewritten" must not read the same.
test('an app root with no rendered contract reports that, rather than reporting success', async () => {
  const dir = await root(null);
  const report = await narrowEmptyColumns(dir);
  assert.equal(report.rendered, null);
  assert.ok(report.narrowed.length > 0, 'the industry-side narrowing still happened');
});

// `redomain` 的形状：记录还是那批，契约被重新脚手架过一遍（列全回来了），而磁盘上的
// projection 是**上一版契约**的收窄结果。这是验证时踩到的：verify 从 ok 变 blocked，记录、
// 包、技能都没动，只是 redomain 了一次——`fixtures --apply` 在已落地的产品上答
// `not-required` 并直接返回，重算这一步从来没跑过。
//
// 关键性质是这一条：自己上一轮的答案不构成基线。判死的是**当前契约声明的列**，所以一列被
// 拿走又被新契约声明回来时会再被判一次，而不是因为「这个 view 已经在 projection 里」就放过。
test('契约在记录落地之后重新声明了列时，按新契约再收窄一次', async () => {
  // 上一轮 nocode 自己的收窄结果：那时 exercise-list 只剩 name，上游没有人动过它。
  const dir = await root({
    surfaces: { 'exercise-list': { by: 'nocode-fixtures', columns: ['name'] } },
  });
  // 现在的契约（fixture 顶部那份）声明了四列，种子只带得动 name。
  const result = await narrowEmptyColumns(dir);
  assert.ok(result, '契约变了就要重算，不能因为 view 已经在 projection 里就跳过');
  assert.deepEqual(result.narrowed,
    [{ view: 'exercise-list', dropped: ['contact'] }],
    '判的是当前契约声明的四列，不是上一轮收窄后剩下的那一列');
  // 上一轮把 category / muscleGroup 摘掉是旧策略的结果;按新策略重算,它们回到页面上。
  assert.deepEqual((await written(dir)).surfaces['exercise-list'].columns,
    ['name', 'category', 'muscleGroup']);
});

test('没有变化时不写文件，所以在已落地的产品上重跑是免费的', async () => {
  const dir = await root();
  assert.ok(await narrowEmptyColumns(dir), '第一次要写');
  assert.equal(await narrowEmptyColumns(dir), null,
    '第二次没有东西可动——`--apply` 在已落地的产品上因此可以无条件重算');
});

// 上面那条证明重算是对的，这条证明它被接上了。写入点晚于唯一读者、或者根本没人调用，
// 是这个仓库里已经付过学费的假修复形状。
test('已落地产品上的 --apply 会重算收窄，而不是原样返回 not-required', async () => {
  const source = await readFile(
    path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)), 'scripts/fixtures.mjs'),
    'utf8',
  );
  const branch = source.match(/if \(planned\.status === 'not-required' && apply\) \{[\s\S]*?\n  \}/u)?.[0];
  assert.ok(branch, '`--apply` 在 not-required 上必须有自己的分支，不能落到那句提前 return');
  assert.match(branch, /await narrowEmptyColumns\(appRoot\)/u);
  // 同一个分支上后来接了第二件事：把计划回放进 `.data/app.sqlite`。已落地的 `--apply`
  // 正是 `smoke` 删掉一条记录之后会被伸手去够的那条命令，而它此前对数据库只字未提。
  assert.match(branch, /await seedState\(appRoot, \{ apply: true \}\)/u,
    '已落地的 --apply 必须也回放计划，否则它对数据库仍然什么都不做');
  // 第三件事：计划本身是不是还在描述这份契约。redomain 把计划原样抬过来，重算收窄答不了
  // 「多了一个字段」和「闭集换了」这两种分歧，而它们同样不会被任何一道门看见。
  assert.match(branch, /planStaleness\(/u,
    '已落地的 --apply 必须也读一遍计划与契约的分歧，否则 redomain 之后没人说得出来');
  assert.match(branch, /if \(!projection && !replay && !staleness\) return planned/u,
    '三件事都没有可说的时候保持原来的答复，不要凭空多出一个 surfaceProjection');
  assert.match(branch, /\.\.\.\(projection\n/u,
    'surfaceProjection 只在真的重算出东西时才出现');
  // 这个分支必须在提前 return 之前，否则它永远不会被执行。
  assert.ok(source.indexOf(branch) < source.indexOf("if (planned.status !== 'planned') return planned;"),
    '分支排在 `status !== planned` 的提前 return 之后就等于没写');
});


// 预测和决定不是一回事，而先前这里读不出区别。
//
// `providerDeadColumnProjection` / `unfillableColumnProjection` 都在播种之前从契约独自作答
// 「这一列没有任何一行带得动」，scaffold 把答案写进 `industry/surface-projection.json`，从此
// 与人写的条目长得一模一样。于是 `--review` 把值填上之后，列也回不来：实测一份交付出去的
// 健身控制台，9 个面共 17 列（练习库的 分类/肌肉群/器械、见证的 引用语/结果摘要、留言箱的
// 正文/回复）值都在库里、页面一律不画，`domainSignature` 还完整记着它们。
test('播种前的预测被种子数据推翻时，列要回到页面上', async () => {
  const dir = await rootWithContract([
    { id: 'exercise-list', archetype: 'EntityList', columns: ['name'] },
  ]);
  await writeFile(path.join(dir, 'industry/surface-projection.json'), JSON.stringify({
    schemaVersion: 1,
    surfaces: {
      'exercise-list': {
        by: 'nocode-unfillable',
        columns: ['name'],
        reason: 'no seeded record can carry category, muscleGroup — the generator has no value.',
      },
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Exercise',
      mode: 'initial-data',
      records: [{ name: '深蹲', category: '下肢', muscleGroup: '股四头肌' }],
    }],
  }));
  const result = await narrowEmptyColumns(dir);
  assert.deepEqual(result.restored, [{ view: 'exercise-list', restored: ['category', 'muscleGroup'] }]);
  assert.deepEqual((await written(dir)).surfaces['exercise-list'].columns,
    ['name', 'category', 'muscleGroup'], '被推翻的预测不再是地板');
  // 一半的修复形状：只改 industry/ 而契约不动，页面照样不画，浏览器 QA 反而报
  // `has unexpected visible fields`。
  assert.deepEqual((await contractViews(dir))[0].columns, ['name', 'category', 'muscleGroup'],
    '渲染器读的是 contract.ts，列必须一路还回去');
  // `contact` 是 provider 会剥掉的类型：无论谁填、填得多好都回不来。
  assert.ok(!(await contractViews(dir))[0].columns.includes('contact'));
});

// 人写的收窄是产品决定，证据不推翻它——两条规则必须能分开，否则修好一个方向就毁掉另一个。
test('人写的收窄不因为种子填上了值就被撑开', async () => {
  const dir = await rootWithContract([
    { id: 'exercise-list', archetype: 'EntityList', columns: ['name'] },
  ]);
  await writeFile(path.join(dir, 'industry/surface-projection.json'), JSON.stringify({
    schemaVersion: 1,
    surfaces: {
      'exercise-list': {
        columns: ['name'],
        reason: '访客看的是练习目录，肌肉群和分类是教练后台的事。',
      },
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Exercise',
      mode: 'initial-data',
      records: [{ name: '深蹲', category: '下肢', muscleGroup: '股四头肌' }],
    }],
  }));
  assert.equal(await narrowEmptyColumns(dir), null, '没有 `by` 的条目是决定，不是预测');
  assert.deepEqual((await contractViews(dir))[0].columns, ['name']);
});

// 还回来的那一趟必须是幂等的，否则「已落地产品上重跑 --apply 是免费的」这条就不成立了。
test('还回列之后重跑不再改动任何东西', async () => {
  const dir = await rootWithContract([
    { id: 'exercise-list', archetype: 'EntityList', columns: ['name'] },
  ]);
  await writeFile(path.join(dir, 'industry/surface-projection.json'), JSON.stringify({
    schemaVersion: 1,
    surfaces: {
      'exercise-list': { by: 'nocode-unfillable', columns: ['name'], reason: 'predicted unfillable before seeding.' },
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{ entity: 'Exercise', mode: 'initial-data', records: [{ name: '深蹲', category: '下肢' }] }],
  }));
  assert.ok(await narrowEmptyColumns(dir), '第一趟要还');
  assert.equal(await narrowEmptyColumns(dir), null, '第二趟没有东西可动');
});
