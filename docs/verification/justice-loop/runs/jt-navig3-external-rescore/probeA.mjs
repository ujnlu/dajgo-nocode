import { chromium } from '/home/ubuntu/lhs/dajago/wt-justice-navigliaccio/no-code/dajgo-nocode/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:4310/';
const OUT = '/tmp/navig-ext';
const out = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], responses4xx5xx: [] };
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' });
const page = await ctx.newPage();
page.on('console', m => { if (m.type()==='error') out.consoleErrors.push(m.text().slice(0,300)); else if (m.type()==='warning') out.consoleWarnings.push(m.text().slice(0,200)); });
page.on('pageerror', e => out.pageErrors.push(String(e).slice(0,300)));
page.on('requestfailed', r => out.failedRequests.push(r.url().slice(0,200)+' :: '+(r.failure()?.errorText||'')));
page.on('response', r => { if (r.status()>=400) out.responses4xx5xx.push(r.status()+' '+r.url().slice(0,200)); });
const t0 = Date.now();
await page.goto(URL, { waitUntil: 'networkidle', timeout: 30000 }).catch(e=>out.gotoError=String(e));
out.loadMs = Date.now()-t0;
await page.waitForTimeout(1500);
out.head = await page.evaluate(() => ({
  title: document.title, lang: document.documentElement.lang,
  description: document.querySelector('meta[name="description"]')?.content||null,
  keywords: document.querySelector('meta[name="keywords"]')?.content||null,
  og: [...document.querySelectorAll('meta[property^="og:"]')].map(m=>m.getAttribute('property')+'='+(m.content||'').slice(0,80)),
  h1: [...document.querySelectorAll('h1')].map(h=>({text:h.innerText.trim().slice(0,120), font:getComputedStyle(h).fontFamily.slice(0,60), size:getComputedStyle(h).fontSize})),
  bodyFont: getComputedStyle(document.body).fontFamily.slice(0,80),
  htmlScrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
  bodyBg: getComputedStyle(document.body).backgroundColor,
  bodyColor: getComputedStyle(document.body).color,
  innerWidth: innerWidth, innerHeight: innerHeight, scrollHeight: document.documentElement.scrollHeight,
}));
// outline
out.outline = await page.evaluate(() => {
  const rect = el => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top+scrollY), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) }; };
  const cs = el => getComputedStyle(el);
  const bars = [...document.querySelectorAll('header, nav, [role="navigation"], [role="banner"]')].map(el => ({
    tag: el.tagName.toLowerCase(), id: el.id||null, cls: (el.className&&String(el.className)).slice(0,120)||null, rect: rect(el),
    position: cs(el).position, bg: cs(el).backgroundColor, bgImage: cs(el).backgroundImage.slice(0,60), zIndex: cs(el).zIndex, backdrop: cs(el).backdropFilter,
    links: [...el.querySelectorAll('a, button')].filter(a=>a.offsetParent!==null || cs(a).position==='fixed').map(a=>({t:(a.innerText||a.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,40), href:a.getAttribute('href'), tag:a.tagName.toLowerCase(), bg:cs(a).backgroundColor, color:cs(a).color, fontSize: cs(a).fontSize, r: rect(a)})).slice(0,40),
    imgs: [...el.querySelectorAll('img, svg')].length,
  }));
  const sections = [...document.querySelectorAll('section, main > div, main > article, footer, [id]')].filter(el => el.getBoundingClientRect().height>80).map(el => ({
    tag: el.tagName.toLowerCase(), id: el.id||null, cls: (el.className&&String(el.className)).slice(0,100)||null, rect: rect(el),
    heading: (el.querySelector('h1,h2,h3')?.innerText||'').trim().slice(0,80),
    imgs: el.querySelectorAll('img').length, iframes: el.querySelectorAll('iframe').length, canvases: el.querySelectorAll('canvas').length,
    buttons: [...el.querySelectorAll('button, a[role="button"], a.btn, a[class*="btn"], a[class*="button"]')].map(b=>(b.innerText||'').trim().replace(/\s+/g,' ').slice(0,40)).filter(Boolean).slice(0,12),
    textLen: (el.innerText||'').length,
    bg: cs(el).backgroundColor, bgImage: cs(el).backgroundImage.slice(0,80), columnCount: cs(el).columnCount,
  }));
  // dedupe nested: keep those with tag section/footer or unique ids
  return { bars, sections: sections.filter((s,i,a)=>a.findIndex(x=>x.rect.top===s.rect.top&&x.rect.h===s.rect.h)===i).slice(0,60) };
});
// text presence
const needles = {
  heroTitle: 'Il sapore autentico della Toscana',
  heroSub: 'Tradizione, carne selezionata e sapori autentici nel cuore di Binasco.',
  btnPrenotaTavolo: 'Prenota un Tavolo', btnScopri: 'Scopri il Menù',
  aboutText: 'Ogni piatto racconta una storia fatta di tradizione, passione e materie prime selezionate. Il Navigliaccio porta in tavola il meglio della cucina toscana, con particolare attenzione alle carni pregiate e ai sapori autentici.',
  exp1: 'Carni selezionate', exp1d: 'Solo tagli di qualità superiore', exp2: 'Tradizione Toscana', exp2d: 'Ricette autentiche', exp3: 'Cantina selezionata', exp3d: 'Vini toscani accuratamente scelti',
  sp1:'Fiorentina', sp2:'Tagliata con Lardo', sp3:'Stinco di Maiale', sp4:'Salumi Toscani', sp5:'Crostini Toscani', sp6:'Morellino di Scansano', sp7:'Babà', sp8:'Cantucci con Vin Santo',
  ctaTitle: 'Prenota la tua esperienza Toscana', ctaBtn: 'Prenota Ora',
  addr: 'Via Giuseppe Garibaldi 5', cap: '20082 Binasco', phone: '02 9009 6162', site: 'ilnavigliaccio.com',
  rating46: '4,6', rating46b: '4.6', reviews390: '390',
  rev1: 'Bellissima serata con amici', rev2: 'Locale top, carne buonissima', rev3: 'Ottima qualità, antipasto grandioso',
  privacy: 'Privacy', cookie: 'Cookie', copyright: '©',
  gal1:'Piatti', gal2:'Carne', gal3:'Sala', gal4:'Vini', gal5:'Dolci', gal6:'Atmosfera',
  menu1:'Antipasti', menu2:'Primi', menu3:'Carni', menu4:'Dolci',
  m1:'Antipasto Toscano', m2:'Crostini ai Fegatini',
};
out.textPresence = await page.evaluate((needles) => { const t = document.body.innerText; const r = {}; for (const [k,v] of Object.entries(needles)) r[k] = t.includes(v); r._prices = (t.match(/€\s?\d+|\d+\s?€|\bEUR\b/g)||[]).slice(0,10); r._len=t.length; return r; }, needles);
// nav bg at scroll positions
const navProbe = async (y) => { await page.evaluate(y=>scrollTo(0,y), y); await page.waitForTimeout(600); return page.evaluate(() => [...document.querySelectorAll('header, nav')].map(el=>{const cs=getComputedStyle(el); const r=el.getBoundingClientRect(); return {tag:el.tagName.toLowerCase(), id:el.id||null, top:Math.round(r.top), h:Math.round(r.height), pos:cs.position, bg:cs.backgroundColor, bgImg:cs.backgroundImage.slice(0,50), shadow:cs.boxShadow.slice(0,40), backdrop:cs.backdropFilter, opacity:cs.opacity, transition: cs.transition.slice(0,80)}})); };
out.navAt0 = await navProbe(0);
await page.screenshot({ path: OUT+'/desk-top.png' });
out.navAt600 = await navProbe(600);
await page.screenshot({ path: OUT+'/desk-scrolled600.png' });
out.navAt1500 = await navProbe(1500);
// parallax: hero background element transform at 0 vs 400
out.parallax = await page.evaluate(async () => {
  const cands = [...document.querySelectorAll('section:first-of-type *, [class*="hero"] *, header ~ * *')].filter(el => { const cs=getComputedStyle(el); return (cs.backgroundImage!=='none' || el.tagName==='IMG') && el.getBoundingClientRect().height>300; }).slice(0,3);
  const read = () => cands.map(el=>({tag:el.tagName, cls:String(el.className).slice(0,60), transform:getComputedStyle(el).transform, bgImg:getComputedStyle(el).backgroundImage.slice(0,60), src:(el.currentSrc||'').slice(0,80)}));
  scrollTo(0,0); await new Promise(r=>setTimeout(r,300)); const a = read();
  scrollTo(0,400); await new Promise(r=>setTimeout(r,300)); const b = read();
  scrollTo(0,0); return { at0: a, at400: b };
});
// hero geometry / overlay
out.hero = await page.evaluate(() => {
  const h1 = document.querySelector('h1'); if (!h1) return null;
  let sec = h1.closest('section') || h1.parentElement; while (sec && sec.getBoundingClientRect().height < innerHeight*0.6 && sec.parentElement && sec.parentElement!==document.body) sec = sec.parentElement;
  const r = sec.getBoundingClientRect();
  const layers = [...sec.querySelectorAll('*')].filter(el=>{const cs=getComputedStyle(el); const rr=el.getBoundingClientRect(); return rr.height>innerHeight*0.5 && (cs.backgroundImage!=='none' || (el.tagName==='IMG'));}).map(el=>({tag:el.tagName, cls:String(el.className).slice(0,80), bgImg:getComputedStyle(el).backgroundImage.slice(0,100), src:(el.currentSrc||'').slice(0,100), opacity:getComputedStyle(el).opacity, pos:getComputedStyle(el).position}));
  const btns = [...sec.querySelectorAll('a,button')].map(b=>({t:(b.innerText||'').trim().replace(/\s+/g,' ').slice(0,40), href:b.getAttribute('href'), bg:getComputedStyle(b).backgroundColor, color:getComputedStyle(b).color, r:(()=>{const q=b.getBoundingClientRect();return {w:Math.round(q.width),h:Math.round(q.height)}})()}));
  const anim = [...sec.querySelectorAll('*')].filter(el=>{const cs=getComputedStyle(el); return cs.animationName!=='none';}).map(el=>({tag:el.tagName, cls:String(el.className).slice(0,60), animation:getComputedStyle(el).animationName, dur:getComputedStyle(el).animationDuration, iter:getComputedStyle(el).animationIterationCount})).slice(0,10);
  return { secTag: sec.tagName, cls: String(sec.className).slice(0,120), h: Math.round(r.height), innerH: innerHeight, minH: getComputedStyle(sec).minHeight, layers, h1: h1.innerText.trim(), h1font: getComputedStyle(h1).fontFamily.slice(0,50), h1size: getComputedStyle(h1).fontSize, sub: (h1.nextElementSibling?.innerText||'').trim().slice(0,160), btns, anim };
});
// images alt
out.images = await page.evaluate(() => { const imgs=[...document.querySelectorAll('img')]; return { total: imgs.length, noAlt: imgs.filter(i=>!i.getAttribute('alt')).length, emptyAlt: imgs.filter(i=>i.getAttribute('alt')==='').length, lazy: imgs.filter(i=>i.loading==='lazy').length, broken: imgs.filter(i=>i.complete && i.naturalWidth===0).length, sample: imgs.slice(0,5).map(i=>(i.currentSrc||i.src||'').slice(0,100)) }; });
await page.evaluate(() => scrollTo(0,0));
await page.screenshot({ path: OUT+'/desk-full.png', fullPage: true });
// multi-viewport overflow
out.overflow = {};
for (const w of [1920,1366,1024,768,390,375,320]) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.waitForTimeout(500);
  out.overflow[w] = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: innerWidth, bodyScrollW: document.body.scrollWidth, overflowX: getComputedStyle(document.documentElement).overflowX+'/'+getComputedStyle(document.body).overflowX, wideEls: [...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect(); return r.right>innerWidth+2 && r.width>50 && getComputedStyle(el).position!=='fixed';}).slice(0,5).map(el=>el.tagName+'.'+String(el.className).slice(0,40)+' right='+Math.round(el.getBoundingClientRect().right)) }));
}
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.evaluate(() => scrollTo(0,0));
await page.screenshot({ path: OUT+'/mob-top.png' });
out.mobileNav = await page.evaluate(() => [...document.querySelectorAll('header, nav')].map(el=>({tag:el.tagName.toLowerCase(), id:el.id, visibleLinks:[...el.querySelectorAll('a,button')].filter(a=>{const r=a.getBoundingClientRect(); return r.width>0&&r.height>0;}).map(a=>({t:(a.innerText||a.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,30), w:Math.round(a.getBoundingClientRect().width), h:Math.round(a.getBoundingClientRect().height)}))})));
await page.screenshot({ path: OUT+'/mob-full.png', fullPage: true });
await browser.close();
fs.writeFileSync(OUT+'/probeA.json', JSON.stringify(out,null,1));
console.log(JSON.stringify(out,null,1));
