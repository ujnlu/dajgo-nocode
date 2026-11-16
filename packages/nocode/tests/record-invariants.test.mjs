// 一条记录自己内部说不通的地方,要在写进去之前被拒。
//
// `rules.validation` 一直编译进契约、印进 brief,而运行时一个读者都没有 —— `payload-help`
// 自己记着后果:「a delivered console declared 同日付款唯一, 退款不超过已付 and a PMP id
// format as `validation` rules and shipped a server that accepted all three violations」。
// 一份医疗实验室交付把同一件事读成 D6 的整改首条:「先修复退款/供应商负债的数据完整性」。
//
// 从前的答案是「写进 business-rules.ts」—— 那是留给人手写的钩子,而 nocode 是跳过逐页手写的
// 快路径,它从不写那个文件。于是这条路在这个流程里等于不存在。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'record-invariants.ts')).href);

const REFUND = {
  kind: 'rule',
  id: 'validation.refund',
  definition: {
    type: 'validation',
    entity: 'Payment',
    effect: { refuse: 'record.refundAmount > record.paidAmount', message: '退款不能超过已付金额' },
  },
};
const PAYMENT = { name: 'Payment', fields: [] };
const plan = policies => ({ policies });

test('两个合法的数字凑成的一句不合法的话,被拒', () => {
  // 逐字段校验永远看不见它:120 是合法的金额,100 也是。
  assert.equal(
    rules.recordInvariantProblem(plan([REFUND]), PAYMENT, { refundAmount: 120, paidAmount: 100 }),
    '退款不能超过已付金额',
  );
  assert.equal(
    rules.recordInvariantProblem(plan([REFUND]), PAYMENT, { refundAmount: 80, paidAmount: 100 }),
    null,
  );
  // 边界:等于不算超过。
  assert.equal(
    rules.recordInvariantProblem(plan([REFUND]), PAYMENT, { refundAmount: 100, paidAmount: 100 }),
    null,
  );
});

test('比不出来就不拒 —— 一次部分更新不该因为另一半没送来被拦下', () => {
  for (const row of [{ refundAmount: 120 }, { paidAmount: 100 }, {}, { refundAmount: null, paidAmount: 100 }]) {
    assert.equal(rules.recordInvariantProblem(plan([REFUND]), PAYMENT, row), null, JSON.stringify(row));
  }
});

test('散文一句都不收 —— 执行不了的句子被当成执行得了的,比它不存在更糟', () => {
  const prose = {
    kind: 'rule',
    id: 'validation.unique',
    definition: { type: 'validation', entity: 'Payment', condition: '同日付款唯一' },
  };
  assert.deepEqual(rules.recordInvariantsOf(plan([prose])), []);
  // 而且它不能因为「读不懂」就变成一条恒真的拒绝。
  assert.equal(rules.recordInvariantProblem(plan([prose]), PAYMENT, { amount: 1 }), null);
});

test('别的实体的规则不落在这个实体上', () => {
  assert.equal(
    rules.recordInvariantProblem(plan([REFUND]), { name: 'Receipt', fields: [] },
      { refundAmount: 120, paidAmount: 100 }),
    null,
  );
});

test('比较符和 || 都认,字面量和数字也认', () => {
  const cases = [
    ['record.endDate < record.startDate', { endDate: '2026-01-01', startDate: '2026-02-01' }, true],
    ['record.used > record.capacity', { used: 5, capacity: 10 }, false],
    ['record.status == "作废"', { status: '作废' }, true],
    ['record.amount < 0', { amount: -1 }, true],
    ['record.amount < 0 || record.quantity < 0', { amount: 5, quantity: -2 }, true],
    ['record.amount < 0 || record.quantity < 0', { amount: 5, quantity: 2 }, false],
  ];
  for (const [refuse, record, expected] of cases) {
    assert.equal(rules.refuses(refuse, record), expected, `${refuse} on ${JSON.stringify(record)}`);
  }
});

test('两条写入路径都过这一关', async () => {
  // create 走 `normalizeData(..., false)`,update 走它自己合并出来的那一行 —— 后者是唯一
  // 能看见整条记录的时刻,因为合并前的两半各自都是 partial,谁也比不出来。
  const repository = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  const calls = repository.match(/recordInvariantProblem\(/gu) ?? [];
  assert.ok(calls.length >= 2, `写入路径上只找到 ${calls.length} 次校验`);
  // 拒绝要带上作者写的那句话,不是一句通用的错误 —— 「告诉我是哪一格」和「保持数据不变」
  // 是同一次验收里的两条。
  assert.match(repository, /if \(invariant\) throw new DomainRepositoryError\('BAD_REQUEST', invariant\)/u);
});

test('这个文件必须能被直接导入 —— 规则要能被单独调用来测', () => {
  // `repository.ts` 在 `node --test` 下加载不了(邻居的 import 不带扩展名),所以求值器住在
  // 自己的文件里、只 import type。上面每一条断言都依赖这一点。
  assert.equal(typeof rules.refuses, 'function');
  assert.equal(typeof rules.recordInvariantsOf, 'function');
  assert.equal(typeof rules.recordInvariantProblem, 'function');
});


// ---------------------------------------------------------------------------------------
// 跨记录的那两类。一条记录单独看永远合法,不合法的是它和别的行放在一起之后的样子。

const UNIQUE = {
  kind: 'rule',
  id: 'validation.oneADay',
  definition: {
    type: 'validation',
    entity: 'Payment',
    effect: { unique: ['payDate', 'patient'], message: '同一天同一位患者只能有一笔付款' },
  },
};
const TOTAL = {
  kind: 'rule',
  id: 'validation.refundCeiling',
  definition: {
    type: 'validation',
    entity: 'RefundLine',
    effect: {
      total: { via: 'order', field: 'amount', aggregate: 'sum' },
      refuse: '> parent.totalAmount',
      message: '退款合计不能超过订单金额',
    },
  },
};

test('同一天同一位患者的第二笔付款被拒,别的日子放行', () => {
  const constraint = rules.uniqueConstraintsOf(plan([UNIQUE]))[0];
  const rows = [{ id: 'p1', payDate: '2026-09-02', patient: '李萌' }];
  assert.equal(
    rules.uniqueConflict(constraint, { payDate: '2026-09-02', patient: '李萌' }, rows),
    '同一天同一位患者只能有一笔付款',
  );
  assert.equal(rules.uniqueConflict(constraint, { payDate: '2026-09-03', patient: '李萌' }, rows), null);
  assert.equal(rules.uniqueConflict(constraint, { payDate: '2026-09-02', patient: '王浩然' }, rows), null);
});

test('更新不撞自己', () => {
  // 一次只改金额、不动那两列的更新,如果撞上自己就永远存不进去。
  const constraint = rules.uniqueConstraintsOf(plan([UNIQUE]))[0];
  const rows = [{ id: 'p1', payDate: '2026-09-02', patient: '李萌' }];
  assert.equal(
    rules.uniqueConflict(constraint, { payDate: '2026-09-02', patient: '李萌' }, rows, 'p1'),
    null,
  );
});

test('缺列的行不算重复 -- 否则第二条空记录永远存不进去', () => {
  // 每一个数据库对唯一性都是这个语义。
  const constraint = rules.uniqueConstraintsOf(plan([UNIQUE]))[0];
  const rows = [{ id: 'p1', payDate: '2026-09-02' }];
  assert.equal(rules.uniqueConflict(constraint, { payDate: '2026-09-02' }, rows), null);
  assert.equal(rules.uniqueConflict(constraint, { patient: '李萌' }, rows), null);
});

test('空的字段名数组不收 -- 它会把整张表锁成一行', () => {
  assert.deepEqual(
    rules.uniqueConstraintsOf(plan([{
      kind: 'rule',
      id: 'v',
      definition: { type: 'validation', entity: 'Payment', effect: { unique: [] } },
    }])),
    [],
  );
});

test('合计加上这一笔超过父记录就拒,同一个父下面的才算', () => {
  const constraint = rules.totalConstraintsOf(plan([TOTAL]))[0];
  const lines = [{ id: 'l1', order: 'O-1', amount: 60 }];
  const parentOf = () => ({ totalAmount: 100 });
  assert.equal(
    rules.totalConflict(constraint, { order: 'O-1', amount: 50 }, lines, parentOf),
    '退款合计不能超过订单金额',
  );
  assert.equal(rules.totalConflict(constraint, { order: 'O-1', amount: 30 }, lines, parentOf), null);
  // 边界:正好等于不算超过。
  assert.equal(rules.totalConflict(constraint, { order: 'O-1', amount: 40 }, lines, parentOf), null);
  // 别的订单下面的行不参与这一笔的合计。
  assert.equal(rules.totalConflict(constraint, { order: 'O-2', amount: 90 }, lines, parentOf), null);
});

test('更新时旧金额被换掉,不是加两遍', () => {
  const constraint = rules.totalConstraintsOf(plan([TOTAL]))[0];
  const lines = [{ id: 'l1', order: 'O-1', amount: 90 }];
  const parentOf = () => ({ totalAmount: 100 });
  // 把那一行从 90 改成 95:合计是 95,不是 185。
  assert.equal(rules.totalConflict(constraint, { order: 'O-1', amount: 95 }, lines, parentOf, 'l1'), null);
  assert.equal(
    rules.totalConflict(constraint, { order: 'O-1', amount: 105 }, lines, parentOf, 'l1'),
    '退款合计不能超过订单金额',
  );
});

test('比不出来一律放行 -- 关系没填、父记录不在、要比的那列不是数', () => {
  const constraint = rules.totalConstraintsOf(plan([TOTAL]))[0];
  const lines = [{ id: 'l1', order: 'O-1', amount: 60 }];
  assert.equal(rules.totalConflict(constraint, { amount: 999 }, lines, () => ({ totalAmount: 1 })), null);
  assert.equal(rules.totalConflict(constraint, { order: 'O-1', amount: 999 }, lines, () => null), null);
  assert.equal(
    rules.totalConflict(constraint, { order: 'O-1', amount: 999 }, lines, () => ({ totalAmount: '不是数' })),
    null,
  );
});

test('父记录按两个引用找 -- 行 id 和标识串', async () => {
  // 关系字段存哪一个由这条记录的来历决定:播种器写标识串,表单的 Select 写行 id。只认一个,
  // 合计约束在半数产品上静默失效 -- 找不到父记录就放行,而放行看起来和「没问题」一模一样。
  const { readFile } = await import('node:fs/promises');
  const repository = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  const parentOf = repository.match(/const parentOf = \(reference: unknown\)[\s\S]*?\n    \};/u)?.[0] ?? '';
  assert.ok(parentOf, '找不到父记录的解析');
  assert.match(parentOf, /row\.id/u, '要认行 id');
  assert.match(parentOf, /parentPrimary/u, '也要认标识串');
});

test('跨记录那两类接在两条写入路径上,而且只在声明过时才读表', async () => {
  const { readFile } = await import('node:fs/promises');
  const repository = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  assert.ok((repository.match(/assertCrossRecordInvariants\(/gu) ?? []).length >= 3,
    'create 和 update 各一次,加上函数自己');
  // 绝大多数实体一条这样的规则都没有,那时不该发任何一条 SQL。
  const body = repository.match(/function assertCrossRecordInvariants[\s\S]*?\n\}/u)?.[0] ?? '';
  const guard = /if \(declared === 0 && !hasRelated\) return;/u;
  assert.match(body, guard);
  // 这道判断从前逐字写着 `uniques.length === 0 && totals.length === 0`,而规则家族从两族长到
  // 了五族 —— 一族没被算进 `declared`,它在这个实体上就永远走不到自己的检查,而那正是这套
  // 东西最擅长的失败方式:静态门全绿、声明写得出、运行时零读者。所以按家族逐条数。
  for (const family of ['uniques', 'totals', 'parentStates', 'freezes', 'overlaps']) {
    assert.match(body, new RegExp(`\\+?\\s*${family}\\.length`, 'u'), `${family} 要计入那道判断`);
  }
  const guardAt = body.search(guard);
  assert.ok(guardAt > 0 && guardAt < body.indexOf('rowsOf('), '读表必须在那道判断之后');
});


// ---------------------------------------------------------------------------------------
// 和「当下」比。
//
// 字段对字段的日期比较本来就成立(两个 ISO 串,字典序就是时间序),缺的一直是和当下比:
// 「预约日期不能早于今天」「有效期必须在将来」这一类,契约里一个字都写不出来。

const NOON = Date.parse('2026-09-02T11:00:00Z');

test('$today 是当天零点 -- 今天早上的预约不算「早于今天」', () => {
  // 只有 `$now` 的话,今天上午十点写一条今天下午的预约会被判成过期。这就是两个记号而不是
  // 一个的全部理由。
  const expr = 'record.appointmentDate < $today';
  assert.equal(rules.refuses(expr, { appointmentDate: '2026-09-01' }, NOON), true, '昨天');
  assert.equal(rules.refuses(expr, { appointmentDate: '2026-09-02' }, NOON), false, '今天');
  assert.equal(rules.refuses(expr, { appointmentDate: '2026-09-03' }, NOON), false, '明天');
});

test('$now 到这一刻', () => {
  const expr = 'record.expiresAt <= $now';
  assert.equal(rules.refuses(expr, { expiresAt: '2026-09-02T10:00:00Z' }, NOON), true);
  assert.equal(rules.refuses(expr, { expiresAt: '2026-09-02T12:00:00Z' }, NOON), false);
});

test('解析不出时间就放行 -- 「比不出来」不是「不合法」', () => {
  const expr = 'record.appointmentDate < $today';
  for (const record of [{}, { appointmentDate: '' }, { appointmentDate: '不是日期' }, { appointmentDate: null }]) {
    assert.equal(rules.refuses(expr, record, NOON), false, JSON.stringify(record));
  }
});

test('时间那条路由记号打开,不由值的形状打开', () => {
  // `Date.parse('2026')` 也成功,所以一个纯数字字段不该因为长得像年份就被当成日期比较。
  assert.equal(rules.refuses('record.year < 2026', { year: 2025 }, NOON), true);
  assert.equal(rules.refuses('record.year < 2026', { year: 2027 }, NOON), false);
});

test('UTC,不是服务器本地时区', () => {
  // 同一份契约在两台机器上必须给同一个答案。`date` 字段存的本来就是没有时区的 `YYYY-MM-DD`。
  const source = readFileSync(path.join(DOMAIN, 'record-invariants.ts'), 'utf8');
  const temporal = source.match(/function temporalValue[\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(temporal, '找不到时间记号的求值');
  assert.match(temporal, /Date\.UTC\(/u);
  assert.match(temporal, /getUTCFullYear|getUTCMonth|getUTCDate/u);
});
