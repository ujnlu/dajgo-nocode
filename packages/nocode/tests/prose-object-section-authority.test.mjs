// 「这份文档在哪儿声明对象」这个问题的**唯一解析权威** —— R17 Lane A。
//
// 在这之前它不是一个概念,是一个常量:`prdProseObjects` 直接问
// `sectionByHeading(text, CORE_OBJECT_HEADING)`,§3 既是唯一的答案也是唯一能被问的地方。
// 两个独立缺陷共用这一个根因:
//
//   1. §3 不存在时(`internal-admin-system-base` 是用户原始文案,全文只有一个
//      `## 评测访问契约`)整道题以 `NOCODE_PRD_NO_OBJECT_SECTION` 退出 1。
//   2. §3 只有一句 run-on 枚举时(`frappe-complex-03`)九个实体一个字段都没有。
//
// 这份测试钉住三件事,每一件都带一条**反例**:
//   - 候选段这个概念存在、§3 只是它的一个成员、而 elaborating 成员**一个新对象都不许长出来**;
//   - elaborating 段读字段的判据是「作者逐字写了『字段』」,不是「这一行长得像字段列表」;
//   - 重复列的判据按空白分段问,而**整串前后缀**那一条在出厂语料 42,229 个字段对上有 93 个
//     假阳性,已被拒掉。
import assert from 'node:assert/strict';
import test from 'node:test';

import { prdDraft } from '../scripts/prd-draft.mjs';
import {
  objectSectionCandidates, prdPersonaLabels, prdProseObjects, statedFields,
} from '../scripts/prd-prose.mjs';

// `frappe-complex-03` 的形状,原样:§3 一句 run-on 枚举,§5 是模块清单,§7 是页面清单。
// 模块清单里没有一行说「字段」—— 这是反例的核心。
const RUN_ON = `# 经销商跟踪系统

## 3. 核心对象与关系
核心对象包括：用户、经销商（Bayi）、产品、销售、客户、支付、报价存档。用户属于某个经销商，销售记录关联客户、产品和支付信息。

## 5. 功能模块
- **销售管理**：销售添加（含客户类型、产品选择、支付方式、地址、邮箱、备注）、销售列表、销售详情、销售编辑、销售导出（Excel/PDF）、销售区域筛选。
- **客户管理**：客户创建/编辑/删除、客户类型（个人/企业）、客户搜索。
- **产品管理**：产品列表、产品搜索、产品添加/编辑/删除。
- **报价存档（Teklif Arşivim）**：仅Kurucu可见，个人报价存档，包含新报价表单和报价列表。

## 7. 页面与信息架构
- **销售添加页**：客户类型选择（个人/企业）、客户信息、产品选择（带搜索）、地址（省/区县）、邮箱、备注。
- **报价存档页**：左侧新报价表单，右侧最近报价列表。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 |
|---|---|---|---|
| 管理员 | \`eval.admin@verdent.local\` | \`EvalOnly!2026\` | \`/dashboard\` |
`;

// 作者逐字写了「字段包括」的那一种 §5。同一个模块后缀、同一个行形状,唯一的差别是那两个字。
const STATES_FIELDS = `# 纪念门户

## 3. 核心对象与关系
- **逝者**：系统的核心实体，包含全名、主照片、墓穴编号、状态。
- **照片**：可多张上传，关联至逝者。

## 5. 功能模块
- 逝者管理：新增/编辑逝者，字段包括全名、主照片、家庭留言、记忆文本、墓穴编号、状态。
- 照片管理：多图上传、灯箱浏览、删除。

## 评测访问契约

| 角色 | 登录标识 | 密码 | 预期落点 |
|---|---|---|---|
| 管理员 | \`eval.admin@verdent.local\` | \`EvalOnly!2026\` | \`/dashboard\` |
`;

// `internal-admin-system-base` 的形状:用户原始文案,一个域小节都没有。
const RAW_PROSE = `具体的页面要求：
首页工作台可视化展示：重点展示总花费、每月在职人数和人均月花费和趋势，以及各项人均月花费占比。
费用与成本页面：重点支持用户通过图片上传、cvs、excel上传进行批量信息录入。
核心展示逻辑：单独设置预算与实际支出的差异对比页面，自动计算超支/结余金额，通过颜色标记异常项。
数据统计规则：支持按部门维度统计预算使用情况。

## 评测访问契约

- login_entry: /login
- login_identifier: eval.admin@verdent.local
- password: EvalOnly!2026
`;

// ---------------------------------------------------------------------------
// 1) 候选段这个概念存在,而且 §3 只是它的一个成员。
// ---------------------------------------------------------------------------

test('候选段显式化:§3 带 declaring 角色,§5/§7 带 elaborating 角色', () => {
  const roles = objectSectionCandidates(RUN_ON).map(candidate => candidate.role);
  assert.deepEqual(roles, ['declaring', 'elaborating', 'elaborating'],
    '§3 一个 declaring、§5 与 §7 各一个 elaborating');
  // 每个候选段都带着自己的行,所以门可以点名它读过多少行而不只是说「没找到」。
  assert.ok(objectSectionCandidates(RUN_ON).every(candidate => Array.isArray(candidate.lines)));
});

test('一份没有域小节的请求,候选段是空集 —— 这就是那道门看到的全部', () => {
  assert.deepEqual(objectSectionCandidates(RAW_PROSE), []);
});

// ---------------------------------------------------------------------------
// 2) 反例:elaborating 段一个新对象都不许长出来。
// ---------------------------------------------------------------------------

test('反例 —— §5 的模块名与 §7 的页面名一个都不许成为实体', () => {
  const objects = prdProseObjects(RUN_ON, { excluded: prdPersonaLabels(RUN_ON) });
  const labels = objects.map(object => object.label);
  // §3 声明的那七个,一个不多一个不少。
  assert.deepEqual(labels, ['用户', '经销商（Bayi）', '产品', '销售', '客户', '支付', '报价存档']);
  for (const module of ['销售管理', '客户管理', '产品管理', '销售添加页', '报价存档页', '功能模块']) {
    assert.ok(!labels.includes(module), `模块名 ${module} 成了实体`);
  }
});

test('反例 —— 一份只有 elaborating 段的请求读出 0 个对象,而不是把模块当实体', () => {
  const onlyModules = `# X\n\n## 5. 功能模块\n- **销售管理**：字段包括金额、日期、备注。\n`;
  assert.deepEqual(prdProseObjects(onlyModules, { excluded: new Set() }), [],
    'elaborating 段没有 declaring 段兜着的时候必须是空集');
});

// ---------------------------------------------------------------------------
// 3) elaborating 段读字段的判据:作者**逐字写了「字段」**。带反例。
// ---------------------------------------------------------------------------

test('作者逐字写了「字段包括」,那一行的字段才补给已声明的对象', () => {
  const objects = prdProseObjects(STATES_FIELDS, { excluded: prdPersonaLabels(STATES_FIELDS) });
  const deceased = objects.find(object => object.label === '逝者');
  assert.ok(deceased, '§3 声明的 逝者 不见了');
  // §3 给了四个,§5 那一行逐字写着「字段包括」,补上 家庭留言 与 记忆文本。
  assert.deepEqual(deceased.fields, ['全名', '主照片', '墓穴编号', '状态', '家庭留言', '记忆文本']);
});

test('反例 —— 同样的行形状,没写「字段」就一个都不认(那些是操作,不是字段)', () => {
  const objects = prdProseObjects(STATES_FIELDS, { excluded: prdPersonaLabels(STATES_FIELDS) });
  const photo = objects.find(object => object.label === '照片');
  assert.ok(photo, '§3 声明的 照片 不见了');
  // `- 照片管理：多图上传、灯箱浏览、删除。` 与上面那一行逐字符同形,只是没说「字段」。
  assert.deepEqual(photo.fields, [], '多图上传 / 灯箱浏览 / 删除 是操作,不是字段');
});

test('反例 —— `包含` 也不够:`包含新报价表单和报价列表` 是两块界面', () => {
  const objects = prdProseObjects(RUN_ON, { excluded: prdPersonaLabels(RUN_ON) });
  const archive = objects.find(object => object.label === '报价存档');
  assert.ok(archive);
  assert.deepEqual(archive.fields, [],
    '`FIELD_LEAD_ONLY` 那一级在这一行上有 2 个假阳性,所以判据收紧到「逐字写着字段」');
});

test('反例 —— 整个 run-on 那道题的 §5/§7 一个字段都不补,取值域改为报进 valueSetsUnstated', () => {
  const objects = prdProseObjects(RUN_ON, { excluded: prdPersonaLabels(RUN_ON) });
  assert.equal(objects.reduce((sum, object) => sum + object.fields.length, 0), 0,
    '它的 §5 没有一行说「字段」,所以一个都不认 —— 宁可少认');
  const { report } = prdDraft(RUN_ON, {});
  const unstated = report.toAuthor.valueSetsUnstated.join(' | ');
  assert.match(unstated, /客户类型\s*←\s*个人\s*\/\s*企业/u,
    `作者写下的 客户类型（个人/企业） 必须被点名而不是被猜成一列:${unstated}`);
});

// ---------------------------------------------------------------------------
// 4) 重复列。被拒掉的那条判据连同拒掉它的那个数字,写成断言。
// ---------------------------------------------------------------------------

test('同一个字段的两种拼法只进一列 —— 括号注释不是标签的一部分', () => {
  const text = `# X\n\n## 3. 核心对象与关系\n- **账单**：包含名称、类别、频率。\n\n`
    + '## 5. 功能模块\n- 账单管理：字段包括名称、类别（下拉）、频率（月/双周/年/一次性）。\n';
  const bill = prdProseObjects(text, { excluded: new Set() }).find(object => object.label === '账单');
  assert.deepEqual(bill.fields, ['名称', '类别', '频率'],
    '`类别（下拉）` 与 `频率（月/双周/年/一次性）` 是 `类别` / `频率` 的同一列');
});

test('按空白分段的前后缀是同一列 —— `YouTube 链接` 与 `YouTube 视频链接`', () => {
  const text = `# X\n\n## 3. 核心对象与关系\n- **逝者**：包含全名、YouTube 视频链接、墓穴编号。\n\n`
    + '## 5. 功能模块\n- 逝者管理：字段包括全名、YouTube 链接、墓穴编号。\n';
  const one = prdProseObjects(text, { excluded: new Set() }).find(object => object.label === '逝者');
  assert.deepEqual(one.fields, ['全名', 'YouTube 视频链接', '墓穴编号']);
});

test('反例 —— **整串**前后缀不算同一列。出厂语料 42,229 个同实体字段对上它有 93 个假阳性', () => {
  // `发件人` 与 `发件人电话` 是 `运单` 的两列,`司机` 与 `司机电话` 是 `车辆` 的两列,
  // `标题` 与 `副标题` 是 `首页轮播` 的两列 —— 语料自己声明的。合并它们就是静默删一列。
  const text = `# X\n\n## 3. 核心对象与关系\n- **运单**：包含发件人、收件人、单号。\n\n`
    + '## 5. 功能模块\n- 运单管理：字段包括发件人电话、收件人电话、单号。\n';
  const waybill = prdProseObjects(text, { excluded: new Set() }).find(object => object.label === '运单');
  assert.deepEqual(waybill.fields,
    ['发件人', '收件人', '单号', '发件人电话', '收件人电话'],
    '`发件人电话` 是另一列,不是 `发件人` 的另一种拼法');
});

test('斜杠共用尾巴的缩写算同一组列,而两个不同目标不算', () => {
  const shared = `# X\n\n## 3. 核心对象与关系\n- **逝者**：包含出生日期、去世日期、全名。\n\n`
    + '## 5. 功能模块\n- 逝者管理：字段包括出生/去世日期、全名。\n';
  const one = prdProseObjects(shared, { excluded: new Set() }).find(object => object.label === '逝者');
  assert.deepEqual(one.fields, ['出生日期', '去世日期', '全名'],
    '`出生/去世日期` 展开成两个已声明的列 ⇒ 它是那两列的缩写');

  // 反例:`关联账户/负债` 展开不出共用尾巴(`负债` 比 `关联账户` 短),所以它是一列。
  const distinct = `# X\n\n## 3. 核心对象与关系\n- **账单**：包含名称、金额。\n\n`
    + '## 5. 功能模块\n- 账单管理：字段包括名称、金额、关联账户/负债。\n';
  const bill = prdProseObjects(distinct, { excluded: new Set() }).find(object => object.label === '账单');
  assert.deepEqual(bill.fields, ['名称', '金额', '关联账户/负债']);
});

// ---------------------------------------------------------------------------
// 5) 连词那一刀也必须是括号感知的 —— 两刀切同一段文字,一刀感知一刀不感知就是同一条判据
//    两份实现。
// ---------------------------------------------------------------------------

test('括号**内部**的连词不切 —— 否则 `警报配置` 消失、`值）` 成了一列', () => {
  assert.deepEqual(
    statedFields('包含SMTP配置（主机、端口、邮箱、应用密码、测试按钮）、警报配置（接收邮箱、默认提醒天数、超支阈值模式和值）、应用设置（时区）。'),
    [
      'SMTP配置（主机、端口、邮箱、应用密码、测试按钮）',
      '警报配置（接收邮箱、默认提醒天数、超支阈值模式和值）',
    ],
  );
});

test('括号**外面**的连词照旧切 —— 那才是 `CONJUNCTION` 存在的理由', () => {
  assert.deepEqual(
    statedFields('包含到期日或重复到期日、频率（月/双周/年/一次性）、提醒天数'),
    ['到期日', '重复到期日', '频率（月/双周/年/一次性）', '提醒天数'],
  );
  assert.deepEqual(statedFields('包含姓名、年龄以及地址、备注'), ['姓名', '年龄', '地址', '备注']);
});

// ---------------------------------------------------------------------------
// 6) 那道门:拒得对,而且说得清。
// ---------------------------------------------------------------------------

test('一份没有域小节的请求仍然被拒,而且门点名它的全部视野', () => {
  // 拒得对:整份文案喂给对象读者读出的 11 个「实体」全是页面要求与规则,0 个是实体。
  // 一份看起来是对的 11 表产品比一次退出 1 更难查。
  //
  // R18-C 之后这一侧有了自己的码:`RAW_PROSE` 一个候选段都没有,所以它是**原始文案**而不是
  // 「域小节写错了」。两侧的区别是拒绝信息要说的话完全不同 —— 这一侧要点名的是「下一步由你
  // 来写,指引在哪儿」,而不是「补一个 `## 核心对象与关系` 小节」。
  assert.throws(() => prdDraft(RAW_PROSE, {}), error => {
    assert.match(error.message, /NOCODE_PRD_RAW_PROSE_NO_DOMAIN/u);
    assert.match(error.message, /found 0 candidate sections/u,
      '门必须点名它读过哪几段,而不只是说「没找到」');
    assert.match(error.message, /核心对象与关系/u);
    // 这一侧的 fix 是一次授权,所以门必须点名指引的路径与节名 —— R14:文档改变不了行为。
    assert.match(error.message, /references\/derive-payload\.md/u, '门必须点名那份指引');
    assert.match(error.message, /--allow-raw-prose-domain/u, '门必须能被放行');
    return true;
  });
});

test('反例 —— 有 §3 的请求这道门放行', () => {
  const { payload } = prdDraft(RUN_ON, {});
  assert.equal(payload.entities.length, 7);
});
