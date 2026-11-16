// 「本该是关系、写成了文本」这条检查的标定,钉在语料上。
//
// 三条评审意见指向同一件事:「将患者、订单、付款、收据、供应商与报告绑定到同一交易记录,
// 避免当前各模块各自手填」「本次无法从一个业务记录完成到最终财务核对」「后续页面没有承接该
// 记录的明确下一步」。缺的不是渲染器的能力 —— 详情页和详情弹窗都画 `RelatedRecords`,
// 断的是契约里根本没有那条关系。
//
// 这个文件存在的理由是判据本身模糊:它按名字匹配。所以命中数被钉成一个精确的数,而不是
// 「少于百分之几」—— 后者接受任意数量的错答案,而这个仓库已经在 `actor-subject` 上被那种
// 写法骗过一次。
import assert from 'node:assert/strict';
import test from 'node:test';
import { handwrittenRelations } from '../scripts/handwritten-relations.mjs';
import { allPacks } from '../../nocode/tests/paths.mjs';

test('作者已经说出了它指向谁,只是用了错的类型', () => {
  const found = handwrittenRelations([
    { name: 'Patient', label: '患者', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
    { name: 'Receipt', label: '收据', fields: [
      { name: 'patientName', label: '患者姓名', type: 'text' },
      { name: 'amount', label: '金额', type: 'currency' },
    ] },
  ]);
  assert.deepEqual(found, [
    { entity: 'Receipt', field: 'patientName', label: '患者姓名', target: 'Patient' },
  ]);
});

test('已经连上的那个目标不再报', () => {
  // 作者既然连了一条,同一个目标上的第二个文本字段多半是有意的冗余 —— 下单时的联系人姓名、
  // 一份快照。报它是噪声。
  const found = handwrittenRelations([
    { name: 'Patient', label: '患者', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
    { name: 'Payment', label: '付款', fields: [
      { name: 'patient', label: '患者', type: 'relation', relationEntity: 'Patient' },
      { name: 'patientNote', label: '患者备注', type: 'text' },
    ] },
  ]);
  assert.deepEqual(found, []);
});

test('只看文本字段 —— 数量、日期、状态里带实体名说的是别的事', () => {
  const entities = [
    { name: 'Reservation', label: '预约', fields: [{ name: 'code', type: 'text' }] },
    { name: 'Report', label: '报表', fields: [
      { name: 'reservationCount', label: '预约数量', type: 'number' },
      { name: 'reservationDate', label: '预约日期', type: 'date' },
      { name: 'reservationStatus', label: '预约状态', type: 'status' },
    ] },
  ];
  assert.deepEqual(handwrittenRelations(entities), []);
});

test('短实体名不参与匹配 —— 三个字母会在半个语料上撞', () => {
  // `Bed` 在 `budget` 里,`Tag` 在 `stage` 里。降到三个字母,语料命中从 29 涨到 200 以上,
  // 新增的几乎全是子串巧合。
  const entities = [
    { name: 'Bed', label: '床位', fields: [{ name: 'no', type: 'text' }] },
    { name: 'Expense', label: '费用', fields: [{ name: 'budgetNote', label: 'budget note', type: 'text' }] },
  ];
  assert.deepEqual(handwrittenRelations(entities), []);
});

test('中文标签按整词匹配,拉丁标签不走这条', () => {
  // 中文标签两个字就够(`预约`、`患者`、`床位`),而拉丁标签和 `name` 一样会撞,所以只走实体名。
  const zh = handwrittenRelations([
    { name: 'Bed', label: '床位', fields: [{ name: 'no', type: 'text' }] },
    { name: 'Ward', label: '病房', fields: [{ name: 'bedNo', label: '床位编号', type: 'text' }] },
  ]);
  assert.deepEqual(zh.map(item => item.target), ['Bed'], '中文标签匹配得上,哪怕实体名只有三个字母');
});

// 29 -> 24,包数不变:`tob__smart-eldercare-platform` 的 32 张按老人存的记录表补上了真的
// `resident` 关系列,原本被这条判据认出来的 5 处「看着像引用的自由文本列」于是成了真关系
// —— 判据一个字没改,是语料自己变了。同一个包里剩下的 `residentName -> Resident` 是故意
// 留着的:它存的是名字不是引用,改掉会连同这一列的语义一起改掉,真正的引用另起了一列。
test('语料标定:24 处,分布在 11 个包里', async () => {
  // 精确的数,不是一个阈值。这条判据按名字匹配,放宽任何一格都会把命中推到几百 ——
  // 而一个报告一旦淹没在噪声里就等于没有。改动这个数之前先抽样看新增的那些是不是真的。
  //
  // 抽样确认过的真阳性:`SalesOrder.customer -> Customer`、`Assignment.student「反馈学员」
  // -> Student`、`DiningTable.reservationNo「关联预约」-> Reservation`、
  // `SalesOrder.sourceQuote「来源报价」-> Quote`。已知噪声:`AuditLog.resource -> Resource`
  // (日志记的是资源类型名)、`OnboardingTask.ownerRole -> Position`。约三分之二真阳性,
  // 这就是它报告而不是拦截的原因。
  const packs = await allPacks();
  let hits = 0;
  let withHits = 0;
  let fields = 0;
  for (const pack of packs) {
    fields += (pack.entities ?? []).reduce((n, entity) => n + (entity.fields ?? []).length, 0);
    const found = handwrittenRelations(pack.entities ?? []);
    hits += found.length;
    if (found.length > 0) withHits += 1;
  }
  // 前提可见:扫过的字段数为零会让下面两条断言变成一次空扫描。
  assert.ok(fields > 5000, `字段实际读到: ${fields}`);
  assert.equal(hits, 24, `语料命中数变了: ${hits}`);
  assert.equal(withHits, 11, `命中的包数变了: ${withHits}`);
});
