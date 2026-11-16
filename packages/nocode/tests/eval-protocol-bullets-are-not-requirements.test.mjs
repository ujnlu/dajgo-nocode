// 评测协议那几行不是产品需求。
//
// 每份请求末尾都有一张交付协议：登录入口、评测账号、预期落点、演示数据允许包含什么。多数请求
// 把它写成表格或放在带「非业务需求」的标题下，`requirementsFromSource` 从来读不到它。101 份
// 语料里有 2 份（内部行政系统那两版「原始文案」）把它写成普通无序列表：
//
//     - access_mode: authenticated
//     - login_entry: /login
//     - demo_data: 仅包含用于验收的 mock 行政数据：…合同审批与版本记录
//
// 于是每一行都成了被打分的产品需求。最后那行是贵的那个：`requirementKind` 在里面读到
// 「审批」「记录」，判成 `action-workflow`，`REQUIREMENT_INTERACTION_GAP` 直接**挡死
// scaffold**，而两条出路都是错的——为评测夹具的描述编一个死 `actions` 声明，或者去改冻结的请求。
//
// 词表是闭的、纯 ascii，这是它不会误伤真需求的原因：在全部 101 份请求的 PRD 段上量过，
// 4438 条无序列表项里命中 14 条，全部落在那两份的协议块里，中文键的条目（「角色：…」）一条都不中。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sharedFile } from './paths.mjs';

const protocolKey = async () => {
  const source = await readFile(await sharedFile('scripts', 'requirement-baseline.mjs'), 'utf8');
  const at = source.indexOf('const PROTOCOL_KEY = new RegExp(');
  assert.ok(at > 0, 'PROTOCOL_KEY 还在');
  const body = source.slice(at, source.indexOf('[:：]', at) + 40);
  // eslint-disable-next-line no-new-func
  return new Function(`${body}; return PROTOCOL_KEY;`)();
};

test('协议行被认出来', async () => {
  const re = await protocolKey();
  for (const line of [
    'access_mode: authenticated',
    'login_entry: /login',
    'login_identifier: eval.admin@verdent.local',
    'password: EvalOnly!2026',
    'expected_landing: /dashboard（行政系统首页工作台）',
    'demo_data: 仅包含用于验收的 mock 行政数据：月度费用与在职人数、合同审批与版本记录',
    'role: 指定评测人员',
    '**password**: EvalOnly!2026',
  ]) assert.ok(re.test(line), `应当认出协议行：${line}`);
});

test('真需求一条都不许被吃掉', async () => {
  const re = await protocolKey();
  for (const line of [
    '每月在职人数支持编辑修改',
    '角色：指定评测人员',
    '权限与登录：仅开放指定人员账号登录权限',
    '合同归档后支持到期自动飞书提醒',
    '支持设定多少人和人均预算，预算和余额',
    '账号可以自助修改密码',
    '固定审批路径为业务方提交→法务审核→业务确认→财务操作',
  ]) assert.ok(!re.test(line), `不该被当成协议行：${line}`);
});

test('过滤只对 prompt- 叶子生效 —— 显式 module- 需求不受影响', async () => {
  const source = await readFile(await sharedFile('scripts', 'requirement-baseline.mjs'), 'utf8');
  assert.match(source, /normalizedId\.startsWith\('prompt-'\) && PROTOCOL_KEY\.test\(normalizedText\)/u);
});

test('这一条紧挨着已有的两条同类过滤，不是另起一套', async () => {
  const source = await readFile(await sharedFile('scripts', 'requirement-baseline.mjs'), 'utf8');
  const listHeader = source.indexOf("LIST_HEADER.test(normalizedText)) return;");
  const protocol = source.indexOf('PROTOCOL_KEY.test(normalizedText)) return;');
  const disclaimer = source.indexOf('withoutDisclaimer(normalizedText)');
  assert.ok(listHeader > 0 && protocol > listHeader && disclaimer > protocol,
    '三条过滤按 列表头 → 协议行 → 免责句 的顺序排在一起');
});
