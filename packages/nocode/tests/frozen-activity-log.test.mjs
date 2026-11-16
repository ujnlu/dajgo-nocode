// 一个页面有数据、而操作一遍数据不变的实体。
//
// 一份交付的 ko-KR 安防控制台在「重复操作与可恢复性」(18% 权重) 上只归档了一条缺陷:
// 「让每次完成查询创建真实 SearchHistory 记录并在刷新后保持顺序与查询内容」。产品有查询页、
// 有历史页,历史页里躺着种子行 —— 查一次,历史不动。每一道静态门都是绿的。
//
// 这个文件钉两件事:判据本身(切段,不是子串),和它在语料上的量级(低到是信号,不是噪音)。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { capabilityGaps, isActivityLog } from '../scripts/capability-coverage.mjs';
import { capabilityReport } from '../scripts/verify.mjs';
import { viewEntities } from '../scripts/archetype-map.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

// 被记下的那个产品的形状。`admin` 带 `access: '*'`,所以「有人被授权 create」在这里为真 ——
// 判据必须仍然响,否则它在自己的原始案例上就是哑的。
const evalConsole = {
  app: {
    entities: [
      { name: 'SearchHistory', label: '조회 이력' },
      { name: 'Vehicle', label: '차량' },
    ],
    views: [
      { id: 'history', entity: 'SearchHistory', kind: 'List' },
      { id: 'plate-query', entity: 'Vehicle', kind: 'List' },
    ],
    roles: {
      defaultRole: 'guard',
      roles: {
        admin: { label: '관리자', access: '*' },
        guard: { label: '경비', entities: { SearchHistory: { read: true }, Vehicle: { read: true } } },
      },
    },
  },
};

test('被记下的那个产品,判据在它身上会响 —— 尽管有个角色能新建', () => {
  const { frozenLogs } = capabilityGaps(evalConsole);
  assert.deepEqual(frozenLogs.map(entry => entry.entity), ['SearchHistory']);
  assert.match(frozenLogs[0].fix, /create_record/u, '修法要说出具体写法');
});

test('一步真的会写它,就不再报 —— 而「有人能手打」不算写入者', () => {
  const written = structuredClone(evalConsole);
  written.app.actions = [{ id: 'log-search', type: 'create_record', entity: 'SearchHistory' }];
  assert.deepEqual(capabilityGaps(written).frozenLogs, [], 'action 写它,这就不是冻结的');

  // 反过来:把 guard 也授权 create,判据必须**仍然**响。没有人会手打自己的查询历史,
  // 而第一版判据正是挂在「没有人被授权 create」上 —— 那条在语料上 1,399/1,399 全为假,
  // 一次都不会响。
  const granted = structuredClone(evalConsole);
  granted.app.roles.roles.guard.entities.SearchHistory.create = true;
  assert.deepEqual(capabilityGaps(granted).frozenLogs.map(e => e.entity), ['SearchHistory']);
});

test('没有页面的实体不报 —— 读者看不见的东西不会骗到人', () => {
  const hidden = structuredClone(evalConsole);
  hidden.app.views = hidden.app.views.filter(view => view.entity !== 'SearchHistory');
  assert.deepEqual(capabilityGaps(hidden).frozenLogs, []);
});

test('审计类的那一条要说出服务端已经在写的那张表', () => {
  const audited = structuredClone(evalConsole);
  audited.app.entities[0] = { name: 'AuditLog', label: '审计日志' };
  audited.app.views[0] = { id: 'audit', entity: 'AuditLog', kind: 'List' };
  const [finding] = capabilityGaps(audited).frozenLogs;
  assert.match(finding.note ?? '', /manus_audit/u,
    '审计轨迹一直在写,只是和契约实体不是同一张表,页面拿不到它');
});

// 判据认名字靠**切段**,不靠子串。`log` 是子串陷阱的教科书例,而这几个是语料自己回过的:
// 第一版按子串写,`PersonalBlogSubscriber` 立刻中招。
test('切段认名:Blog / Catalog / Dialog / Login 都不是日志', () => {
  for (const [name, expected] of [
    ['AuditLog', true], ['SearchHistory', true], ['ChangeLog', true], ['ActivityJournal', true],
    ['audit_log', true], ['MembershipLedger', true],
    ['PersonalBlogSubscriber', false], ['ProductCatalog', false], ['CATALOG', false],
    ['LoginAttempt', false], ['Logo', false], ['Dialog', false],
  ]) {
    assert.equal(isActivityLog(name), expected, `${name} 判错了`);
  }
  // 名字是英文而标签是中文/韩文的,走标签。
  assert.equal(isActivityLog('OperationRecord', '操作日志'), true);
  assert.equal(isActivityLog('Inquiry', '조회 이력'), true);
  assert.equal(isActivityLog('Order', '订单'), false);
});

// 标定,而不是断言一个手挑的数字:一条在语料常态上就响的检查是噪音,该被拒掉
// (见 `indistinct-views` 那次:46% 对 0%,两臂都红,直接不做)。
test('在 416 个包上,这条检查是信号不是噪音', async () => {
  const root = await sharedFile('IndustryPacks');
  const files = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name === 'app-definition.json')
    .map(entry => path.join(entry.parentPath ?? entry.path, entry.name));
  assert.ok(files.length > 400, `只找到 ${files.length} 个包,语料没读到`);

  let visible = 0;
  let frozen = 0;
  for (const file of files) {
    let definition;
    try {
      definition = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      continue;
    }
    const contract = definition.app ? definition : { app: definition };
    const surfaced = new Set((contract.app?.views ?? []).flatMap(viewEntities));
    visible += (contract.app?.entities ?? []).filter(entity => surfaced.has(entity?.name)).length;
    frozen += capabilityGaps(contract).frozenLogs.length;
  }
  const rate = frozen / visible;
  assert.ok(visible > 1000, `可见实体只有 ${visible},扫描漏了`);
  // 量到的是 5.2%。上界拦住「判据放宽成了噪音」,下界拦住「判据被收窄到不响」——
  // 后者是这条检查第一版真实的死法(挂在 create 授权上,语料命中 0/1399)。
  assert.ok(rate > 0.01, `只命中 ${(rate * 100).toFixed(1)}%,判据大概率哑了`);
  assert.ok(rate < 0.15, `命中 ${(rate * 100).toFixed(1)}%,这是语料的常态,不该报`);
});


// 算出来而没人印出来,是这个仓库自己栽过的一种失败(导航列表算好了从不渲染,
// 投影收窄写在了唯一读者之后)。所以驱动真正的入口,不看源码。
test('这条发现真的会出现在 `verify` 的报告里', async () => {
  const root = await scratchDir('frozen-log-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ audience: 'tob', ...evalConsole }),
    'utf8',
  );

  const report = await capabilityReport(root);
  assert.notEqual(report.status, 'skip', '合同没被读到,这条测试什么都没验');
  assert.equal(report.status, 'warn');
  assert.deepEqual(report.frozenLogs?.map(entry => entry.entity), ['SearchHistory']);
  assert.match(report.frozenLogsCost ?? '', /5\.2%/u, '要把语料量级一起说出来');

  // 而写它的产品什么都不多说 —— 否则这条就是每一次运行都响的背景噪音。
  const written = structuredClone(evalConsole);
  written.app.actions = [{ id: 'log-search', type: 'create_record', entity: 'SearchHistory' }];
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ audience: 'tob', ...written }),
    'utf8',
  );
  assert.equal((await capabilityReport(root)).frozenLogs, undefined);
});

test('另一个实体的 lookup.history 每次检索都写它 —— 这是第三种写入者,不再报冻结', () => {
  const looked = structuredClone(evalConsole);
  looked.app.entities[1].lookup = {
    identityField: 'plate', suffixLength: 4,
    history: { entity: 'SearchHistory', queryField: 'query', countField: 'resultCount', atField: 'searchedAt', actorField: 'actorRole' },
  };
  assert.deepEqual(capabilityGaps(looked).frozenLogs, [], 'lookup-controls 在每次检索落定后 create 这张表');
  // 指向别的实体的 history 不算:写的是那张表,不是这张。
  looked.app.entities[1].lookup.history.entity = 'Elsewhere';
  assert.deepEqual(capabilityGaps(looked).frozenLogs.map(entry => entry.entity), ['SearchHistory']);
});
