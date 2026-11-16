// 声明是日期族的列,不能被时刻词族塞进一个时分串。
//
// `value-vocabulary.mjs` 开头那段注释说得很清楚,而且它是对的:这张表按**标签**匹配,因为
// 标签才说得出字段装什么,`type` 说不出——被测量的那 54 个字段(手机号、助记码、结束时间)
// 一律声明 `text`。所以 `['时间','time']` 这一族发时分串,对一个 `text` 的 `营业时间` 是
// 正确答案。
//
// 但那句话有一个它没说的边界:标签只在**没有**声明可读时才是最好的证据。当一列已经声明成
// `date` / `datetime` / `createdTime` 时,它装什么已经不是猜出来的——是写在契约里的,而
// `'07:00'` 不是那个类型的值。后果不是"读起来像 mock",是硬失败:实测一份交付的控制台,
// `submittedAt` 声明 `createdTime` 而整列躺着 `'07:00'`,任何一次 update 都 400。
//
// 同一个语义在本仓库的类型侧**早就判得出来**:`prd-draft.mjs:63` 的 `DRAFT_DATETIME`
// (`/(?:时间|时刻)$|datetime$/`)专门把「提交时间」判成 `datetime`,注释里点名了这个例子,
// 并且是拿语料 11,073 个标签的自有声明标定过的——1,108 命中,12 例外,而那 12 例外正是
// 语料自己类型不一致的时刻列(出发时间、开放时间、预计等待时间)。所以这不是「分不出来」,
// 是取值侧和类型侧对同一个词用了两套词汇。
//
// 修法刻意**不**在取值侧再抄一份日期标签词表:那会是第五次翻车,而且抄来的判据一定会漂移。
// 判据落在**声明的类型**上——契约已经把结论写下来了,取值侧只要读它,不要重新猜。
//
// 语料标定(416 包、11,325 个字段):声明为日期族而被发了时分串的有 **489** 个
// (`createdTime` 381、`date` 82、`datetime` 26);声明为其它类型而拿到时分串的有 **65** 个
// (`text` 45、`select` 15、`time` 1、…),那些是真正只存时分的列,必须一字不变。
import assert from 'node:assert/strict';
import test from 'node:test';
import { allPacks } from './paths.mjs';
import { vocabularyPattern, vocabularyValue } from '../scripts/value-vocabulary.mjs';

// 一个时分串,或一个时分区间。词表里那两族发的就是这两种形状。
const CLOCK = /^\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?$/u;

const valueOf = (field, index = 0, language = 'zh') => vocabularyValue(field, index, language);

// 声明为日期族的列,任何一条记录上都不许读作时分串。
test('声明为日期族的列不会拿到时分串', () => {
  // 三个类型,和类型侧 `DRAFT_DATETIME` 注释里点名的那三个是同一组。
  for (const type of ['date', 'datetime', 'createdTime', 'timestamp']) {
    for (const [label, name] of [['提交时间', 'submittedAt'], ['发生时间', 'occurredAt'],
      ['创建时间', 'createdAt'], ['时间', 'happenedAt'], ['预约时段', 'bookingWindow'],
      ['Submitted time', 'submittedAt']]) {
      const value = valueOf({ label, name, type });
      assert.ok(value === undefined || !CLOCK.test(String(value)),
        `${label} 声明 ${type},拿到了 ${JSON.stringify(value)} —— 一个时分串放进日期列,update 必 400`);
    }
  }
  // 不是只有第 0 条记录:池是按 index 取模循环的,某一条上干净不代表整列干净。
  for (let index = 0; index < 12; index += 1) {
    const value = valueOf({ label: '发生时间', name: 'occurredAt', type: 'createdTime' }, index);
    assert.ok(value === undefined || !CLOCK.test(String(value)), `第 ${index} 条仍是时分串`);
  }
});

// 守门的那一半:阀门必须落在声明上,不能落在词上——否则真的只存时分的列会开始发日期。
test('纯时刻语义的列仍然发时分串', () => {
  // 语料里这三类正是这么声明的:`营业时间` / `出发时间` 声明 `text`,`预约时段` 声明
  // `select`,`开始时段` 声明 `time`。它们要的就是时分串,这条修复不许碰。
  assert.equal(valueOf({ label: '营业时间', name: 'businessHours', type: 'text' }), '07:00');
  assert.equal(valueOf({ label: '提醒时刻', name: 'remindAt', type: 'text' }), undefined,
    '「时刻」本来就不在这族的键里,行为不该变');
  assert.equal(valueOf({ label: '出发时间', name: 'departureTime', type: 'text' }), '07:00');
  assert.equal(valueOf({ label: '时间区间', name: 'window', type: 'text' }), '11:00-14:00');
  assert.equal(valueOf({ label: '预约时段', name: 'bookingWindow', type: 'select' }), '11:00-14:00');
  assert.equal(valueOf({ label: '开始时段', name: 'startWindow', type: 'time' }), '11:00-14:00');
  // 没有声明的探针(标签是唯一证据)也一字不变——`vocabularyPattern` 的探针就不带 type。
  assert.equal(valueOf({ label: '营业时间', name: 'businessHours' }), '07:00');
  assert.equal(valueOf({ label: '时段', name: 'slot' }), '11:00-14:00');
});

// 让位只针对**时刻**那两族,不是「日期列一律不查词表」。
test('让位只让时刻族,日期列上别的族照答', () => {
  // 一个声明成 date 的列,标签却是别的族的键——那一族答什么和这条修复无关。
  // (语料里这不常见,钉的是阀门的窄度:不许写成「type 是日期就整表跳过」。)
  assert.equal(valueOf({ label: '负责人', name: 'owner', type: 'date' }), '陈伟',
    '人名族不该因为列声明成 date 就闭嘴');
  assert.equal(valueOf({ label: '部门编码', name: 'deptCode', type: 'datetime' }), 'GBJD-021');
});

// 非日期族的字段一个都不许改投,声明为日期族而**本来**就不是时分串的也不许变。
test('语料标定:只有声明为日期族的时分串被拿掉', async () => {
  const packs = await allPacks();
  const dateFamily = new Set(['date', 'datetime', 'createdtime', 'timestamp']);
  let yielded = 0;
  let clockElsewhere = 0;
  let fields = 0;
  for (const pack of packs) {
    for (const entity of (pack?.entities ?? [])) {
      for (const field of (entity.fields ?? [])) {
        fields += 1;
        const probe = { ...field, ownerLabel: entity.label, ownerEntity: entity.name };
        const value = valueOf(probe);
        if (typeof value !== 'string' || !CLOCK.test(value)) continue;
        if (dateFamily.has(String(field.type ?? 'text').toLowerCase())) yielded += 1;
        else clockElsewhere += 1;
      }
    }
  }
  assert.ok(fields > 8000, `语料没读全:只看到 ${fields} 个字段`);
  assert.equal(yielded, 0, `还有 ${yielded} 个声明为日期族的字段在发时分串`);
  // 真正的时刻列还在,而且数量没掉。改动前量到 65 个;这条断言防的是把阀门开宽了以后
  // 「日期列干净了」和「时刻列也空了」被读成同一个绿。
  assert.ok(clockElsewhere >= 60,
    `真正的时刻列被误伤:只剩 ${clockElsewhere} 个,改动前是 65 个`);
});

// `vocabularyPattern` 必须和 `vocabularyValue` 走同一条路。
//
// 这不是补充断言,是这张表自己的硬规矩(见 `vocabularyPattern` 的注释):两者不同步时,
// `vocabularySlots` 会给一个已经不存在的池编号,于是两个字段在每条记录上读同一个字符串,
// 而上游每一道闸门都是绿的。
test('取值让位了,编号也要跟着让位', () => {
  for (const type of ['date', 'datetime', 'createdTime']) {
    const probe = { label: '发生时间', name: 'occurredAt', type };
    const pattern = vocabularyPattern(probe);
    const value = vocabularyValue(probe, 0);
    assert.equal(pattern === undefined, value === undefined,
      `${type} 上 pattern 和 value 不同步:pattern=${JSON.stringify(pattern)} value=${JSON.stringify(value)}`);
  }
  // 反向:时刻列上两者也仍然同步,而且仍然指着时刻那一族。
  const clock = { label: '营业时间', name: 'businessHours', type: 'text' };
  assert.equal(vocabularyPattern(clock)?.key, '时间|time');
});
