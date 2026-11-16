// 「同一句 PRD，装管线的那一端和写追溯的那一端给出不同答案」。
//
// 上一轮 commit 1ef8b6a7 把 `capability-plan.mjs` 里七条「名词 × 动词 隔 N 个字符」的自由参数
// 正则换成了「同一子句内共现」的子句边界判据。但 `requirement-trace.mjs` 里还留着**同形的一批
// 旧正则**（`import.ocr` 那条仍是 `图片[^。；\n]{0,16}(?:识别|录入|解析)`，一样的 16）。
//
// 于是同一句话两处给出两个答案。实测那句行政管理 PRD：
//   `重点支持用户通过图片上传、cvs、excel上传进行批量信息录入`
//   capabilityPlan  → ['import.ocr', 'import.xlsx']   （装了 OCR 管线：tesseract 依赖、语言包、解析 UI）
//   outcomeCapability → 'import.xlsx'                  （`import.ocr` 那条正则整个是 false）
// 交付物里 OCR 管线**装上了**，而 requirement-trace 却认为这条需求根本没要求 OCR，
// 所以那条需求既不会被算成 executable，也不会被算成 blocked —— 它在追溯矩阵里没有 outcome。
//
// 这是「同一语义两份拷贝」：两处都在回答同一个问题「这个诉求要不要这条能力」，
// 却各自维护一套词表和一套阈值。参考 commit d6574d2b 修的是同一种病（`SCOPE_DIMENSION`
// 已经认识 `branch`，盖章端的正则不认）。所以下面断言的不是「某句话该命中什么」，
// 而是**两端对同一句话必须给出同一个判断** —— 判据只有一份，不存在漂开的余地。
//
// 把 requirement-trace 的正则也照抄成子句形式不算修好：那只是让两份拷贝今天恰好一致，
// 明天改一处又漂。所以这里还断言两端读的是**同一个导出物**。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAPABILITY_CLAUSES, capabilityPlan, requestedCapabilities,
} from '../scripts/lib/capability-plan.mjs';
import { outcomeCapabilityOf } from '../scripts/lib/requirement-trace.mjs';

// 两端的**消费方式**不同，这是设计而不是缺陷：
//   - capabilityPlan 要一个集合（「装哪些管线」），一句话点名两样就装两样；
//   - requirement-trace 要一条需求对应的那个能力（「这条需求归到哪条能力」），是单选。
// 共享的必须是**判据**，不是调用形式。所以对照的是「单选的那个答案必须在集合里」，
// 而不是「两边返回同一个值」。
const planned = request => capabilityPlan({ contract: { locale: 'zh-CN' }, request }).capabilities;

test('同一句 PRD：装管线的一端和写追溯的一端不许给出不同答案', () => {
  // 出事的那一句。两端都必须认出这里要 OCR。
  const request = '重点支持用户通过图片上传、cvs、excel上传进行批量信息录入';

  const fromPlan = new Set(planned(request));
  assert.ok(fromPlan.has('import.ocr'), 'capabilityPlan 这一端本来就认（这是对照）');

  // 旧代码在这里返回 `import.xlsx`：`import.ocr` 那条 16 字窗口整个不匹配，
  // 于是追溯端认为这条需求没要求 OCR，而产物里 OCR 管线已经装上了。
  assert.equal(
    outcomeCapabilityOf(request),
    'import.ocr',
    '两端读同一份判据时，这句话点名的那条要被证明的管线就是 OCR；'
    + '判成 import.xlsx 意味着追溯端还留着自己那张 16 字窗口的表',
  );
  assert.ok(
    fromPlan.has(outcomeCapabilityOf(request)),
    `追溯端选出的能力必须是装管线那一端确实装了的：拿到 ${outcomeCapabilityOf(request)}，`
    + `装的是 [${[...fromPlan].join(',')}]`,
  );
});

// 一致性不能只在那一句话上成立。下面这些形状是原先两份拷贝**结构性**会漂开的地方：
// 词表不同（`票据`/`发票` 只有 plan 认）、阈值不同（8 与 12 与 16）、
// 裸词分支只长在某几条上。
test('两端对同一段文字必须始终判出同一套能力，不论文字长什么样', () => {
  const corpus = [
    // 子句内隔得远——原先 16/12/8 字窗口各自在不同位置断掉。
    '重点支持用户通过图片上传、cvs、excel上传进行批量费用信息录入',
    '支持通过图片上传、cvs、excel 上传等多种方式进行历史费用明细的批量信息录入',
    '审批通过后，向申请人与其直属上级发送一封结果邮件',
    '订单发货后给收货人发送一条包含运单号的短信',
    '无操作超过三十分钟自动退出登录',
    '归档时把合同正文生成一份 PDF 存进附件',
    // 词表差异：`票据`/`发票`/`收据` 这几个词只有 plan 那一份认识过。
    '报销时上传发票照片自动识别金额',
    '支持票据拍照后解析出关键字段',
    // 裸词：一个词自己就是完整的诉求。
    '接入 OCR',
    '走 SMTP 发信',
    // 方向由动词决定，两端都不许把 export 当 import。
    '导出 Excel 报表',
    'Export XLSX reports',
    '支持 Excel 上传导入',
    // 跨句、跨子句不成诉求；只有名词或只有动词也不成。
    '产品列表支持上传图片。费用明细请手工录入。',
    '商品可以配图片；报销单据由财务逐条录入。',
    '每个商品都要有一张图片',
    '支持批量信息录入',
    '表格视图做得像 Excel 一样',
    '说明书里有一节讲 PDF 的历史',
    '做一个客户管理后台',
    // 字段取值清单不是诉求。仓内 `bench/prds/tob-coldchain-ops.md:24` 的原句：
    // `空闲` 与 `锁定` 是同一个 enum 的两个取值，中间只隔着 ` / `，谁也不是谁的动词。
    '库位编码、所属仓库、巷道、层、温区、容量、当前占用、状态（空闲 / 占用 / 锁定 / 维修）。',
  ];

  for (const text of corpus) {
    // `requestedCapabilities` 是共享判据本身；`capabilityPlan` 在它之上还叠了契约声明
    // （documents / integrations / evalAccess），所以这里只比散文推出来的那部分。
    const fromCriteria = new Set(requestedCapabilities(text));
    const fromPlan = new Set(planned(text));
    for (const capability of fromCriteria) {
      assert.ok(fromPlan.has(capability),
        `判据说要 ${capability}，装管线那一端没装：${text}`);
    }

    // 单选那一端：有答案就必须是判据认可的那几条之一；判据一条都不认时必须是 null，
    // 不许自己另有一套词表偷偷认出点什么来。
    // 追溯端**可以**不认领某条能力（`export.xlsx` 没有对应的运行证据，见 `OUTCOME_PRIORITY`
    // 的注释）——那是消费方式的差别，是设计。不许出现的是反过来那一半：判据不认，
    // 追溯端却自己认出了什么。
    const single = outcomeCapabilityOf(text);
    if (fromCriteria.size === 0) {
      assert.equal(single, null,
        `判据一条都不认，追溯端却认出了 ${single}：${text}`);
    } else if (single !== null) {
      assert.ok(fromCriteria.has(single),
        `追溯端选了 ${single}，判据认的是 [${[...fromCriteria].join(',')}]：${text}`);
    }
  }
});

// 合成一份判据时,两端里更宽的那一侧会把它的误命中带给另一侧。这一条守住那个具体形状:
// enum 取值清单不是诉求 —— 否则每张带「状态(...)」的字段表都会凭空点名一条能力。
test('字段取值清单不点名能力：并列取值之间没有动词关系', () => {
  const line = '库位编码、所属仓库、巷道、层、温区、容量、当前占用、状态（空闲 / 占用 / 锁定 / 维修）。';
  assert.deepEqual(requestedCapabilities(line), [],
    '`空闲` 和 `锁定` 是同一个 enum 的两个取值,不是「空闲就锁定」这个诉求');
  assert.equal(outcomeCapabilityOf(line), null, '两端在这一行上也必须同答案');

  // 真正写成诉求的那种句子不能被这条边界连带挡掉。
  for (const request of [
    '无操作 30 分钟自动退出登录',
    '闲置十分钟自动锁定屏幕',
    '会话超时后需要重新登录',
  ]) {
    assert.ok(requestedCapabilities(request).includes('identity.idleExpiry'),
      `这句是真诉求,不该被 enum 那条边界挡掉:${request}`);
  }
});

// 「共享」的意思是**同一份**，不是「两份长得一样」。两份拷贝的失效方式是：
// 有人改了一处，另一处没跟上，而测试恰好都过。所以直接断言两端读的是同一个对象。
test('判据只有一份：追溯端不许自带一张能力词表', async () => {
  const source = await import('node:fs/promises')
    .then(fs => fs.readFile(new URL('../scripts/lib/requirement-trace.mjs', import.meta.url), 'utf8'));

  // 这个文件里不许再出现「名词 × 动词 隔 N 个字符」那种自由参数窗口。
  // 只看代码,不看注释——注释里引用旧正则是在解释这次改动,不是在实施它。
  const code = source.split('\n')
    .filter(line => !/^\s*(?:\/\/|\*|\/\*)/u.test(line))
    .join('\n');
  assert.doesNotMatch(
    code,
    /\[\^。；\\n\]\{0,\d+\}/u,
    'requirement-trace 又长出了一批按字符距离写的能力正则——那正是漂开的机制',
  );
  // 能力名词表也不许在这里重新长出来:判据只有一份。
  assert.doesNotMatch(code, /图片|邮件|短信|无操作|闲置/u,
    'requirement-trace 又自带了一张能力词表,判据就又有两份了');
  // 它必须从共享判据那里拿能力名，而不是自己列一张表。
  assert.match(source, /from '\.\/capability-plan\.mjs'/u,
    '能力判据必须从 capability-plan.mjs import，不是本地再抄一份');

  // 两端认识的能力集合必须完全相同：任何一条只长在一边，就是下一次漂开的起点。
  const declared = Object.keys(CAPABILITY_CLAUSES).sort();
  assert.ok(declared.length > 0);
  for (const capability of declared) {
    // 每条能力都得能被单独认出来——用它自己声明的词造一句最小诉求。
    const clause = CAPABILITY_CLAUSES[capability];
    const probe = clause.always
      ? clause.always[0].source.replace(/\\b/gu, '')
      : null;
    if (!probe) continue;
    assert.ok(requestedCapabilities(probe).includes(capability),
      `${capability} 的裸词判据在共享入口上不成立：${probe}`);
  }
});
