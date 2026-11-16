// 内部标识不该出现在读者眼前,而它从三个面漏出去过。
//
// 一份交付的阿拉伯语事件控制台被验收记在内容可信度上(0.50/10%):「detail/history/export
// surfaces leak internal relation and action identifiers instead of resolving them to
// user-facing names」。证据是三条,三个不同的成因:
//
//   - `INC-2026-0009` 详情显示 `initial-incidenttype-3`、`initial-location-3`、
//     `initial-user-1`、`initial-user-3` —— 索引只收 `type === 'relation'` 的字段,而消费端
//     一直按 `relationEntity` 查。声明了目标的 `user` 字段于是永远查不到。
//   - 历史显示 `Action: approval:approval.safety-close-approval` —— 审计存的那个字符串被
//     原样印出,而契约里每条动作都带 `label`。
//   - 导出:`formatFieldValue` 拿不到标签索引(它活在 context 里),于是同一列在屏幕上是名字、
//     在 CSV 里是引用。那个文件里的注释当时还写着「Relations … keep their displayed form」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

test('索引按 relationEntity 收,和消费端同一个键', async () => {
  const source = await structure('field-render.tsx');
  assert.match(source, /if \(field\.relationEntity\) targets\.add\(String\(field\.relationEntity\)\);/u);
  // 反向钉住:按类型收就是这条缺陷。
  assert.doesNotMatch(
    source,
    /lower\(field\.type\) === 'relation' && field\.relationEntity/u,
    '按类型收会漏掉声明了目标的 user / owner / assignee 字段',
  );
  // 消费端读的还是同一个键 —— 两边对齐才是修好,只改一边只是换个地方漏。
  assert.match(source, /const relationTarget = field\.relationEntity \? String\(field\.relationEntity\) : '';/u);
});

test('历史把审计里的动作读成人话,查不到才落回原值', async () => {
  const source = await structure('record-detail-dialog.tsx');
  const fn = source.slice(source.indexOf('function historyLabel'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.ok(body, 'historyLabel 没读出来');

  // 服务端实际写进 `manus_audit.action` 的那几种,逐一有说法。
  for (const stored of ['create', 'update', 'delete', 'workflow_create']) {
    assert.match(body, new RegExp(`'${stored}'`, 'u'), `${stored} 没有说法`);
  }
  assert.match(body, /action\.startsWith\('transition:'\)/u, '状态迁移那一种带着标签,前缀之后就是人话');
  assert.match(body, /action\.startsWith\('approval:'\)/u, '审批那一种前缀后面是策略 id,不能直接印');
  // 契约自己带答案。
  assert.match(body, /CONTRACT\.actions\.find\(entry => entry\.id === action\)\?\.label/u);
  // 查不到的**不编**。这个仓库里没有一处会替产品发明业务词。
  assert.match(body, /return HISTORY_COPY\.action\(action\);/u, '认不出来的仍然原样印出');

  assert.match(source, /historyLabel\(row\.action\)/u, '历史那一行要走这个解析');
  assert.doesNotMatch(source, /HISTORY_COPY\.action\(row\.action\)/u, '旧写法把 id 印在页面上');
});

test('导出解析关联,和屏幕上读到的是同一个名字', async () => {
  const list = await structure('entity-list-view.tsx');
  assert.match(list, /const resolveRelation = useRelationResolver\(\);/u,
    'hook 要在组件顶层调 —— exportCsv 是事件处理器');
  assert.match(
    list,
    /formatFieldValue\(resolveRelation\(field, record\[field\.name\]\), \{ type: field\.type \}\)/u,
    '导出的每一格先解析关联再格式化',
  );

  const render = await structure('field-render.tsx');
  const hook = render.slice(render.indexOf('export function useRelationResolver'));
  const body = hook.slice(0, hook.indexOf('\n}\n'));
  // 只解析关联。数字有意留原始值给表格软件求和 —— 那是 `entity-list-view` 自己的分支,这个
  // 解析器不该把它抢过来。
  assert.doesNotMatch(body, /formatFieldValue|isNumericField/u, '格式化归调用方,这里只认名字');
  assert.match(body, /index\[target\]\?\.\[String\(value\)\] \?\? value/u, '查不到就原样落下去');
});

// 第四个面:活动流。
//
// 上面三条修完之后,`manus_audit` 还剩一条读路径没修 —— 同一张表,详情页走 `history()`
// 调了 `auditActor`、动作走 `historyLabel`,活动流走 `activity()` 却两样都没有:`actor_id`
// 连 SELECT 都没进,`event.action` 直接印在 `<li>` 里。于是一个产品里同一条审批在详情页是
// 「已审批 张敏」、在活动流是一行没有主语的 `approval:approval.safety-close-approval`。
// a9cc29c6 十道题里八道扣在 `d8.content.data.credible-presentation`,活动流是唯一还在漏的面。
test('活动流和详情页读同一张审计表,就得读出同样的名字', async () => {
  const [feed, dialog, repository] = await Promise.all([
    structure('activity-feed.tsx'),
    structure('record-detail-dialog.tsx'),
    readFile(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'), 'utf8'),
  ]);

  // 客户端:动作走同一个解析,不是第二份实现 —— 两份会漂。
  assert.match(dialog, /export function historyLabel/u, '活动流要复用它,得导出');
  assert.match(feed, /import \{ actorName, historyLabel \} from '\.\/record-detail-dialog';/u,
    '动作和操作者两侧的解析都从这一份来 —— 各写一份迟早只修得动一份');
  assert.match(feed, /\{historyLabel\(event\.action\)\}/u, '活动流那一行要走这个解析');
  assert.doesNotMatch(feed, /\{' · '\}\{event\.action\}/u, '旧写法把审计里的动作 id 印在页面上');
  // 操作者:服务端解析后才有名字,客户端拿不到映射,所以只负责印。
  assert.match(feed, /actor\?: \{ role: string \| null; label: string \}/u);
  assert.match(feed, /event\.actor\?\.label/u, '没有主语的一行读不出「谁做的」');
  // 但「只负责印」不等于原样印:解析不出人名时服务端会退回角色 id,`staff-admin` 这种同前缀
  // 内部标识就直接进了界面,被判 D8.6。两处都得过 `actorName`。
  assert.match(dialog, /export function actorName/u);
  assert.doesNotMatch(feed, /\{event\.actor\.label\}/u, '原样印 label 就会把角色 id 印出来');
  assert.doesNotMatch(dialog, /\{row\.actor\.label\}/u, '详情页同理 —— 换个面板还是会露出来');

  // 服务端:`actor_id` 得进 SELECT,并且由同一个 `auditActor` 解析。
  const activity = repository.slice(
    repository.indexOf('  activity('),
    repository.indexOf('\n  create(', repository.indexOf('  activity(')),
  );
  assert.match(activity, /SELECT id, entity, record_id, action, actor_id, at, detail FROM manus_audit/u);
  assert.match(activity, /actor: auditActor\(String\(row\.actor_id\)\)/u,
    '解析用 history() 已经在用的那一个,不是第二份');
});
