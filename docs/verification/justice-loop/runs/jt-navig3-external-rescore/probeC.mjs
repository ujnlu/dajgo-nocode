import { chromium } from '/home/ubuntu/lhs/dajago/wt-justice-navigliaccio/no-code/dajgo-nocode/node_modules/playwright-core/index.mjs';
const URL='http://127.0.0.1:4310/'; const out={};
const browser=await chromium.launch({headless:true}); const page=await browser.newPage({viewport:{width:1440,height:900}});
await page.goto(URL,{waitUntil:'networkidle'}); await page.waitForTimeout(800); out.urlAfterLoad=page.url();
await page.evaluate(()=>document.querySelector('#specialita').scrollIntoView({behavior:'instant'})); await page.waitForTimeout(1500);
const rd=()=>page.evaluate(()=>{const img=document.querySelector('#specialita img'); let c=img; for(let i=0;i<4;i++){ if(/group/.test(String(c.className))) break; c=c.parentElement;} const cs=getComputedStyle(c), ci=getComputedStyle(img); return {cardCls:String(c.className).slice(0,140), cardTranslate:cs.translate, cardScale:cs.scale, cardShadow:cs.boxShadow.slice(0,50), cardBorder:cs.borderColor, imgScale:ci.scale, imgTranslate:ci.translate, imgTransform:ci.transform, imgCls:String(img.className).slice(0,100)};});
out.hoverBefore=await rd(); const b=await page.locator('#specialita img').first().boundingBox(); await page.mouse.move(b.x+b.width/2,b.y+b.height/2); await page.waitForTimeout(900); out.hoverAfter=await rd();
await page.mouse.move(2,2);
// gallery hover with scale
await page.evaluate(()=>document.querySelector('#galleria').scrollIntoView({behavior:'instant'})); await page.waitForTimeout(1200);
const g=await page.locator('#galleria img').first().boundingBox(); const gr=()=>page.evaluate(()=>{const img=document.querySelector('#galleria img'); return {scale:getComputedStyle(img).scale, transform:getComputedStyle(img).transform, cls:String(img.className).slice(0,120)};}); out.galleryHoverBefore=await gr(); await page.mouse.move(g.x+g.width/2,g.y+g.height/2); await page.waitForTimeout(900); out.galleryHoverAfter=await gr();
// reveal translate property
await page.goto(URL,{waitUntil:'networkidle'}); await page.waitForTimeout(500);
out.revealTranslate=await page.evaluate(async()=>{const s=document.querySelector('#esperienza'); const els=[...s.querySelectorAll('.grid > *')].slice(0,2); const rd=()=>els.map(e=>({op:getComputedStyle(e).opacity, translate:getComputedStyle(e).translate, transform:getComputedStyle(e).transform, cls:String(e.className).slice(0,160)})); const a=rd(); s.scrollIntoView({behavior:'instant'}); await new Promise(r=>setTimeout(r,1500)); return {before:a, after:rd()};});
// hero entrance: reload and sample h1 + hero children classes ASAP via MutationObserver-ish polling
await page.goto('about:blank');
const samples=[]; const t0=Date.now();
page.goto(URL,{waitUntil:'commit'}).catch(()=>{});
for (let i=0;i<40;i++){ await page.waitForTimeout(50); const s=await page.evaluate(()=>{const h=document.querySelector('h1'); if(!h) return null; const p=h.parentElement; return {t:performance.now()|0, h1op:getComputedStyle(h).opacity, h1tr:getComputedStyle(h).translate+'|'+getComputedStyle(h).transform, pop:getComputedStyle(p).opacity, ptr:getComputedStyle(p).translate, pcls:String(p.className).slice(0,120)};}).catch(()=>null); if(s){ samples.push(s); if(samples.length>=6) break; } }
out.heroEntranceSamples=samples;
await browser.close(); console.log(JSON.stringify(out,null,1));
