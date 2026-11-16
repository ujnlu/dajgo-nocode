import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-budgetr2/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2]; const OUT='/home/ubuntu/lhs/dajago/justice-apps/budget-r2/probe'; fs.mkdirSync(OUT,{recursive:true});
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true,executablePath:await executablePath()});
const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'pt-BR'}); const page=await ctx.newPage();
const errors=[]; page.on('pageerror',e=>errors.push('pageerror:'+String(e.message).slice(0,140))); page.on('console',m=>{ if(m.type()==='error') errors.push('console:'+m.text().slice(0,140)); }); page.on('response',r=>{ if(r.status()===403||r.status()>=500) errors.push(r.status()+' '+r.url().replace(U,'').slice(0,100)); });
const note=(k,v)=>console.log(k,'::',String(JSON.stringify(v)).slice(0,700)); const T=Date.now().toString(36).slice(-4).toUpperCase();
async function login(id){ await ctx.clearCookies(); await page.goto(U+'/login',{waitUntil:'networkidle'}); await page.fill('input[name="identifier"]',id); await page.fill('input[name="passcode"]','EvalOnly!2026'); await page.click('button[type="submit"]'); await page.waitForTimeout(1800); await page.waitForSelector('main h1, main h2',{timeout:15000}).catch(()=>{}); await page.waitForTimeout(500); return {url:page.url().replace(U,''),h:await page.evaluate(()=>document.querySelector('main h1,main h2,h1')?.textContent?.trim())}; }
const nav=()=>page.evaluate(()=>[...document.querySelectorAll('nav a, aside a')].map(a=>a.textContent.replace(/\s+/g,' ').trim()).filter(Boolean));
async function visit(p){ await page.goto(U+p,{waitUntil:'networkidle'}); await page.waitForTimeout(1200); return {url:page.url().replace(U,''),rows:await page.evaluate(()=>document.querySelectorAll('tbody tr').length),h:await page.evaluate(()=>document.querySelector('main h1,main h2,h1')?.textContent?.trim()),text:await page.evaluate(()=>document.querySelector('main')?.innerText.replace(/\s+/g,' ').slice(0,300))}; }
async function pick(field,text){ const trig=page.locator('form #field-'+field+', form button[name="'+field+'"]').first(); await trig.click(); await page.waitForTimeout(500); const direct=page.locator('[role="option"]:has-text("'+text+'")').first(); if(await direct.count()){ await direct.click(); await page.waitForTimeout(300); return 'direct:'+text; } await page.keyboard.press('Escape'); return 'nopick:'+text; }
async function feedback(){ await page.waitForTimeout(1200); return page.evaluate(()=>[...document.querySelectorAll('[role="status"],[role="alert"],[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').trim()).filter(Boolean).slice(0,3)); }
async function rowOf(text){ return page.evaluate((t)=>{ const tr=[...document.querySelectorAll('tbody tr')].find(r=>r.innerText.includes(t)); return tr?{text:tr.innerText.replace(/\s+/g,' ').slice(0,300),buttons:[...tr.querySelectorAll('button')].map(b=>b.textContent.trim()+'|'+(b.getAttribute('data-business-action')||'')).filter(Boolean)}:null; },text); }
async function submit(){ await page.locator('form button[type="submit"]').first().click(); return feedback(); }
async function press(rowText,sel){ const row=page.locator('tbody tr',{hasText:rowText}).first(); const b=row.locator(sel).first(); if(!(await b.count())) return {pressed:false,buttons:(await rowOf(rowText))?.buttons}; await b.click(); await page.waitForTimeout(700); if(await page.locator('[data-confirm-accept]').count()) await page.click('[data-confirm-accept]'); const fb=await feedback(); await page.reload({waitUntil:'networkidle'}); await page.waitForTimeout(900); return {pressed:true,fb,row:await rowOf(rowText)}; }
const shot=(n)=>page.screenshot({path:`${OUT}/${n}.png`});
const rowsText=()=>page.evaluate(()=>[...document.querySelectorAll('tbody tr')].slice(0,6).map(r=>r.innerText.replace(/\s+/g,' ').slice(0,150)));
const cards=()=>page.evaluate(()=>({metrics:[...document.querySelectorAll('main .text-3xl, main .text-2xl')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,26)).slice(0,8), charts:document.querySelectorAll('main .recharts-wrapper').length, h:document.querySelector('main h1,main h2')?.innerText}));
async function fillForm(values){ for(const [k,v] of Object.entries(values)){ const inp=page.locator(`form input[name="${k}"], form textarea[name="${k}"]`).first(); if(await inp.count()){ await inp.fill(String(v)); continue; } try{ await pick(k,String(v)); }catch{} } }
note('b.login', await login('eval.owner@budget.example.test')); note('b.nav', await nav()); note('b.dashboard', await cards()); await shot('b-dashboard');
note('b.calendar', await visit('/calendar')); note('b.cal.cells', await page.evaluate(()=>{const cells=[...document.querySelectorAll('main [role="gridcell"], main td')].map(c=>c.innerText.replace(/\s+/g,' ').trim()).filter(Boolean); return {count:cells.length, withBills:cells.filter(c=>/\$|Rent|Hydro|Visa|Groceries/.test(c)).length, sample:cells.filter(c=>/\$|Rent|Hydro/.test(c)).slice(0,3)};})); await shot('b-calendar');
note('b.bills', await visit('/bills')); note('b.bills.order', await page.evaluate(()=>[...document.querySelectorAll('tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,60)).slice(0,6)));
note('b.tick', await press('Hydro','[data-business-action="tick-bill"]'));
note('b.bills.after', await (async()=>{ await visit('/bills'); return rowOf('Hydro'); })());
note('b.newbill', await visit('/bill-form')); await fillForm({name:'QA bill '+T, expectedAmount:'99', dueDate:'2026-09-02', reminderDays:'2'}); note('b.freq', await pick('frequency','Evry 2nd.Wed')); note('b.cat', await pick('category','Utilities')); note('b.bill.submit', await submit());
note('b.bills.order2', await (async()=>{ await visit('/bills'); return page.evaluate(()=>[...document.querySelectorAll('tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,50)).slice(0,4)); })());
note('b.reminders', await visit('/reminders')); note('b.rem.rows', await rowsText());
note('b.remform', await visit('/reminder-form')); await fillForm({name:'QA reminder '+T, expectedAmount:'55', dueDate:'2026-09-19', reminderDays:'3'}); note('b.rem.freq', await pick('frequency','Monthly')); note('b.rem.submit', await submit());
note('b.tx', await visit('/transactions')); note('b.tx.rows', await rowsText());
note('b.txform', await visit('/transaction-form')); await fillForm({title:'QA overspend '+T, amount:'400', date:'2026-09-06'}); note('b.tx.kind', await pick('kind','Expense')); note('b.tx.bill', await pick('plannedBill','Groceries budget')); note('b.tx.submit', await submit());
note('b.bills.overspent', await (async()=>{ await visit('/bills'); return rowOf('Groceries budget'); })());
note('b.alerts', await visit('/alerts')); note('b.alerts.rows', await rowsText());
note('b.daydetail', await visit('/day-detail')); note('b.day.rows', await rowsText());
note('b.charts', await visit('/spend-charts')); note('b.charts.cards', await cards()); await shot('b-charts');
note('b.settings', await visit('/settings')); note('b.set.rows', await rowsText());
note('b.smtp', await press('Household','[data-business-action="test-smtp"]')); note('b.reset', await press('Household','[data-business-action="reset-ticks"]'));
note('b.bills.reset', await (async()=>{ await visit('/bills'); return page.evaluate(()=>[...document.querySelectorAll('tbody tr')].filter(r=>/Paid|已付/.test(r.innerText)).length); })());
note('b.categories', await visit('/categories')); note('b.accounts', await visit('/accounts')); note('b.liabilities', await visit('/liabilities')); note('b.income', await visit('/income'));
await page.setViewportSize({width:390,height:844}); await visit('/calendar'); await shot('m-calendar'); await visit('/bills'); await shot('m-bills');
note('errors', errors.slice(0,10)); await browser.close();
