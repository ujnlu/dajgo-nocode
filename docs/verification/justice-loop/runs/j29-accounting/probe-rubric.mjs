import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-acct/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/acct10/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,320));}; const errs=[]; const net=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'zh-CN'}); const p=await c.newPage(); p.on('pageerror',e=>errs.push(String(e).slice(0,120))); p.on('response',async r=>{ if(r.url().includes('/api/trpc/') && r.request().method()==='POST'){ let b=''; try{b=(await r.text()).slice(0,200);}catch{} net.push(r.status()+' '+r.url().split('/api/trpc/')[1].slice(0,28)+' '+b.replace(/\s+/g,' ')); } }); return {c,p}; }
async function login(p,id,pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1800); return p.url(); }
const text=p=>p.evaluate(()=>document.querySelector('main')?.innerText.replace(/\s+/g,' ')||'');
const rows=p=>p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,110)));
const footer=p=>p.evaluate(()=>document.querySelector('[data-table-totals]')?.innerText.replace(/\s+/g,' ')||null);
{ const {c,p}=await ctx(); note('login.accountant',{landed:(await login(p,'eval.role1@example.test')).replace(U,''), nav:await p.evaluate(()=>[...document.querySelectorAll('aside a')].map(a=>a.textContent.trim()+'→'+a.getAttribute('href')))});
  await p.goto(U+'/chart-of-account',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('coa',{status:'200 (rendered)', rows:await rows(p), footer:await footer(p)}); await p.screenshot({path:OUT+'/coa.png', fullPage:true});
  await p.goto(U+'/trial-balance-report',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('trial.before',{rows:await rows(p), footer:await footer(p)}); await p.screenshot({path:OUT+'/trial-before.png', fullPage:true});
  await p.goto(U+'/journal-entries',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('entries',{rows:(await rows(p)).slice(0,5)});
  // accountant submits a draft (JE-2026-0904, no lines) and cannot approve
  const draft=p.locator('table tbody tr:has-text("JE-2026-0904")').first(); note('entries.draftBtns', await draft.locator('button').evaluateAll(bs=>bs.map(b=>b.textContent.trim()+(b.disabled?'(dis)':''))));
  net.length=0; const submit=draft.locator('button:has-text("提交审批")').first(); if(await submit.count()){ await submit.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1200); }
  note('submit.0904',{net:net.slice(0,3), rowAfter:(await rows(p)).find(t=>t.includes('JE-2026-0904'))});
  await c.close(); }
{ const {c,p}=await ctx(); note('login.approver',{landed:(await login(p,'approver@example.test')).replace(U,''), nav:await p.evaluate(()=>[...document.querySelectorAll('aside a')].map(a=>a.textContent.trim()))});
  await p.goto(U+'/journal-entries',{waitUntil:'networkidle'}); await p.waitForTimeout(900);
  // approve the balanced submitted entry JE-2026-0902
  const r2=p.locator('table tbody tr:has-text("JE-2026-0902")').first(); note('approver.rowBtns', await r2.locator('button').evaluateAll(bs=>bs.map(b=>b.textContent.trim()+(b.disabled?'(dis)':''))));
  net.length=0; const ap=r2.locator('button:has-text("批准")').first(); if(await ap.count()){ await ap.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1500); }
  note('approve.0902',{net:net.slice(0,3), rowAfter:(await rows(p)).find(t=>t.includes('JE-2026-0902')), toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.trim()))});
  // approve the no-line entry JE-2026-0904 → should be refused
  const r4=p.locator('table tbody tr:has-text("JE-2026-0904")').first(); net.length=0; const ap4=r4.locator('button:has-text("批准")').first(); if(await ap4.count()){ await ap4.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1500); }
  note('approve.0904.refused',{net:net.slice(0,3), rowAfter:(await rows(p)).find(t=>t.includes('JE-2026-0904')), toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.trim()))});
  await p.screenshot({path:OUT+'/approve-refused.png'});
  await p.goto(U+'/chart-of-account',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('coa.after',{rows:(await rows(p)).filter(t=>/管理费用|应付账款/.test(t))});
  await p.goto(U+'/trial-balance-report',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('trial.after',{rows:await rows(p), footer:await footer(p)}); await p.screenshot({path:OUT+'/trial-after.png', fullPage:true});
  await p.goto(U+'/dashboard',{waitUntil:'networkidle'}); await p.waitForTimeout(1000); note('dashboard',(await text(p)).slice(0,300));
  await c.close(); }
{ const {c,p}=await ctx(390,844); await login(p,'eval.role1@example.test'); await p.goto(U+'/trial-balance-report',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('mobile',{scrollW:await p.evaluate(()=>[document.documentElement.scrollWidth, innerWidth])}); await p.screenshot({path:OUT+'/m-trial.png', fullPage:true}); await c.close(); }
note('pageerrors', errs); fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
