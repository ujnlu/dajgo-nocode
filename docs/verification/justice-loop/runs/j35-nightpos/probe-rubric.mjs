import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-nightpos/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/nightpos/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,420));}; const errs=[]; const consoleErrs=[]; const net=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'zh-CN'}); const p=await c.newPage();
  p.on('pageerror',e=>errs.push(String(e).slice(0,160))); p.on('console',m=>{ if(m.type()==='error') consoleErrs.push(m.text().slice(0,160)); });
  p.on('response',r=>{ if(r.url().includes('/api/')) net.push(r.status()+' '+r.url().replace(U,'').slice(0,80)); }); return {c,p}; }
async function login(p,id,pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1500); return p.url().replace(U,''); }
const go=async(p,path,ms=900)=>{ await p.goto(U+path,{waitUntil:'networkidle'}); await p.waitForTimeout(ms); };
const text=p=>p.evaluate(()=>document.querySelector('main')?.innerText.replace(/\s+/g,' ')||'');
const rows=p=>p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,170)));
const toasts=p=>p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,200)));
const dialogs=p=>p.evaluate(()=>[...document.querySelectorAll('[role="dialog"]')].map(d=>d.innerText.replace(/\s+/g,' ').slice(-260)));
const buttons=async(loc)=>loc.locator('button').evaluateAll(bs=>bs.map(b=>b.textContent.trim()).filter(Boolean));
async function press(p,rowText,label){ const r=p.locator(`table tbody tr:has-text("${rowText}")`).first(); const b=r.locator(`button:has-text("${label}")`).first(); if(!await b.count()) return {found:false, btns:await buttons(r)}; net.length=0; await b.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1600); const dl=await dialogs(p); if(dl.length>1){ await p.keyboard.press('Escape'); await p.waitForTimeout(400); } return {found:true, net:net.filter(n=>/transition|create|update/.test(n)).slice(0,3), toasts:await toasts(p), dialogs:dl.slice(1), row:(await rows(p)).find(t=>t.includes(rowText))}; }
async function openCreate(p){ const b=p.locator('main button[data-business-action="create"]').first(); if(!await b.count()) return false; await b.click(); await p.waitForTimeout(700); return true; }
async function pick(p,value){ const byValue=p.locator(`[role="dialog"] select:has(option[value="${value}"])`).first(); if(await byValue.count()){ await byValue.selectOption(value); return 'v'; } const byText=p.locator(`[role="dialog"] select:has(option:has-text("${value}"))`).first(); if(await byText.count()){ const label=await byText.locator(`option:has-text("${value}")`).first().textContent(); await byText.selectOption({label}); return 't'; } return 'none'; }
async function save(p){ net.length=0; await p.locator('[role="dialog"] button:has-text("保存")').last().click(); await p.waitForTimeout(1500); const dl=await dialogs(p); const out={net:net.slice(0,3), toasts:await toasts(p), dialogs:dl.slice(1)}; if(dl.length>1){ await p.keyboard.press('Escape'); await p.waitForTimeout(400); } return out; }
const ACC={platform:'eval.platform@nightpos.example.test',merchant:'eval.merchant@nightpos.example.test',region:'eval.region@nightpos.example.test',storeadmin:'eval.storeadmin@nightpos.example.test',staff:'eval.staff@nightpos.example.test'};
for (const [role,id] of Object.entries(ACC)) { const {c,p}=await ctx(); const landed=await login(p,id); note('login.'+role,{landed, nav:await p.evaluate(()=>[...document.querySelectorAll('nav a, aside a')].map(a=>a.textContent.trim()).filter(Boolean).slice(0,30))}); await p.screenshot({path:OUT+`/landing-${role}.png`}); await c.close(); }
{ const {c,p}=await ctx(); await login(p,ACC.staff);
  await go(p,'/pos/floor'); note('staff.floor',(await text(p)).slice(0,400)); await p.screenshot({path:OUT+'/floor.png'});
  await go(p,'/pos/orders'); note('staff.open-orders',{rows:await rows(p)});
  // open a table: VIP-2 六本木店 (free)
  if(await openCreate(p)){ await pick(p,'六本木店'); const t=await pick(p,'VIP-2'); await p.fill('[role="dialog"] input[name="guests"]','3').catch(()=>{}); note('staff.open.pick',{t}); note('staff.open.table', await save(p)); }
  note('staff.orders.after',{rows:(await rows(p)).filter(t=>/VIP-2/.test(t))});
  // duplicate open on the same table → refused
  if(await openCreate(p)){ await pick(p,'六本木店'); await pick(p,'VIP-2'); await p.fill('[role="dialog"] input[name="guests"]','2').catch(()=>{}); note('staff.open.duplicate', await save(p)); }
  await go(p,'/pos/floor'); note('staff.floor.after',{vip2:(await text(p)).includes('VIP-2')});
  // submit a line to the new order
  await go(p,'/pos/lines'); if(await openCreate(p)){ const o=(await p.evaluate(()=>[...document.querySelectorAll('[role="dialog"] select option')].map(o=>o.textContent.trim()).filter(t=>/^ORD-/.test(t)))); note('staff.line.orders',o.slice(0,6)); const newest=o.sort().at(-1); if(newest) await pick(p,newest); await pick(p,'威士忌 山崎12年'); await p.fill('[role="dialog"] input[name="quantity"]','20').catch(()=>{}); note('staff.line.insufficient', await save(p)); }
  if(await openCreate(p)){ const o=(await p.evaluate(()=>[...document.querySelectorAll('[role="dialog"] select option')].map(o=>o.textContent.trim()).filter(t=>/^ORD-/.test(t)))); const newest=o.sort().at(-1); if(newest) await pick(p,newest); await pick(p,'威士忌 山崎12年'); await p.fill('[role="dialog"] input[name="quantity"]','1').catch(()=>{}); note('staff.line.ok', await save(p)); }
  await go(p,'/store/products'); note('staff.stock.after',{rows:(await rows(p)).filter(t=>/山崎/.test(t))});
  // checkout the seeded open order ORD-20260906-0001 (subtotal 48000; tax10 service15 → 60000)
  await go(p,'/pos/orders'); note('staff.0001.btns',await buttons(p.locator('table tbody tr:has-text("ORD-20260906-0001")').first()));
  note('staff.checkout.no-cash', await press(p,'ORD-20260906-0001','结账'));
  const edit=p.locator('table tbody tr:has-text("ORD-20260906-0001")').first().locator('button:has-text("编辑")').first(); if(await edit.count()){ await edit.click(); await p.waitForTimeout(800); await p.fill('[role="dialog"] input[name="cashReceived"]','70000').catch(()=>{}); note('staff.set-cash', await save(p)); }
  note('staff.checkout', await press(p,'ORD-20260906-0001','结账'));
  await go(p,'/pos/orders-all'); note('staff.0001.after',{rows:(await rows(p)).filter(t=>/ORD-20260906-0001/.test(t))});
  await go(p,'/pos/customers'); note('staff.customer.after',{rows:(await rows(p)).filter(t=>/佐佐木健/.test(t))});
  await go(p,'/pos/floor'); await p.screenshot({path:OUT+'/floor-after.png'});
  await c.close(); }
{ const {c,p}=await ctx(); await login(p,ACC.storeadmin); await go(p,'/pos/corrections'); if(await openCreate(p)){ await pick(p,'席位费（RPG-01） ×2'); await p.fill('[role="dialog"] input[name="quantityAfter"]','1').catch(()=>{}); await p.fill('[role="dialog"] input[name="reason"]','客人减少一人').catch(()=>{}); note('admin.correction', await save(p)); }
  await go(p,'/pos/lines'); note('admin.line.after',{rows:(await rows(p)).filter(t=>/席位费（RPG-01）/.test(t)).slice(0,2)});
  await go(p,'/store/transfers'); note('admin.transfer.confirm', await press(p,'TRF-20260906-0001','转出确认')); await go(p,'/store/stock'); note('admin.stock.rows',{rows:(await rows(p)).slice(0,3)});
  await go(p,'/store/tables'); note('admin.table.disable-occupied', await press(p,'A-2','设为不可用'));
  await go(p,'/store/payroll'); note('admin.payroll',{rows:(await rows(p)).slice(0,3)}); await c.close(); }
{ const {c,p}=await ctx(); await login(p,ACC.platform); await go(p,'/platform/invoices'); note('platform.invoice.confirm', await press(p,'BILL-20260901-0010','确认账单')); note('platform.invoice.pay', await press(p,'BILL-20260901-0001','登记支付')); await c.close(); }
{ const {c,p}=await ctx(); await login(p,ACC.merchant); await go(p,'/merchant/overview'); note('merchant.overview',(await text(p)).slice(0,300)); await p.screenshot({path:OUT+'/merchant-overview.png'}); await go(p,'/merchant/sales'); note('merchant.chart',{svg:await p.locator('main svg').count()}); await go(p,'/merchant/stores'); note('merchant.store.suspend', await press(p,'池袋店','恢复营业')); await c.close(); }
for (const [w,h,tag] of [[390,844,'mobile'],[820,1180,'tablet']]) { const {c,p}=await ctx(w,h); await login(p,ACC.staff); const res={}; for (const path of ['/pos/floor','/pos/orders','/pos/lines','/store/products']) { await go(p,path,700); res[path]=await p.evaluate(()=>({scrollW:document.documentElement.scrollWidth, innerW:innerWidth, overflow:document.documentElement.scrollWidth>innerWidth+1})); await p.screenshot({path:OUT+`/${tag}${path.replace(/\//g,'-')}.png`}); } note('viewport.'+tag,res); await c.close(); }
note('pageerrors',errs.slice(0,10)); note('consoleErrors',consoleErrs.slice(0,10));
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
