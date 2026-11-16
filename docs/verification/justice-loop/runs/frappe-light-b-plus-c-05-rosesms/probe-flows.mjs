// 管理员：创建用户+定义额度（余额超额被拒）、发送短信；用户：编写区计费/确认/发送、余额显示、只见本人。用法：node probe-flows.mjs http://127.0.0.1:4352
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 140)}`); });
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast],[role="status"],[role="alert"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 100)).slice(0, 3));
async function login(id) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', id); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`${id} landing ${page.url()} switcher=${await txt('[data-role-switcher]')}`); }
try {
  await login('eval.role1@example.test');
  log(`nav ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim()).slice(0, 12)))}`);
  await page.goto(`${U}/users`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`users rows ${await rows()} head ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table thead th')].map(t => t.innerText.trim())))}`);
  // 场景1：创建用户，余额超过额度应被拒；改回后成功
  await page.locator('main [data-business-action="create"]').first().click(); await page.waitForTimeout(800); const d = page.locator('[role="dialog"]').last();
  log(`create fields ${JSON.stringify(await d.evaluate(x => [...x.querySelectorAll('[id^=field-]')].map(e => e.id)))}`);
  await d.locator('#field-name').fill('探针用户'); await d.locator('#field-phone').fill('905426772513'); await d.locator('#field-creditLimit').fill('100'); await d.locator('#field-balance').fill('150');
  await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1500); log(`over-limit toasts ${JSON.stringify(await toasts())} dialogOpen=${await page.locator('[role="dialog"]').count()}`);
  await d.locator('#field-balance').fill('80'); await d.locator('button[type="submit"]').first().click(); await page.waitForTimeout(1500); log(`fixed toasts ${JSON.stringify(await toasts())}`);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`probe user row ${(await page.locator('table tbody tr', { hasText: '探针用户' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 200)}`);
  const topup = page.locator('table tbody tr', { hasText: '探针用户' }).first().locator('button', { hasText: '充值 100' }).first(); log(`topup btn ${await topup.count()}`);
  if (await topup.count()) { await topup.click(); await page.waitForTimeout(1500); log(`topup toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`after topup ${(await page.locator('table tbody tr', { hasText: '探针用户' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 160)}`); }
  // 场景3：管理员发送短信
  await page.goto(`${U}/send`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`send fields ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('main [id^=field-]')].map(e => e.id)))}`);
  await page.locator('main #field-sender').click(); await page.waitForTimeout(500); await page.locator('[role="option"]:visible', { hasText: '张伟' }).first().click(); await page.waitForTimeout(300);
  await page.locator('main #field-recipient').fill('905426772513'); await page.locator('main #field-content').fill('RoseSMS admin test message ' + 'x'.repeat(150));
  await page.locator('main button[type="submit"]').first().click(); await page.waitForTimeout(1800); log(`send toasts ${JSON.stringify(await toasts())}`);
  await page.goto(`${U}/messages`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`messages rows ${await rows()} newest ${(await page.locator('table tbody tr', { hasText: 'admin test' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 240)}`);
  const row = page.locator('table tbody tr', { hasText: 'admin test' }).first(); const sendBtn = row.locator('button', { hasText: '确认并发送' }).first(); log(`confirm-send btn ${await sendBtn.count()}`);
  if (await sendBtn.count()) { await sendBtn.click(); await page.waitForTimeout(900); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) await acc.first().click(); await page.waitForTimeout(1800); log(`unconfirmed send toasts ${JSON.stringify(await toasts())}`); }
  const ready = page.locator('table tbody tr', { hasText: '伊斯坦布尔' }).first(); log(`confirmed-pending row buttons ${JSON.stringify(await ready.locator('button').allInnerTexts().catch(() => []))}`);
  const go = ready.locator('button', { hasText: /发送/ }).first(); if (await go.count()) { await go.click(); await page.waitForTimeout(900); log(`send dialog ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"],[role="dialog"]')].map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 160))))} accept=${await page.locator('[data-confirm-accept]').count()}`); const acc = page.locator('[data-confirm-accept]'); if (await acc.count()) await acc.first().click(); await page.waitForTimeout(1800); log(`sent toasts ${JSON.stringify(await toasts())}`); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`after send row ${(await page.locator('table tbody tr', { hasText: '伊斯坦布尔' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 200)}`); }
  await page.goto(`${U}/users`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`王强 after send ${(await page.locator('table tbody tr', { hasText: '王强' }).first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 140)}`);
  // 用户：只见本人，余额显示
  await login('eval.user@example.test');
  log(`user dashboard: ${(await txt('main')).slice(0, 200)}`);
  await page.goto(`${U}/messages`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`user messages rows ${await rows()} senders ${JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim()))]))}`);
  await page.goto(`${U}/users`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`user users page: rows ${await rows()} ${(await txt('main')).slice(0, 80)}`);
  await page.goto(`${U}/panel`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`user panel: ${(await txt('main')).slice(0, 220)}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
