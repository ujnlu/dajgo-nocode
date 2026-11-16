// 「一句话同时点名图片和 excel，结果只装了 excel」。
//
// 一份实测的行政管理 PRD 写的是：
//   `重点支持用户通过图片上传、cvs、excel上传进行批量信息录入`
// 交付物 `client/src/nocode-capabilities.ts` 的 `enabled` 只有 `["import.xlsx"]`：导入对话框的
// `accept` 里没有 `image/*`，`ocr-import.ts` 以抛错桩形态出货，整个 OCR 能力（tesseract.js
// 依赖、语言包、解析预览 UI）一个字节都没装。
//
// 根因是一条正则的**字符距离**：`import.ocr` 那条写成 `图片[^。；\n]{0,16}(?:识别|解析|录入)`，
// 而这句话里从「图片」到「录入」隔着 `上传、cvs、excel上传进行批量信息` —— 恰好 20 个字符。
// 实测窗口敏感度：`{0,16}`/`{0,17}`/`{0,18}` 都不匹配，`{0,20}` 才匹配。差 4 个字符丢一整块能力。
//
// 而**同一句里的 `excel` 命中了**，因为 `import.xlsx` 那条有一支是裸词分支（`\bXLSX?\b` 那类
// 强判据）。所以这个结果完全由两条分支的判据强度不一致造成 —— 名词与动词都在同一个诉求里，
// 只有一条要求它们贴得够近。
//
// 把 16 改成 20 只是把阈值挪四个字：下一道题「图片上传、cvs、excel 上传进行批量费用信息录入」
// 差 5 个字又会碎。所以这里断言的是**语义边界**，不是某个字符数：同一个子句里出现能力名词 +
// 任一录入动词就该命中，跨句/跨子句不该命中。
import assert from 'node:assert/strict';
import test from 'node:test';

import { capabilityPlan } from '../scripts/lib/capability-plan.mjs';

const capabilities = request => capabilityPlan({ contract: { locale: 'zh-CN' }, request }).capabilities;

test('实测那句 PRD：图片与 excel 在同一个诉求里，两条能力都要装', () => {
  const selected = capabilities('重点支持用户通过图片上传、cvs、excel上传进行批量信息录入');
  assert.ok(selected.includes('import.xlsx'), 'excel 那条本来就命中，它是对照');
  assert.ok(
    selected.includes('import.ocr'),
    '「图片」和「录入」在同一句里，中间隔多少个字是这句话的写法，不是这个诉求的强弱',
  );
});

// 距离不再是自由参数：同一个子句里加多少修饰语都不该让能力掉出去。
test('同一子句内再加修饰语，能力不随字符数掉出去', () => {
  for (const request of [
    '支持图片上传进行录入',
    '重点支持用户通过图片上传、cvs、excel上传进行批量费用信息录入',
    '支持通过图片上传、cvs、excel 上传等多种方式进行历史费用明细的批量信息录入',
  ]) {
    assert.ok(
      capabilities(request).includes('import.ocr'),
      `这句该命中却没命中，说明距离仍然是一个自由参数：${request}`,
    );
  }
});

test('跨句、跨子句不算同一个诉求', () => {
  for (const request of [
    // 「图片」在前一句，动词属于后一句的另一个诉求。
    '产品列表支持上传图片。费用明细请手工录入。',
    '商品可以配图片；报销单据由财务逐条录入。',
    // 只有名词没有动词，只有动词没有名词，都不成诉求。
    '每个商品都要有一张图片',
    '支持批量信息录入',
  ]) {
    assert.ok(
      !capabilities(request).includes('import.ocr'),
      `这句不该命中：${request}`,
    );
  }
});

test('裸词判据仍然独立成立：OCR 二字自己就够', () => {
  assert.ok(capabilities('接入 OCR').includes('import.ocr'));
  assert.ok(capabilities('做一个客户管理后台').length === 0);
});

// 裸词这条路径只属于**能力名**（OCR、SMTP）。`XLSX` / `Excel` 是**格式名**：光写下它不说明
// 要哪个方向，所以 import 与 export 各要自己的动词。这是原判据的分工，取消字符距离时别把它
// 一起取消掉——那会让「导出 XLSX 报表」白装一整条 import 管线。
test('格式名不是能力名：方向由动词决定，不由那个词自己决定', () => {
  for (const request of ['导出 Excel 报表', 'Export XLSX reports']) {
    assert.deepEqual(capabilities(request), ['export.xlsx'], request);
  }
  assert.deepEqual(capabilities('支持 Excel 上传导入'), ['import.xlsx']);
  assert.deepEqual(capabilities('表格视图做得像 Excel 一样'), [], '只是被提到，不是一个诉求');
});

// 邻近窗口是「同一个诉求里的两个词」，所以它对每条能力都该是同一个语义，
// 而不是每条各写一个字符数。
test('其余以邻近写成的能力保持原有语义，不被这次改动放宽或收紧', () => {
  assert.ok(capabilities('归档后可下载 PDF 版合同').includes('document.pdf'));
  assert.ok(!capabilities('说明书里有一节讲 PDF 的历史').includes('document.pdf'));
  assert.ok(capabilities('审批通过后发送邮件通知').includes('integration.smtp'));
  assert.ok(capabilities('导出 Excel 报表').includes('export.xlsx'));
  assert.ok(capabilities('无操作 30 分钟自动退出登录').includes('identity.idleExpiry'));
});
