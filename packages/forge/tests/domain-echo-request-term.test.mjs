import assert from 'node:assert/strict';
import test from 'node:test';

import { domainEcho, requestTermsOf } from '../scripts/derive-domain.mjs';

// 回声门问的是「这份 payload 是不是从这份请求写出来的」，而它的答案是子串匹配。请求用中文写、
// 产品按请求自己的要求写成英语和阿拉伯语双语时，**没有一个正确的标签**能过这道门 —— 于是它
// 逼出来的不是修正，是把请求里的词搬到标签上。同一份医疗实验室 PRD 已经这样失手两次。
//
// `requestTerm` 是这道门的第三个答案：请求自己的词，一个实体一行，写在一个进不了产品的键上。

// 转录里那份 PRD 的原话（§3 核心对象与关系），够长到能被判。
const REQUEST = `# Pioneer 医疗实验室管理系统
## 1. 产品目标与范围
搭建一个完整的医疗实验室运营管理系统，替代原有 Excel/VBA 方案，实现患者信息管理、
测试目录与价格管理、支付与收据、结果追踪、供应商付款、财务报告、标签打印等功能。
## 3. 核心对象与关系
患者：阿拉伯语名、英语名、姓氏、出生日期、就诊日期、转诊医生、患者ID。
测试：名称、提供者、价格（USD/IQD）、PMP价格、预计发布日期。
支付：支付金额、剩余余额、收据编号、支付日期。
结果：关联患者就诊、状态、文件URL、编辑历史。
供应商：应付金额、已付金额、未付余额、关联测试和患者。
## 4. 端到端核心流程
1. 患者注册与搜索：录入患者双语姓名、出生日期、就诊日期、转诊医生等，自动翻译阿拉伯语姓名。
   搜索患者或按就诊日期排序，显示全部信息、支付明细、剩余余额（红色）、收据号，可编辑或删除患者。
2. 测试选择与支付：从测试目录搜索测试，目录显示提供者和价格（USD/IQD），支持手动输入实际支付
   金额，系统自动计算剩余余额；禁止同一患者同一天重复支付，支付后返回患者表单。
3. 收据生成：根据支付生成PDF收据，排除已取消测试，可包含家庭成员信息，单页A4打印，自定义格式。
4. 结果管理：上传 Word/PDF 结果文件链接到患者就诊，状态从待处理→进行中→已完成→已交付，不同状态
   用不同颜色标识，结果需医生批准。当余额为零且结果已交付，可发送 WhatsApp/邮件通知。
5. 供应商付款：记录供应商应付金额，根据患者支付和供应商成本自动计算利润和欠款。
6. 测试取消：支持部分或全额退款，可保留信用额度，记录取消原因。
7. 财务报告：生成月度和年度总收入报表、利润和欠款报告，仅管理员可查看完整财务数据。
8. 标签打印：选择患者，打印含姓名、出生日期、采集日期、PMPID、条形码的标签，支持试管/容器/载玻片尺寸。
## 8. 非功能、体验与外部依赖
系统需支持阿拉伯语和英语双语界面（至少患者姓名和收据）。`;

// 交付出去的那份 payload 的形状：标签是产品自己的语言（英语·阿拉伯语），`name` 是英文标识符。
const bilingual = (name, label) => ({ name, label, fields: [] });
const PRODUCT = [
  bilingual('Patient', 'Patients · المرضى'),
  bilingual('TestCatalog', 'Test catalog · دليل الفحوصات'),
  bilingual('Payment', 'Payments · المدفوعات'),
  bilingual('LabResult', 'Lab results · نتائج المختبر'),
  bilingual('Supplier', 'Suppliers · الموردون'),
  bilingual('LabelPrintJob', 'Label print jobs · مهام طباعة الملصقات'),
];

test('a correct cross-language payload cannot echo the request it was authored from', () => {
  const echo = domainEcho({ entities: PRODUCT }, REQUEST);
  assert.equal(echo.present, 0, '这就是那道拒绝：14 个标签 0% 回声，而 payload 完全正确');
  assert.equal(echo.absent.length, 6);
});

test('requestTerm answers it without touching a single label', () => {
  const withTerms = PRODUCT.map((entity, index) => ({
    ...entity,
    requestTerm: ['患者', '测试', '支付', '结果', '供应商', '标签打印'][index],
  }));
  const echo = domainEcho({ entities: withTerms }, REQUEST);
  assert.equal(echo.present, 6);
  assert.deepEqual(echo.absent, []);
  // 标签一个字都没动 —— 这是这个键存在的全部理由。
  assert.deepEqual(withTerms.map(entity => entity.label), PRODUCT.map(entity => entity.label));
  // 而且过关方式要留痕，不能和「标签真的撞上了请求」混为一谈。
  assert.equal(echo.byDeclaration.length, 6);
});

test('requestTerm is evidence, not an exemption: a word the request never says does not count', () => {
  const fabricated = PRODUCT.map(entity => ({ ...entity, requestTerm: '宴会厅' }));
  const echo = domainEcho({ entities: fabricated }, REQUEST);
  assert.equal(echo.present, 0, '编一个请求里没有的词，这道门照样拒绝');
});

test('a label that really does echo is not reported as declared', () => {
  const echo = domainEcho({
    entities: [
      { name: 'Patient', label: '患者', requestTerm: '患者', fields: [] },
      ...PRODUCT.slice(1).map((entity, index) => ({
        ...entity,
        requestTerm: ['测试', '支付', '结果', '供应商', '标签打印'][index],
      })),
    ],
  }, REQUEST);
  assert.ok(!echo.byDeclaration.includes('患者'), '标签自己就在请求里，不算靠声明过的');
  assert.equal(echo.byDeclaration.length, 5);
});

test('both spellings are read, and a one-character term is dropped', () => {
  assert.deepEqual(requestTermsOf({ requestTerm: '患者' }), ['患者']);
  assert.deepEqual(requestTermsOf({ requestTerms: ['患者', '就诊'] }), ['患者', '就诊']);
  // 一个字在任何够长的请求里都能撞上，和 `segmentsOf` 同一个下限。
  assert.deepEqual(requestTermsOf({ requestTerm: '者' }), []);
  assert.deepEqual(requestTermsOf({}), []);
});
