// formula 的函数一族(len / ceil / floor / round / abs / min / max / if)与表单上的实时预览。
//
// 起因是一份短信面板的验收:「输入短信内容时,系统实时显示字符数、分段数和预计信用扣除详情」。
// 三个量都是这条记录自己的列上的算术,却没有一个能用 `+ - * /` 写出来 —— 字符数不是数字列,
// 取整不是四则,分支不是比较 —— 于是被迫写进 `business-rules.ts`,而那里算出来的值只在保存
// 之后出现,「实时」从来没有兑现。修的是三处:服务端求值器多学一组函数;客户端多一份同语法
// 的求值器给表单做预览;新建表单不再把带 formula 的派生列整个丢掉。
//
// 两份求值器之间唯一的合同就是下面那张表:同一句表达式、同一条记录,两边必须给同一个数。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { createFormFieldsFor } from '../template-fragment/structures/form-sections.ts';
import { forgeFile, sharedFile } from './paths.mjs';

const server = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/formula-fields.ts'));
const clientPath = await forgeFile('templates', 'web-db-user', 'client', 'src', 'components', 'structures', 'formula-preview.ts');
const client = await import(pathToFileURL(clientPath).href);

const BODY_91 = '【玫瑰花艺】亲爱的会员您好，感谢您一直以来的支持。本周末店内所有鲜花花束限时八折，进口厄瓜多尔玫瑰买十送二，另有干花花环手作课程开放报名，名额有限，欢迎回复本短信预约或直接到店选购。';
const SEGMENTS = 'if(len(body) <= 70, 1, ceil(len(body) / 67))';

// 表达式 × 记录 → 期望值。两边都要答对。
const TABLE = [
  ['len(body)', { body: '你好abc' }, 5],
  ['len(body)', { body: BODY_91 }, 91],
  ['len(body)', {}, 0, '还没写字的正文是 0 个字符,不是「没有值」'],
  ['len(body)', { body: '😀😀' }, 2, '按码点数,不按 UTF-16 单元'],
  [SEGMENTS, { body: '短信' }, 1],
  [SEGMENTS, { body: BODY_91 }, 2],
  [SEGMENTS, { body: 'x'.repeat(140) }, 3],
  [SEGMENTS, {}, 1, '空正文按 1 段预告 —— 表单打开时的预览'],
  ['ceil(a / b)', { a: 7, b: 2 }, 4],
  ['floor(a / b)', { a: 7, b: 2 }, 3],
  ['round(a / b)', { a: 7, b: 2 }, 4],
  ['abs(a - b)', { a: 2, b: 5 }, 3],
  ['min(a, b, 3)', { a: 5, b: 2 }, 2],
  ['max(a, b)', { a: 5, b: 2 }, 5],
  ['if(qty > 0, total / qty, 0)', { qty: 0, total: 10 }, 0, '没被选中的那一支除以零不影响'],
  ['if(qty > 0, total / qty, 0)', { qty: 4, total: 10 }, 2.5],
  ['if(flag, 1, 2)', {}, null, '条件缺席就没有答案'],
  ['min(a, b)', { a: 1 }, null, '缺一个操作数就是 null,不是把它当 0'],
  ['sqrt(a)', { a: 4 }, null, '不认识的函数整条作废'],
  ['round + 1', { round: 2 }, 3, '叫 round 的字段照旧是字段,只有紧跟 ( 才是函数'],
  ['len(body', { body: 'x' }, null, '括号不配对'],
  ['(a - b) > 0', { a: 3, b: 1 }, 1, '原有的比较与括号照旧'],
  ['dateDiff(b, a)', { a: '2020-03-01', b: '2020-03-31' }, 30, '原有的日期算术照旧'],
];

test('服务端求值器算得出函数一族', () => {
  for (const [expression, record, expected, why] of TABLE) {
    assert.equal(server.evaluateFormula(expression, record), expected, `${expression} on ${JSON.stringify(record)}${why ? ' — ' + why : ''}`);
  }
});

test('客户端预览求值器与服务端在同一张表上逐条同答', () => {
  for (const [expression, record, expected, why] of TABLE) {
    assert.equal(client.evaluateFormula(expression, record), expected, `client: ${expression} on ${JSON.stringify(record)}${why ? ' — ' + why : ''}`);
    assert.equal(client.evaluateFormula(expression, record), server.evaluateFormula(expression, record), `两边要同答: ${expression}`);
  }
});

test('结构化拼法两边同答,预览也认它', () => {
  const spec = { op: 'percentOf', left: 'spent', right: 'budget' };
  const row = { spent: 30, budget: 120 };
  assert.equal(client.formulaValue(spec, row), 25);
  assert.equal(server.formulaValuesFor([{ name: 'used', formula: spec }], row).used, 25);
  assert.equal(client.formulaPreview({ formula: spec }, row), 25);
  assert.equal(client.formulaPreview({ formula: 'segments' }, {}), null, '算不出来的预览是 null,交给调用方回落到那句说明');
  assert.equal(client.formulaPreview({ derived: true }, { a: 1 }), null, '没有 formula 的派生列没有预览');
});

test('新建表单保留带 formula 的派生列(给预览),仍丢掉算不出来的那些', () => {
  const fields = [
    { name: 'label', label: '摘要', type: 'text', required: true },
    { name: 'body', label: '正文', type: 'longText', required: true },
    { name: 'charCount', label: '字符数', type: 'number', derived: true, formula: 'len(body)' },
    { name: 'segments', label: '分段数', type: 'number', derived: true, formula: SEGMENTS },
    { name: 'spent', label: '已花', type: 'currency', derived: true },
    { name: 'used', label: '使用率', type: 'percent', derived: true, formula: { op: 'percentOf', left: 'spent', right: 'budget' } },
  ];
  const drawn = createFormFieldsFor(fields, null, 'label').map(field => field.name);
  assert.deepEqual(drawn, ['label', 'body', 'charCount', 'segments', 'used'],
    'rollup / 纯 derived 仍不上新建表单;两种拼法的 formula 都留下');
});

test('EntityForm 把带 formula 的派生列画成实时预览,算不出来时回落到那句说明', async () => {
  const form = await readFile(await forgeFile('templates', 'web-db-user', 'client', 'src', 'components', 'structures', 'entity-form.tsx'), 'utf8');
  assert.match(form, /import \{ evaluateFormula, formatFormulaPreview, formulaPreview \} from '\.\/formula-preview';/u);
  const branch = form.slice(form.indexOf('if (field.derived) {'), form.indexOf("if (mode === 'create' && field.generatedOnCreate)"));
  assert.match(branch, /const preview = formulaPreview\(field, values\);/u, '预览读的是表单当前的 values,不是保存过的记录');
  assert.match(branch, /data-formula-preview=\{preview === null \? undefined : field\.name\}/u, '有数时带上标记,浏览器 QA 与探针按它取证');
  assert.match(branch, /preview === null \? DERIVED_COPY : formatFormulaPreview\(preview\)/u, '算不出来就说「由系统自动维护」,不印一个错的数');
  assert.match(branch, /data-generated-field=\{field\.name\}/u, '原来那个标记还在:QA 靠它把这一格读成「表单说到了它」');
});

test('formula 走得到客户端:契约投影带它,FieldContract 认它', async () => {
  const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')).href);
  const contract = projectContract({ app: {
    id: 'sms',
    entities: [{
      name: 'SmsMessage', label: '短信', primaryField: 'label',
      fields: [
        { name: 'label', label: '摘要', type: 'text' },
        { name: 'body', label: '正文', type: 'longText' },
        { name: 'segments', label: '分段数', type: 'number', derived: true, formula: SEGMENTS },
        { name: 'sent', label: '已发', type: 'number', derived: true, rollup: { entity: 'Delivery', via: 'message', aggregate: 'count' } },
        { name: 'used', label: '使用率', type: 'percent', formula: { op: 'percentOf', left: 'a', right: 'b' } },
      ],
    }],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
  } });
  const fields = contract.entities[0].fields;
  const by = name => fields.find(field => field.name === name);
  assert.equal(by('segments').formula, SEGMENTS, '一句表达式原样到客户端');
  assert.deepEqual(by('used').formula, { op: 'percentOf', left: 'a', right: 'b' }, '结构化拼法也到');
  assert.equal(by('sent').formula, undefined, 'rollup 不带表达式:它要别的行');
  assert.equal(by('sent').derived, true);
  const types = await readFile(await forgeFile('templates', 'web-db-user', 'client', 'src', 'business', 'types.ts'), 'utf8');
  assert.match(types, /readonly formula\?: string \| FormulaSpecContract;/u);
  assert.match(types, /export type FormulaSpecContract = \{ readonly op: string; readonly left: string; readonly right: string \| number \};/u, '结构化拼法提成自己的类型:FieldContract 块里不能有嵌套的 `};`,读它的测试按第一个闭括号截断');
  const help = await readFile(await forgeFile('scripts', 'payload-help.mjs'), 'utf8');
  assert.match(help, /len\(textField\)/u, 'payload-help 要把函数一族写出来,否则作者不知道有它');
  assert.match(help, /previewed live on the create and edit forms/u);
});

test('预览的印法:整数原样、小数两位、按语言分组', () => {
  assert.equal(client.formatFormulaPreview(2, 'zh-CN'), '2');
  assert.equal(client.formatFormulaPreview(1234, 'en-US'), '1,234');
  assert.equal(client.formatFormulaPreview(2.5, 'en-US'), '2.5');
  assert.equal(client.formatFormulaPreview(1 / 3, 'en-US'), '0.33');
});

// ——— requiredWhen:条件必填,同一门语言 ———————————————————————————————————

test('requiredWhen 走完三跳:plan 白名单、契约投影、两侧类型', async () => {
  const { compileDomainPlan } = await import(pathToFileURL(await sharedFile('scripts', 'domain-plan.mjs')).href);
  const app = {
    id: 'sms', name: 'SMS',
    entities: [{
      name: 'SmsMessage', label: '短信', primaryField: 'recipient', primaryFieldRepeats: true,
      fields: [
        { name: 'recipient', label: '收件人', type: 'text', required: true },
        { name: 'body', label: '正文', type: 'longText', required: true },
        { name: 'confirmDeduction', label: '我已确认', type: 'boolean', requiredWhen: 'len(body) > 70' },
      ],
    }],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
  };
  const plan = compileDomainPlan({ app });
  const entities = Array.isArray(plan.entities) ? plan.entities : Object.values(plan.entities ?? {});
  const planned = entities.find(entity => entity.name === 'SmsMessage').fields.find(field => field.name === 'confirmDeduction');
  assert.equal(planned.requiredWhen, 'len(body) > 70', 'plan 白名单不放行,服务端永远读不到它');
  const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')).href);
  const projected = projectContract({ app }).entities[0].fields.find(field => field.name === 'confirmDeduction');
  assert.equal(projected.requiredWhen, 'len(body) > 70', '契约投影是白名单,不放行表单就看不见');
  const serverTypes = await readFile(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/types.ts'), 'utf8');
  assert.match(serverTypes, /requiredWhen\?: string;/u);
  const clientTypes = await readFile(await forgeFile('templates', 'web-db-user', 'client', 'src', 'business', 'types.ts'), 'utf8');
  assert.match(clientTypes, /readonly requiredWhen\?: string;/u);
  const help = await readFile(await forgeFile('scripts', 'payload-help.mjs'), 'utf8');
  assert.match(help, /"requiredWhen": "len\(body\) > 70"/u, 'payload-help 要写出这个键,否则作者不知道有它');
});

test('服务端在无条件必填之后按送上来的记录算 requiredWhen;未勾选的复选框算缺', async () => {
  const repo = await readFile(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'), 'utf8');
  const block = repo.slice(repo.indexOf('function normalizeData('), repo.indexOf('function normalizeData(') + 2600);
  assert.match(block, /evaluateFormula\(condition, data\) !== 1\) continue;/u, '条件按 1/0 读,和比较运算的答案同形');
  assert.match(block, /value === undefined \|\| value === null \|\| value === false/u, '一个没勾的确认框是 false,不是「填了个否」');
  assert.match(block, /is required when \$\{condition\}/u, '拒绝时说出是哪个条件让它必填');
  // 条件本身用同一个求值器算得出:超过 70 字必填,70 字以内不必填。
  assert.equal(server.evaluateFormula('len(body) > 70', { body: 'x'.repeat(71) }), 1);
  assert.equal(server.evaluateFormula('len(body) > 70', { body: 'x'.repeat(70) }), 0);
});

test('表单把 requiredWhen 算成当下的 required:星号、控件、复选框三处同一个布尔', async () => {
  const form = await readFile(await forgeFile('templates', 'web-db-user', 'client', 'src', 'components', 'structures', 'entity-form.tsx'), 'utf8');
  assert.match(form, /const requiredByCondition = typeof field\.requiredWhen === 'string'\s*\n\s*&& field\.requiredWhen\.trim\(\) !== ''\s*\n\s*&& evaluateFormula\(field\.requiredWhen, values as Record<string, unknown>\) === 1;/u);
  assert.match(form, /const required = Boolean\(field\.required\) \|\| requiredByCondition;/u, '算出来的那个仍是两半的并');
  assert.match(form, /\{required && <span className="ms-0\.5 text-destructive">\*<\/span>\}/u, '星号读的是算出来的那个');
  assert.doesNotMatch(form, /required=\{field\.required\}/u, '控件上不能还留着只读声明的那一份');
  // 复选框跟的是**条件**那一半,不是并起来的那个 —— 见 `required-boolean-false-is-a-value.test.mjs`:
  // 原生 required 加在复选框上是「必须勾选」,拿它表达无条件必填会锁死一条值为 false 的已存在
  // 记录(实测 D0 major,乘数 0.8)。而条件那一半必须还在,否则同意书闸门只剩服务端一侧。
  // 分支的边界取自它自己的三元,不取一个字节数。原先是 `slice(at, at + 1400)`,而 1400 是
  // 「当时那一支有多长」——2026-09 把复选框的标签挪到框旁边(此前它在上一行,框边什么都没有),
  // 这一支多了一个包裹 <label> 和两行 aria,`required=` 就掉出了那个窗口,而它一个字没改。
  // 判据要的是「**这一支里**的 required 读的是 requiredByCondition」,那就照这一支的两端切。
  const branchAt = form.indexOf("type === 'boolean' ? (");
  assert.ok(branchAt > 0, '布尔那一支不见了');
  const branchEnd = form.indexOf('LONG_TEXT.has(type) ? (', branchAt);
  assert.ok(branchEnd > branchAt, '布尔与长文本之间的边界不见了');
  const checkbox = form.slice(branchAt, branchEnd);
  assert.match(checkbox, /required=\{requiredByCondition\}/u, '必填的复选框是「必须勾上」,而那只对条件必填成立');
  assert.doesNotMatch(checkbox, /required=\{required\}/u, '这一支不许用并起来的那个布尔');
  assert.equal(client.evaluateFormula('len(body) > 70', { body: '短'.repeat(71) }), 1, '客户端同一句算式给同一个答案');
});
