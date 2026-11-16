import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:4400/';
const out = process.argv[3] ?? '/tmp/garota';
const browser = await chromium.launch({ executablePath: '/home/ubuntu/.cache/ms-playwright/chromium-1187/chrome-linux/chrome', args: ['--no-sandbox'] });
const report = {};
for (const [name, width, height] of [['desktop', 1440, 900], ['tablet', 834, 1112], ['mobile', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => errors.push('goto: ' + e.message));
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 90)); }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}-${name}.png`, fullPage: name === 'desktop' });
  report[name] = {
    errors,
    boundary: await page.locator('[data-error-boundary]').count(),
    sections: await page.locator('section[id]').evaluateAll(nodes => nodes.map(n => n.id)),
    galleryCards: await page.locator('[data-record-list="FotoGaleria"] li').count(),
    testimonials: await page.locator('[data-record-list="Depoimento"] li').count(),
    stars: await page.locator('[data-record-list="Depoimento"] [role="img"]').first().getAttribute('aria-label').catch(() => null),
    whatsappFloat: await page.locator('[data-whatsapp-float]').isVisible().catch(() => false),
    maps: await page.locator('iframe[src*="google.com/maps"]').count(),
    h1: await page.locator('h1').first().innerText().catch(() => null),
    overflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    stampText: await page.locator('text=Especial de Sexta-feira').first().isVisible().catch(() => false),
    revealed: await page.locator('[data-revealed="true"]').count(),
    imagesBroken: await page.evaluate(() => [...document.images].filter(i => i.complete && i.naturalWidth === 0).length),
    imagesTotal: await page.evaluate(() => document.images.length),
  };
  if (name === 'desktop') {
    report.floatOverlap = await page.evaluate(() => {
      const el = document.querySelector('[data-whatsapp-float]');
      if (!el) return 'absent';
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === el || el.contains(hit) ? 'clickable' : `covered by ${hit?.tagName}.${hit?.className}`.slice(0, 90);
    });
  }
  await page.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
