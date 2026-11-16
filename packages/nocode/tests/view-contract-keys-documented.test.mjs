// 「编译得过、画得出来、文档里没有,于是没人写过」—— 这个仓库为这个形状翻过至少五次船,
// 每次都只补那一个键:
//
//   · `filterFields`
//   · `documents` / `reports` / `support` / `roleLandingViews` 四键
//   · `views[].sections` —— 后果是 **164 个 ToC 落地页里 157 个零内容区块**,一份托斯卡纳
//     餐厅站被判「无『关于我们』区块」0.00 与缺 CTA 0.60,两者都只差载荷里的一个键
//     (`landing-sections-documented.test.mjs` 记着这一条)
//   · `summaryFields` —— 类型注释自己记着 **2,936 个视图**因此全部退回渲染器自排序
//   · `views[].activity` —— 唯一读真实 `manus_audit` 账本的开关。24 份评测里 **21 份**丢了
//     D4.1「操作审计持久化」,加权损失 3.18,判词两次是同一句:「服务端确实持久化…但页面仍
//     只显示 12 条预置 AuditRecord,没有本轮操作,追溯需要绕过页面调用 API」。作者转而声明
//     一个 `AuditLog` 业务实体 —— 417 个出厂包里 80 包正是这么做的。
//
// 五次都是同一个机制在漏,而前四次的修法都是「给这个键补一条测试」。第五次之后应该修的不是
// 第五个键,是那个机制:**契约类型里每一个作者可写的键,都必须出现在作者真正读的那份文档里**。
// 这条测试就是那个对账。它零执行开销 —— 跑在 CI 里,不在生成路径上;而它省掉的是「拒绝 →
// 重新撰写」那一圈,这个仓库量过一次是 65 秒。
//
// 实测写下这条时:38 个 `ViewContract` 顶层键里有 15 个(39%)在 `payloadHelp('derive')` 里
// 一次都没出现过。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { forgeFile, templateFile } from './paths.mjs';

const { payloadHelp } = await import(pathToFileURL(await forgeFile('scripts', 'payload-help.mjs')).href);

// 流水线自己算出来、作者写了也不算数的键。每一条都要写清为什么,否则这张白名单会变成
// 「把不方便的键挪进来」的地方,对账就白做了。
const COMPUTED_KEYS = new Map([
  ['domainSignature', '`ViewRoot` 放到 `data-domain-signature` 上的值,由 `signatureOf(view)` 算出;'
    + '浏览器 QA 拿它认路由。作者写它没有意义。'],
  ['optionLabels', '`options: [{ value, label }]` 被投影出来的平行映射 —— 扁平化会把 label 丢掉,'
    + '所以它单独走一路。作者写的是 `options`,这一份是投影的结果。'],
  ['optionCategories', '同 `optionLabels`,是 `options: [{ value, category }]` 的平行映射。'],
  ['generatedOnCreate', '服务端在建档那一刻自己填的列(autonumber、`valueTemplate` 之类)上的标记,'
    + '由投影按 `sourceType` 推出来,好让表单不去问它。作者写的是 `sourceType`。'],
  ['stampedByTransition', '由 `open-shell.mjs` 的 `transitionOwnedFields` 投影 —— 哪些列是被某条'
    + '迁移盖上的。作者写的是那条迁移的 `requireFields` 和 `stamp`,这一份是推出来的归属。'],
  ['collectedByTransition', '同上,是迁移对话框收哪几列的投影结果,不是作者另写一遍。'],
  ['translation', '由本地化那一步投影 —— `{ source, language, style }` 记的是这一列的文案从哪个'
    + '源列翻过来。作者声明的是 `locale`,不是逐列的翻译出处。'],
  // ── 动作与迁移上由流水线推出来的那批 ──────────────────────────────────────────
  ['stateEffects', '由这条命令触发的工作流里的 `set_state` 步骤、或它自己的 `statusField`/'
    + '`statusValue` 推出来的汇总。作者写的是那些步骤。'],
  ['writeEffects', '同上的另一半:命令只写字段不动状态时,把写进去的字面值推出来,好让界面别把'
    + '「标记已付」和「取消已付」同时画在同一行上。推出来的,不是作者写的。'],
  ['stateOnly', '由「触发的每一步都是 `set_state`」这个事实推出来的布尔。'],
  ['targetEntity', '`create_related` 的落点,从那条工作流步骤里读出来。'],
  ['labelIsStateId', '诊断标记:包没写 label,于是 `label` 就是状态 id 本身(按钮读出「转为won」'
    + '那次)。作者要做的是写文案,不是写这个标记。'],
  ['terminal', '由状态图推出来 —— 没有出边的那个状态。作者写的是 `transitions`。'],
  ['fieldLabel', '状态机挂在哪一列上,那一列的标签从字段声明抄过来。'],
  ['translations', '按 locale 的第二套文案,只在请求点了多于一种界面语言时才出现,由本地化那一步'
    + '生成。作者声明的是 `locale`。'],
  ['stateMachines', '编译产物 —— 迁移实际住在 `entities[].fields[].transitions` 上,这一份是把'
    + '它们收拢之后的形状。作者写 `transitions`。'],
  // ── 服务端答出来的授权结果 ────────────────────────────────────────────────────
  // 这一批我判断错过一次,记在这里免得下一个人重犯:我先以为「按实体的授权矩阵对作者不可见」,
  // 查下去发现作者侧其实齐全 —— 六个动词的按实体授权、`updateFields`、`secretFields`、以及
  // `record.spender == user.id` 这类行作用域表达式,`roles` 一节全写着。`EntityPermissions`
  // 是服务端**答**出来的形状,由跑变更的同一个函数决定,客户端只读。它不是漏掉的文档。
  ['entityPermissions', '服务端按角色答出来的整份结果,不是作者写的授权。作者写的是 `roles` 里'
    + '按实体的六个动词加行作用域表达式,这一份是它们被求值之后的样子。'],
  ['canRead', '服务端答出来的读权限结果,由 `roles` 里那份授权决定。'],
  ['canCreate', '服务端答出来的建档权限结果。作者写的是授权里的 `create` 那个动词,'
    + '这一份是它对当前角色求值之后的答案。'],
  ['canUpdate', '同 `canRead`。行级那一层要读 `recordCan(record, \'update\', canUpdate)`,'
    + '因为行作用域到客户端只剩一个布尔。'],
  ['canDelete', '服务端答出来的删除权限结果。行级那一层同样要走 `recordCan`,'
    + '不是直接读这个布尔。'],
  ['readableFields', '服务端答出来的可读列清单,由 `roles` 里那份授权收窄之后的结果;'
    + '渲染器拿它决定详情页画哪几列。'],
  ['updatableFields', '服务端答出来的可写列清单 —— 作者写的是授权上的 `updateFields`,服务端'
    + '按同一份清单拒绝保存。'],
  ['writableOptions', '服务端声明的受限选项集合(账号管理那类字段),不由作者逐个写。'],
  ['boundRelationFields', '服务端答出来的、建档之后就绑住不许再改的关系列,'
    + '好让编辑表单把它画成只读而不是给一个会被拒绝的下拉。'],
  ['secretFields', '服务端答出来的凭据列:读时省略、更新留空则保留原值。作者侧对应的键在'
    + '`roles` 一节里已经写了。'],
]);

async function contractKeys(typeName) {
  const source = await readFile(await templateFile('client', 'src', 'business', 'types.ts'), 'utf8');
  const lines = source.split('\n');
  const start = lines.findIndex(line => new RegExp(`^export type ${typeName}\\s*=\\s*\\{`, 'u').test(line));
  if (start === -1) return [];
  // 联合类型(`HighlightWhenContract`)没有顶层 readonly 键,直接放过。
  if (!lines[start].includes('{') && !(lines[start + 1] ?? '').includes('{')) return [];
  let depth = 0;
  const body = [];
  for (let index = start; index < lines.length; index += 1) {
    for (const char of lines[index]) {
      if (char === '{') depth += 1;
      if (char === '}') depth -= 1;
    }
    body.push(lines[index]);
    if (depth === 0 && index > start) break;
  }
  // 只取顶层键(缩进正好两格),嵌套形状里的键由它们各自那一条负责。
  return [...new Set([...body.join('\n')
    .matchAll(/^ {2}readonly\s+([a-zA-Z][a-zA-Z0-9_]*)\??:/gmu)].map(match => match[1]))];
}

// 三个契约,同一个机制 —— 而只钉三个就是把同一个特例换个位置再犯一次。这里改成从 `types.ts`
// 里**自动发现**每一个导出的契约类型:哪天有人加了新契约,它自动进对账,不必有人记得回来补。
//
// 实测改成自动发现的那一刻,漏的东西从「3 个契约缺 11 个键」变成 **16 个契约缺 34 个键** ——
// 也就是说手写三个名字的版本只看见了三分之一。补完之后 34 个里 7 个是作者真要写的
// (`showWhen`、`reauth`、`tabs`、和 `schedule` 的四个),其余 27 个是投影或服务端答案。
//
// 那 7 个里 `reauth` 值得单说:`{ kind: 'password' }` 让运行时在跑之前重问一次密码,而它一次
// 都没出现在作者读的文档里 —— 归档、作废、结算这类不可逆的边上没人声明过它。
async function contractTypeNames() {
  const source = await readFile(await templateFile('client', 'src', 'business', 'types.ts'), 'utf8');
  const names = [...source.matchAll(/^export type ([A-Za-z][A-Za-z0-9_]*)\s*=/gmu)].map(match => match[1]);
  assert.ok(names.length > 12, `只发现 ${names.length} 个导出类型,解析大概错了 —— 这条对账靠它的完整性`);
  return names;
}

// 不是契约,是运行时的一行数据。它的键由数据本身决定,不是作者写的。
const NOT_A_CONTRACT = new Set(['DomainRecord']);

test('每一个契约类型里作者可写的键都出现在载荷文档里', async () => {
  const help = JSON.stringify(payloadHelp('derive'));
  const gaps = [];
  for (const typeName of await contractTypeNames()) {
    if (NOT_A_CONTRACT.has(typeName)) continue;
    const keys = await contractKeys(typeName);
    const missing = keys
      .filter(key => !COMPUTED_KEYS.has(key))
      .filter(key => !new RegExp(`\\b${key}\\b`, 'u').test(help));
    if (missing.length > 0) gaps.push(`${typeName}: ${missing.join('、')}`);
  }
  assert.deepEqual(
    gaps, [],
    '这些键编译得过、投影带得出、渲染器画得出来,而作者读的文档里一次都没出现 —— '
    + '声明率必然是 0。这个仓库为这个形状翻过五次船(`filterFields`、四键、`sections`、'
    + '`summaryFields`、`activity`),最贵的一次是 21/24 份丢 D4.1、加权损失 3.18。'
    + '补进 `payload-help.mjs`,或者说清它为什么是算出来的、连同理由加进 COMPUTED_KEYS。'
    + `缺的是 —— ${gaps.join(' | ')}`,
  );
});

test('白名单里的每一条都写了为什么', async () => {
  const names = (await contractTypeNames()).filter(name => !NOT_A_CONTRACT.has(name));
  const keys = new Set((await Promise.all(names.map(name => contractKeys(name)))).flat());
  for (const [key, reason] of COMPUTED_KEYS) {
    assert.ok(
      keys.has(key),
      `\`${key}\` 已经不在任何一个契约上了,把它从白名单里删掉 —— `
      + '留着会让下一个同名的新键自动免检',
    );
    assert.ok(
      reason.length > 20,
      `\`${key}\` 的豁免理由太短。写不出为什么,它就该被文档化而不是被豁免`,
    );
  }
});

test('形状那一行本身也要长齐,不能只靠正文提一句', async () => {
  // 作者先读形状行再决定要不要往下读。`activity` 那一条的教训是:正文写了、形状行没列,
  // 读者不会往下翻 —— 所以这里单独钉形状行。
  const shape = payloadHelp('derive').views.split('—')[0];
  for (const key of ['activity', 'readOnly', 'summaryFields', 'inbox', 'charts']) {
    assert.match(
      shape, new RegExp(`\\b${key}\\b`, 'u'),
      `形状那一行没列 \`${key}\`。这些键各自对着一族已经量过的扣分,不该只藏在正文里`,
    );
  }
});
