// 取消掉的单不进营收数字。
//
// 一份交付的经销商销售系统被验收判 major:「取消已经落库,显示的总额没变」—— 一笔 ₺140,000
// 改成 İptal edildi、取消计数加了一,而列表顶上那条 ₺838,870 一动没动。
//
// 判据必须来自产品自己的词表:语料里 106 个含作废态的状态机存的是 `Cancelled` 这样的英文
// 槽位,而 derive 出来的产品存的是 `İptal edildi`。所以 `voidStatesAmong` 把每个槽位正着翻
// 一遍,两种存法都认得 —— 这个文件钉的就是「两种都认」,以及同样重要的「不该认的不认」。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VOID_SLUGS, voidStatesAmong, withoutVoided,
} from '../template-fragment/structures/void-state.ts';

// 一张土耳其语的词表，`stateLabel` 在土耳其语产品里就是这么答的。
const tr = { cancelled: 'İptal edildi', canceled: 'İptal edildi', refunded: 'İade edildi', returned: 'İade edildi', rejected: 'Reddedildi', void: 'Geçersiz', lost: 'Kaybedildi', terminated: 'Sonlandırıldı', invalid: 'Geçersiz' };
const turkish = value => tr[value] ?? value;
const identity = value => value;

test('存英文槽位的产品：认出作废态', () => {
  const found = voidStatesAmong(['Beklemede', 'Onaylandı', 'Cancelled', 'Refunded'], identity);
  assert.deepEqual([...found].sort(), ['Cancelled', 'Refunded']);
});

test('存本地化词的产品：同样认得出来', () => {
  // 这是那份交付的形状：状态值本身就是土耳其语，英文槽位一个都不出现。
  const found = voidStatesAmong(['Beklemede', 'Teslim edildi', 'İptal edildi'], turkish);
  assert.deepEqual([...found], ['İptal edildi']);
});

test('大小写与连字符的三种写法是同一个词', () => {
  const found = voidStatesAmong(['in_progress', 'CANCELLED', 'Void'], identity);
  assert.deepEqual([...found].sort(), ['CANCELLED', 'Void']);
});

test('不该认的不认', () => {
  // `failed` 不在名单里：一个失败的工单可能照样发生了成本。`expired` / `archived` / `closed`
  // 也不在：过期的券和归档的订单都可能是真实发生过的交易。
  const found = voidStatesAmong(['failed', 'expired', 'archived', 'closed', 'completed'], identity);
  assert.deepEqual([...found], [], `不该被排除的状态被排除了：${[...found].join(',')}`);
  assert.ok(!VOID_SLUGS.includes('failed'), 'failed 不该进作废名单');
  assert.ok(!VOID_SLUGS.includes('expired'), 'expired 不该进作废名单');
});

test('把作废行从合计里拿掉，其余原样', () => {
  const rows = [
    { id: '1', status: 'Onaylandı', amount: 500 },
    { id: '2', status: 'İptal edildi', amount: 140000 },
    { id: '3', status: 'Beklemede', amount: 300 },
  ];
  const voided = voidStatesAmong(['Onaylandı', 'İptal edildi', 'Beklemede'], turkish);
  const kept = withoutVoided(rows, 'status', voided);
  assert.deepEqual(kept.map(r => r.id), ['1', '3']);
  assert.equal(kept.reduce((s, r) => s + r.amount, 0), 800, '取消那 140000 不该在里面');
});

test('没有作废态时，一条记录都不动 —— 而且不复制数组', () => {
  // 语料里 88% 的状态机是这个形状。这条守的是「不适用时是空操作」，包括不产生新数组。
  const rows = [{ id: '1', status: 'Onaylandı' }];
  const voided = voidStatesAmong(['Onaylandı', 'Beklemede'], turkish);
  assert.equal(voided.size, 0);
  assert.equal(withoutVoided(rows, 'status', voided), rows);
  assert.equal(withoutVoided(rows, null, new Set(['x'])), rows, '没有状态字段也一样');
});

test('翻译函数抛错时，仍然认得出英文槽位', () => {
  const throwing = () => { throw new Error('no vocabulary'); };
  const found = voidStatesAmong(['cancelled', 'active'], throwing);
  assert.deepEqual([...found], ['cancelled']);
});
