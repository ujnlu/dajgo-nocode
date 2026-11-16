import { chromium } from '/home/ubuntu/lhs/dajago/wt-justice-navigliaccio/no-code/dajgo-nocode/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const URL='http://127.0.0.1:4310/'; const OUT='/tmp/navig-ext'; const out={errors:[]};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.on('console',m=>{if(m.type()==='error')out.errors.push(m.text().slice(0,200))}); page.on('pageerror',e=>out.errors.push(String(e).slice(0,200)));
const apiUrls=new Set(); page.on('request',r=>{ if(/\/api\//.test(r.url())) apiUrls.add(r.method()+' '+r.url().slice(0,260)); });
await page.goto(URL,{waitUntil:'networkidle'}); await page.waitForTimeout(800);
const visDialog=`(()=>{const ds=[...document.querySelectorAll('[role="dialog"]')].filter(d=>{const r=d.getBoundingClientRect(); const cs=getComputedStyle(d); return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none';}); return ds[ds.length-1]||null;})()`;
// missing alt image identity
out.imgAlt=await page.evaluate(()=>[...document.querySelectorAll('img')].filter(i=>!i.getAttribute('alt')||i.getAttribute('alt')==='').map(i=>({alt:i.getAttribute('alt'), src:(i.currentSrc||i.src).slice(0,80), where:(i.closest('section')?.id||i.closest('header,footer,nav')?.tagName||'?'), w:Math.round(i.getBoundingClientRect().width)})));
// specialità: link to full menu
out.specialitaLinks=await page.evaluate(()=>[...document.querySelectorAll('#specialita a')].map(a=>({t:a.innerText.trim(),href:a.getAttribute('href')})));
// LIGHTBOX (visible dialog)
await page.evaluate(()=>document.querySelector('#galleria').scrollIntoView({behavior:'instant'})); await page.waitForTimeout(1200);
await page.locator('#galleria button:has(img)').first().click(); await page.waitForTimeout(900);
out.lightbox=await page.evaluate((vd)=>{const d=eval(vd); if(!d) return {open:false}; const img=d.querySelector('img'); return {open:true, ariaModal:d.getAttribute('aria-modal'), ariaLabel:d.getAttribute('aria-label'), text:d.innerText.replace(/\s+/g,' ').slice(0,160), btns:[...d.querySelectorAll('button')].map(b=>(b.innerText.trim()||b.getAttribute('aria-label')||'').slice(0,30)), img:img?{alt:img.alt,w:Math.round(img.getBoundingClientRect().width),h:Math.round(img.getBoundingClientRect().height)}:null, bodyOverflow:getComputedStyle(document.body).overflow, focusIn:d.contains(document.activeElement), activeEl:(document.activeElement?.getAttribute('aria-label')||document.activeElement?.tagName)};}, visDialog);
await page.screenshot({path:OUT+'/lightbox2.png'});
const t1=await page.evaluate((vd)=>eval(vd)?.innerText.replace(/\s+/g,' ').slice(0,80), visDialog);
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(700); const t2=await page.evaluate((vd)=>eval(vd)?.innerText.replace(/\s+/g,' ').slice(0,80), visDialog);
await page.keyboard.press('Escape'); await page.waitForTimeout(700);
out.lightboxNav={t1,t2, closedAfterEsc: await page.evaluate((vd)=>eval(vd)===null, visDialog), bodyOverflowAfter: await page.evaluate(()=>getComputedStyle(document.body).overflow)};
// FOOTER (the one containing ESPLORA)
out.footer=await page.evaluate(()=>{const f=[...document.querySelectorAll('footer')].find(x=>/ESPLORA/i.test(x.innerText)); if(!f) return null; return {text:f.innerText.replace(/\s+/g,' ').slice(0,700), links:[...f.querySelectorAll('a,button')].map(a=>({t:(a.innerText.trim()||a.getAttribute('aria-label')||'').slice(0,28), href:a.getAttribute('href')})), svgs:f.querySelectorAll('svg').length, imgs:f.querySelectorAll('img').length, cols:getComputedStyle(f.querySelector('.grid')||f).gridTemplateColumns.split(' ').length, hasOrari:/ORARI|Orari/.test(f.innerText), hasCopyright:/©/.test(f.innerText), brandFont:getComputedStyle(f.querySelector('p,span,div')).fontFamily.slice(0,30)};});
await page.evaluate(()=>[...document.querySelectorAll('footer')].find(x=>/ESPLORA/i.test(x.innerText)).scrollIntoView({behavior:'instant'})); await page.waitForTimeout(1200); await page.screenshot({path:OUT+'/sec-footer2.png'});
await page.locator('footer:has-text("ESPLORA") >> text=Privacy Policy').first().click(); await page.waitForTimeout(800);
out.privacyModal=await page.evaluate((vd)=>{const d=eval(vd); return d?{open:true, title:(d.querySelector('h2,h3')?.innerText||'').slice(0,60), len:d.innerText.length, text:d.innerText.replace(/\s+/g,' ').slice(0,220), ariaModal:d.getAttribute('aria-modal'), focusIn:d.contains(document.activeElement)}:{open:false,url:location.href};}, visDialog);
await page.screenshot({path:OUT+'/privacy-modal2.png'}); await page.keyboard.press('Escape'); await page.waitForTimeout(600); out.privacyClosed=await page.evaluate((vd)=>eval(vd)===null, visDialog);
await page.locator('footer:has-text("ESPLORA") >> text=Cookie Policy').first().click(); await page.waitForTimeout(700); out.cookieModal=await page.evaluate((vd)=>{const d=eval(vd); return d?{open:true,title:(d.querySelector('h2,h3')?.innerText||'').slice(0,60),len:d.innerText.length}:{open:false};}, visDialog); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
// reviews page: capture API list url, then try Reservation as guest
await page.goto(URL+'recensioni',{waitUntil:'networkidle'}); await page.waitForTimeout(800);
out.apiUrls=[...apiUrls].filter(u=>!/assets|\.js|\.css/.test(u)).slice(0,12);
fs.writeFileSync(OUT+'/probeD.partial.json',JSON.stringify(out,null,1)); out.guestReservationRead=await page.evaluate(async(urls)=>{const safeDecode=x=>{try{return decodeURIComponent(x)}catch{return x}}; const listUrl=urls.map(u=>u.replace(/^GET |^POST /,'')).find(u=>/Review/.test(safeDecode(u))); if(!listUrl) return {note:'no Review list url found', urls}; const tryUrl=listUrl.replace(/Review/g,'Reservation'); try{const r=await fetch(tryUrl,{credentials:'include'}); const txt=await r.text(); return {tried:tryUrl.slice(0,200), status:r.status, len:txt.length, sample:txt.slice(0,300)};}catch(e){return {err:String(e)}}}, out.apiUrls);
await browser.close();
// MOBILE burger offset
const b2=await chromium.launch({headless:true}); const ctx=await b2.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}); const m=await ctx.newPage();
await m.goto(URL,{waitUntil:'networkidle'}); await m.waitForTimeout(1000);
await m.locator('nav button:has-text("☰")').first().tap(); await m.waitForTimeout(600);
await m.locator('nav button:visible').filter({hasText:/^Chi Siamo$/}).first().tap(); await m.waitForTimeout(1800);
out.mobileBurgerOffset=await m.evaluate(()=>{const s=document.querySelector('#chi-siamo'); const r=s.getBoundingClientRect(); const h2=s.querySelector('h2').getBoundingClientRect(); const nav=[...document.querySelectorAll('nav')].find(n=>getComputedStyle(n).position==='sticky'); return {scrollY, sectionTopInViewport:Math.round(r.top), h2TopInViewport:Math.round(h2.top), stickyNavH:Math.round(nav.getBoundingClientRect().height), h2Visible: h2.top>=nav.getBoundingClientRect().height && h2.top<innerHeight};});
await m.screenshot({path:OUT+'/mob-after-burger-chisiamo.png'});
// same via desktop-size anchor click for comparison at mobile: tap "Specialità" from burger
await m.locator('nav button:has-text("☰")').first().tap(); await m.waitForTimeout(600); await m.locator('nav button:visible').filter({hasText:/^Specialità$/}).first().tap(); await m.waitForTimeout(1800);
out.mobileBurgerOffset2=await m.evaluate(()=>{const s=document.querySelector('#specialita'); const h2=s.querySelector('h2').getBoundingClientRect(); return {scrollY, sectionTopInViewport:Math.round(s.getBoundingClientRect().top), h2TopInViewport:Math.round(h2.top), h2Visible:h2.top>=76&&h2.top<innerHeight};});
await m.screenshot({path:OUT+'/mob-after-burger-specialita.png'});
await b2.close(); fs.writeFileSync(OUT+'/probeD.json',JSON.stringify(out,null,1)); console.log(JSON.stringify(out,null,1));
