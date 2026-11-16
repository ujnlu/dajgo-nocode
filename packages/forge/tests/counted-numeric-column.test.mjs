// 「数出来的」数值列。
//
// 一份真交付的菜单:`price` 声明 6–188,播出来是 8 / 10 / 12 / 14 / 16 —— 等差、步长恒定、
// 占声明区间的 5%,金牌佛跳墙 12 元。每一条都在区间内、不为空、过了当时每一道检查,而整列
// 没有一个数字是关于它那道菜的。用户看到的就是这个。
//
// 判据必须是**等差**而不是「区间窄」:一家咖啡馆的价格真的可能全落在 20–40 里,那是事实不是
// 缺陷;恒定步长才是计数器的签名。这份测试两头都钉:计数器要被认出来,真实的窄区间不许被冤枉。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fixtureIntegrityGate } from '../scripts/fixture-integrity.mjs';

async function root(values, { min = 6, max = 188 } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'counted-numeric-'));
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'MenuItem', label: '菜品',
        fields: [
          { name: 'dishName', label: '菜名', type: 'text' },
          { name: 'price', label: '价格', type: 'currency', min, max },
        ],
      }],
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'MenuItem',
      mode: 'initial-data',
      records: values.map((price, index) => ({ dishName: `菜品${index + 1}`, price })),
    }],
  }));
  return dir;
}

const COUNTED = 'a numeric column was counted, not chosen';
async function notesFor(...args) {
  const result = await fixtureIntegrityGate(await root(...args));
  return (result.notes ?? []).filter(note => note.what === COUNTED);
}

test('等差且只占声明区间一小段的数值列被认出来', async () => {
  const notes = await notesFor([8, 10, 12, 14, 16]);
  assert.equal(notes.length, 1, '这是计数器,不是价目表');
  assert.match(notes[0].detail, /8 \/ 10 \/ 12 \/ 14 \/ 16/u, '把值本身印出来,读的人不用再去翻文件');
  assert.match(notes[0].detail, /step 2/u);
  assert.match(notes[0].detail, /6–188/u, '拿什么区间比的要说清楚');
  assert.match(notes[0].detail, /fixtures --review/u, '给出下一步');
});

test('真实的窄区间不算缺陷 —— 判据是等差,不是区间窄', async () => {
  // 一家咖啡馆:六个价格挤在 22–39,区间窄得多,但步长不恒定 —— 这是有人定的价。
  assert.equal((await notesFor([28, 32, 22, 39, 26, 35])).length, 0);
  // 同样的六个值,若被排成等差就该报。
  assert.equal((await notesFor([22, 25, 28, 31, 34, 37])).length, 1);
});

test('铺满声明区间的等差不报 —— 那是刻意在演示整个范围', async () => {
  assert.equal((await notesFor([6, 51, 96, 141, 186])).length, 0);
});

test('记录太少不报,空值不报,非数值列不看', async () => {
  assert.equal((await notesFor([8, 10, 12])).length, 0, '三条看不出是不是计数');
  assert.equal((await notesFor([8, 10, null, 14, 16])).length, 0, '有空值时这条判据说不了话');
  assert.equal((await notesFor([12, 12, 12, 12, 12])).length, 0, '步长为零是另一回事(整列同值),不归这条管');
});

test('这条只是 note,不让交付失败 —— 值本身是合法的', async () => {
  const result = await fixtureIntegrityGate(await root([8, 10, 12, 14, 16]));
  assert.ok((result.problems ?? []).every(problem => problem.what !== COUNTED));
});

// ---------------------------------------------------------------------------------------
// 同一个计数器的另外两种形状,和它们各自的出口。
//
// 上面那一族只在字段**声明了 min/max** 时才开口 —— 而实测的三列一列都没声明:一份宴会产品的
// 销售排行榜 `订单数` 15/35/55/75/95/115、`排名` 17/37/57/77/97/117,服务任务的 `排序`
// 10/30/50/70/90/110。没有区间可占,「占声明区间的 25%」这条出口无从算起,整条判据就把它们放走
// 了。这一支的出口换成步长:步长 1 放行(名次列的正解就是 1…N 的一个排列,楼层 1…6 同理),
// 步长 ≥ 2 的等差是计数器。
//
// 第三种形状是日期,判据同样是恒定步长而不是跨度窄,出口是「恰好每天一条」。

const COUNTED_DATE = 'a date column was counted, not chosen';
const ONE_VALUE = 'a closed-set column holds one value on every record';

async function bare(fields, records, { source } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'counted-shapes-'));
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      entities: [{
        name: 'Row', label: '行',
        fields: [{ name: 'title', label: '标题', type: 'text' }, ...fields],
      }],
    },
  }));
  await writeFile(path.join(dir, 'industry/fixture-plan.json'), JSON.stringify({
    entities: [{
      entity: 'Row',
      mode: 'initial-data',
      ...(source ? { source } : {}),
      records: records.map((record, index) => ({ title: `行${index + 1}`, ...record })),
    }],
  }));
  return dir;
}

async function notesOf(what, fields, records, options) {
  const result = await fixtureIntegrityGate(await bare(fields, records, options));
  return (result.notes ?? []).filter(note => note.what === what);
}

const counted = (field, values, options) => notesOf(
  COUNTED, [{ name: field, label: field, type: 'number' }],
  values.map(value => ({ [field]: value })), options,
);

test('没有声明区间的等差数值列也被认出来 —— 实测的三列全在这一支', async () => {
  assert.equal((await counted('orderCount', [15, 35, 55, 75, 95, 115])).length, 1);
  assert.equal((await counted('rank', [17, 37, 57, 77, 97, 117])).length, 1);
  const sortOrder = await counted('sortOrder', [10, 30, 50, 70, 90, 110]);
  assert.equal(sortOrder.length, 1);
  assert.match(sortOrder[0].detail, /step 20/u);
  assert.doesNotMatch(sortOrder[0].detail, /declared/u, '没有声明区间就别假装拿区间比过');
});

test('步长 1 放行 —— 名次列的正解就是 1…N 的一个排列,报它等于报正确答案', async () => {
  assert.equal((await counted('rank', [3, 1, 6, 2, 5, 4])).length, 0, '1…6 的一个排列');
  assert.equal((await counted('floor', [1, 2, 3, 4, 5, 6])).length, 0, '楼层真的是 1…6');
  assert.equal((await counted('rank', [1, 3, 5, 7, 9, 11])).length, 1, '步长 2 就不是名次了');
});

test('不规则取值不报 —— 这是生成侧改完之后应有的样子', async () => {
  assert.equal((await counted('orderCount', [34, 45, 73, 75, 81, 46])).length, 0);
});

const dated = (values, options) => notesOf(
  COUNTED_DATE, [{ name: 'createdDate', label: '创建日期', type: 'date' }],
  values.map(value => ({ createdDate: value })), options,
);

test('等差的日期列被认出来 —— 六条业务记录刚好每隔两天一条', async () => {
  const notes = await dated(['2026-08-28', '2026-08-26', '2026-08-24', '2026-08-22', '2026-08-20', '2026-08-18']);
  assert.equal(notes.length, 1);
  assert.match(notes[0].detail, /2 day\(s\)/u);
  assert.match(notes[0].detail, /2026-08-18 \/ 2026-08-20/u, '按日子排好印出来');
});

test('每天一条的日志放行 —— 那是事实,不是缺陷', async () => {
  assert.equal((await dated(['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05'])).length, 0);
});

test('日期的出口:导入的、条数不够的、有重复日子的、不规则的,都不报', async () => {
  const weekly = ['2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22', '2026-08-29'];
  assert.equal((await dated(weekly)).length, 1, '生成的每隔七天一条是计数');
  assert.equal((await dated(weekly, { source: 'imported' })).length, 0, '附件里的日期是那门生意自己的');
  assert.equal((await dated(['2026-08-01', '2026-08-03', '2026-08-05'])).length, 0, '三条等距是巧合');
  assert.equal((await dated(['2026-08-01', '2026-08-01', '2026-08-03', '2026-08-05'])).length, 0, '有重复的日子');
  assert.equal((await dated(['2026-08-10', '2026-08-12', '2026-08-28', '2026-08-19'])).length, 0);
});

test('datetime 落到天上比 —— 钟点各不相同,日子仍旧每隔两天一条', async () => {
  const notes = await notesOf(
    COUNTED_DATE, [{ name: 'createdAt', label: '创建时间', type: 'datetime' }],
    ['2026-08-28T09:00:00.000Z', '2026-08-26T14:30:00.000Z', '2026-08-24T11:00:00.000Z',
      '2026-08-22T16:30:00.000Z', '2026-08-20T10:00:00.000Z'].map(createdAt => ({ createdAt })),
  );
  assert.equal(notes.length, 1);
});

const genders = (values, options = ['男', '女']) => notesOf(
  ONE_VALUE, [{ name: 'gender', label: '性别', type: 'select', options }],
  values.map(value => ({ gender: value })),
);

test('整列同值的闭集列被认出来 —— 六张客户卡的性别全是「男」', async () => {
  const notes = await genders(['男', '男', '男', '男', '男', '男']);
  assert.equal(notes.length, 1);
  assert.match(notes[0].detail, /"男"/u);
  assert.match(notes[0].detail, /男 \/ 女/u, '声明了哪几个选项要说清楚');
});

test('出口由声明说了算:只声明了一个选项时,整列同值是唯一的合法答案', async () => {
  assert.equal((await genders(['男', '男', '男', '男', '男', '男'], ['男'])).length, 0);
  assert.equal((await genders(['男', '女', '男', '女', '男', '女'])).length, 0, '走动了就不报');
  assert.equal((await genders(['男', '男', '男'])).length, 0, '三条看不出是不是整列');
});

test('这两条也只是 note —— 值本身都是合法的', async () => {
  const result = await fixtureIntegrityGate(await bare(
    [{ name: 'createdDate', label: '创建日期', type: 'date' },
      { name: 'gender', label: '性别', type: 'select', options: ['男', '女'] }],
    ['2026-08-28', '2026-08-26', '2026-08-24', '2026-08-22']
      .map(createdDate => ({ createdDate, gender: '男' })),
  ));
  assert.ok((result.problems ?? []).every(problem => ![COUNTED_DATE, ONE_VALUE].includes(problem.what)));
});
