// 四个评测角色落地、租户隔离、地图、遥测表、模拟 ChirpStack 包→逃逸警报。用法：node probe-roles.mjs http://127.0.0.1:4351
import { loadChromium, executablePath } from '../../../../../no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U = process.argv[2]; const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const chromium = await loadChromium(); const browser = await chromium.launch({ headless: true, executablePath: await executablePath() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR' }); const page = await ctx.newPage(); page.setDefaultTimeout(20000);
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) log(`HTTP ${r.status()} ${r.url().slice(-60)} ${(await r.text().catch(() => '')).slice(0, 120)}`); });
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
const rows = async () => page.evaluate(() => document.querySelectorAll('table tbody tr').length);
async function login(n) { await ctx.clearCookies(); await page.goto(`${U}/login`, { waitUntil: 'domcontentloaded' }); await page.fill('input[name="identifier"], input[type="text"], input[type="email"]', `eval.role${n}@example.test`); await page.fill('input[type="password"]', 'EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(2500); log(`role${n} landing ${page.url()} switcher=${await txt('[data-role-switcher]')}`); }
try {
  await login(1);
  log(`nav ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.textContent.trim()).slice(0, 18)))}`);
  await page.goto(`${U}/mapa`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3500);
  log(`map: canvas=${await page.evaluate(() => document.querySelectorAll('main canvas').length)} markers=${await page.evaluate(() => document.querySelectorAll('main [data-record-id]').length)} text=${(await txt('main')).slice(0, 160)}`);
  await page.goto(`${U}/telemetria`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500);
  log(`telemetria rows(superadmin) ${await rows()} head ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table thead th')].map(t => t.innerText.trim()).slice(0, 20)))}`);
  log(`telemetria first ${(await page.locator('table tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
  await page.goto(`${U}/racas`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`racas rows ${await rows()} create=${await page.locator('main [data-business-action="create"]').count()}`);
  await page.goto(`${U}/usuarios`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`usuarios rows ${await rows()} first ${(await page.locator('table tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 140)}`);
  await page.goto(`${U}/dispositivos`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500);
  const sim = page.locator('table tbody tr', { hasText: 'A1B2C3D4E5F60001' }).first().locator('button', { hasText: 'Simular pacote' }).first(); log(`simular btn ${await sim.count()}`);
  if (await sim.count()) { await sim.click(); await page.waitForTimeout(2000); }
  await page.goto(`${U}/telemetria`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`telemetria rows after sim ${await rows()}`);
  await login(2); await page.goto(`${U}/dispositivos`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`dispositivos rows(produtor) ${await rows()} ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map(r => r.querySelectorAll('td')[2]?.innerText.trim())))}`);
  await page.goto(`${U}/telemetria`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`telemetria rows(produtor) ${await rows()}`);
  await page.goto(`${U}/animais`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`animais rows(produtor) ${await rows()}`);
  await page.goto(`${U}/financeiro`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`financeiro rows(produtor) ${await rows()}`);
  await page.goto(`${U}/produtores`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`produtores rows(produtor) ${await rows()}`);
  await login(3); await page.goto(`${U}/alertas`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`alertas cards(master) ${await page.evaluate(() => document.querySelectorAll('main [data-record-id]').length)}`);
  await page.goto(`${U}/financeiro`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200); log(`financeiro(master): ${(await txt('main')).slice(0, 80)}`);
  await login(4); await page.goto(`${U}/telemetria`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); log(`telemetria rows(operador) ${await rows()}`);
} catch (e) { log(`ERROR ${e.message.slice(0, 200)}`); }
await browser.close();
