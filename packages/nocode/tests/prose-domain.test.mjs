// 散文 PRD 的域推全 —— Lane A 的判据与它的纪律。
//
// R16 的四行实测(`nocode prd-payload --draft` 在 R13 五道题上的真实产物,99 个字段):
//
//   枚举密度         3.0%    (417 个出厂包 22.0%)
//   `relation` 字段  0 个    (`relationEdges()` 空集 ⇒ `rollup` 结构上不可达)
//   无 `name` 字段   57.6%   (`formula`/`lookupField` 全部不可达)
//   带分组键的视图   0 个    (38 个视图全 EntityList ⇒ `colorField` 无处可挂)
//
// 这份测试先红后绿,并且钉住这个模块的全部纪律:判据只读**结构** —— 分隔符、元素个数、
// 字符长度上界、互斥性、零间隔的邻接、实体标签的相等、状态机的**计数**、字段的**下标**。
// 不读业务词、不堆句式正则。最后一条用**行为**断言钉:把请求里所有实体名与字段名换成
// `q7x`/`f0b`,输出必须逐位不变。源码断言可以被绕过,行为断言不行。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  asciiCamel, draftFieldNames, statedRelations, statedValueSet, statedValueSets, unclaimedValueSets,
  unstatedParenthesisedFields, valueSet,
} from '../scripts/lib/prose-domain.mjs';
import { prdDraft } from '../scripts/prd-draft.mjs';
import { sectionByHeading, prdProseObjects, prdPersonaLabels } from '../scripts/prd-prose.mjs';

// ---------------------------------------------------------------------------
// 1) 闭值集:一段由分隔符连起来的短词序列,四条结构判据。
// ---------------------------------------------------------------------------

test('斜杠连起来的 2..10 个短词是一个取值域', () => {
  assert.deepEqual(valueSet('个人/企业'), ['个人', '企业']);
  assert.deepEqual(valueSet('月/双周/年/一次性'), ['月', '双周', '年', '一次性']);
  assert.deepEqual(valueSet('USD/IQD'), ['USD', 'IQD']);
});

test('一个元素不是取值域 —— 一个值不构成一个域', () => {
  assert.equal(valueSet('个人'), null);
  assert.equal(valueSet('PMP+日期+唯一编号'), null);
});

test('元素超过语料自己的上界(10)就不是枚举,是一句被切碎的话', () => {
  assert.deepEqual(valueSet(Array.from({ length: 10 }, (_, i) => `v${i}`).join('/')).length, 10);
  assert.equal(valueSet(Array.from({ length: 11 }, (_, i) => `v${i}`).join('/')), null);
});

test('元素超过 6 字就不是取值 —— 出厂语料中文选项 p99 是 5 字', () => {
  // 路径示例:`（形如 `/memorial/joao-batista-da-silva`）`。斜杠切得出三段,但有 22 字的元素。
  assert.equal(valueSet('形如 `/memorial/joao-batista-da-silva`'), null);
  assert.deepEqual(valueSet('一二三四五六/七'), ['一二三四五六', '七']);
  assert.equal(valueSet('一二三四五六七/八'), null);
});

test('重复的元素不是取值域', () => {
  assert.equal(valueSet('个人/企业/个人'), null);
});

test('`、` 不是取值域的分隔符 —— 同一份文档里它既连取值又连字段', () => {
  // `（含客户类型、产品选择、支付方式、预计交付日期、地址、邮箱、备注）` 是一个**字段**列表。
  assert.equal(valueSet('客户类型、产品选择、支付方式、预计交付日期、地址、邮箱、备注'), null);
  // 而 `、` 连的**取值**仍然读得到,只是走 `lifecycleDeclaration` 那扇已经存在的门。
});

// ---------------------------------------------------------------------------
// 2) 邻接是零间隔的。这是判据的一部分,不是实现细节。
// ---------------------------------------------------------------------------

test('取值域必须紧贴在字段标签后面 —— 零间隔', () => {
  const text = '字段包括名称、类别、预期金额、到期日或重复到期日、频率（月/双周/年/一次性）、提醒天数。';
  assert.deepEqual(statedValueSet(text, '频率'), ['月', '双周', '年', '一次性']);
  // 间隔放宽到几个字符,`到期日` 就会去认领 `频率` 的取值域 —— 实测踩过。
  assert.equal(statedValueSet(text, '到期日'), null);
  assert.equal(statedValueSet(text, '提醒天数'), null);
  assert.equal(statedValueSet(text, '名称'), null);
});

test('左边界也要对上 —— `重复到期日` 里的 `到期日` 不是一个 token', () => {
  const text = '到期日（月/年）。重复到期日。';
  assert.deepEqual(statedValueSet(text, '到期日'), ['月', '年']);
  assert.equal(statedValueSet(text, '重复到期日'), null);
});

test('同一个取值域写了几遍,取文档序第一次 —— 同一份输入总得到同一份输出', () => {
  const text = '客户类型（个人/企业）。……客户类型（个人/企业）。';
  assert.deepEqual(statedValueSet(text, '客户类型'), ['个人', '企业']);
});

test('只给**已声明的**字段补取值,不新增列', () => {
  const text = '销售导出（Excel/PDF）、地址（省/区县）、搜索栏（按姓名/墓穴编号）。';
  const objects = [{ label: '销售', fields: ['金额'] }];
  // 这三段都能被 `valueSet` 读成序列,但没有一个挂在已声明的字段上,所以一条都不发。
  // 只看括号内容的判据在 R13 四份 PRD 上是 12 个候选里 5 个对(42%) —— 那正是第 12 个猜测器。
  assert.equal(statedValueSets(text, objects).size, 0);
});

test('接不上的取值域按**位置**报出来 —— 沉默,但说清要补哪个字段', () => {
  // frappe-complex-03 的验收样本:§3 是一句 run-on 枚举、一个字段都没列,而它 §5 里写着
  // 三组闭值集。一条都接不上是对的(接上就是凭一个括号造一列),而**一条都不说**是不对的。
  const text = '客户管理：客户类型（个人/企业）、地址。支付规则：支持现金、汇款/EFT、信用卡（单次/分期）。销售导出（Excel/PDF）。';
  const found = unclaimedValueSets(text, [{ label: '客户', fields: [] }]);
  const byLabel = new Map(found.map(entry => [entry.label, entry.values]));
  assert.deepEqual(byLabel.get('客户类型'), ['个人', '企业']);
  assert.deepEqual(byLabel.get('信用卡'), ['单次', '分期']);
  // 导出格式与地址构件也在名单上 —— 它们**不是**取值域,而这份名单不判断这个:它给位置,
  // 判断留给读的人。把它们当字段接上的那条判据精确率只有 42%,报出来的代价是零。
  assert.deepEqual(byLabel.get('销售导出'), ['Excel', 'PDF']);
});

test('已声明的字段不进「接不上」名单 —— 它已经接上了', () => {
  const text = '频率（月/双周/年/一次性）。';
  assert.deepEqual(unclaimedValueSets(text, [{ label: '账单', fields: ['频率'] }]), []);
});

// ---------------------------------------------------------------------------
// 3) relation:判据是**子句**,不是字段标签含实体标签。
// ---------------------------------------------------------------------------

test('关系摘要的一条子句给出一条关系,方向就是子句的方向', () => {
  const objects = [
    { label: '计划账单', fields: ['名称', '频率'] },
    { label: '交易', fields: [] },
    { label: '分类', fields: [] },
    { label: '账户', fields: [] },
    { label: '负债', fields: [] },
    { label: '提醒记录', fields: ['主题'] },
  ];
  const lines = ['关系：计划账单可关联账户或负债；交易可关联分类和账户；提醒记录关联计划账单和交易。'];
  assert.deepEqual(statedRelations(lines, objects), [
    { from: '计划账单', to: '账户' },
    { from: '计划账单', to: '负债' },
    { from: '交易', to: '分类' },
    { from: '交易', to: '账户' },
    { from: '提醒记录', to: '计划账单' },
    { from: '提醒记录', to: '交易' },
  ]);
});

test('`，` 也分子句 —— 一行里串着的是几条独立的关系陈述', () => {
  const objects = ['用户', '经销商', '产品', '销售', '客户', '支付', '活动日志', '操作日志', '报价存档']
    .map(label => ({ label, fields: [] }));
  const lines = ['用户属于某个经销商（branch_id），销售记录关联客户、产品和支付信息，活动日志记录用户操作，报价存档仅属于创建者。'];
  const relations = statedRelations(lines, objects);
  // 只按 `。；;` 切,这一行会读成「用户 → 其余七个」一条 7 目标的假关系。
  assert.deepEqual(relations, [
    { from: '用户', to: '经销商' },
    { from: '销售', to: '产品' },
    { from: '销售', to: '客户' },
    { from: '销售', to: '支付' },
    { from: '活动日志', to: '用户' },
  ]);
});

test('把每个实体都点一遍的句子是对象枚举句,不是关系陈述 —— 判据是计数', () => {
  const objects = ['甲', '乙', '丙'].map(label => ({ label, fields: [] }));
  assert.deepEqual(statedRelations(['核心对象包括：甲、乙、丙。'], objects), []);
});

test('先抹掉已声明的字段标签,否则字段里的实体名会长出假关系', () => {
  const objects = [
    { label: '逝者', fields: ['全名'] },
    { label: '照片', fields: [] },
    { label: '记忆', fields: [] },
    { label: '评论', fields: [] },
    { label: '统计', fields: ['访问量', '蜡烛数', '照片数', '记忆数', '评论数'] },
  ];
  const lines = ['- **统计**：每一逝者页面记录访问量、蜡烛数、照片数、记忆数、评论数，并汇总至管理仪表盘。'];
  // `照片数`/`记忆数`/`评论数` 都含着实体标签。不抹字段就是三条假关系。
  assert.deepEqual(statedRelations(lines, objects), [{ from: '统计', to: '逝者' }]);
});

test('主语定不下来就沉默 —— 不猜', () => {
  const objects = ['甲', '乙', '丙', '丁'].map(label => ({ label, fields: [] }));
  // 一条子句里两个实体,但没有一个在句首,而这一行也不在任何实体的小节之下。
  assert.deepEqual(statedRelations(['其中乙与丙之间存在某种联系。'], objects), []);
});

test('实体小节之下的一行,主语是那一节的实体', () => {
  const objects = [{ label: '逝者', fields: [] }, { label: '照片', fields: [] }];
  assert.deepEqual(statedRelations(['- **照片**：可多张上传，关联至逝者，在灯箱中查看。'], objects), [
    { from: '照片', to: '逝者' },
  ]);
});

// ---------------------------------------------------------------------------
// 4) 字段 `name`:与 derive 的兜底同一个式子,而不是第二套编号方案。
// ---------------------------------------------------------------------------

test('`asciiCamel` 与 `contract-commands.mjs` 的同名函数逐字同构', () => {
  assert.equal(asciiCamel('orderNo'), 'orderNo');
  assert.equal(asciiCamel('Due Date'), 'dueDate');
  assert.equal(asciiCamel('SMTP配置'), 'smtp');
  assert.equal(asciiCamel('出生日期'), null);
});

test('名字定不下来时是 `field<下标+1>`,而不是一个音译', () => {
  const { names, synthesized } = draftFieldNames(['出生日期', '姓氏', 'Due Date']);
  assert.deepEqual(names, ['field1', 'field2', 'dueDate']);
  assert.deepEqual(synthesized.map(entry => entry.name), ['field1', 'field2']);
});

test('名字不重复 —— 两个标签落到同一个 ascii 名时后一个加序号', () => {
  assert.deepEqual(draftFieldNames(['Amount', 'amount']).names, ['amount', 'amount2']);
});

test('每个字段都有名字 —— 这是 formula/lookupField/rollup 可达的前提', () => {
  const { names } = draftFieldNames(['甲', '乙', '丙', '丁']);
  assert.equal(names.length, 4);
  assert.ok(names.every(name => /^[a-z][A-Za-z0-9]*$/u.test(name)), names.join(','));
  assert.equal(new Set(names).size, 4);
});

// ---------------------------------------------------------------------------
// 5) 行为断言:名字换成乱码,产出逐位不变。
// ---------------------------------------------------------------------------

// 一份散文请求,两个版本 —— 结构逐字相同,所有业务词换成乱码。
const SHAPE = ({ e1, e2, e3, f1, f2, f3, v1, v2, v3 }) => `# ${e1}系统

## 3. 核心对象与关系
- **${e1}**：包含${f1}、${f2}、${f3}。
- **${e2}**：关联至${e1}，记录${f1}。
- **${e3}**：统计每个${e1}的数量。

## 5. 功能模块
- **${e1}管理**：${f2}（${v1}/${v2}/${v3}）、${f3}。

## 6. 状态、规则、权限与异常
- **${e1}状态**：${v1}、${v2}、${v3}。

## 7. 页面与信息架构
- **${e1}列表页（/${'a'}/）**：表格。
`;

const BUSINESS = { e1: '工单', e2: '明细', e3: '统计', f1: '标题', f2: '优先级', f3: '备注', v1: '低', v2: '中', v3: '高' };
const NONSENSE = { e1: 'q7x', e2: 'f0b', e3: 'z3k', f1: 'm4p', f2: 'r8t', f3: 'w1n', v1: 'a5', v2: 'b6', v3: 'c9' };

// Lane A 产出的那四件事,按**位置**取,名字与取值本身除外。
//
// 有意不比 `field.type` 与 `view.type`:这份草案里读标签的猜测器早就有 11 个,
// `draftFieldType` 把 `备注` 读成 `longText`(乱码版读成 `text`)、`ANALYTICAL_PAGE` 把
// 「统计」页读成 `ChartView`(乱码版读成 `EntityList`)。它们**确实**读业务词,而它们不在
// Lane A 的范围里 —— 把它们卷进这条断言,断言就变成「整条草案不读业务词」,那是假的,而且
// 它一红就红在别人的代码上,谁都不会去修。
//
// 所以这里比的是 Lane A 自己写下的每一个键:哪个位置有取值域、有几个、哪个位置是 relation、
// 指向第几个实体、每个字段有没有名字、哪些视图带 stateField / colorField、带的是第几列。
function laneShapeOf(payload) {
  const index = new Map(payload.entities.map((entity, at) => [entity.name, at]));
  return {
    entities: payload.entities.map(entity => ({
      // 每个字段:有几个取值、有几条转移、是不是 relation(指向第几个实体)、有没有名字。
      fields: (entity.fields ?? []).map(field => ({
        options: (field.options ?? []).length,
        transitions: (field.transitions ?? []).length,
        relationTo: field.relationEntity ? index.get(field.relationEntity) ?? -1 : null,
        named: field.name ? 1 : 0,
      })),
      // `stateField` 指向第几列,而不是它叫什么。
      stateField: (entity.fields ?? []).findIndex(field => field.name === entity.stateField),
      primaryField: (entity.fields ?? []).findIndex(field => field.name === entity.primaryField),
    })),
    views: (payload.views ?? []).map(view => {
      const fields = payload.entities.find(entity => entity.name === view.entity)?.fields ?? [];
      return {
        entity: index.get(view.entity) ?? null,
        stateField: view.stateField ? fields.findIndex(field => field.name === view.stateField) : null,
        colorField: view.colorField ? fields.findIndex(field => field.name === view.colorField) : null,
      };
    }),
  };
}

test('把域里所有名字换成乱码,Lane A 写下的每个键逐位不变 —— 判据不读业务词', () => {
  const business = prdDraft(SHAPE(BUSINESS), {});
  const nonsense = prdDraft(SHAPE(NONSENSE), {});
  assert.deepEqual(laneShapeOf(nonsense.payload), laneShapeOf(business.payload));
  // 而且它确实读出了东西 —— 一份两边都空的产物也会「逐位相同」。
  const fields = business.payload.entities.flatMap(entity => entity.fields ?? []);
  assert.ok(fields.some(field => (field.options ?? []).length >= 2), '取值域一个都没读到');
  assert.ok(fields.some(field => field.relationEntity), 'relation 一个都没读到');
  assert.ok(fields.every(field => field.name), `${fields.filter(f => !f.name).length} 个字段没有 name`);
  assert.ok((business.payload.views ?? []).some(view => view.type === 'KanbanBoard'), '看板一个都没有');
  assert.ok((business.payload.views ?? []).some(view => view.colorField), 'colorField 一个都没有');
});

// ---------------------------------------------------------------------------
// 6) 端到端:四行表的每一行,在真实的 R13 请求上。
// ---------------------------------------------------------------------------

const OBJECT_HEADING = /(核心对象|核心实体|领域对象|业务对象|数据对象|数据模型|对象与关系|实体与关系|core\s+(objects?|entities)|domain\s+(objects?|model|entities)|data\s+model|entities\s+and\s+relations)/iu;

const PROSE = `# 预算系统

## 3. 核心对象与关系
核心对象包括：计划账单（名称、类别、预期金额、到期日、频率、提醒天数）、交易、分类、账户、负债、提醒记录（类型、主题、状态、发送日期）。关系：计划账单可关联账户或负债；交易可关联分类和账户。

## 5. 功能模块
- 计划账单管理：字段包括名称、类别（下拉）、预期金额、到期日、频率（月/双周/年/一次性）、提醒天数。

## 6. 状态、规则、权限与异常
- 提醒记录状态：已发送、失败。

## 7. 页面与信息架构
- 账单页面（/bills/）：列表。
- 提醒页面（/reminders/）：列表。
`;

test('闭值集:`频率` 拿到它的四个取值,而它不是一个状态字段', () => {
  const { payload } = prdDraft(PROSE, {});
  const bill = payload.entities.find(entity => entity.label === '计划账单');
  const frequency = bill.fields.find(field => field.label === '频率');
  assert.deepEqual((frequency.options ?? []).map(option => option.value), ['月', '双周', '年', '一次性']);
  assert.notEqual(frequency.type, 'status');
});

test('relation:关系摘要变成 `relation` 字段,`rollup` 于是结构上可达', () => {
  const { payload } = prdDraft(PROSE, {});
  const edges = payload.entities.flatMap(entity => (entity.fields ?? [])
    .filter(field => field.type === 'relation')
    .map(field => `${entity.label}→${field.relationEntity}`));
  const byName = new Map(payload.entities.map(entity => [entity.name, entity.label]));
  assert.deepEqual(edges.map(edge => {
    const [from, to] = edge.split('→');
    return `${from}→${byName.get(to)}`;
  }).sort(), ['交易→分类', '交易→账户', '计划账单→账户', '计划账单→负债'].sort());
});

test('每个字段都有 name —— 无 name 比例从 57.6% 降到 0', () => {
  const { payload } = prdDraft(PROSE, {});
  const fields = payload.entities.flatMap(entity => entity.fields ?? []);
  assert.equal(fields.filter(field => !field.name).length, 0);
});

test('恰好一个实体带状态机时,它得到一个看板,而看板带分组键', () => {
  const { payload } = prdDraft(PROSE, {});
  const boards = (payload.views ?? []).filter(view => view.type === 'KanbanBoard');
  assert.equal(boards.length, 1);
  const entity = payload.entities.find(item => item.name === boards[0].entity);
  assert.equal(entity.label, '提醒记录');
  assert.equal(boards[0].stateField, entity.stateField);
});

test('两个实体带状态机时一个看板都不发 —— 判据是计数,50/50 的那一条', () => {
  const two = PROSE.replace('- 提醒记录状态：已发送、失败。', '- 提醒记录状态：已发送、失败。\n- 计划账单状态：待付、已付。');
  const { payload } = prdDraft(two, {});
  assert.equal((payload.views ?? []).filter(view => view.type === 'KanbanBoard').length, 0);
});

test('取值域挂在非状态列上时,视图带 colorField —— 那是 chipColumnStates 会真的读的位置', () => {
  const { payload } = prdDraft(PROSE, {});
  const bill = payload.entities.find(entity => entity.label === '计划账单');
  const view = (payload.views ?? []).find(item => item.entity === bill.name && item.colorField);
  assert.ok(view, '计划账单的视图没有 colorField');
  const coloured = bill.fields.find(field => field.name === view.colorField);
  assert.ok((coloured.options ?? []).length >= 2);
  // 关键:这一列**不是** stateField。`chipColumnStates` 的 lifecycle 分支先返回,
  // `colorField === stateField` 时那个声明在那个位置上本来就不改变任何东西。
  assert.notEqual(view.colorField, bill.stateField);
});

// `terminalType` 的两个值是 `completed` 与 `terminated`,而它们的差别在**状态名里**,
// 不在图里:`待处理→已交付→已取消` 与 `待处理→进行中→已完成` 逐位同构 —— 顶点数、边数、
// 出入度、终态位置全部相同,区别只在最后那个状态叫「已取消」还是「已完成」。
//
// 这份草案的 `transitions` 是按声明序读成的一条链,所以「最后一条边落到终态」在**每一条**链
// 上都成立,给不出 completed / terminated 的分别。R13 五道题的正文里没有任何结构能答这一问:
// frappe-complex-03 写 `销售状态：待处理、已交付、已取消`(终态是取消),complex-saas-01 写
// `结果状态：待处理、进行中、已完成、已交付`(终态是交付)—— 同一个形状,相反的极性。
//
// 所以**沉默并报 finding**。猜错的代价不是一个错值:`state-polarity.mjs` 拿 `terminalType`
// 当 `strong` 级证据(逐边 0.9902),一条瞎猜的 `terminated` 会让整张看板把「已完成」那一列
// 染成取消色 —— 而**半张着色正确的看板比不着色更糟**,它看起来是对的。
test('`terminalType` 猜不出来就不发,并且点名到字段 —— 不瞎猜', () => {
  const { payload, report } = prdDraft(PROSE, {});
  const transitions = payload.entities
    .flatMap(entity => entity.fields ?? [])
    .flatMap(field => field.transitions ?? []);
  assert.ok(transitions.length > 0, '一条转移都没读到');
  assert.equal(transitions.filter(transition => transition.terminalType).length, 0);
  assert.ok(report.toAuthor.terminalTypesUnstated.length > 0,
    `沉默了却没报出来:${JSON.stringify(report.toAuthor.terminalTypesUnstated)}`);
});

test('报告点名它沉默的地方 —— 一个都不猜,但都说出来', () => {
  const { report } = prdDraft(PROSE, {});
  assert.ok(Array.isArray(report.toAuthor.fieldNamesSynthesized));
  assert.ok(Array.isArray(report.toAuthor.valueSetsUnstated));
  assert.ok(Array.isArray(report.toAuthor.terminalTypesUnstated));
});

test('对象段的行由 `sectionByHeading` 取,这个模块不自己找标题', () => {
  const objects = prdProseObjects(PROSE, { excluded: prdPersonaLabels(PROSE) });
  const lines = sectionByHeading(PROSE, OBJECT_HEADING);
  assert.ok(lines.length > 0);
  assert.ok(statedRelations(lines, objects).length >= 4);
});

// ---------------------------------------------------------------------------
// 5) 作者用括号列出来的字段:报位置,不注入。

// frappe-complex-03 §5 L23 逐字节原文。这一行是缺口 #2 的全部证据:PRD 用一个括号列了 7 个
// 销售字段,而产物里那 9 个实体一共只声明了 13 个字段(平均 1.4),核心销售实体只有 4 个。
//
// 断口在 `elaborateSection` 的 `FIELD_DECLARATION_LEAD` —— 那道门要求作者**字面写出「字段」
// 两个字**。那道门是量出来的(放宽到「包含/包括」会引入 30 个假阳性,把 `销售添加`、
// `销售列表` 这些操作名当成字段;收紧到「字面写出字段」精确率 100%),所以不动它。这一条读的是
// 另一个结构:一个由 `含 / 包含 / 包括` 开头的**括号** —— 括号是作者主动划出来的边界,这是标点
// 的语义,不是业务词的语义。
const PARENTHESISED = `# 某销售系统

## 3. 核心对象
核心对象包括：用户、经销商、产品、销售、客户、支付。

## 5. 功能模块
- 销售管理：销售添加（含客户类型、产品选择、支付方式、预计交付日期、地址、邮箱、备注）、销售列表、销售详情。
- 客户管理：客户创建/编辑/删除、客户类型（个人/企业）、客户搜索。
- 报表：销售区域筛选（含销售区域）。
`;

test('括号里的字段串被读出来并报出位置', () => {
  const found = unstatedParenthesisedFields(PARENTHESISED, []);
  assert.equal(found.length, 1,
    `只有一个括号是字段枚举，实测 ${found.length}：${JSON.stringify(found)}`);
  assert.deepEqual(found[0].fields,
    ['客户类型', '产品选择', '支付方式', '预计交付日期', '地址', '邮箱', '备注']);
  // 报的是**位置**:那一行的原文,作者能按它回去补「字段」两个字。
  assert.match(found[0].where, /销售管理：销售添加（含客户类型/u);
});

test('单项括号不报 —— 「至少两项」那条门槛是免费的假阳性过滤器', () => {
  // 5 份 PRD 里由 `含` 开头的括号一共 6 个,其中 3 个是单项:`（含销售区域）`、`（含金额）`、
  // `（含"Teklif Arşivim"）` —— 全部不是字段枚举。`statedFields` 自己那条「至少两项」的规则
  // 一个不漏地滤掉它们,所以这一条不需要再写一张排除词表。剩下 3 个各给出 5 / 2 / 7 个字段,
  // 14 项全部是真字段,0 个假阳性。
  const single = `# 某系统

## 5. 功能模块
- 报表：销售区域筛选（含销售区域）。
- 账单：月度汇总（含金额）。
`;
  assert.deepEqual(unstatedParenthesisedFields(single, []), []);
});

test('已经落地的字段不再报 —— 只报缺口', () => {
  const landed = [{
    name: 'Entity4',
    label: '销售',
    fields: [
      { name: 'field1', label: '客户类型', type: 'select' },
      { name: 'field2', label: '产品选择', type: 'relation' },
      { name: 'field3', label: '支付方式', type: 'select' },
      { name: 'field4', label: '预计交付日期', type: 'date' },
      { name: 'field5', label: '地址', type: 'text' },
      { name: 'field6', label: '邮箱', type: 'text' },
      { name: 'field7', label: '备注', type: 'text' },
    ],
  }];
  assert.deepEqual(unstatedParenthesisedFields(PARENTHESISED, landed), [],
    '七个都在了就整条不报 —— 这一条报的是缺口，不是清单');
  // 少一个就只报那一个,不报整串。
  const partial = [{ ...landed[0], fields: landed[0].fields.slice(0, 6) }];
  const found = unstatedParenthesisedFields(PARENTHESISED, partial);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].fields, ['备注']);
});

test('这一条不改变任何字段声明 —— 它只报告', () => {
  // 铁律:不自动注入猜出来的声明。括号给不出这串字段属于**哪个实体** —— 它挂在「销售管理」这个
  // 模块名上,而 §5 又在客户那一行也写了「客户类型」。猜错实体不是「少一列」而是「多一列且看起来
  // 是对的」:一个挂错的 `预计交付日期` 会进契约、进数据库、进表单,能填能存,和产品语义无关。
  const { payload, report } = prdDraft(PARENTHESISED, {});
  const declared = payload.entities.flatMap(entity => (entity.fields ?? []).map(field => field.label));
  for (const guessed of ['客户类型', '产品选择', '支付方式', '预计交付日期', '邮箱', '备注']) {
    assert.ok(!declared.includes(guessed),
      `${guessed} 被注入进了实体声明，而没人说过它属于哪个实体`);
  }
  // 而报告里必须**说出来**。沉默和注入都不行 —— 这一条钉的正是「既不猜也不沉默」。
  const reported = report.toAuthor.fieldsStatedInParentheses ?? [];
  assert.equal(reported.length, 1, JSON.stringify(reported));
  assert.match(reported[0], /预计交付日期/u);
  assert.match(reported[0], /把「字段」二字写进这一行/u);
});

test('两条报告配对出现 —— 「没声明字段」与「你写在这里」', () => {
  // 只报 `entitiesWithoutStatedFields` 是**不准的**:它说「这些实体没声明字段」,而作者写了,
  // 是读的这一侧没读到。作者照它去补一份已经写过的清单,是这份报告在浪费作者一个回合。
  const { report } = prdDraft(PARENTHESISED, {});
  assert.ok((report.toAuthor.entitiesWithoutStatedFields ?? []).length > 0,
    '这份 PRD 确实有实体没声明字段');
  assert.ok((report.toAuthor.fieldsStatedInParentheses ?? []).length > 0,
    '而作者确实在括号里写了一串 —— 两条必须同时出现，否则报告是不准的');
});
