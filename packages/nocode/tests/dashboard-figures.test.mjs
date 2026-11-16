// 请求点名了首页要哪几个数字，而契约里没有 metrics —— 这条报告存在的理由是它在交付前就能说
// 出来，而当时没人说：一份成本台账请求逐条写了「总花费、每月在职人数、人均月花费和趋势、
// 各项人员月花费占比」，交付出来的首页第一张卡是「饮料总价 合计 ¥62,215」，验收评审
// 需求匹配 4/20。每一道静态门当时都是绿的。
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { scratchDir } from './paths.mjs';
import { dashboardFiguresReport } from '../scripts/verify.mjs';

const REQUEST = '首页工作台可视化展示，重点展示总花费、每月在职人数和人均月花费和趋势，'
  + '以及各项人员月花费占比。每月在职人数支持编辑修改。其他信息无需重点展示。';

async function root({ views, request = REQUEST }) {
  const run = await scratchDir('nocode-figures-');
  const appRoot = path.join(run, 'generated-app');
  await mkdir(path.join(appRoot, 'client/src'), { recursive: true });
  await mkdir(path.join(run, 'forge'), { recursive: true });
  await writeFile(path.join(run, 'forge/user-prompt.md'), request);
  const contract = {
    name: '成本台账', locale: 'zh-CN', defaultRole: 'staff',
    entities: [{
      name: 'MonthlyCostSummary', label: '月度费用汇总', primaryField: 'month',
      stateField: null, kind: null,
      fields: [{ name: 'month', label: '月份', type: 'text' }],
    }],
    stateMachines: [], actions: [], roles: [], navigation: [], views,
  };
  await writeFile(
    path.join(appRoot, 'client/src/contract.ts'),
    `export const CONTRACT: AppContract = ${JSON.stringify(contract, null, 2)} as const;\n`,
  );
  return appRoot;
}

const dashboard = extra => ({
  id: 'workspace', path: '/workspace', title: '首页工作台', archetype: 'Dashboard',
  entities: ['MonthlyCostSummary'], columns: [], actions: [], ...extra,
});

test('请求点名了数字、仪表盘没声明 metrics，就报出来', async () => {
  const report = await dashboardFiguresReport(await root({ views: [dashboard()] }));
  assert.ok(report, '这正是交付时没人说的那句话');
  assert.equal(report.signal, 'DASHBOARD_FIGURES_UNDECLARED');
  assert.deepEqual(report.views, ['workspace']);
  // 报出请求自己的词，而不是一句泛泛的建议——作者要照着写的就是这几个。
  assert.ok(report.named.includes('总花费'));
  assert.ok(report.named.includes('人均'));
  assert.ok(report.named.includes('占比'));
  assert.match(report.fix, /metrics/u);
});

test('声明了 metrics 就闭嘴', async () => {
  const views = [dashboard({
    metrics: [{ id: 'total', label: '当月总花费', entity: 'MonthlyCostSummary', field: 'totalCost', aggregate: 'sum' }],
  })];
  assert.equal(await dashboardFiguresReport(await root({ views })), undefined);
});

test('请求没点名数字就闭嘴：这条信号不是「所有产品都该写 metrics」', async () => {
  const request = '家电维修服务运营台：工单受理与派工、上门诊断、备件申请、授权审批与审计日志。';
  assert.equal(
    await dashboardFiguresReport(await root({ views: [dashboard()], request })),
    undefined,
  );
});

test('没有仪表盘就闭嘴', async () => {
  const list = {
    id: 'costs', path: '/costs', title: '费用台账', archetype: 'EntityList',
    entities: ['MonthlyCostSummary'], columns: ['month'], actions: ['create'],
  };
  assert.equal(await dashboardFiguresReport(await root({ views: [list] })), undefined);
});

test('读不到契约时什么都不说，而不是崩', async () => {
  assert.equal(await dashboardFiguresReport(path.join(tmpdir(), 'nope-' + Date.now())), undefined);
});

// `evals/` 是开发树的标定语料，`package-tree.mjs` 的清单里没有它，打包时不进归档（132K 的
// 59 份真实请求 + 一个跑批脚本，接收方没有用处）。所以这条在装好的技能里读不到文件——实测
// `ENOENT .../vendor/dajgo-forge/evals/evals.json`。
//
// 跳过，不是 `.catch(() => [])`：跳过会把自己和理由打印出来，吞掉则是零个样本、零个漏报、
// 绿——那正好是「读不到语料」冒充「语料上没问题」。理由按文件是否存在算，不按写死的环境判断。
const EVALS = await import('node:fs/promises')
  .then(async fs => {
    const { forgeFile } = await import('./paths.mjs');
    await fs.access(await forgeFile('evals', 'evals.json'));
    return false;
  })
  .catch(() => 'evals/ 是开发树的标定语料，不进归档——这条只在仓库检出里跑');

test('词表在 59 份真实请求上标定：只有那一份触发，且没有漏报', { skip: EVALS }, async () => {
  const { forgeFile } = await import('./paths.mjs');
  const evals = JSON.parse(await readFile(await forgeFile('evals', 'evals.json'), 'utf8'));
  const triggers = JSON.parse(await readFile(await forgeFile('evals', 'trigger-evals.json'), 'utf8'));
  const samples = [
    ...evals.evals.map(entry => ({ id: entry.id, text: entry.prompt })),
    ...triggers.queries.map(entry => ({ id: entry.id, text: entry.query })),
    { id: 'delivered', text: REQUEST },
  ];
  const fired = [];
  for (const sample of samples) {
    const report = await dashboardFiguresReport(
      await root({ views: [dashboard()], request: sample.text }),
    );
    if (report) fired.push(sample.id);
  }
  // 一个正样本。这条断言变红有两种意思：词表松了（多出来的那份要逐条看），或者语料变了。
  assert.deepEqual(fired, ['delivered']);
  // 漏报那一侧，量出来而不是读出来：阈值是「≥2 个不同的词」，所以真正危险的是**恰好命中
  // 1 个词**的那些——它们是差一点就该报的。语料上的分布是 57 / 1 / 0：
  //
  //   0 词   55 份
  //   1 词    1 份   （largest-navigation-projection… 里的「总数」，一份讲导航投影的技能
  //                    开发提示，不是产品请求）
  //   ≥2 词   0 份
  //
  // 这里只数 forge 自带的 56 份（evals 36 + trigger 20）——磁盘上那两份 `user-prompt.md`
  // 在装好的技能里不存在，测试不能按仓库路径去够它们。两份都是 0 命中，算进去是 57/1/0。
  //
  // 没有一簇样本卡在阈值下沿，所以这条线不是架在悬崖边上：把阈值降到 1 会多报 1 份且那份
  // 是错的，升到 3 会漏掉交付那份（它命中 4 个，还留着余量）。这比「我逐条读过 8 份」是强
  // 得多的说法，也是这条测试真正在守的东西。
  const FIGURE_WORDS =
    /总花费|总费用|总金额|总额|总计|合计|总数|总量|人均|占比|环比|同比|趋势|完成率|达成率|核心指标|\bKPI\b/giu;
  const distribution = { 0: 0, 1: 0, 2: 0 };
  for (const sample of samples) {
    if (sample.id === 'delivered') continue;
    const words = new Set((sample.text.match(FIGURE_WORDS) ?? []).map(w => w.toLowerCase())).size;
    distribution[words >= 2 ? 2 : words] += 1;
  }
  assert.deepEqual(distribution, { 0: 55, 1: 1, 2: 0 },
    '语料上的命中分布变了——先看清多出来的是哪一份，再决定要不要动词表');
  // 交付那份留着余量：命中 4 个不同的词，阈值升到 3 也仍然会报。
  const delivered = new Set((REQUEST.match(FIGURE_WORDS) ?? []).map(w => w.toLowerCase()));
  assert.equal(delivered.size, 4);
});

// 首页那张「平均」卡，分母是**带值的行**，不是页面上的行。
//
// 这条规则 `measure-additivity.ts` 写下来就有：「算在带值的行上,不把缺值当成 0 —— 五行里两行
// 没有评分不是两个零,除以五会印出一个比任何一条记录都低的平均数」。`MetricTile` 是同一段算术
// 的第二份手写副本，而它写错了：`total / records.length`。带子和它上面的卡对同一列的算法不一致。
//
// 实测（行政成本控制台）：24 行的月度台账，最后六行是源文件自己的空白占位月——还没发生的月份：
//
//     月均在职人数    32.75      ← 786 ÷ 24
//     人均月花费      ¥167.33
//
// 而十八个真实月份上的答案是 43.67 和 ¥223.11。验收把两条都判为 P0：「空月份按 0 参与平均，
// 指标含义错误」。改完之后在真实产物上量过：7 行里 6 行带值，卡片读 `19.3`（116÷6），
// 说明行读 `6/7 条有值`。
//
// 断言写在源码上，理由和这个文件里其它渲染器规则一样：`.tsx` 进不了 node:test。行为那一半由
// `measure-additivity.test.mjs` 的「均值算在带值的行上」钉着，这里钉的是这张卡**用的是那个
// 函数**——上一次它没用，就是这条缺陷。
const structure = async name => readFile(
  path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)),
    'template-fragment/structures', name),
  'utf8',
);

test('首页的平均值走 measureAverage，不再除以页面行数', async () => {
  const source = await structure('dashboard-summary.tsx');
  assert.match(source, /const mean = metric\.field \? measureAverage\(records, metric\.field\) : null;/u,
    '平均要走那个把分母定义为「带值的行」的函数');
  // 只看代码行，不看注释：上面那段注释里引用了这条缺陷本身的写法。
  const code = source.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /total \/ records\.length/u,
    '手写的 total / records.length 就是那条缺陷本身');
});

// 分母和行数不一致时要说出来：43.67 和 32.75 在「平均」两个字底下都像是对的，读者数出 24 条
// 记录、看到一个 18 条的均值，没有办法分辨修好的卡和坏掉的卡。
test('分母和行数不一致时，说明行把分母写出来', async () => {
  const source = await structure('dashboard-summary.tsx');
  assert.match(source, /carriers !== records\.length/u, '只在两者不同时才说，一般页面上不多这一句');
  assert.match(source, /carried: \(carriers: number, total: number\)/u, '这句话要过 pick，跟着产品的语言走');
});

// 空集合的求和不是 0。
//
// `average` 那一支早就写着「over no records is not 0 — it is a figure this product cannot
// state yet, and printing 0 asserts something the data does not」，而紧挨着它的 `sum` 一直在
// 印 0。实测：一个被计划有意留空的实体（请求原文「如果存在业务诉求，但是没有实际数据，就显示
// 空内容」），首页画出「预算总额 ¥0 / 实际支出 ¥0 / 预算余额 ¥0」三张卡，验收判为
// 「零值看起来像已经计算过的正式结果」。计数卡仍旧是 0，那个 0 是真的。
test('没有记录时，求和印破折号而不是 ¥0', async () => {
  const source = await structure('dashboard-summary.tsx');
  assert.match(source, /: records\.length === 0\s*\n\s*\? '—'/u, '空集合的求和没有可说的数字');
  assert.match(source, /\? String\(records\.length\)/u, '计数不受影响：没有记录就是 0 条，这句是真的');
});

// 同一页上的两个总数，不相等，而且谁都没提这件事。
//
// 构成卡的分母是**画出来的分项之和**，那条推理不动（一列加不到 100% 的占比会被读成算错了，
// 而不是被读成缺了一个类目）。缺的是另一半：这张卡印着「合计 ¥217,899」，而首页瓦片按这个
// 实体自己的总计列印着「¥217,895」，差 4 块，两个数字都没有说明自己是谁。验收的原话：
// 「页面应明确标记'源数据不一致'，不能静默展示两个总数」。
//
// 措辞中立，因为数据分不出两种成因——总计可能含有没有分项列的类目，也可能源数据本身对不上
// （被报出来的那份是后者：四个月的分类合计各多 1 块）。把两个数都写出来在两种情况下都是真话。
// 实测：分项 ¥20,000.00，总计列 ¥20,002.00，卡下多出一行「与总计列（¥20,002.00）不一致」。
test('分项之和与总计列不一致时，页面把两个数都说出来', async () => {
  const source = await structure('dashboard-summary.tsx');
  assert.match(source, /const declaredTotal = measureTotal\(records, composition\.total\.name\)/u,
    '要去读实体自己的总计列，而不是只算分项');
  assert.match(source, /Math\.abs\(declaredTotal - whole\) >= 0\.5/u,
    '绝对阈值：报出来的差额是 ¥4/¥217,895 = 0.0018%，任何相对阈值都会把它藏掉');
  assert.match(source, /data-total-disagreement=\{entity\}/u, '要留一个标记，浏览器那一侧才看得见');
});
