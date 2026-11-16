import assert from 'node:assert/strict';
import test from 'node:test';

// 「到期前 7 天提醒」这句话,变成一个能执行的判定。
//
// 一份行政合同产品的验收把「外部集成与可扩展性」判了 0.46,要的是「把飞书待办/到期提醒做成
// 外置配置的可替换适配器」。到期提醒是这里面**没有人点**的那一半:一条命令发出去的通知有人
// 按了按钮,而「合同还有 7 天到期」没有,所以它必须由一个定时器算出来 —— 而一个每分钟跑一趟
// 的定时器,判错一次就是刷屏,判漏一次就是这个功能不存在。
import { loadDomainModules } from '../../../tests/domain-modules.mjs';

const { reminders: mod } = await loadDomainModules(['reminders']);
const { dueReminders, dueAtOf, fillTemplate, remindersOf } = mod;

const RULE = {
  id: 'contract-expiry',
  entity: 'Contract',
  dateField: 'expiresAt',
  offsetDays: -7,
  integration: 'feishu-todo',
  title: '{{code}} 还有 7 天到期',
  unless: { field: 'status', values: ['已归档'] },
};
// 本地时区的当天中午,避开「零点前后各差一天」这种只在某些时区复现的抖动。
const dayAt = (offsetDays, at = Date.now()) => {
  const date = new Date(at);
  date.setHours(12, 0, 0, 0);
  return date.getTime() + offsetDays * 86_400_000;
};
const contract = (id, expiresAt, extra = {}) => ({ id, code: `HT-${id}`, expiresAt, status: '生效中', ...extra });

test('到期前第 7 天当天发,前一天和后一天都不发', () => {
  const now = Date.now();
  const due = dueReminders(RULE, [
    contract('a', dayAt(7, now)),
    contract('b', dayAt(6, now)),
    contract('c', dayAt(8, now)),
  ], now);
  assert.deepEqual(due.map(item => item.record.id), ['a']);
});

test('判据是日历日相等,不是「已经过了那个点」', () => {
  // 后者会让三个月前就该提醒的旧记录在上线当天集体炸出来 —— 那不是提醒,是刷屏。
  const now = Date.now();
  const due = dueReminders(RULE, [contract('old', dayAt(-90, now))], now);
  assert.deepEqual(due, []);
});

test('同一条记录同一天只有一个 dedupeKey,明年同一天又是新的', () => {
  // `now` 也要锚到当天中午,理由和 `dayAt` 头上那句一样,只是这条以前漏了套上:下面那趟
  // 「同一天里晚一小时再扫」用的是 `now + 3600000`,而真实时间落在 23:00 之后时这一小时会
  // 跨到第二天,于是「到期前第 7 天」对新的那一天不再成立,`later` 是空数组,断言死在
  // `later[0].dedupeKey` 上。一天里有一小时必红,与代码无关。
  const now = dayAt(0);
  const today = dueReminders(RULE, [contract('a', dayAt(7, now))], now);
  const later = dueReminders(RULE, [contract('a', dayAt(7, now))], now + 3_600_000);
  assert.equal(today[0].dedupeKey, later[0].dedupeKey, '同一天里扫多少趟都是同一条');
  const nextYear = now + 365 * 86_400_000;
  const then = dueReminders(RULE, [contract('a', dayAt(7, nextYear))], nextYear);
  assert.notEqual(then[0].dedupeKey, today[0].dedupeKey);
});

test('unless 命中的状态不提醒', () => {
  const now = Date.now();
  const due = dueReminders(RULE, [
    contract('a', dayAt(7, now)),
    contract('b', dayAt(7, now), { status: '已归档' }),
  ], now);
  assert.deepEqual(due.map(item => item.record.id), ['a']);
});

test('逾期是同一个机制的另一侧', () => {
  const now = Date.now();
  const overdue = { ...RULE, id: 'overdue', offsetDays: 3 };
  assert.deepEqual(
    dueReminders(overdue, [contract('a', dayAt(-3, now)), contract('b', dayAt(-2, now))], now)
      .map(item => item.record.id),
    ['a'], '过期三天的那条,不是过期两天的');
});

test('读不出日期的记录被跳过,不是被当成 1970 年', () => {
  const now = Date.now();
  for (const bad of [null, undefined, '', '  ', '不是日期', {}]) {
    assert.equal(dueAtOf({ expiresAt: bad }, 'expiresAt'), null, `${JSON.stringify(bad)} 读不出日期`);
  }
  assert.deepEqual(dueReminders(RULE, [contract('a', null), contract('b', '待定')], now), []);
  // 数字和 ISO 串都读得出来 —— 两种写法在契约里都出现过。
  assert.equal(dueAtOf({ d: 1_700_000_000_000 }, 'd'), 1_700_000_000_000);
  assert.equal(dueAtOf({ d: '2026-03-01' }, 'd'), Date.parse('2026-03-01'));
});

test('正文的洞从记录里填,填不上就是空串不是 undefined', () => {
  assert.equal(fillTemplate('{{code}} 还有 7 天到期', { code: 'HT-9' }), 'HT-9 还有 7 天到期');
  assert.equal(fillTemplate('负责人:{{owner}}', {}), '负责人:');
  assert.equal(fillTemplate('没有洞', { code: 'x' }), '没有洞');
});

test('声明不全的提醒读不出来,而不是编译成一条永不触发的', () => {
  assert.deepEqual(remindersOf({}), []);
  assert.deepEqual(remindersOf({ reminders: 'nope' }), []);
  assert.deepEqual(
    remindersOf({ reminders: [RULE, { id: 'x' }, null, { id: 'y', entity: 'C', dateField: 'd' }] })
      .map(item => item.id),
    ['contract-expiry']);
});
