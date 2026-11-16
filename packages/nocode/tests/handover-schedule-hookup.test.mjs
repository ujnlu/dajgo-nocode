// 到期提醒与周期任务也要有「照做」级别的接入说明——和集成那一节同一个道理。
//
// 判据问的是「按规则生成有负责人的提醒，并可验证发送与升级结果」，而这条链路在产品里是
// 齐的：`reminders.ts` 判定哪些该发（纯函数）、`integrations.ts` 发和重试、`outbox-sweep.ts`
// 把两者接起来、router 上有 `outboxSweep` 可以手动触发一次。缺的一直只是指向它们的那几行。
//
// 零声明时**照样写**，而且那是它最该写的时候：一个 `reminders: []` 的产品，交付说明什么都
// 不说的话，读的人无从判断是「不需要」还是「忘了」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HANDOVER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../scripts/handover.mjs');

const sectionSource = async () => {
  const source = await readFile(HANDOVER, 'utf8');
  return source.slice(
    source.indexOf('function scheduleHookupSection'), source.indexOf('function gatesSection'));
};

const run = async plan => {
  const body = await sectionSource();
  const build = new Function('listOf', `${body}; return scheduleHookupSection;`)(
    value => (Array.isArray(value) ? value : []));
  return build(plan);
};

test('声明了提醒时逐条写出：盯哪一列、什么时候、发给谁', async () => {
  const rows = await run({
    reminders: [
      { id: 'contract-expiry', entity: 'Contract', dateField: 'expiresOn', offsetDays: -7, role: 'logistics' },
      { id: 'overdue-payment', entity: 'PaymentRecord', dateField: 'dueOn', offsetDays: 3, role: 'finance' },
    ],
  });
  const text = rows.join('\n');
  assert.match(text, /`Contract\.expiresOn`/u);
  assert.match(text, /到期前 7 天/u);
  assert.match(text, /逾期 3 天后/u);
  // 三个文件都要指名，读的人才知道去哪看。
  assert.match(text, /reminders\.ts/u);
  assert.match(text, /integrations\.ts/u);
  assert.match(text, /outbox-sweep\.ts/u);
  // 「现在就能看见」是判据要的 sandbox 那一条。
  assert.match(text, /outboxSweep/u);
  assert.match(text, /adapter: "mock"/u);
});

test('offsetDays 为 0 说「到期当天」，不说「到期前 0 天」', async () => {
  const rows = await run({ reminders: [{ id: 'due-today', entity: 'Task', dateField: 'dueOn', offsetDays: 0 }] });
  assert.match(rows.join('\n'), /到期当天/u);
});

test('零声明时照样写，并说清是「缺声明」不是「没能力」', async () => {
  const rows = await run({});
  const text = rows.join('\n');
  assert.match(text, /没有声明 `reminders`/u);
  assert.match(text, /机制本身是齐的/u);
  // 给出那一条声明长什么样，否则读的人还要去翻文档。
  assert.match(text, /entity, dateField, offsetDays/u);
});

test('周期任务两侧都写：有声明列出来，没声明指出它的位置', async () => {
  const declared = await run({ scheduledJobs: [{ id: 'monthly-reset' }] });
  assert.match(declared.join('\n'), /`monthly-reset`/u);
  const absent = await run({});
  assert.match(absent.join('\n'), /scheduledJobs` 是它的位置/u);
  assert.match(absent.join('\n'), /只是人工触发的同一件事/u);
});

test('这一节无条件出现在交付说明里，不像集成那节要有声明才长出来', async () => {
  const source = await readFile(HANDOVER, 'utf8');
  assert.match(source, /'## 到期提醒与周期任务',\n\s*'',\n\s*bullet\(scheduleHookupSection\(plan\)\)/u);
});
