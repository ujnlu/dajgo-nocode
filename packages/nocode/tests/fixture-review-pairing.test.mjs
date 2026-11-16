// 分片要说的两件事：记录被配给了谁，以及哪几条规则会拒绝这份文件。
//
// 实测的餐厅运行在审校上连挨四轮拒绝，三轮报的是当时没写在分片里的规则（值出了 `options`、
// percent 写了 150、给记录加了实体不声明的列），每一轮一次 `redomain` 加一个模型回合。
// 第四件事更贵：关系列被剥掉之后，审校方写的 `reserveDate` 跟计划配给它的餐段不是同一天——
// 到店 11:45，配到的门店 17:30 才开门——而那是那次运行最后停住、也修不动的地方。
//
// 断言不是「文案里有这几个字」：先让 `reviewProblems` 真的拒绝这些值，再要求注记点名同一条
// 规则。校验器改了而注记没跟上，这个测试就红。
import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewProblems, reviewShardNote, reviewShards } from '../scripts/fixtures.mjs';

const CONTRACT = {
  entities: [{
    name: 'Reservation',
    label: '预约',
    primaryField: 'guestName',
    stateField: 'status',
    fields: [
      { name: 'guestName', label: '顾客称呼', type: 'text', required: true },
      { name: 'reserveDate', label: '到店日期', type: 'date', required: true },
      { name: 'seatPreference', label: '座位偏好', type: 'text', options: ['庭院临水', '临窗安静'] },
      { name: 'arrivalRate', label: '到店率', type: 'percent' },
      { name: 'specialNeeds', label: '忌口与特殊需求', type: 'text' },
      { name: 'store', label: '门店', type: 'relation', relationEntity: 'RestaurantStore' },
      { name: 'mealPeriod', label: '餐段', type: 'relation', relationEntity: 'MealPeriod' },
      { name: 'status', label: '预约状态', type: 'status', options: ['待确认', '已完成'] },
    ],
  }],
};

const RECORDS = [
  {
    guestName: '王佩安',
    reserveDate: '2026-08-31',
    seatPreference: '庭院临水',
    arrivalRate: 96,
    status: '待确认',
    store: '蕉庭·静安庭院店',
    mealPeriod: '8月30日 · 午市',
  },
  {
    guestName: '钟祈言',
    reserveDate: '2026-09-01',
    seatPreference: '临窗安静',
    arrivalRate: 90,
    status: '已完成',
    store: '蕉庭·衡复院子店',
    mealPeriod: '8月30日 · 晚市首轮',
  },
];

const planWith = records => ({
  fixtures: {
    entities: [{
      entity: 'Reservation',
      identityField: 'guestName',
      stateField: 'status',
      expectedStates: ['待确认', '已完成'],
      mode: 'initial-data',
      records,
    }],
  },
});

const REQUEST = { entities: [{ entity: 'Reservation', modeRequired: 'initial-data' }] };
const shardFor = records => reviewShards(planWith(records), CONTRACT)[0];

test('the relation the plan chose is readable beside the values it constrains', () => {
  const shard = shardFor(RECORDS);
  // 剥掉，但不藏起来：审校方要写的日期得跟这个餐段是同一天。
  assert.equal(shard.records[0].mealPeriod, undefined);
  assert.deepEqual(shard.pairing, [
    { store: '蕉庭·静安庭院店', mealPeriod: '8月30日 · 午市' },
    { store: '蕉庭·衡复院子店', mealPeriod: '8月30日 · 晚市首轮' },
  ]);
  assert.equal(shard.pairing.length, shard.records.length);
});

test('an entity with no relations carries no pairing block at all', () => {
  const contract = { entities: [{ ...CONTRACT.entities[0], fields: CONTRACT.entities[0].fields.filter(f => !f.relationEntity) }] };
  const shard = reviewShards(planWith(RECORDS.map(({ store, mealPeriod, ...rest }) => rest)), contract)[0];
  assert.equal('pairing' in shard, false);
});

test('the note names the closed-set rule exactly when the validator would enforce it', () => {
  const broken = [{ ...RECORDS[0], seatPreference: '新天地' }, RECORDS[1]];
  const problems = reviewProblems(planWith(broken), REQUEST, CONTRACT);
  assert.ok(problems.some(problem => /not one of its declared options/u.test(problem)), problems.join('\n'));
  assert.match(shardFor(RECORDS).note, /options.*closed set/su);
});

test('the note names the percent bound exactly when the validator would enforce it', () => {
  const broken = [{ ...RECORDS[0], arrivalRate: 150 }, RECORDS[1]];
  const problems = reviewProblems(planWith(broken), REQUEST, CONTRACT);
  assert.ok(problems.some(problem => /is a percentage of 150/u.test(problem)), problems.join('\n'));
  assert.match(shardFor(RECORDS).note, /`percent` field holds 0-100/u);
});

test('the note names the undeclared-column rule the validator enforces', () => {
  const broken = [{ ...RECORDS[0], diningTable: '庭院 A1' }, RECORDS[1]];
  const problems = reviewProblems(planWith(broken), REQUEST, CONTRACT);
  assert.ok(problems.some(problem => /does not declare/u.test(problem)), problems.join('\n'));
  assert.match(shardFor(RECORDS).note, /a key no field below declares is refused/u);
});

test('a shard with neither options nor percent pays for neither sentence', () => {
  const plain = {
    entities: [{
      name: 'Note', label: '便签', primaryField: 'title',
      fields: [{ name: 'title', label: '标题', type: 'text', required: true }],
    }],
  };
  const shard = reviewShards({
    fixtures: { entities: [{ entity: 'Note', identityField: 'title', mode: 'initial-data', records: [{ title: '甲' }, { title: '乙' }] }] },
  }, plain)[0];
  assert.doesNotMatch(shard.note, /closed set/u);
  assert.doesNotMatch(shard.note, /percent/u);
  assert.doesNotMatch(shard.note, /expectedStates/u);
});

test('a declared field no record carries is named as authorable, not left silent', () => {
  // `specialNeeds` 是请求点名要的列。生成器答不上来 → 它不在任何记录里 → surface-projection
  // 把这一列从每张列表上摘掉。补上这个键是唯一能把它放回去的动作。
  const note = shardFor(RECORDS).note;
  assert.match(note, /specialNeeds/u);
  assert.match(note, /Adding the key to each record here/u);
  // 反面：每条都带上以后，这句话不该再出现。
  const filled = RECORDS.map(record => ({ ...record, specialNeeds: '忌香菜' }));
  assert.doesNotMatch(shardFor(filled).note, /carry no key on any record/u);
});

test('reviewShardNote counts the rules it lists', () => {
  const note = reviewShardNote(
    { identityField: 'guestName', stateField: 'status', expectedStates: ['待确认'] },
    CONTRACT.entities[0].fields,
    RECORDS,
  );
  const stated = Number(/ (\d+) rules refuse the file/u.exec(note)?.[1]);
  // identity、状态覆盖、未声明列、闭集、percent、占位邮箱、列名回声。
  assert.equal(stated, 7);
});

// 照片池的上限是记录数被压低的原因，而它原先在结果里一个字都没有。
//
// 实测：`MenuItem`、`RestaurantStore`、`DiningTable` 三个实体的图片字段解析到同一个 7 张的
// 池，菜单只种出 4 条；把另外两个的 `image` 拿掉，同一份 payload 一字未改，菜单变 7 条、
// 桌位变 20 条。那次运行去读了四个私有函数的源码才看懂这件事。
test('the cap a shared photo pool imposes is photoShare own arithmetic', async () => {
  const { photoShare } = await import('../scripts/fixtures.mjs');
  // 三家分一个 7 张的池：每家 2 张，报告里的 `cap` 必须就是这个数，不是第二份除法。
  assert.equal(photoShare(7, 'MenuItem', 3), 2);
  assert.equal(photoShare(7, 'MenuItem', 2), 3);
  // 独占一个池就没有上限可言 —— 这也是 `photoContention` 对这类实体沉默的那一条。
  assert.equal(photoShare(7, 'MenuItem', 1), 7);
  // 底是 2，不是 `photographs / contenders`：一条记录的目录比重复更难看。
  assert.equal(photoShare(3, 'MenuItem', 4), 2);
});

test('a column the seeder strips is named as such, not offered as authorable', () => {
  // 实测(2026-09-07,HR 交付):五个分片按「Adding the key … puts it back」写了邮箱和手机号,
  // `--apply --reviewed` 入库时全部剥掉,随后为了让它们显示付了一趟 redomain。
  const contract = { entities: [{
    ...CONTRACT.entities[0],
    fields: [...CONTRACT.entities[0].fields, { name: 'contactEmail', label: '联系邮箱', type: 'email', required: true }],
  }] };
  const note = reviewShards(planWith(RECORDS), contract)[0].note;
  assert.match(note, /typed email \/ phone[^.]*contactEmail/u);
  assert.match(note, /discards them whatever this file says/u);
  const authorable = /carry no key on any record \(([^)]*)\)/u.exec(note);
  assert.ok(authorable, 'specialNeeds is still offered as authorable');
  assert.match(authorable[1], /specialNeeds/u);
  assert.doesNotMatch(authorable[1], /contactEmail/u);
});
