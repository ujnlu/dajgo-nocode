// 状态值怎么读，以及删除按钮有多重。
//
// 两个都来自同一张交付截图：一个 zh-CN 看板的三列表头写着 `disabled` / `enabled` /
// `assigned`，卡片标题却是 资料归档、流程节点确认；同一份产品的表格里，编辑/启用/删除
// 是三个等宽描边按钮，红色那个在每一行最先被看到。
//
// 这些是纯渲染判断，但它们的实现分散在 forge 的 business 层和 nocode 的 fragment 里，
// 且都 import `@/contract`，node 直接导入不了。所以断言读的是源码——读的是**结构**
// （谁调用谁、哪个常量出现在哪），不是文案。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { forgeRoot } from '../scripts/lib/assets.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const STRUCTURES = path.join(ROOT, 'template-fragment/structures');

async function businessRecords() {
  return readFile(path.join(await forgeRoot(), 'templates/web-db-user/client/src/business/records.ts'), 'utf8');
}

test('optionLabel 在包没写文案时回落到通用生命周期词表', async () => {
  const source = await businessRecords();
  assert.match(source, /if \(contract\?\.optionLabels\?\.\[value\]\) return contract\.optionLabels\[value\];/u,
    '声明的文案优先，其次才是词表——反过来会覆盖掉包自己写的话');
  // 而字段认得这个值时，搜索到此为止：`stateLabel` 是跨实体扫的，那是「不知道是哪个字段」
  // 时的兜底，不是「知道」时该走的路。实测：`Caja.estado` 把 `Pendiente` 改名成
  // 「Pendiente de apertura」、`Compra.estado` 原样留着，于是全契约只有一条 optionLabels
  // 命中这个值，扫描集合大小为 1，采购页的筛选片印上了钱箱的说法。
  assert.match(source, /if \(\(contract\?\.options \?\? \[\]\)\.includes\(value\)\) return lifecycleWord\(value\);/u,
    '字段声明了这个值就不该再去别的实体找名字');
  assert.match(source, /export function lifecycleWord/u, '词表那一半要能被单独取用');
  const table = /zh: \{([\s\S]*?)\n  \},/u.exec(source);
  assert.ok(table, 'zh 词表必须存在');
  const keys = [...table[1].matchAll(/(\w+):/gu)].map(entry => entry[1]);
  // 截图里那三个词，以及一个真实产品的全部 33 个状态值里最常见的几个。
  for (const word of ['disabled', 'enabled', 'assigned', 'draft', 'active', 'archived', 'signed']) {
    assert.ok(keys.includes(word), `词表缺 ${word}`);
  }
  assert.ok(keys.length >= 40, `词表只有 ${keys.length} 条，覆盖不了一份 PRD 派生产品的状态集`);
});

test('词表只答通用词，产品自己的词原样返回', async () => {
  const source = await businessRecords();
  // 归一化后查表，查不到就返回原值——没有第二次猜测。
  assert.match(source, /return table\[key\] \?\? value;/u);
  assert.ok(source.includes("replace(/[\\s_-]+/gu, '')"),
    '`in-progress` / `in_progress` / `inprogress` 要归一到同一个键');
});

test('transition 按钮的名字：包命名的命令优先，没命名的读状态', async () => {
  const source = await businessRecords();
  assert.match(source, /return label && label !== step\.to \? label : stateLabel\(step\.to\);/u);
});

test('StatusChip 读状态，而不是把枚举值打在屏幕上', async () => {
  const source = await readFile(path.join(STRUCTURES, 'status-tone.tsx'), 'utf8');
  assert.match(source, /entity && field \? optionLabel\(entity, field, state\) : stateLabel\(state\)/u);
  assert.doesNotMatch(source, /\{state\}\{count/u, '旧的裸值渲染不能回来');
});

test('行内和卡片里的删除不是描边按钮', async () => {
  // `DESTRUCTIVE_ACTION` 仍然导出——一个以删除为主题的确认对话框该用它——但渲染器里
  // 一处都不该再用：表格每行画一个描边红按钮，一屏就是五个。
  for (const file of ['entity-list-view.tsx', 'record-cards.tsx', 'entity-view-adapters.tsx',
    'dashboard-view.tsx', 'entity-detail-view.tsx']) {
    const source = await readFile(path.join(STRUCTURES, file), 'utf8');
    const live = source.replace(/^\s*\/\/.*$/gmu, '').replace(/\{\/\*[\s\S]*?\*\/\}/gu, '');
    assert.doesNotMatch(live, /className=\{(?:cn\()?DESTRUCTIVE_ACTION/u,
      `${file} 仍在用描边的破坏性按钮`);
    assert.match(live, /QUIET_DESTRUCTIVE/u, `${file} 应当用安静的那一档`);
  }
});

test('安静的删除在静止时不上色，红色留给 hover 和聚焦', async () => {
  const source = await readFile(path.join(STRUCTURES, 'design-system.ts'), 'utf8');
  const declaration = /export const QUIET_DESTRUCTIVE = ([\s\S]*?);\n/u.exec(source);
  assert.ok(declaration, 'QUIET_DESTRUCTIVE 必须存在');
  const value = declaration[1];
  assert.match(value, /text-muted-foreground/u, '静止态与其他行内动作同色');
  assert.match(value, /hover:text-destructive/u);
  assert.doesNotMatch(value, /border/u, '行已经在一个有边框的表面里，再画框就是框中框');
});

test('状态的颜色读的是标签，不是枚举 slug', async () => {
  // 词表是中英双语的成果词，而 derive / prd-payload 产出的产品把 slug 传进来：
  // booked / done / cancelled 底下写着 已预约 / 已完成 / 已取消。`cancelled` 恰好在
  // danger 里、`done` 不在 success 里，于是实测的理发店控制台把「已取消」标红、
  // 「已完成」留灰——词表在读英文，读者在读中文，对上纯属运气。
  // 语料 1125 个 value≠label 的状态选项里，242 个两边判出不同色调，114 个纯丢失。
  const source = await readFile(path.join(STRUCTURES, 'status-tone.tsx'), 'utf8');
  const stripped = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.match(stripped, /function matchedTone\(state: string, label\?: string\)/u,
    '匹配器必须能拿到标签');
  // 顺序是判据本身：标签在前，值兜底。
  assert.match(stripped, /for \(const source of \[label, state\]\)/u,
    '标签优先于 slug，不能反过来');
  // 去冲突扫描必须用同一份标签，否则两个值在词表语言里撞色、在读者语言里不撞。
  // `!declaredTone(...) &&` 是后加的：自己声明了 category 的值不是词表的竞争者——它的色调
  // 不是从词表拿的，把它算成竞争者会把词表匹配到的那个值挤下一个没人用的颜色。标签这一半
  // 没变，两边仍读同一个 `labelOf`。
  assert.match(stripped, /states\?\.find\(candidate => !declaredTone\(options, candidate\)\s*\n?\s*&& matchedTone\(candidate, labelOf\?\.\(candidate\)\) === tone\)/u,
    '同色去冲突要和取色读同一份标签');
  // 芯片把它自己已经在渲染的那份标签交给取色。第四个参数是声明的极性，从选项自己的
  // `category` 上读，没有声明就一个字也不推断。
  //
  // 传的是 `declared` 而不是 `options`：调用点不传的时候，芯片自己经由 `declaredPolarity`
  // 去读契约。这一改是必要的——`options` 这个参数写好之后**八个调用点一个都没传**，声明
  // 是对的、判断是对的、中间那一段是断的。芯片手上有 entity 和 field，查声明就是它的活。
  assert.match(stripped, /statusAppearance\(states, state,\s*\n?\s*entity && field \? value => optionLabel\(entity, field, value\) : undefined,\s*\n?\s*declared\)/u,
    '芯片的文字和颜色必须来自同一个 optionLabel');
  assert.match(stripped, /const declared = options \?\? \(entity && field \? declaredPolarity\(entity, field\) : undefined\)/u,
    '调用点不传时芯片自己读声明，而不是把「记得传」摊给每一个调用点');
});

test('汇总带的分布条按状态语义上色，不按位置取图表色', async () => {
  // 分段条与它上面的芯片读同一份声明、同一个顺序:先 `category`,再词表,最后才是按位置的
  // 图表色 —— 那一步只给既没声明也没词可认的取值,而且和芯片一样按位置,所以两处永远一致。
  // 曾经的写法把 `group.options` 传给一个根本不读第一个参数的 `statusTone`,葡语的
  // `enviada`(声明 positive)在芯片上是绿的,在条上是灰的。
  const source = await readFile(path.join(STRUCTURES, 'collection-summary.tsx'), 'utf8');
  const stripped = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.doesNotMatch(stripped, /var\(--chart-\$\{/u,
    '分段条不该自己按位置取 --chart-N;位置回落只在 statusSwatch 里,和芯片一处');
  assert.match(stripped, /background: statusSwatch\(group\?\.options, bucket\.value/u,
    '分段条的颜色由 statusSwatch 决定');
  assert.match(stripped, /declaredPolarity\(entity, group\.name\)/u,
    '分段条要把这一列声明的 category 交给 statusSwatch');
  const tone = await readFile(path.join(STRUCTURES, 'status-tone.tsx'), 'utf8');
  const swatch = tone.slice(tone.indexOf('export function statusSwatch('));
  assert.match(swatch.slice(0, 900), /const stated = declaredTone\(options, state\);[\s\S]*matchedTone\(state, labelOf\?\.\(state\)\)[\s\S]*var\(--chart-\$\{\(index % 5\) \+ 1\}\)/u,
    '顺序是:声明的 category → 词表 → 按位置的图表色');
  const toneFn = tone.slice(tone.indexOf('export function statusTone('));
  assert.match(toneFn.slice(0, 1400), /declaredTone\(declared[^)]*\)\s*\?\?\s*matchedTone\(state, label\)/u,
    'statusTone 自己也先读声明');
});
