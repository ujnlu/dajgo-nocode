// 「三个套餐的价格加在一起」是一个算术结论，截图看不出来，所以这条门必须跑真值。
//
// 出处是一份交付后的 pt-BR 定价页评审：页面顶部写着 `Preço mensal · Total 2,079.9`，
// 那是 R$ 49 + R$ 40,90 + R$ 1.990 —— 两个月付套餐和一个年付套餐直接相加，而且用的是
// **浏览器的** locale 而不是产品自己的。评审把它记成确定性错误而不是版式问题，是对的：
// 这个数字没有任何读者会想要。
//
// 词表在语料上标定过（416 个包、1453 个实体、227 个带金额字段的实体）：109 个被判为费率，
// 逐条看过全是目录行（参考起价、每晚价格、单价、起售价、票价、报价、通信套餐·月费、
// 公开课程·学费）；余下 118 个保留合计，残留漏判 3 条（办理费用、保费、采购价值）——它们会
// 画成区间而不是合计，这是无害的那个方向。唯一一处有意越界是「订阅·月费」：那里的合计本
// 可以读成 MRR，现在给的是价格区间。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  isAssessmentMeasure, isRateMeasure, measureAggregate, measureAverage, measureRange,
  measureTotal, mixedUnitField,
} from '../template-fragment/structures/measure-additivity.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(
  path.join(ROOT, 'template-fragment/structures', name), 'utf8',
);

const field = (name, extra = {}) => ({ name, label: name, ...extra });

test('目录行的价格不给合计，账目的金额给', () => {
  // 红臂：语料里真实出现过的费率标签，逐个都不可加。
  for (const label of [
    '价格', '参考起价', '起售价', '每晚价格', '单价', '票价', '箱价', '成本价', '目录价',
    '报价', '座位加价', '费率', '金额阈值', '最高额度',
    'Preço mensal', 'Unit price', 'Nightly rate', 'Tarifa',
  ]) {
    assert.equal(isRateMeasure({ name: 'x', label }), true, `${label} 是费率，不能相加`);
  }
  // 绿臂：同样来自语料的账目标签。只有红臂的门分不清「抓到了」和「永远在抓」。
  for (const label of [
    '订单金额', '实付金额', '票房收入', '补贴金额', '预算', '报销金额', '申请金额',
    'Amount', 'Revenue', 'Budget',
  ]) {
    assert.equal(isRateMeasure({ name: 'x', label }), false, `${label} 是金额，必须能相加`);
  }
});

test('比率永远不给合计——类型说的和标签说的都算', () => {
  // 出处：一份交付后的宴会控制台，销售业绩表五行，页首写着「撤单率 · 合计 285%」——
  // 45%+60%+70%+55%+55% 直接相加。评审记成「数据语义存在明显生成痕迹」。
  for (const type of ['percent', 'percentage', 'ratio', 'rate']) {
    assert.equal(
      isRateMeasure({ name: 'x', label: '任意标签', type }),
      true,
      `声明成 ${type} 的字段是占比，不能相加`,
    );
  }
  // 标签这条是给「声明成 decimal 的比率」用的：同一份文档里 上座率/履约率 就是这么写的。
  for (const label of ['撤单率', '上座率', '履约率', '完成占比', '毛利百分比', 'Conversion ratio']) {
    assert.equal(isRateMeasure({ name: 'x', label }), true, `${label} 是占比，不能相加`);
  }
  // 「合计」豁免对占比不生效：已经算好的比率，五个加起来照样没有读法。
  assert.equal(isRateMeasure({ name: 'x', label: '合计转化率', type: 'percent' }), true);
  // 绿臂：率字不在词尾的金额字段不能被误伤。「频率」有意不在这里——它本身就是 rate，
  // 把三行的频率加起来同样没有读法，判成占比是对的。
  for (const label of ['效率工资', '汇率差额', '利率补贴金额', '增值税额']) {
    assert.equal(isRateMeasure({ name: 'x', label }), false, `${label} 不该被判成占比`);
  }
  const rate = field('cancelRate', { label: '撤单率', type: 'percent' });
  const rows = [{ cancelRate: 45 }, { cancelRate: 60 }, { cancelRate: 70 }];
  assert.equal(measureAggregate(rate, [rate], rows), 'range');
  assert.deepEqual(measureRange(rows, 'cancelRate'), { min: 45, max: 70 });
  // 断言的是机制而不是它的输出：合计仍然算得出 175，只是没有人再去画它。
  assert.equal(measureTotal(rows, 'cancelRate'), 175);
});

test('已经是总数的字段不因为含有费率词而被判成费率', () => {
  // `总价`、`费用合计`、`预算总额`、`累计消费` 四个都含费率词，四个都已经是「一共多少」。
  for (const label of ['总价', '费用合计', '预算总额', '累计消费', 'Subtotal']) {
    assert.equal(isRateMeasure({ name: 'x', label }), false, `${label} 存的就是总数`);
  }
});

test('单位混着的页面不给合计——哪怕字段本身完全可加', () => {
  const fields = [
    field('amount', { label: '金额', type: 'currency' }),
    field('cycle', { label: '计费周期', options: ['monthly', 'yearly'] }),
  ];
  const mixed = [{ amount: 49, cycle: 'monthly' }, { amount: 1990, cycle: 'yearly' }];
  const single = [{ amount: 49, cycle: 'monthly' }, { amount: 40.9, cycle: 'monthly' }];

  assert.equal(mixedUnitField(fields, mixed)?.name, 'cycle');
  assert.equal(mixedUnitField(fields, single), null, '整页同一个单位是可以相加的');
  assert.equal(measureAggregate(fields[0], fields, mixed), 'range');
  assert.equal(measureAggregate(fields[0], fields, single), 'sum');
});

test('拒绝的两个理由互相独立', () => {
  const rate = field('price', { label: '价格', type: 'currency' });
  // 没有周期字段，光凭标签也要拒绝。
  assert.equal(measureAggregate(rate, [rate], [{ price: 49 }, { price: 199 }]), 'range');
  // 反过来：可加的字段 + 无周期字段 = 合计。
  const amount = field('paid', { label: '实付金额', type: 'currency' });
  assert.equal(measureAggregate(amount, [amount], [{ paid: 1 }]), 'sum');
});

test('开放文本的周期字段不参与判定', () => {
  // 声明了 options 才算单位。自由文本里的一个错字不该让整页拒绝合计。
  const fields = [
    field('amount', { label: '金额', type: 'currency' }),
    field('cycle', { label: '计费周期' }),
  ];
  assert.equal(mixedUnitField(fields, [{ amount: 1, cycle: 'a' }, { amount: 2, cycle: 'b' }]), null);
});

test('区间和合计都跳过读不出数字的行，而不是把它们算成 0', () => {
  const records = [{ v: '49' }, { v: null }, { v: 199 }, { v: '—' }];
  assert.deepEqual(measureRange(records, 'v'), { min: 49, max: 199 });
  assert.equal(measureTotal(records, 'v'), 248);
  assert.equal(measureRange([{ v: null }], 'v'), null, '一行都读不出来时没有区间可画');
});

test('汇总条把两条规则接上了，并且用产品自己的 locale 格式化', async () => {
  const source = await structure('collection-summary.tsx');
  assert.match(source, /measureAggregate\(measure, fields, records\)/u);
  // 口径词按 `aggregate` 取，不是一个二选一的三元——三种口径之后，二元式只能把 `average`
  // 读成其中一个，而且是静悄悄地读错。钉的是「COPY 里三个键都在，且由 aggregate 取键」。
  assert.match(source, /COPY\[aggregate \?\? 'sum'\]/u, '口径词必须由 aggregate 取键');
  for (const key of ['sum', 'range', 'average']) {
    assert.match(source, new RegExp(`\\n  ${key}: pick\\(`, 'u'), `COPY 缺 ${key}，取键会取出 undefined`);
  }
  // 这一条是真实缺陷：`Intl.NumberFormat(undefined, …)` 读的是浏览器 locale，
  // 同一份数据在美国机器上是 2,079.9、在巴西机器上是 2.079,9。
  assert.doesNotMatch(source, /Intl\.NumberFormat\(undefined/u,
    '金额要走 formatFieldValue（它读 CONTRACT.locale 和货币），不能走浏览器默认 locale');
  // 光读 CONTRACT.locale 不够：没有 `currency` 时 formatFieldValue 退回产品默认币种，
  // 一个按自己字段声明了 IQD 的金额会被印成默认币种（常见是 $US）。钉的是两者都传。
  assert.match(source, /formatFieldValue\(value, \{ type: measure\?\.type, currency: measure\?\.currency \}\)/u);
});

test('仪表盘的头条数字走的是同一条规则', async () => {
  // 同一个缺陷在两个面上：`StatTile` 也是取第一个金额字段求和，目录型实体上
  // 就把三个套餐的价格加起来印在实体名下面。
  const source = await structure('dashboard-summary.tsx');
  assert.match(source, /from '\.\/measure-additivity'/u);
  // 判断被提到 `headlineFigure` 外面，因为瓦片的微标题现在也要说出口径词——和上面
  // `collection-summary` 那条同一个规则。所以钉的是「由 measureAggregate 决定」，
  // 而不是它出现在哪一行。
  assert.match(source, /const aggregate = measure \? measureAggregate\(measure, fields, records\) : null;/u);
  assert.match(source, /if \(aggregate === 'sum'\) \{/u);
  assert.match(source, /COPY\[aggregate \?\? 'sum'\]/u, '瓦片的口径词同样由 aggregate 取键');
  assert.match(source, /if \(aggregate === 'average'\) \{/u, '均值这条口径要有自己的算法分支');
  for (const key of ['sum', 'range', 'average']) {
    assert.match(source, new RegExp(`\\n  ${key}: pick\\(`, 'u'), `COPY 缺 ${key}`);
  }
  assert.match(source, /const headlineFigure/u);
});

// 优先级不是可加的量，而且它错得比「没意义」更糟：一个排在 6 行表格上方的「合计 27」
// 不读作胡说，读作**某种数量**。交付后的 ko-KR 安保台评审记的是
// 「"分类优先级合计 28"对保安业务价值较低，容易让用户误解为车辆数量」——后半句才是要害。
//
// 这条规则在 416 个包上标定过，因为第一版是朝贵的那个方向错的：把 weight/重量/权重/
// level/等级 一起塞进去，**16** 个实体的头条数字被换掉，其中 13 个直接没了——回收打包批次
// 的「重量 kg」、地磅单的「毛重」、污泥外运的「吨数」，全是批次贡献的量，全都该加。
// 现在只留优先级一族，在这个渲染器会落地的四种文字里各写一遍。
test('优先级这类序数不进头条数字，重量这类数量要进', async () => {
  const source = await structure('collection-summary.tsx');
  const literal = source.match(/const NOT_A_MEASURE = (\/.+\/[a-z]*);/u)?.[1];
  assert.ok(literal, 'NOT_A_MEASURE 必须仍是一个可以直接跑的正则字面量');
  // 跑真值，不是看源码里有没有那个词：一条永远为真和一条永远为假的正则，只读源码时一样绿。
  const body = literal.slice(1, literal.lastIndexOf('/'));
  const flags = literal.slice(literal.lastIndexOf('/') + 1);
  const rule = new RegExp(body, flags);
  const excluded = (label, name) => rule.test(label) || rule.test(name);

  for (const [label, name] of [
    ['분류 우선순위', 'categoryPriority'],   // 报告里那一条，产品自己的文字
    ['分类优先级', 'categoryPriority'],
    ['Category priority', 'categoryPriority'],
    ['排名', 'rank'],                        // 原有的那条，不能被改掉
    ['发行年份', 'releaseYear'],             // 年份求和读成金额：2024+2025 = 「合计 4,049」
    ['出生年份', 'birthYear'],
    ['目标年度', 'reportingYear'],
  ]) {
    assert.equal(excluded(label, name), true, `${label} 是序数，求和只会读成数量`);
  }

  for (const [label, name] of [
    ['重量 kg', 'weightKg'], ['毛重', 'grossWeight'], ['吨数', 'weightTon'],
    ['评分权重', 'scoreWeight'], ['体重(kg)', 'weight'],
    ['结果 수', 'resultCount'], ['등록 건수', 'importedCount'], ['金额', 'amount'],
    // 锚点就是这条规则全部的分寸：光秃秃的 `年`/`year` 会把下面这些量一起带走。
    ['年收入', 'annualRevenue'], ['年度预算', 'yearlyBudget'], ['Yearly revenue', 'yearlyRevenue'],
    ['年产量', 'annualOutput'],
  ]) {
    assert.equal(excluded(label, name), false, `${label} 是行贡献的量，合计是对的`);
  }
});

test('新的序数词表在 416 个包的语料上一个头条数字都没换掉', async () => {
  // 标定本身就是断言：这条规则唯一可能出的错是误伤，而误伤只有在语料上才看得见。
  const { allPacks } = await import('./paths.mjs');
  const corpus = await allPacks();
  const source = await structure('collection-summary.tsx');
  const literal = source.match(/const NOT_A_MEASURE = (\/.+\/[a-z]*);/u)?.[1];
  const rule = new RegExp(literal.slice(1, literal.lastIndexOf('/')), literal.slice(literal.lastIndexOf('/') + 1));
  // 与 `field-render.ts` 的 `isNumericField` 同一批类型。
  const NUMERIC = new Set([
    'currency', 'money', 'amount', 'price',
    'number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber',
  ]);
  const measure = fields => fields.find(f => NUMERIC.has(String(f.type ?? '').toLowerCase())
    && !rule.test(String(f.label ?? '')) && !rule.test(String(f.name ?? ''))) ?? null;

  let numericEntities = 0;
  const lost = [];
  for (const pack of corpus) {
    for (const entity of pack.entities ?? []) {
      const fields = entity.fields ?? [];
      if (!fields.some(f => NUMERIC.has(String(f.type ?? '').toLowerCase()))) continue;
      numericEntities += 1;
      if (!measure(fields)) lost.push(`${pack.pack} ${entity.name}`);
    }
  }
  assert.ok(numericEntities > 600, `语料没读全：只看到 ${numericEntities} 个带数字字段的实体`);
  // 34 是优先级那一族收紧之前就已经没有头条数字的那批（整张表只有 rank/序号/编号 一类）。
  // 37 是加上年份一族之后的数：多出来的 3 个是 `完成年份` 的作品项目与 `出生年份` 的研究参与
  // 登记，它们整张表唯一的数字就是一个年份，求和读作 4,049 那种数。这个上限是棘轮，抬它必须
  // 附上标定过的增量，不能因为红了就往上推。
  assert.ok(lost.length <= 37,
    `${lost.length} 个实体丢了头条数字，越界了：${lost.slice(0, 8).join(', ')}`);
});

// 首页第一张卡把 `饮料总价` 当成了「总花费」——这是一次交付后评审 需求匹配 4/20 的第一条证据。
// 卡片印的是实体的名字压着一个数字，所以那一列必须是那句话为真的那一列；取第一个金额列，
// 在一个先声明六个分项总价、最后才声明总花费的实体上，取到的必然是分项。
import {
  headlineMeasureOf, isGrandTotal,
} from '../template-fragment/structures/measure-additivity.ts';

const MONEY = new Set(['currency', 'money']);
const isMoney = f => MONEY.has(String(f.type ?? '').toLowerCase());
const money = (name, label) => ({ name, label, type: 'currency' });

test('分项总价与总花费同在时，头条数字取总花费', () => {
  const fields = [
    { name: 'month', label: '月份', type: 'text' },
    { name: 'activeHeadcount', label: '在职人数', type: 'number' },
    money('beverageCost', '饮料总价'),
    money('beveragePerCapita', '饮料人均'),
    money('snackCost', '零食总价'),
    money('officeSupplyCost', '办公用品总计'),
    money('totalCost', '总花费'),
    money('totalPerCapita', '人均月花费'),
  ];
  assert.equal(headlineMeasureOf(fields, isMoney).name, 'totalCost');
  // 人均是比率：十八个月的人均月花费相加没有任何读者想要，和把三个月付套餐相加是同一个错。
  assert.equal(isRateMeasure(money('totalPerCapita', '人均月花费')), true);
  assert.equal(isRateMeasure(money('beveragePerCapita', '饮料人均')), true);
});

test('只有一个金额列时，选择不变', () => {
  const fields = [money('amount', '实付金额'), { name: 'qty', label: '数量', type: 'number' }];
  assert.equal(headlineMeasureOf(fields, isMoney).name, 'amount');
});

test('没有大写总计的实体保持原来的列，不因为这条规则改判', () => {
  // 语料里 21 个多金额实体中的十九个是这个形状：预算/已用、流入/流出、成本价/销售价。
  const budget = [money('totalAmount', '预算总额'), money('usedAmount', '已使用')];
  assert.equal(headlineMeasureOf(budget, isMoney).name, 'totalAmount');
  const cash = [money('inflow', '现金流入'), money('outflow', '现金流出')];
  assert.equal(headlineMeasureOf(cash, isMoney).name, 'inflow');
});

test('单价旁边有小计时，头条取小计而不是画一条单价区间', () => {
  const line = [money('unitPrice', '单价'), money('subtotal', '小计')];
  assert.equal(headlineMeasureOf(line, isMoney).name, 'subtotal');
});

test('isGrandTotal 只认没有类目限定的那一列', () => {
  assert.equal(isGrandTotal(money('totalCost', '总花费')), true);
  assert.equal(isGrandTotal(money('amount', '实付金额')), true);
  assert.equal(isGrandTotal(money('beverageCost', '饮料总价')), false);
  assert.equal(isGrandTotal(money('ticketSubtotal', '票价小计')), false);
  // 「成本」只是金额词，不是总计词——少了这一条，商品目录的头条会从售价挪到成本。
  assert.equal(isGrandTotal(money('cost', '成本')), false);
  assert.equal(isGrandTotal(money('fee', '代理费')), false);
  assert.equal(isGrandTotal(money('x', '')), false);
});

test('语料标定：这条规则只动它该动的两个实体', async () => {
  // `allPacks()`，不是 `ROOT/../../new-sKills/precomputed/packs`：那条路径只在开发检出里
  // 对。装好的技能里语料在 `vendor/dajgo-forge/` 之下，而且打包时 416 个分片被合成一条
  // `packs.jsonl.gz`、目录整个删掉——这条实测在安装态报 ENOENT
  // `/tmp/new-sKills/precomputed/packs`，两种错法一次占全。
  const { allPacks } = await import('./paths.mjs');
  const moved = [];
  let multi = 0;
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      const fields = (entity.fields ?? []).filter(isMoney);
      if (fields.length < 2) continue;
      multi += 1;
      const chosen = headlineMeasureOf(entity.fields ?? [], isMoney);
      if (chosen && chosen.name !== fields[0].name) {
        moved.push(`${entity.label}: ${fields[0].label} -> ${chosen.label}`);
      }
    }
  }
  // 21 → 24：`tob/hr-core-operations` 带进来三个多金额实体（报销单的申请合计/核准金额、
  // 工资单的应发合计/实发工资、岗位的薪资下限/上限）。三个都不该被这条规则动，所以下面
  // 那份名单一行没变——这正是重新标定要证明的东西。
  assert.equal(multi, 24, '语料里声明多个金额列的实体数——变了就重新标定');
  // 只动这两个：小计是那一行的总额，单价不是。其余二十二个多金额实体（预算/已用、
  // 流入/流出、成本价/销售价、票价小计/实付金额）本来就没有「大写的总计」，一列不动。
  assert.deepEqual(moved.sort(), [
    '订单明细: 单价 -> 小计',
    '订单明细: 单价 -> 小计',
  ].sort());
});

// 「各项人员月花费占比」是请求里点名的四个数字之一，交付出来的页面上一个占比都没有。
// 它不需要任何新的声明：一个实体同时带着若干分项金额列和一个总计列，本身就已经说清了
// 自己是「一个整体和它的构成」。下面钉的是三条拒绝——那三种形状不是构成。
import { compositionOf } from '../template-fragment/structures/measure-additivity.ts';

test('分项金额列加一个总计列就是构成', () => {
  const fields = [
    { name: 'month', label: '月份', type: 'text' },
    money('beverageCost', '饮料总价'),
    money('snackCost', '零食总价'),
    money('teamBuildingCost', '团建总价'),
    money('totalCost', '总花费'),
    money('totalPerCapita', '人均月花费'),
  ];
  const composition = compositionOf(fields, isMoney);
  assert.equal(composition.total.name, 'totalCost');
  // 人均不是构成的一部分：它和分项总价并排长在同一种实体上，加起来没有意义。
  assert.deepEqual(
    composition.parts.map(part => part.name),
    ['beverageCost', 'snackCost', 'teamBuildingCost'],
  );
});

test('没有总计列的不是构成：流入和流出是两件事，不是整体与部分', () => {
  const cash = [money('inflow', '现金流入'), money('outflow', '现金流出')];
  assert.equal(compositionOf(cash, isMoney), null);
});

test('只有一个分项的不是构成：一根 100% 的条什么都没说', () => {
  const budget = [money('totalAmount', '预算总额'), money('usedAmount', '已使用')];
  assert.equal(compositionOf(budget, isMoney), null);
});

test('语料标定：416 个包里没有一个实体因此多出一张卡', async () => {
  // 同上：`allPacks()` 才在装好的技能里解析得到，分片在那里是压过的 `.json.gz`。
  const { allPacks } = await import('./paths.mjs');
  const drawn = [];
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      if (compositionOf(entity.fields ?? [], isMoney)) drawn.push(entity.label);
    }
  }
  // 语料里最多的多金额实体也只有三列，且没有「大写的总计 + 两个分项」这种形状。
  // 这条卡片因此对已授权的 416 个包完全静默，只在派生出来的汇总型实体上出现。
  assert.deepEqual(drawn, []);
});

test('放宽构成卡判定（去掉总计列要求）在语料上是错的，别再推导一次', async () => {
  // 「一个实体有三个以上金额列就画构成」听起来更宽容，实测三个命中三个错：
  //   销售预测    管道金额 + 最佳情形 + 承诺金额   —— 三个互斥情景，不是一个整体的三部分
  //   营销活动    投放费用 + 商机管道 + 成交收入   —— 三件不同的事，求和没有读者想要
  // （电影票订单的 票价小计/实付金额 已经被 `isGrandTotal` 认出来，严格判据本来就管得住。）
  // 这和 `isRateMeasure` 拦下的「把三个套餐价加起来」是同一类错。总计列这个要求不是保守，
  // 它是唯一能把「整体与部分」和「三个并列的量」分开的信号。
  const { allPacks } = await import('./paths.mjs');
  const RATE_ISH = /单价|起价|定价|价格|费率|人均|均价|客单价|price|rate|月费|年费/iu;
  const relaxed = [];
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      const money = (entity.fields ?? []).filter(isMoney);
      const parts = money.filter(f => !RATE_ISH.test(`${f.label ?? ''} ${f.name ?? ''}`));
      // 放宽版的判据：没有总计列，但分项够多
      if (parts.length >= 3 && !money.some(isGrandTotal)) relaxed.push(entity.label);
    }
  }
  assert.deepEqual(relaxed.sort(), ['营销活动', '销售预测'],
    '放宽版会命中的实体变了——先逐条读一遍再决定，别直接改门槛');
  // 而现行的严格判据对这三个一个都不画。
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      if (!relaxed.includes(entity.label)) continue;
      assert.equal(compositionOf(entity.fields ?? [], isMoney), null,
        `${entity.label}: 严格判据必须继续拒绝它`);
    }
  }
});

// 「星级评分 · 合计 5」「动作技术评分 · 合计 6」——出处是一份交付后的健身控制台，每个实体
// 两三条种子记录，汇总带对任意数值字段一律求和。评审记的是「评分求和无业务含义」。
//
// 评分不给区间而给均值：对价格来说「49 – 1990」是这批货的实情，对评分来说「1 – 5」只是量表
// 本身，不是这批记录的任何事实。评分有的那个数字是平均分。
test('评分类的量给均值，不给合计', () => {
  for (const label of [
    '星级评分', '动作技术评分', '评分', '星级', '得分', '考试成绩', '满意度评分',
    '交付评分', '线索评分', 'Rating', 'Overall score', 'Puan',
  ]) {
    assert.equal(isAssessmentMeasure({ name: 'x', label }), true, `${label} 是对单行的评价，不能相加`);
  }
  // 语料里的 camelCase 名：`\b` 在 `fitScore` 前面根本不成立，narrow 版因此漏掉六个。标签写成
  // 「客户健康分」「征信分」的那几个正是靠名字被认出来的——`分$` 这条更宽的规则会连「水分」
  // 一起收走，所以这里靠名字而不是靠词尾。
  for (const [label, name] of [
    ['客户健康分', 'healthScore'], ['征信分', 'bureauScore'], ['匹配分', 'fitScore'],
    ['风险分', 'riskScore'], ['星级', 'starRating'],
  ]) {
    assert.equal(isAssessmentMeasure({ name, label }), true, `${label} 是评分，名字写成了驼峰`);
    assert.equal(isAssessmentMeasure({ name: 'x', label }), /星级/u.test(label),
      `${label} 单看标签认不出来，这是这条规则已知的边界`);
  }
  // 声明就够了，不用看标签。
  assert.equal(isAssessmentMeasure({ name: 'x', label: '任意标签', type: 'rating' }), true);
  // 绿臂：真正可加的量不能被误伤。`积分`/`学分`/`分值` 是先前那版更宽的规则（`分$`）会误伤的
  // 一批，`水分` 是它在语料上真正误伤到的那一个。
  for (const label of ['积分', '学分', '分值', '水分', '组数', '数量', '订单金额', '重量 kg', '毛重']) {
    assert.equal(isAssessmentMeasure({ name: 'x', label }), false, `${label} 是行贡献的量，合计是对的`);
  }
  // 已经算好的总分不再被平均一次。
  for (const label of ['评分合计', '总额得分']) {
    assert.equal(isAssessmentMeasure({ name: 'x', label }), false, `${label} 存的就是总数`);
  }
});

test('均值算在带值的行上，不把缺值当成 0', () => {
  const rating = field('rating', { label: '星级评分', type: 'rating' });
  const rows = [{ rating: 5 }, { rating: 4 }, { rating: null }, { rating: '' }];
  assert.equal(measureAggregate(rating, [rating], rows), 'average');
  assert.equal(measureAverage(rows, 'rating'), 4.5, '两条有值的评分，平均是 4.5 而不是 2.25');
  assert.equal(measureAverage([{ rating: null }], 'rating'), null, '一行都读不出来时没有均值');
  // 小数位是结论的一部分：三条评分给不出十五位精度。
  assert.equal(measureAverage([{ rating: 5 }, { rating: 4 }, { rating: 4 }], 'rating'), 4.3);
  // 断言的是机制而不是它的输出：合计仍然算得出 9，只是没有人再去画它。
  assert.equal(measureTotal(rows, 'rating'), 9);
});

test('费率排在评分前面——声明成 percent 的「风险分」是占比，要画区间', () => {
  const risk = field('riskScore', { label: '风险分', type: 'percent' });
  assert.equal(isAssessmentMeasure(risk), true, '标签上它确实是个分');
  assert.equal(measureAggregate(risk, [risk], [{ riskScore: 12 }, { riskScore: 90 }]), 'range',
    '但它先是一个占比，占比的读法是区间');
});

test('评分这条规则在 416 个包的语料上只动了真正的评价列', async () => {
  // 与序数那条同一个理由：这条规则唯一可能出的错是误伤，而误伤只有在语料上才看得见。
  // `allPacks()`，不是 `readdir(packsDir())`：装好的技能里 416 个分片被合成一条
  // `packs.jsonl.gz`、目录整个删掉，按目录遍历在那里读不到任何东西。同上一条实测。
  const { allPacks } = await import('./paths.mjs');
  const source = await structure('collection-summary.tsx');
  const literal = source.match(/const NOT_A_MEASURE = (\/.+\/[a-z]*);/u)?.[1];
  const notAMeasure = new RegExp(literal.slice(1, literal.lastIndexOf('/')), literal.slice(literal.lastIndexOf('/') + 1));
  const NUMERIC = new Set([
    'currency', 'money', 'amount', 'price',
    'number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber',
  ]);
  let withMeasure = 0;
  const averaged = [];
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      const measure = (entity.fields ?? []).find(f => NUMERIC.has(String(f.type ?? '').toLowerCase())
        && !notAMeasure.test(String(f.label ?? '')) && !notAMeasure.test(String(f.name ?? '')));
      if (!measure) continue;
      withMeasure += 1;
      if (measureAggregate(measure, entity.fields ?? [], []) === 'average') {
        averaged.push(`${pack.pack} ${entity.name} ${measure.label ?? measure.name}`);
      }
    }
  }
  assert.ok(withMeasure > 600, `语料没读全：只看到 ${withMeasure} 个有头条数字的实体`);
  // 实测 25。上限留一点余量给语料自己的增删，但不能是一个宽到无意义的数——这条规则真的
  // 越界时，命中数会是几百而不是几十。
  assert.ok(averaged.length >= 15 && averaged.length <= 40,
    `${averaged.length} 个实体改判成均值，越界了：${averaged.slice(0, 10).join(', ')}`);
});

// 第四条不能加的理由，也是唯一一条长在**行**上而不是长在列上的。
//
// 交付的行政成本控制台，一张按月的台账，24 行一月一条，上面那条带子写着：
//
//     在职人数 · 合计     786
//
// 78 个人被数了 786 次。提需求的人回的原话是「合计不对啊 有些人是重复计算了」。
//
// 光看列名判不了这件事，语料把话说死了：只按「这是个存量列」拒绝求和会动 634 个带头号度量的
// 实体里的 10 个，十个逐条读下来**全是对的求和**——卖品库存·库存、备件·现有库存按 SKU 加起来
// 就是在手数量，现金箱·余额按箱加起来就是网点现金，团队·人数按团队加起来就是全公司。放宽到
// 「任何人数」更糟：35 个，绝大多数是 预约·人数 和 婚礼 RSVP·同行人数，那个和正是要招待的人数。
//
// 所以判据是会计自己的那条：**存量不跨期相加，流量才相加。** 分辨点在行上——每一行是一个
// 时点，而不是一件东西。
import { periodAxisField } from '../template-fragment/structures/measure-additivity.ts';

const monthly = [
  { period: '2025年1月', headcount: 9, beverage: 0 },
  { period: '2025年12月', headcount: 51, beverage: 5252 },
  { period: '2026年6月', headcount: 78, beverage: 10864 },
];
const monthlyFields = [
  { name: 'period', label: '年月', type: 'text' },
  { name: 'headcount', label: '在职人数', type: 'number' },
  { name: 'beverage', label: '饮料总价', type: 'currency' },
];

test('按月的台账上，在职人数给区间而不是合计', () => {
  const headcount = monthlyFields[1];
  assert.equal(measureAggregate(headcount, monthlyFields, monthly), 'range');
  assert.deepEqual(measureRange(monthly, 'headcount'), { min: 9, max: 78 });
});

// 同一张表上的流量列照旧求和：一年的饮料花费就是十二个月加起来。拒绝的是存量，不是这张表。
test('同一张按月台账上的流量列仍然求和', () => {
  assert.equal(measureAggregate(monthlyFields[2], monthlyFields, monthly), 'sum');
});

// 判据的另一半，也是不能省的那一半：采购流水上也有一列「月份」，但 987 行共用十几个值——
// 那些行是一笔笔采购，不是一个个月份，数量照旧求和。
test('月份列有重复的，不算周期轴', () => {
  const ledger = [
    { month: '2025-5', quantity: 15 },
    { month: '2025-5', quantity: 15 },
    { month: '2025-6', quantity: 4 },
  ];
  const fields = [
    { name: 'month', label: '月份', type: 'text' },
    { name: 'quantity', label: '库存数量', type: 'number' },
  ];
  assert.equal(periodAxisField(fields, ledger), null);
  assert.equal(measureAggregate(fields[1], fields, ledger), 'sum');
});

// 一行不成轴：它的度量就是它自己的值，怎么措辞都一样。
test('只有一行时不判周期轴', () => {
  assert.equal(periodAxisField(monthlyFields, monthly.slice(0, 1)), null);
});

// 存量列上写着「新增」的是流量：一年十二个月的新增人数确实加得起来。
test('本月新增人数是流量，跨期相加成立', () => {
  const fields = [
    { name: 'period', label: '年月', type: 'text' },
    { name: 'joined', label: '本月新增人数', type: 'number' },
  ];
  const records = [
    { period: '2025年1月', joined: 3 },
    { period: '2025年2月', joined: 5 },
  ];
  assert.equal(measureAggregate(fields[1], fields, records), 'sum');
});

// 语料标定，和这个文件里另外三条规则同一种记法：这一对判据在 416 个包上动 0 个实体，
// 包括那 46 个声明了周期形状字段的，和那 10 个头号度量是存量的。
test('周期轴这条规则在 416 个包的语料上一个实体都不动', async () => {
  const { allPacks } = await import('./paths.mjs');
  // `collection-summary.tsx` 的 `measureField` 不可导入（.tsx），这里照它的判据重写一遍：
  // 第一个数值列，排除排名/序号那一族。判据变了就要一起改——它已经在同一个文件里被钉过一次。
  const MONEY = new Set(['currency', 'money', 'price', 'amount']);
  const QUANTITY = new Set(['number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber']);
  const numeric = type => MONEY.has(String(type ?? '').toLowerCase())
    || QUANTITY.has(String(type ?? '').toLowerCase());
  const NOT_A_MEASURE = /排名|排序|序号|编号|年龄|优先级|优先度|优先顺序|顺位|순위|순번|순서|나이|rank|order|index|priority|prioridade|öncelik|precedence|no\.?$|id$/iu;
  const measureField = fields => fields.find(field => numeric(field.type)
    && !NOT_A_MEASURE.test(String(field.label ?? ''))
    && !NOT_A_MEASURE.test(String(field.name ?? ''))) ?? null;
  const moved = [];
  for (const pack of await allPacks()) {
    for (const entity of pack.entities ?? []) {
      const fields = entity.fields ?? [];
      const measure = measureField(fields);
      if (!measure) continue;
      // 语料里没有记录，用「每行一个不同期间」这个最宽松的假设去替它——真实页面只会更少命中。
      const records = [
        Object.fromEntries(fields.map(field => [field.name, `${field.name}-1`])),
        Object.fromEntries(fields.map(field => [field.name, `${field.name}-2`])),
      ];
      if (measureAggregate(measure, fields, records) === 'range'
        && !isRateMeasure(measure) && !isAssessmentMeasure(measure) && !mixedUnitField(fields, records)) {
        moved.push(`${pack.pack}/${entity.label ?? entity.name}·${measure.label ?? measure.name}`);
      }
    }
  }
  assert.deepEqual(moved, [], '这条规则不该动语料里任何一个实体');
});
