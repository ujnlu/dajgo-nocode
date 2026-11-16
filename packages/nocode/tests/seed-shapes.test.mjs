// smoke 打进表单的哨兵值过不了产品自己的规则（05 开头 11 位电话、四位 PIN），而种子行早就把形状
// 写在那里。这一组钉「读得出哪两种形状、其余一律不猜」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { seedShapesByEntity, shapeOfValues } from '../scripts/lib/seed-shapes.mjs';

test('等长纯数字列：保留公共前缀，其余重画', () => {
  const shape = shapeOfValues(['05321234567', '05339876543', '05421112233', '05455556677']);
  assert.equal(shape.kind, 'digits'); assert.equal(shape.length, 11); assert.equal(shape.lead, '05');
  for (let i = 0; i < 20; i += 1) assert.match(shape.draw(), /^05\d{9}$/u);
  const pin = shapeOfValues(['4821', '1357', '9090', '2468']);
  assert.equal(pin.kind, 'digits'); assert.equal(pin.lead, '');
  assert.match(pin.draw(), /^\d{4}$/u);
});

test('编码列：字母前缀 + 分隔符 + 等宽数字', () => {
  const shape = shapeOfValues(['SRV-0001', 'SRV-0002', 'SRV-0010']);
  assert.equal(shape.kind, 'coded');
  assert.match(shape.draw(), /^SRV-\d{4}$/u);
  assert.match(shapeOfValues(['INV2026001', 'INV2026002']).draw(), /^INV\d{7}$/u);
});

test('形状不一致或不是格式的列一律 null，哨兵照旧', () => {
  assert.equal(shapeOfValues(['05321234567', '0533987']), null, '长度不一');
  assert.equal(shapeOfValues(['Burak Yıldız', 'Emre Kaya']), null, '人名不是格式');
  assert.equal(shapeOfValues(['SRV-0001', 'INV-0002']), null, '两种前缀');
  assert.equal(shapeOfValues(['123', '456']), null, '太短，像序号不像格式');
  assert.equal(shapeOfValues(['05321234567']), null, '一条说不出形状');
  assert.equal(shapeOfValues([]), null);
});

test('按实体读夹具计划，主字段永远不参与', () => {
  const plan = { entities: [{ entity: 'QueueEntry', records: [
    { name: 'Burak Yıldız', phone: '05321234567', pin: '4821', note: 'Sakal' },
    { name: 'Emre Kaya', phone: '05339876543', pin: '1357' },
    { name: 'Mert Demir', phone: '05421112233', pin: '9090' },
  ] }, { entity: 'Lonely', records: [{ code: 'A-1' }] }] };
  const shapes = seedShapesByEntity(plan, { primaryFieldOf: () => 'name' });
  assert.deepEqual([...shapes.keys()], ['QueueEntry']);
  assert.deepEqual([...shapes.get('QueueEntry').keys()].sort(), ['phone', 'pin']);
  // 主字段就算全是数字也不进：哨兵是这趟认回自己那一行的办法。
  const idPlan = { entities: [{ entity: 'Card', records: [{ number: '1111222233', owner: 'a' }, { number: '1111222244', owner: 'b' }] }] };
  assert.equal(seedShapesByEntity(idPlan, { primaryFieldOf: () => 'number' }).has('Card'), false);
});

test('带标点的骨架列（CPF、电话）：保留骨架与公共前缀，只重画数字', () => {
  const cpf = shapeOfValues(['412.556.789-01', '318.402.115-77', '205.771.930-44']);
  assert.equal(cpf.kind, 'skeleton'); assert.equal(cpf.skeleton, '###.###.###-##');
  for (let i = 0; i < 10; i += 1) assert.match(cpf.draw(), /^\d{3}\.\d{3}\.\d{3}-\d{2}$/u);
  const phone = shapeOfValues(['(11) 3210-4455', '(11) 3234-7788']);
  assert.equal(phone.kind, 'skeleton'); assert.match(phone.draw(), /^\(11\) \d{4}-\d{4}$/u, '公共前缀 (11) 保留');
  assert.equal(shapeOfValues(['412.556.789-01', '3184021157']), null, '骨架不一致');
  // 日期也有骨架，但随机数字造不出合法日期 —— 调用方只对 text 列用这个形状，这里只钉「认得出」。
  assert.equal(shapeOfValues(['2026-08-22', '2026-08-21']).kind, 'skeleton');
});
