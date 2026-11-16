// 通知里印出没解析过的状态值 —— D2.2 / D8.6 那一族的第四处。
//
// 「活动流 / 通知 / 历史」三个表面共同的毛病:存进库里的字符串被原样拼进给人读的一句话。
// 另外三处都修过了(`actorName` 管操作者、`historyLabel` 管动作、`relationEntity` 索引管关联),
// 状态这一侧是最后一处 —— `record-notifications.ts` 把 `stateOf()` 的返回值直接拼进通知正文,
// 弹出来的是 `订单 · SO-0007  当前状态: pending_dispatch`。
//
// 通知比屏幕上任何一处都更该说人话:它是唯一一个读者在产品之外读到的表面,弹出来的时候手边
// 没有任何上下文能把那个词翻回来。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STATE_RESOLVERS, interpolatedExpressions, notificationStateProblems, readsRawState,
} from '../scripts/visible-text-identifiers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const notifications = () =>
  readFile(path.join(ROOT, 'template-fragment/structures/record-notifications.ts'), 'utf8');

// 修之前那一行的原样 —— 这条判据的反例就是它,红在这里才说明门是活的。
const BEFORE = 'new Notification(row.title, { body: `${COPY.nowIn}: ${state}`, '
  + 'tag: `${row.entity}:${row.id}` });';

test('原样打印状态值时报出来 —— 这是修之前那一行', () => {
  const problems = notificationStateProblems(BEFORE);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].expression, 'state');
  assert.match(problems[0].what, /prints the stored state value/u);
  // 报文要说清去哪答:实体和字段都在手上,所以是 optionLabel 而不是 stateLabel。
  assert.match(problems[0].detail, /optionLabel\(entity, field, state\)/u);
  assert.match(problems[0].detail, /`row\.entity` and `machine\.field`/u);
  // 也要说清为什么不能自动补 —— 认不出来的状态不许编。
  assert.match(problems[0].detail, /Nothing is invented for a state nobody labelled/u);
});

test('过了解析器就不报 —— 那正是修好的样子', () => {
  const after = 'new Notification(row.title, { body: `${COPY.nowIn}: '
    + '${stateWord(row.entity, machine.field, state)}`, tag: `${row.entity}:${row.id}` });';
  assert.deepEqual(notificationStateProblems(after), []);
  for (const resolver of STATE_RESOLVERS) {
    assert.deepEqual(
      notificationStateProblems(`new Notification(t, { body: \`x \${${resolver}(e, f, state)}\` });`),
      [],
      `${resolver} 没被当成解析器`,
    );
  }
});

test('`tag` 里的标识不报 —— 它是去重键,机器读的,永远不印给人看', () => {
  // 这一条是边界:`${row.entity}:${row.id}` 确实是一串内部标识,而它没有任何一个读者会看到。
  // 把它一起报了会让这道门变成噪音,而噪音门的第一课是教读者忽略它。
  const problems = notificationStateProblems(
    'new Notification(row.title, { body: `${COPY.nowIn}: ${stateWord(a, b, state)}`, '
    + 'tag: `${row.entity}:${row.id}` });');
  assert.deepEqual(problems, []);
});

test('从记录里直接按状态字段取值也算原样打印', () => {
  const problems = notificationStateProblems(
    'new Notification(t, { body: `${COPY.nowIn}: ${record[machine.field]}` });');
  assert.equal(problems.length, 1);
  assert.equal(problems[0].expression, 'record[machine.field]');
});

test('readsRawState 分得清原始值与解析过的词', () => {
  for (const raw of ['state', 'row.state', 'next.state', 'record[machine.field]', 'stateOf(record, f)']) {
    assert.equal(readsRawState(raw), true, `${raw} 没被认成原始状态值`);
  }
  for (const resolved of [
    'stateWord(row.entity, machine.field, state)',
    'optionLabel(e, f, state)',
    'stateLabel(state)',
    'row.title',
    'COPY.nowIn',
    '',
  ]) {
    assert.equal(readsRawState(resolved), false, `${resolved} 被误报了`);
  }
  assert.equal(readsRawState(undefined), false);
});

test('interpolatedExpressions 只挑插值,字面文案不管', () => {
  assert.deepEqual(
    interpolatedExpressions('`${COPY.nowIn}: ${state}`'),
    ['COPY.nowIn', 'state'],
  );
  assert.deepEqual(interpolatedExpressions('当前状态'), []);
  assert.deepEqual(interpolatedExpressions(undefined), []);
});

test('没有通知构造器的文件报 0 条,不是报错', () => {
  assert.deepEqual(notificationStateProblems('const x = 1;'), []);
  assert.deepEqual(notificationStateProblems(''), []);
  assert.deepEqual(notificationStateProblems(undefined), []);
});

// ---------------------------------------------------------------------------------------
// 真文件那一侧。上面那些是判据本身,这一条是「仓库现在干不干净」。

test('record-notifications.ts 现在是干净的', async () => {
  assert.deepEqual(notificationStateProblems(await notifications()), []);
});

test('那一行真的走了 optionLabel,而且实体与字段都传了进去', async () => {
  const source = await notifications();
  // 解析器从 `@/business` 进来 —— 和屏幕上每一处状态词同一个来源。
  assert.match(source, /import \{ optionLabel \} from '@\/business';/u);
  // 包装的那一层把实体和字段都要过去了,少任何一个都会退化成 `stateLabel` 的跨实体查找。
  assert.match(source, /function stateWord\(entity: string, field: string, state: string\)/u);
  assert.match(source, /return optionLabel\(entity, field, state\);/u);
  assert.match(source, /stateWord\(row\.entity, machine\.field, state\)/u);
  // 反向钉住:通知正文里不许再出现裸的 `${state}`。
  assert.doesNotMatch(source, /body: `\$\{COPY\.nowIn\}: \$\{state\}`/u,
    '通知正文又在原样打印状态值了');
});

test('活动流与历史那两处仍然走各自的解析器 —— 这一族的另外两侧不许回退', async () => {
  const feed = await readFile(path.join(ROOT, 'template-fragment/structures/activity-feed.tsx'), 'utf8');
  // 操作者那一侧:`actorName` 解析不出人名时一个字都不印。
  assert.match(feed, /import \{ actorName, historyLabel \} from '\.\/record-detail-dialog';/u);
  assert.match(feed, /actorName\(event\.actor\?\.label\)/u);
  assert.doesNotMatch(feed, /\{event\.actor\?\.label\}/u, '活动流又在原样印 actor 标识了');
});
