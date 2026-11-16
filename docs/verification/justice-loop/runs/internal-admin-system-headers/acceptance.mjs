import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:4407';
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const out = {};
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 120)));
await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
await page.locator('input[name=identifier]').fill('eval.admin@verdent.local');
await page.locator('input[name=passcode]').fill('EvalOnly!2026');
await page.locator('button[type=submit]').first().click();
await page.waitForTimeout(3500);

// D1.4/5/6 批量录入入口
await page.goto(`${base}/purchases`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1800);
out.importControls = await page.evaluate(() => ({
  buttons: [...document.querySelectorAll('button, a')].map(b => b.innerText.trim()).filter(t => /导入|上传|excel|csv|图片|批量/i.test(t)).slice(0, 8),
  fileInputs: document.querySelectorAll('input[type=file]').length,
}));

// D1.3 编辑在职人数 → 刷新仍在
await page.goto(`${base}/monthly-expense`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1800);
const editBtn = page.locator('button[aria-label^="编辑"]').first();
out.hasEdit = await editBtn.count() > 0;
if (out.hasEdit) {
  await editBtn.click();
  await page.waitForTimeout(1200);
  const field = page.locator('input[name=headcount]');
  const before = await field.inputValue().catch(() => null);
  const next = String(Number(before || 0) + 3);
  await field.fill(next);
  await page.locator('[data-action-intent="save"]').first().click();
  await page.waitForTimeout(2200);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const shown = await page.locator('main').innerText();
  out.headcountEdit = { before, next, persisted: shown.includes(next) };
}

// D1.10 设备状态
await page.goto(`${base}/equipment-roster`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1800);
out.assetTransitions = await page.locator('button').evaluateAll(b => b.map(x => x.innerText.trim()).filter(t => /报修|归还|修复|报废|派发/.test(t)).slice(0, 6));

// D1.15/16 合同审批：先在看板上找推进按钮
await page.goto(`${base}/contract-list`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1800);
out.contractTransitions = await page.locator('button').evaluateAll(b => b.map(x => x.innerText.trim()).filter(t => /提交法务|法务通过|业务确认|财务完成|退回|重新提交/.test(t)).slice(0, 8));
const advance = page.locator('button', { hasText: '提交法务' }).first();
if (await advance.count() > 0) {
  const rowText = await page.locator('[data-record-id]').first().innerText().catch(() => '');
  await advance.click();
  await page.waitForTimeout(1500);
  const accept = page.locator('[data-confirm-accept]');
  if (await accept.count() > 0) { await accept.click(); await page.waitForTimeout(2000); }
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  out.contractAdvanced = { before: rowText.slice(0, 40), nowShows: (await page.locator('main').innerText()).includes('法务审核') };
}

// D4.1 审计
out.auditPaths = {};
for (const path of ['/audit', '/activity', '/trash']) {
  const res = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' }).catch(() => null);
  out.auditPaths[path] = res ? res.status() : 'error';
}
await page.goto(`${base}/contract-list`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const detail = page.locator('button[aria-label^="查看"]').first();
if (await detail.count() > 0) {
  await detail.click(); await page.waitForTimeout(1800);
  const text = await page.locator('[data-record-detail]').innerText().catch(() => '');
  out.detailHasTrail = /记录|更新|历史|操作|创建/.test(text);
  out.detailSample = text.slice(0, 200).replace(/\n+/g, ' | ');
  await page.keyboard.press('Escape');
}
out.errors = errors;
await browser.close();
console.log(JSON.stringify(out, null, 1));
