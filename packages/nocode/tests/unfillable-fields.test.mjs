// 种子生成器填不动的字段，在 `scaffold` 之前就算出来——这是把一个「算得太晚所以没用」的
// 结论搬到有用的时刻。
//
// `fixtures` 本来就会算同一件事并写进 `industry/surface-projection.json`，理由写得很清楚
// （「这列会在每一行渲染成一个标题和一个破折号」），但唯一消费它的 `openShell()` 在
// `scaffold` 期间就跑完了，而 `fixtures` 在那之后。实测：`reservation-period` 交付了
// `[mealPeriod, status, lunch, dinner, field2]`，而它旁边的投影说只有前两个能有内容。
//
// 动手前在两条路径上都量过「只看字段」的预测和真实播种：derive 路径 781 字段、pack 路径
// 39 字段，扣掉标识字段（由 identityFor 生成，不走 valueForField）和手工评审值之后，
// **误裁 0、漏裁 0**；而且「预测能填、实际没填」在两条路径上都恒为 0——这个谓词从不高估。
import assert from 'node:assert/strict';
import test from 'node:test';
import { unfillableFields, unfillableFieldsFile, UNFILLABLE_FIELDS_PATH } from '../scripts/unfillable-fields.mjs';

const definition = {
  locale: 'zh-CN',
  entities: [
    {
      name: 'Booking',
      label: '预订',
      fields: [
        { name: 'customerName', label: '客户姓名', type: 'text' },
        { name: 'status', label: '状态', type: 'status', options: [{ value: '待确认' }, { value: '已确认' }] },
        { name: 'startDate', label: '开始日期', type: 'date' },
        { name: 'lockedMealPeriod', label: '锁定餐段', type: 'text' },
        { name: 'table', label: '桌台', type: 'relation', relationEntity: 'DiningTable' },
      ],
    },
    { name: 'DiningTable', label: '桌台', fields: [{ name: 'code', label: '桌号', type: 'text' }] },
  ],
};

test('词表答不上的字段被列出来，答得上的不被列', () => {
  const out = unfillableFields(definition).map(f => `${f.entity}.${f.field}`);
  // 有明确语义的标签答得上；`锁定餐段` 这类答不上——这正是实测里那批空列的形状
  // （banquetType / reviewStatus / smsContent / lockedMealPeriod）。
  assert.ok(!out.includes('Booking.customerName'), '客户姓名应当填得上');
  assert.ok(!out.includes('Booking.startDate'), '日期字段总是填得上');
  assert.ok(out.includes('Booking.lockedMealPeriod'), '词表答不上的应当被列出');
});

test('闭合选项和关系字段不算填不动', () => {
  const out = new Set(unfillableFields(definition).map(f => `${f.entity}.${f.field}`));
  // 有 options 的字段由 `(index + slot) % options.length` 直接取值，永远填得上。
  assert.ok(!out.has('Booking.status'));
  // 关系字段要看池子。池子在这里是按实体铺满的——池子给空会把每一个关系列都报成填不动，
  // 于是每个展示关系的表面都会少掉真列。这一条守的是那个方向的错。
  assert.ok(!out.has('Booking.table'), '关系字段不能因为池子空而被误判');
});

test('标识字段不在这里过滤——那是表面的属性，不是字段的属性', () => {
  // 同一个字段可以是一个视图的标识、另一个视图的普通列。谁是「这一行的名字」只有知道
  // 视图的那一端答得了，所以过滤放在 `open-shell.mjs` 那边。实测里 25 个不一致中的 23 个
  // 正是标识字段，全部由消费端排除掉。
  const single = {
    entities: [{ name: 'Thing', label: '东西', fields: [{ name: 'thingName', label: '未知标签xyz', type: 'text' }] }],
  };
  const out = unfillableFields(single).map(f => f.field);
  assert.deepEqual(out, ['thingName'], '标识与否在这一层不做判断');
});

test('写出的文件带出处和理由，不是一个裸数组', () => {
  const file = unfillableFieldsFile(definition, 'local-packs/tob/x');
  assert.equal(file.by, 'nocode-unfillable-fields');
  assert.equal(file.source, 'local-packs/tob/x');
  assert.match(file.why, /runs after the only step that bakes it into the contract/u);
  assert.ok(Array.isArray(file.fields));
  // 路径相对的是 run root 而不是 generated-app：它写在 scaffold 还没有 app 可写的时候。
  assert.equal(UNFILLABLE_FIELDS_PATH, 'forge/unfillable-fields.json');
});

test('空定义不炸，返回空表', () => {
  assert.deepEqual(unfillableFields(null), []);
  assert.deepEqual(unfillableFields({}), []);
  assert.deepEqual(unfillableFields({ entities: [] }), []);
});
