import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
const base = 'http://127.0.0.1:4400';
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', args: ['--no-sandbox'] });
const out = {};
// 1. gallery lightbox
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/home`, { waitUntil: 'networkidle' });
  await page.locator('#galeria').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  const thumb = page.locator('[data-record-list="FotoGaleria"] li img').first();
  await thumb.click().catch(() => {});
  await page.waitForTimeout(900);
  out.lightbox = { dialogs: await page.locator('[role="dialog"]').count(), enlarged: await page.locator('[role="dialog"] img, [data-image-enlarged]').count() };
  await page.keyboard.press('Escape');
  // 2. load timing on a cold page
  const t0 = Date.now();
  const fresh = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await fresh.goto(`${base}/home`, { waitUntil: 'load' });
  out.loadMs = Date.now() - t0;
  out.perf = await fresh.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByType('paint').find(p => p.name === 'first-contentful-paint');
    return { domContentLoaded: Math.round(nav?.domContentLoadedEventEnd ?? 0), load: Math.round(nav?.loadEventEnd ?? 0), fcp: Math.round(paint?.startTime ?? 0), transfer: nav?.transferSize ?? 0 };
  });
  await fresh.close();
  await page.close();
}
// 3. contact form failure path
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/contato`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const save = page.locator('[data-action-intent="save"]').first();
  out.contact = { form: await page.locator('form').count(), saveVisible: await save.isVisible().catch(() => false) };
  await save.click().catch(() => {});
  await page.waitForTimeout(900);
  out.contact.invalidAfterEmptySubmit = await page.locator('input:invalid, textarea:invalid, [aria-invalid="true"], [role="alert"]').count();
  // now fill and submit for real
  await page.locator('input[name=nome]').fill('Ana Clara').catch(() => {});
  await page.locator('input[name=telefone]').fill('(21) 98888-1234').catch(() => {});
  await page.locator('input[name=assunto]').fill('Reserva para 6 pessoas').catch(() => {});
  await page.locator('textarea[name=mensagem]').fill('Gostaria de reservar uma mesa para sexta-feira.').catch(() => {});
  await save.click().catch(() => {});
  await page.waitForTimeout(2500);
  out.contact.afterSubmitToast = await page.locator('[role="status"], [data-sonner-toast], [role="alert"]').allInnerTexts().catch(() => []);
  await page.close();
}
// 4. links: whatsapp + maps hrefs
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/home`, { waitUntil: 'networkidle' });
  out.links = await page.evaluate(() => ({
    whatsapp: [...document.querySelectorAll('a[href*="wa.me"]')].map(a => a.getAttribute('href')),
    tel: [...document.querySelectorAll('a[href^="tel:"]')].map(a => a.getAttribute('href')),
    maps: [...document.querySelectorAll('a[href*="google.com/maps"]')].length,
  }));
  out.title = await page.title();
  out.meta = await page.evaluate(() => ({
    description: document.querySelector('meta[name=description]')?.content?.slice(0, 60),
    keywords: document.querySelector('meta[name=keywords]')?.content?.slice(0, 60),
    lang: document.documentElement.lang,
  }));
  await page.close();
}
await browser.close();
console.log(JSON.stringify(out, null, 1));
