// 「人写的评审稿在哪儿声明域」——标题同义词 + 概念表,标定连着测试一起钉住。
//
// 起因是一份 19k 字的 NightPOS 业务评审稿:它有概念表、角色表、34 条 FLOW、验收场景与待决策
// 项,却被 `prd-payload --draft` 判 `NOCODE_PRD_RAW_PROSE_NO_DOMAIN` 退出 1
// (`objectSectionCandidates` 返回 0)。那一跑手写了 1300 行载荷,`nocode budget` 记下的
// brief→payload-lint 空档是 **3m42s,该次流水线最大单段**(全程 11m16s 里命令只占 2m32s)。
// 根因是词表:仓库里 17 份 `runs/*/prd.md` 逐份命中 `## 3. 核心对象与关系`,因为它们由同一
// 个包生成;真人写的评审稿说的是「业务概念与关系」「核心概念」,并把域写成两列概念表。
//
// ## 两个标定数(正样本 `docs/verification/justice-loop/prd-declaring-section-shape/
// fixtures/nightpos-review/`,基准真值是 `runs/j35-nightpos/payload.json` 交付的 17 个实体)
//
//   **精确率 9/12 = 75.0%**,三个假阳性 平台方 / 数据范围 / 业务角色 都是**契约概念不是记录**
//   **召回   9/17 = 52.9%**
//
// 三个假阳性并不是静默的:它们恰好是 `prdDraft` 报告里 `toAuthor.entityNames` 的那三条
// (`Entity1 ← 平台方` …),因为契约概念没有 ascii 名可解析。下面第 6 组测试钉住这一点。
//
// ## 负样本:17 份 `runs/*/prd.md` 逐份零变化
//
// 两层断言。机制那一层不依赖任何一份具体文档:那 17 份的**声明段里一共 0 行以 `|` 开头**,
// 概念表规则在它们身上没有可开火的输入;标题那一层同理,46 个不重复标题里 0 个含
// 概念/术语/glossary/concept。输出那一层把逐份的对象与字段钉死。
//
// ## 没有被重新引进来的那条
//
// `<模块名>：字段、字段` 能声明实体 —— 已在
// `docs/verification/justice-loop/prd-declaring-section-shape/README.md` 量过并**否决**
// (召回 18%、精确率 59%,且在 13 份请求的 7 份上开火而那 7 份本来就有声明段)。第 5 组测试
// 是它的看门狗。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { bareLabel, objectSectionCandidates, prdProseObjects } from '../scripts/prd-prose.mjs';
import { prdDraft } from '../scripts/prd-draft.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// 仓库内的标定语料。这个包发布出去之后它们不在,所以每一处用它的断言都自己先探一次 ——
// 「测试需要包外的文件才说得出话」是这个目录里在案的反模式。
const JUSTICE = path.resolve(HERE, '../../../docs/verification/justice-loop');
const FIXTURE = path.join(JUSTICE, 'prd-declaring-section-shape/fixtures/nightpos-review');
const readIfPresent = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const runPrds = () => (fs.existsSync(path.join(JUSTICE, 'runs'))
  ? fs.readdirSync(path.join(JUSTICE, 'runs')).sort()
    .map(name => [name, path.join(JUSTICE, 'runs', name, 'prd.md')])
    .filter(([, file]) => fs.existsSync(file))
  : []);

// NightPOS 那份评审稿的形状,内联到本文件里的最小同形件:标题措辞 + 两列概念表 + 一张
// **三列**角色表(不是概念表)。仓库外也跑得动的那一半断言用它。
const REVIEW = `# 某夜间业态门店管理平台 · 业务评审稿

## 3. 业务概念与关系

### 3.1 核心概念

| 概念 | 业务定义 |
| --- | --- |
| 平台方 | 运营本产品的一方,不参与门店经营 |
| 商户（Merchant） | 签约主体,下辖一家或多家门店 |
| 门店（Store） | 实际营业的物理场所 |
| 桌台（Table） | 门店内可被开台的位置 |

### 3.2 关系约束
- 商户 1:N 门店；门店 1:N 桌台。

## 4. 角色与职责

| 角色 | 职责 | 数据范围 |
| --- | --- | --- |
| 店长 | 排班、审阅当日营收 | 本门店 |
`;

// 1. 标题同义词:人写的评审稿的措辞,逐个进声明段。
test('人写的评审稿的标题措辞被读成声明段', () => {
  const spellings = [
    '## 3. 业务概念与关系', '## 3. 业务概念', '### 3.1 核心概念', '## 概念与术语',
    '## 术语与概念', '## 概念模型', '## 概念与关系',
    '## Business Concepts', '## Concepts and Relations', '## Glossary',
  ];
  for (const heading of spellings) {
    const text = `# X\n\n${heading}\n- 订单：编号、金额、状态\n`;
    const roles = objectSectionCandidates(text).map(candidate => candidate.role);
    assert.deepEqual(roles, ['declaring'], `${heading} 应当是 declaring 段`);
    assert.deepEqual(prdProseObjects(text).map(object => object.label), ['订单'], heading);
  }
});

// 2. 概念表:两列 `| 概念 | 业务定义 |`,第一格是候选对象,第二格是定义不是字段。
test('两列概念表的第一格声明对象,第二格不当字段', () => {
  const objects = prdProseObjects(REVIEW);
  assert.deepEqual(objects.map(object => object.label), [
    '平台方', '商户（Merchant）', '门店（Store）', '桌台（Table）',
  ]);
  // 定义列是散文。它一个字段都不许长出来 —— 字段走 `ELABORATING_HEADINGS` 从别处补。
  assert.deepEqual(objects.flatMap(object => object.fields), []);
});

test('概念表之外的表不开火', () => {
  // 三列的角色表在同一份文档里,而且它就跟在概念表后面。
  assert.equal(prdProseObjects(REVIEW).some(object => object.label === '店长'), false);
  // `| 字段 | 类型 |` 是 `prd-payload` 的表格方言,第一格不在概念词表里。
  const tabular = '# X\n\n## 核心对象与关系\n\n| 字段 | 类型 |\n| --- | --- |\n| 编号 | text |\n';
  assert.deepEqual(prdProseObjects(tabular), []);
  // 表头是概念表但列数不是二 —— 不开火。
  const three = '# X\n\n## 核心概念\n\n| 概念 | 定义 | 备注 |\n| --- | --- | --- |\n| 订单 | a | b |\n';
  assert.deepEqual(prdProseObjects(three), []);
});

test('章节号小标题与基数行不是对象', () => {
  const labels = prdProseObjects(REVIEW).map(object => object.label);
  // `### 3.1 核心概念` 是这一段自己的名字;`### 3.2 关系约束` 是文档在说自己的结构。
  assert.equal(labels.some(label => label.includes('核心概念')), false);
  assert.equal(labels.some(label => label.includes('关系约束')), false);
  // `商户 1:N 门店` 里的冒号不是声明的冒号。
  assert.equal(labels.some(label => /^商户\s*1$/u.test(label)), false);
  // 章节号剥掉之后仍然是一个对象标题的,照旧是对象。
  const numbered = '# X\n\n## 核心概念\n\n### 3.3 订单\n- 编号：订单的唯一编号\n';
  assert.deepEqual(prdProseObjects(numbered).map(object => object.label), ['订单']);
});

// 5. 在案被否决的那条规则的看门狗。
test('「<模块名>：字段、字段」仍然不声明实体', () => {
  // 声明段之外(§5 功能模块 = elaborating):一个新对象都不许长。
  const withDeclaring = `# X

## 3. 业务概念与关系

| 概念 | 业务定义 |
| --- | --- |
| 床位 | 院内可入住的床位 |

## 5. 功能模块
- 床位管理：床位编号、院内床号、等级、区域、状态
- 人员管理：姓名、工号、科室、职称、状态、联系方式
`;
  const labels = prdProseObjects(withDeclaring).map(object => object.label);
  assert.deepEqual(labels, ['床位'], '模块行只补字段,不长对象');
  // 完全没有声明段时,那些行也不长对象 —— 这一族文档整份退出 1,而不是被读成实体。
  const modulesOnly = `# X

## 5. 功能模块
- 床位管理：床位编号、院内床号、等级、区域、状态
- 人员管理：姓名、工号、科室、职称、状态、联系方式
`;
  assert.deepEqual(prdProseObjects(modulesOnly), []);
});

// 6. 正样本的两个标定数,以及三个假阳性并不静默。
test('NightPOS 复现样本:精确率 9/12、召回 9/17', t => {
  const text = readIfPresent(path.join(FIXTURE, 'user-prompt.md'));
  const truth = readIfPresent(path.join(FIXTURE, 'payload.json'));
  if (!text || !truth) return t.skip('标定语料不在这个包里');
  const delivered = new Set(JSON.parse(truth).entities.map(entity => entity.label));
  const read = prdProseObjects(text).map(object => object.label);
  assert.equal(read.length, 12, '概念表 12 行,逐行一个候选');
  const hit = read.filter(label => delivered.has(bareLabel(label)));
  const missed = read.filter(label => !delivered.has(bareLabel(label)));
  assert.deepEqual(hit.length, 9);
  // 三个假阳性都是契约概念,点名钉住 —— 换了别的三个就是另一条规则了。
  assert.deepEqual(missed, ['平台方', '数据范围', '业务角色']);
  assert.equal(delivered.size, 17);
  assert.equal((hit.length / read.length).toFixed(3), '0.750');
  assert.equal((hit.length / delivered.size).toFixed(3), '0.529');

  // 闸门开了:这一份过去是 `NOCODE_PRD_RAW_PROSE_NO_DOMAIN` 退出 1。
  const { payload, report } = prdDraft(text);
  assert.equal(payload.entities.length, 12);
  // 三个假阳性 = 报告里那三条 `Entity<n> ←`。契约概念没有 ascii 名可解析,所以它们必然
  // 落在 `toAuthor.entityNames` 上,作者复核的第一屏就是它们。
  assert.deepEqual(
    report.toAuthor.entityNames.map(line => line.split('←')[1].trim()),
    ['平台方', '数据范围', '业务角色'],
  );
});

// 7. 负样本:17 份生成的 PRD 逐份零变化。
// 机制那一层:规则在它们身上根本没有可开火的输入。这一条不引用任何一份文档的内容,所以
// 新增一份生成的 PRD 之后它照旧成立。
test('负样本的机制:生成的 PRD 的声明段里没有一行表格,标题里没有一个概念词', t => {
  const prds = runPrds();
  if (prds.length === 0) return t.skip('标定语料不在这个包里');
  assert.equal(prds.length, 17);
  let tableLines = 0;
  let conceptHeadings = 0;
  for (const [, file] of prds) {
    const text = fs.readFileSync(file, 'utf8');
    for (const { role, lines } of objectSectionCandidates(text)) {
      if (role !== 'declaring') continue;
      tableLines += lines.filter(line => line.trim().startsWith('|')).length;
    }
    conceptHeadings += text.split('\n')
      .filter(line => /^#{1,6}\s/u.test(line) && /概念|术语|glossar|concept/iu.test(line)).length;
  }
  assert.equal(tableLines, 0, '声明段里出现表格行,概念表规则就不再是惰性的了');
  assert.equal(conceptHeadings, 0, '标题里出现概念词,新同义词就不再是惰性的了');
});

// 输出那一层:逐份钉死,`<label>[<field>|<field>]`。这份期望是改动**之前**跑出来的。
const NEGATIVE_SAMPLES =
{
    "complex-saas-23-auroque": [
      "设备遥测数据[lat|long|id_fence|temp|bat|roll|pitch|yaw|pulsed|buzzed|romp|ence_on|dist|rms_avg|rms_max|gyro_rms_avg|gyro_max|steps|tx_interval|device_on]"
    ],
    "frappe-light-b-plus-c-05-rosesms": [],
    "j17-jaera": [
      "用户（User）[多个商品|多个收藏|多个发出的报价|多个收到的报价]",
      "商品（Product）[标题|描述|价格|分类|新旧状况|多张照片]",
      "商品图片（ProductImage）[]",
      "分类（Category）[预定义名称|如 Roupas|Calcados|Acessorios|Casa|Eletronicos|Livros]",
      "收藏（Favorite）[用户|商品的收藏关系]",
      "报价（Offer）[买家提交的金额|报价需关联商品|买家|卖家|最终状态]"
    ],
    "j18-bazar": [
      "商品分类[毛绒玩具|礼品|个人收纳|装饰|桌面配件|共五个固定分类]",
      "商品[具备图片|联盟链接]",
      "吉祥物[鸭子|兔子|猫头鹰|母鸭|分别用于毛绒玩具|礼品|个人收纳|装饰分类]",
      "社交链接[Instagram|TikTok]",
      "品牌文案[]",
      "精选商品[从所有商品中任选一件|展示在首页底部]"
    ],
    "j19-habitquest": [
      "习惯（Habit）[]",
      "完成记录[]",
      "用户状态[经验值（XP）|等级|随习惯完成累积]",
      "奖励（Reward）[内容如深度睡眠指南|系统|家庭/健身房综合运动计划|一周健康均衡饮食计划]",
      "健康数据[]"
    ],
    "j20-ecar": [],
    "j21-xitt": [
      "预订[]",
      "客户[]",
      "财务[]",
      "发票[]",
      "支付[]",
      "统计[]",
      "SLA[]",
      "API状态[]",
      "支持工单[]",
      "B2C API实体[灵感推荐|LAST MINUTE|目的地|酒店|杂志内容|FAQ]",
      "供应商集成[DOEL API（酒店、航班、套餐）|DeltaPax]",
      "财务数据[订单利润结构|差別課税（§25 UStG）计税标记]"
    ],
    "j22-navigliaccio": [
      "餐厅[com|评分：4]",
      "品牌价值观[传统托斯卡纳|优雅|原料品质|真诚烹饪|浪漫氛围|美食体验|优质肉类|精选葡萄酒|家庭式热情|专业]",
      "菜单[第一道菜(Primi)|肉类(Carni)|甜点(Dolci)|葡萄酒(Vini)]",
      "特色菜[Fiorentina|Babà]",
      "图片画廊[分类为Piatti|Carne|Sala|Vini|Dolci|Atmosfera]",
      "评论[展示真实顾客评论|平均评分4]",
      "预订[]"
    ],
    "j23-licitaia": [
      "招标机会（Licitação）[来源URL|州（UF）|模态|关键词|描述|日期]",
      "用户（User）[]",
      "公司配置（CompanyRegion）[关联用户|关键词|州（多选）|日期范围|模态（待定）等过滤参数]"
    ],
    "j24-garota": [],
    "j25-theraplay": [
      "核心对象为活动（attività），包含字段[id|nome|descrizione|eta|momento|obiettivo|materiali]"
    ],
    "j26-perinatal": [
      "用户[孕妇|父母|家庭/夫妻）]",
      "服务[8项围产期服务|描述]",
      "测验流程[条件性问题组成|根据用户回答动态路由]",
      "推荐结果[]"
    ],
    "j27-rating-game": [
      "变量[6个数字|取值为1|2|3]",
      "有趣指数[]",
      "每次得分[]",
      "游戏回合[]"
    ],
    "j28-bankerai": [
      "计算器[计算类型（利润分享、利息、住房、住宅、工作场所）|参数（期限、费率、产品类型等）|费用项（佣金、限额分配费、保险费及其他用户手动添加项）]",
      "报价单[]",
      "新闻[展示土耳其银行业发展动态|最新新闻]",
      "自定义标志[]",
      "设计者署名[]"
    ],
    "j29-conversion": [
      "落地页变体[enrollment（默认）|gap|plain form|typeform|州特定页面]",
      "表单[多个步骤|收集用户信息（如姓名、邮编、受益人、安全关键词等）]",
      "感谢页面[Lead标签|粘性呼叫/短信按钮|紧迫感元素|社交证明]",
      "管理后台[展示统计数据|归因信息]",
      "数据对象[]"
    ],
    "j30-inspecao": [
      "文件元数据[文件名|features数量|上传者]",
      "Feature[设备类型|名称|坐标|状态（NA/NF/未知）|所属文件]",
      "钥匙[ID|编号|状态|评论列表（含作者、时间、照片）]",
      "缺陷标记[创建者|城市|馈线|坐标数组|颜色|时间戳]",
      "修剪记录[城市|坐标|快照|报告内容]",
      "聊天消息[类型（系统/私聊/公聊）|发送者|接收者|内容|时间戳|去重键]",
      "用户[匿名UID|显示名称|城市|FCM令牌]",
      "MQTT主题[chave|comentario|interligacao|defeito_rede]"
    ],
    "j31-manerva": []
  };

test('负样本:17 份生成的 PRD 的对象与字段逐份不变', t => {
  const prds = runPrds();
  if (prds.length === 0) return t.skip('标定语料不在这个包里');
  const actual = Object.fromEntries(prds.map(([name, file]) => [
    name,
    prdProseObjects(fs.readFileSync(file, 'utf8'))
      .map(object => `${object.label}[${object.fields.join('|')}]`),
  ]));
  assert.deepEqual(actual, NEGATIVE_SAMPLES);
});
