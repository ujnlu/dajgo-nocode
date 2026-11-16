// A closed option reads as the word the pack wrote for it, on every surface.
//
// `optionLabels` is on every `FieldContract` that declares options, and exactly one
// surface used to read it: `StatusChip`, and only for the entity's *lifecycle* field.
// Everything else went through `formatFieldValue`, which is handed the field's `type` and
// not the field, so it printed the storage slug.
//
// Measured on a delivered Portuguese fitness console, one table row at a time:
//
//   「Situação」          Ativo / Pausado      <- the lifecycle field, the one that worked
//   「Tipo de wearable」  none / fitbit / apple_watch
//   「Grupo muscular」    chest / back / legs
//   「Dia da semana」     tuesday / wednesday
//   「Fonte dos dados」   manual / garmin
//   「Período de cobrança」 monthly / yearly
//   the trend chart's bars   manual, fitbit, apple_watch, garmin, other
//
// Every one of those words was already in the contract. The run that met this fixed it by
// hand inside the generated app, where the next `scaffold` reverts it -- so it is fixed
// here, in one function the three surfaces call, because the shape of the defect was that
// each of them had to remember separately and two did not.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import { optionCopy } from '../template-fragment/structures/option-copy.ts';
import { scratchDir } from './paths.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const structure = name => readFile(
  path.join(here, '..', 'template-fragment', 'structures', name), 'utf8',
);

const WEARABLE = { optionLabels: { none: 'Nenhum', fitbit: 'Fitbit', apple_watch: 'Apple Watch' } };

test('the declared copy answers, for a value that is not a lifecycle state', () => {
  assert.equal(optionCopy(WEARABLE, 'apple_watch'), 'Apple Watch');
  assert.equal(optionCopy(WEARABLE, 'none'), 'Nenhum');
});

test('a value the pack does not name is returned unchanged, not blanked or invented', () => {
  // A record written before an option was added. Showing the slug is worse than showing
  // the copy and far better than showing nothing.
  assert.equal(optionCopy(WEARABLE, 'garmin'), 'garmin');
});

test('a field with no closed options is untouched', () => {
  assert.equal(optionCopy({}, 'Rafael Nogueira'), 'Rafael Nogueira');
  assert.equal(optionCopy(null, 'Rafael Nogueira'), 'Rafael Nogueira');
  assert.equal(optionCopy(undefined, 42), 42);
});

test('a non-string value never indexes the table', () => {
  // `optionLabels: {"1": "…"}` must not be able to rewrite a quantity, a rating or a
  // boolean into somebody's enum copy.
  const numeric = { optionLabels: { 1: 'Um', true: 'Sim' } };
  assert.equal(optionCopy(numeric, 1), 1);
  assert.equal(optionCopy(numeric, true), true);
});

test('null and undefined pass through, so an empty cell stays empty', () => {
  assert.equal(optionCopy(WEARABLE, null), null);
  assert.equal(optionCopy(WEARABLE, undefined), undefined);
});

test('the three surfaces that print a value all route through it', async () => {
  // The check that matters: a fourth surface can be added and get this for free, but the
  // three that carried the defect must not drift back to the bare formatter.
  const field = await structure('field-render.tsx');
  assert.match(field, /optionCopy\(field, resolved\)/u,
    'FieldValue formats the raw value again — every card, detail row and cell prints slugs');

  const chart = await structure('chart-view.tsx');
  assert.match(chart, /optionCopy\(\s*dimension\.field\s*,\s*key\s*\)/u,
    'the chart axis labels buckets by their storage key again');

  const table = await structure('record-table.tsx');
  // The free-text branch is the one that carried it: a closed option that is not the
  // lifecycle field never reaches the chip branch above it.
  assert.match(table, /<FieldValue field=\{field\} value=\{record\[field\.name\]\} \/>\s*<\/span>/u,
    'the table free-text cell went back to formatFieldValue');
  assert.match(table, /<StatusChip[\s\S]{0,200}entity=\{entity\}[\s\S]{0,80}field=\{field\.name\}/u,
    'StatusChip lost the entity/field pair it needs to look the copy up');
});

test('图表桶映射执行真实回调：枚举读文案，关系读名称，数值不变', async () => {
  const source = await structure('chart-view.tsx');
  // 聚合后的最后一层负责标签；运行该回调，不在测试里另写映射逻辑。
  const callback = /\.map\(\s*(\(\s*\{\s*key\s*,\s*value\s*\}\s*\)\s*=>[\s\S]*?)\);/u.exec(source)?.[1];
  assert.ok(callback, '找不到图表实际使用的桶标签映射');
  const mapFor = field => runInNewContext(callback, {
    dimension: { field }, optionCopy, relationNames: {
      labelOf: (name, key) => { assert.equal(name, 'owner'); assert.equal(key, 'account-1'); return '林小满'; },
    },
  });
  const enumMap = mapFor({ ...WEARABLE, name: 'wearable', type: 'select' });
  assert.deepEqual(structuredClone(enumMap({ key: 'apple_watch', value: 7 })), { label: 'Apple Watch', value: 7 });
  assert.deepEqual(structuredClone(enumMap({ key: 'garmin', value: 3 })), { label: 'garmin', value: 3 });
  const relationMap = mapFor({ name: 'owner', type: 'relation', optionLabels: { 'account-1': '不应选用的枚举名' } });
  assert.deepEqual(structuredClone(relationMap({ key: 'account-1', value: 4 })), { label: '林小满', value: 4 });
});

test('`DeclaredField` declares it, or the value never reaches the renderer', async () => {
  const field = await structure('field-render.tsx');
  const declared = /export type DeclaredField = \{([\s\S]*?)\n\};/u.exec(field);
  assert.ok(declared, 'DeclaredField moved');
  assert.match(declared[1], /readonly optionLabels\?:/u);
});

test('合同里没有说法的闭集字段被报出来，而不是悄悄印出 slug', async () => {
  // `optionCopy()` 修的是**有话可查**的那一半。另一半是合同里根本没有 `optionLabels`：
  // 渲染器无词可用，照实印存储值——这是对的，本仓库不替产品编词。所以剩下唯一诚实的
  // 动作是把它报出来。语料标定：2,466 个闭集字段里 2,155 个拿不到 optionLabels，其中
  // 795 个（105/416 个包）取值是英文词。只报告，不判失败。
  const { optionCopyReport } = await import('../scripts/verify.mjs');
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');

  const app = async contract => {
    const dir = await scratchDir('nocode-optioncopy-');
    await mkdir(path.join(dir, 'client/src'), { recursive: true });
    await writeFile(
      path.join(dir, 'client/src/contract.ts'),
      `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`,
    );
    return dir;
  };
  const entity = fields => ({ name: 'Plan', label: '套餐', fields });

  const slugged = await app({
    locale: 'pt-BR',
    entities: [entity([{ name: 'period', label: 'Período', options: ['monthly', 'annual'] }])],
  });
  const report = await optionCopyReport(slugged);
  assert.equal(report.signal, 'OPTION_COPY_MISSING');
  assert.equal(report.fields, 1);
  assert.deepEqual(report.examples[0].values, ['monthly', 'annual']);
  await rm(slugged, { recursive: true, force: true });

  // 有 optionLabels 的字段不报——否则这条信号会把已经修好的那一半也算进来。
  const labelled = await app({
    locale: 'pt-BR',
    entities: [entity([{
      name: 'period', label: 'Período', options: ['monthly'], optionLabels: { monthly: 'Mensal' },
    }])],
  });
  assert.equal(await optionCopyReport(labelled), undefined);
  await rm(labelled, { recursive: true, force: true });

  // 画幅和优先级不是待翻译的词。这一条是收紧规则的理由：纯 ASCII 太松。
  const notWords = await app({
    locale: 'zh-CN',
    entities: [entity([
      { name: 'aspect', label: '画幅', options: ['9:16', '1:1'] },
      { name: 'priority', label: '优先级', options: ['P1', 'P2'] },
    ])],
  });
  assert.equal(await optionCopyReport(notWords), undefined);
  await rm(notWords, { recursive: true, force: true });

  // 英文产品不报：那里 slug 和读者的语言是同一种文字。
  const english = await app({
    locale: 'en-US',
    entities: [entity([{ name: 'period', label: 'Period', options: ['monthly', 'annual'] }])],
  });
  assert.equal(await optionCopyReport(english), undefined);
  await rm(english, { recursive: true, force: true });
});

test('渲染器自己答得上的生命周期词不再报成缺文案', async () => {
  // 这条信号原本的前提是「渲染器不替产品编词」，而那只对了一半：`records.ts` 的
  // `LIFECYCLE_WORDS` 给通用生命周期词准备了说法，`stateLabel` 是每个读面共用的那次
  // 查找。一份把状态写成 ascii slug 的 PRD（观察式 PRD 都这么写）于是被报了 30 个字段、
  // 建议逐个 `forge extend` 补文案——而页面上读到的本来就是「草稿」「已归档」。
  const { optionCopyReport } = await import('../scripts/verify.mjs');
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');

  const app = async (contract, records) => {
    const dir = await scratchDir('nocode-lifecycle-');
    await mkdir(path.join(dir, 'client/src/business'), { recursive: true });
    await writeFile(
      path.join(dir, 'client/src/contract.ts'),
      `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`,
    );
    if (records) await writeFile(path.join(dir, 'client/src/business/records.ts'), records);
    return dir;
  };
  // 形状照抄 records.ts：键名读得出来才算数，读不出来就当词表为空、照旧全报。
  const RECORDS = [
    'const LIFECYCLE_WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {',
    '  zh: {',
    "    draft: '草稿', archived: '已归档',",
    "    active: '生效中', inactive: '已停用',",
    '  },',
    '};',
    '',
  ].join('\n');
  const status = options => ({
    name: 'Tenant',
    label: '租户',
    fields: [{ name: 'status', label: '状态', options }],
  });

  const covered = await app(
    { locale: 'zh-CN', entities: [status(['draft', 'active', 'inactive', 'archived'])] },
    RECORDS,
  );
  assert.equal(await optionCopyReport(covered), undefined, '整份取值词表都答得上，页面上不是 slug');
  await rm(covered, { recursive: true, force: true });

  // 答一半仍然要报：那是一列中英混排，正是这条信号该点名的东西。
  const partly = await app(
    { locale: 'zh-CN', entities: [status(['draft', 'escalated'])] },
    RECORDS,
  );
  assert.equal((await optionCopyReport(partly)).fields, 1);
  await rm(partly, { recursive: true, force: true });

  // 读不到 records.ts 就退回全报——少报一条真缺陷比多报一条假缺陷贵。
  const noRenderer = await app(
    { locale: 'zh-CN', entities: [status(['draft', 'active'])] },
    null,
  );
  assert.equal((await optionCopyReport(noRenderer)).fields, 1);
  await rm(noRenderer, { recursive: true, force: true });
});
