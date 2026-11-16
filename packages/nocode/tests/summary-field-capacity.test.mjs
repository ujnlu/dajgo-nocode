// 卡片上放哪几个字段：作者点名的那几个，以及没人点名时的主次顺序。
//
// 两件事，一个函数管。
//
// **第一件**：`compactFields` 是 pack 在实体的 `ui` 层写的「这条记录压缩成一行时读哪几个字段」，
// 全 417 个 pack 里 96 个实例、194 个实体，`rg -n compactFields -g '!*.json'` → **0 命中**。
// `declaredSummaryFields` 只读 `view.columns` / `view.summaryFields`，两个都是**视图**层的键；
// 实体层那个从没人读，于是每一个只在实体上点名过的产品都落进类型排序猜测器。
// 这是同一条 allowlist 第四次吞掉一份投影 —— `metrics`、`charts`、`summaryFields` 是前三次,
// `open-shell.mjs:856-874` 自己把这条规律写下来了。
//
// **第二件（真因）**：没有声明时的兜底 `summaryFieldsFor` 是一个**纯桶排序**：
// `options>0 → 0`、`date → 1`、`person → 2`、`money → 3`、`numeric → 4`、`relation → 5`、其余 6，
// 取前 N。桶内按声明顺序，桶之间**没有任何约束**。后果实测于 417 个 pack 的 1337 个实体
// （≥5 字段、4 个格子全填满）：
//
//   - **650 个（48.6%）** 把一个 `required` 字段挤掉、换进一个可选字段。
//     `WellnessBooking` 选出 `status, preferredDate, ownerId, partySize`，
//     而必填的 `phone` 落选 —— 一张预约卡片不写联系方式。
//   - **254 个（19.0%）** 实体上有 relation/person 列，四个格子**一个都没给它**。
//     `TableReservation` 选出 `preferredTime, partySize, seatPreference, status` 四个 select，
//     `ownerId` 落选 —— 卡片说清了这次预订的每一个属性，唯独没说是谁订的。
//   - **174 个（13.0%）** 四格里三格以上是枚举。
//
// 这就是 `fill` / `hierarchy` 同时被扣的形状：格子是填满的（所以「多放几列」修不了它），
// 但填进去的是**同一类**低区分度的值，主次不分 —— 谁/什么时候/多少钱都没进来，
// 四个 select 之间没有层级可言。
//
// 修法不引入字段名词表（本仓库已有 11 个猜测器、四次因「同一语义两份实现」翻车）。
// 只读已有的声明信号：`required`（`FieldContract.required`，`projectContract` 已投出）
// 与字段自己的 `type`（relation / person 就是「这条记录关于谁」的声明）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forgeFile } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRUCTURES = path.join(ROOT, 'template-fragment/structures');
const fragment = name => readFile(path.join(STRUCTURES, name), 'utf8');

const { rankedSummaryFields, summaryFieldCandidates } = await import(
  '../template-fragment/structures/summary-capacity.ts');

const names = fields => fields.map(field => field.name);

// 一张服务请求卡片。四个 select、两个关联、一个必填电话 —— 也就是上面那两类实测缺陷的形状。
const SERVICE_REQUEST = [
  { name: 'requestNo', label: '单号', type: 'text', required: true },
  { name: 'customerName', label: '客户', type: 'relation', relationEntity: 'Customer', required: true },
  { name: 'offering', label: '服务项', type: 'relation', relationEntity: 'Plan' },
  { name: 'status', label: '状态', type: 'select', options: ['new', 'triage', 'done'], required: true },
  { name: 'priority', label: '优先级', type: 'select', options: ['low', 'high'] },
  { name: 'channel', label: '渠道', type: 'select', options: ['web', 'phone'] },
  { name: 'region', label: '大区', type: 'select', options: ['north', 'south'] },
  { name: 'createdAt', label: '创建时间', type: 'datetime' },
  { name: 'contractValue', label: '合同额', type: 'currency' },
];

test('声明了 compactFields 的实体，卡片读的是作者点名的那几个字段', async () => {
  const source = await fragment('field-render.tsx');

  // 只看函数体，不看文档注释 —— 注释里提到这个键不等于代码读了它。
  const start = source.indexOf('export function declaredSummaryFields');
  assert.ok(start > 0, 'declaredSummaryFields is gone');
  const body = source.slice(start, source.indexOf('\n}', start));

  // 声明优先于猜测器：`declaredSummaryFields` 必须也认实体 `ui` 层的 `compactFields`。
  assert.match(body, /compactFields/u,
    'declaredSummaryFields 仍然只读视图层的键；实体 `ui.compactFields` 的 96 个实例继续零消费');
  // 读的是实体契约，不是又从 view 上找一个同名键。
  assert.match(body, /entityContract\(entity\)\?\.compactFields/u,
    'compactFields 是实体层的声明，必须从 entityContract 读');

  // 视图层的声明比实体层更具体（作者是为**这个**页面写的），所以求值顺序不能反。
  // 断言三元链本身，而不是文本位置：`compact` 是个局部变量，声明在哪一行不决定它何时被选中。
  const chain = /const declared = ([\s\S]*?);\n/u.exec(body)?.[1] ?? '';
  assert.ok(chain.length > 0, '找不到那条三元链');
  assert.ok(
    chain.indexOf('view.columns') < chain.indexOf('view.summaryFields')
    && chain.indexOf('view.summaryFields') < chain.indexOf('compact'),
    'view.columns → view.summaryFields → compactFields：视图层的点名比实体层更具体，'
    + `实际的链是 ${JSON.stringify(chain)}`);
});

test('compactFields 要活着到达客户端契约，否则渲染器读什么都读不到', async () => {
  // `forgeFile` 而不是 `../../new-sKills/…`：后者在仓库里对、在装好的技能里全错，
  // forge 在包里是 `vendor/dajgo-forge/`。见 tests/paths.mjs。
  const { projectContract } = await import(
    pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));
  const projected = projectContract({
    app: {
      entities: [{
        name: 'MemorialDeceased',
        primaryField: 'fullName',
        ui: { compactFields: ['fullName', 'graveNumber', 'deathDate', 'status'] },
        fields: [
          { name: 'fullName', type: 'text' },
          { name: 'graveNumber', type: 'text' },
          { name: 'deathDate', type: 'date' },
          { name: 'status', type: 'select', options: ['a', 'b'] },
        ],
      }],
      roles: { roles: { admin: { access: '*' } } },
      views: [],
    },
  });

  assert.deepEqual(
    projected.entities[0].compactFields,
    ['fullName', 'graveNumber', 'deathDate', 'status'],
    'projectContract 的 allowlist 把 `ui.compactFields` 丢掉了——这是同一条 allowlist 第四次'
    + '吞掉一份投影（前三次是 metrics / charts / summaryFields）');
});

test('无声明时：必填列不会被可选列挤掉', () => {
  // `WellnessBooking` 的形状：必填的联系方式落选，四个格子给了 status/date/owner/partySize。
  const picked = rankedSummaryFields(SERVICE_REQUEST, { exclude: ['requestNo'], limit: 4 });

  const required = SERVICE_REQUEST
    .filter(field => field.required && field.name !== 'requestNo')
    .map(field => field.name);
  const missed = required.filter(name => !names(picked).includes(name));
  const optionalIn = picked.filter(field => !field.required).map(field => field.name);

  assert.deepEqual(missed, [],
    `必填列 ${missed.join(',')} 落选，而可选列 ${optionalIn.join(',')} 进来了`
    + '——实测 417 个 pack 里 650 个实体（48.6%）是这个形状');
});

test('无声明时：实体有关联/人员列，摘要行必须说清这条记录关于谁', () => {
  // `TableReservation` 的形状：四个 select 占满，`ownerId` 落选。
  const picked = rankedSummaryFields(SERVICE_REQUEST, { exclude: ['requestNo'], limit: 4 });
  const subjectish = picked.filter(field =>
    String(field.type).toLowerCase() === 'relation'
    || ['user', 'person', 'owner', 'assignee'].includes(String(field.type).toLowerCase()));

  assert.ok(subjectish.length > 0,
    `摘要行 ${names(picked).join(',')} 里没有任何关联/人员列，而实体声明了 `
    + 'customerName / offering——实测 254 个实体（19.0%）是这个形状');
});

test('无声明时：四个格子不会全是同一类值', () => {
  const picked = rankedSummaryFields(SERVICE_REQUEST, { exclude: ['requestNo'], limit: 4 });
  const enums = picked.filter(field => field.options && field.options.length > 0);

  // 「填满了」不等于「更好」：四个枚举之间没有主次，`hierarchy` 扣的就是这个。
  assert.ok(enums.length <= 2,
    `摘要行 ${names(picked).join(',')} 里有 ${enums.length} 个枚举列；`
    + '同类值堆在一起没有层级，填满反而更难分辨主次');
});

test('主次顺序稳定且可解释：状态领头，其余按声明信号而非声明位置', () => {
  const picked = names(rankedSummaryFields(SERVICE_REQUEST, { exclude: ['requestNo'], limit: 4 }));

  // 状态仍然第一 —— 这是原猜测器判对的那一条,不许退化。
  assert.equal(picked[0], 'status', '状态列不再领头；这是原排序判对的一条');
  // 排序必须是确定的：同一份输入两次调用同一个答案。
  assert.deepEqual(
    picked,
    names(rankedSummaryFields(SERVICE_REQUEST, { exclude: ['requestNo'], limit: 4 })),
    '排序不确定');
});

test('已有声明的产品行为不退化：候选集仍然排除图片与长文', () => {
  const fields = [
    { name: 'title', label: '标题', type: 'text', required: true },
    { name: 'cover', label: '封面', type: 'image' },
    { name: 'body', label: '正文', type: 'longtext' },
    { name: 'notes', label: '备注', type: 'richtext' },
    { name: 'status', label: '状态', type: 'select', options: ['a', 'b'] },
  ];
  const candidates = names(summaryFieldCandidates(fields, ['title']));

  assert.ok(!candidates.includes('cover'), '图片列不该进摘要行：卡片已经把图画在上面了');
  assert.ok(!candidates.includes('body'), '长文列不该进摘要行');
  assert.ok(!candidates.includes('notes'), '富文本列不该进摘要行');
  assert.deepEqual(candidates, ['status']);
});

test('limit / exclude 的语义不变，空实体不炸', () => {
  assert.deepEqual(rankedSummaryFields([], { limit: 4 }), []);
  assert.deepEqual(
    names(rankedSummaryFields(SERVICE_REQUEST, { exclude: ['requestNo'], limit: 1 })),
    ['status']);
  // 排除的列一个都不许出现。
  const picked = names(rankedSummaryFields(SERVICE_REQUEST, {
    exclude: ['requestNo', 'status', 'customerName'], limit: 4,
  }));
  for (const gone of ['requestNo', 'status', 'customerName']) {
    assert.ok(!picked.includes(gone), `${gone} 被排除了却还在摘要行里`);
  }
});

test('猜测器不长出字段名词表', async () => {
  const source = await readFile(path.join(STRUCTURES, 'summary-capacity.ts'), 'utf8');
  const code = source.split('\n').filter(line => !/^\s*(?:\/\/|\*|\/\*)/u.test(line)).join('\n');

  // 本仓库已有 11 个猜测器、四次因「同一语义两份实现」翻车。这条规则读类型与必填性,
  // 两个都是声明；一旦有人往里加中文业务词或英文字段名白名单，这条测试要响。
  assert.doesNotMatch(code, /[\u4e00-\u9fa5]/u,
    'summary-capacity.ts 的代码里出现了中文业务词——这是在长一个字段名词表');
  // `field.name` 只许用来做排除集的查找（调用方给的名字），不许拿来和业务词比。
  assert.doesNotMatch(code, /field\.name\s*(?:===|==|!==|!=)\s*['"`]/u,
    'summary-capacity.ts 把字段名和字面量比了——排序只许读 type、options 与 required');
  assert.doesNotMatch(code, /\bname\b[\s\S]{0,20}?\b(?:test|match|includes|startsWith|endsWith)\s*\(/u,
    'summary-capacity.ts 对字段名做了正则/子串匹配——这正是那 11 个猜测器的做法');
  // 排序的决胜键只有这三个声明。多出第四个输入维度就要在这里说清楚。
  const sorted = /bucket\.sort\(([\s\S]*?)\n  \}/u.exec(code)?.[1] ?? '';
  assert.ok(sorted.length > 0, '找不到桶内排序');
  assert.match(sorted, /required/u, '桶内排序不读 `required`——必填性是主次的声明来源');
  assert.doesNotMatch(sorted, /\.label\b/u, '桶内排序读了 `label`——那是给人看的字，不是声明');
});
