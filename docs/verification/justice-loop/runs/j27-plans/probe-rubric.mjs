import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-plans/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/plans03/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,300));}; const errs=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'tr-TR'}); const p=await c.newPage(); p.on('pageerror',e=>errs.push(String(e).slice(0,120))); return {c,p}; }
async function login(p,id='eval.role1@example.test',pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1800); return p.url(); }
const text=p=>p.evaluate(()=>document.querySelector('main')?.innerText.replace(/\s+/g,' ')||document.body.innerText.replace(/\s+/g,' '));
const dlg=p=>p.evaluate(()=>{const d=[...document.querySelectorAll('[role=dialog]')].pop(); return d?d.innerText.replace(/\s+/g,' ').slice(0,400):null;});
{ const {c,p}=await ctx(); note('login',{landed:(await login(p)).replace(U,''), nav:await p.evaluate(()=>[...document.querySelectorAll('aside a')].map(a=>a.textContent.trim()+'→'+a.getAttribute('href')))});
  await p.goto(U+'/app/plans',{waitUntil:'networkidle'}); await p.waitForTimeout(900);
  note('plans.list',{heads:await p.evaluate(()=>[...document.querySelectorAll('table thead th')].map(t=>t.innerText.trim())), rows:await p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,110))), buttons:await p.evaluate(()=>[...document.querySelectorAll('main button')].map(b=>b.textContent.trim()).filter(t=>/Yeni|Yayinla|olustur/i.test(t)).slice(0,6))});
  await p.screenshot({path:OUT+'/plans.png', fullPage:true});
  await p.goto(U+'/app/plans/new',{waitUntil:'networkidle'}); await p.waitForTimeout(900);
  note('plan.newPage',{text:(await text(p)).slice(0,200), controls:await p.evaluate(()=>[...document.querySelectorAll('main form label')].map(l=>l.innerText.trim()).slice(0,8))});
  await p.fill('main form input[name="title"]','Deneme haftasi'); const teamSel=p.locator('main form select').first(); if(await teamSel.count()){ const opts=await teamSel.evaluate(s=>[...s.options].map(o=>o.value)); await teamSel.selectOption(opts.find(o=>o&&o!=='')||opts[1]); }
  await p.fill('main form input[name="weekStart"]','2026-09-28'); await p.click('main form button[type="submit"]'); await p.waitForTimeout(2000);
  note('plan.created',{urlAfter:p.url().replace(U,''), text:(await text(p)).slice(0,220), toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast],[role=status]')].map(e=>e.innerText.trim()).filter(Boolean))});
  await p.screenshot({path:OUT+'/plan-after-create.png', fullPage:true});
  await p.goto(U+'/app/plans',{waitUntil:'networkidle'}); await p.waitForTimeout(800);
  const row=p.locator('table tbody tr:has-text("Deneme haftasi")').first(); note('plan.inList',{count:await row.count(), text:(await row.innerText().catch(()=>'')).replace(/\s+/g,' ').slice(0,120), rowBtns:await row.locator('button').evaluateAll(bs=>bs.map(b=>b.textContent.trim()).filter(Boolean))});
  await row.locator('button:has-text("Görüntüle"), button:has-text("Ver"), button:has-text("View")').first().click().catch(async()=>{ await row.locator('button').nth(1).click(); }); await p.waitForTimeout(900);
  note('plan.detail',{dialog:await dlg(p)}); await p.screenshot({path:OUT+'/plan-detail.png'});
  const publish=p.locator('[role=dialog] button:has-text("Yayinla")').first(); if(await publish.count()){ await publish.click(); await p.waitForTimeout(700); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1200); note('plan.publish',{dialogAfter:await dlg(p)}); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.goto(U+'/app/sessions',{waitUntil:'networkidle'}); await p.waitForTimeout(800);
  await p.click('button:has-text("Yeni")'); await p.waitForTimeout(600);
  note('session.form', await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] label')].map(l=>l.innerText.trim()).slice(0,10)));
  await p.fill('[role=dialog] input[name="title"]','Deneme seansi'); const planSel=p.locator('[role=dialog] select').first(); const popts=await planSel.evaluate(s=>[...s.options].map(o=>({v:o.value,t:o.textContent}))); await planSel.selectOption(popts.find(o=>/Deneme haftasi/.test(o.t))?.v ?? popts[1].v);
  await p.locator('[role=dialog] select').filter({has:p.locator('option[value="Persembe"]')}).first().selectOption('Persembe'); await p.fill('[role=dialog] input[name="startTime"]','19:00'); await p.fill('[role=dialog] input[name="duration"]','60'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  note('session.created',{row:await p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText).find(t=>t.includes('Deneme seansi'))?.replace(/\s+/g,' ').slice(0,120)||null), toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.trim()))});
  await p.goto(U+'/app/drills',{waitUntil:'networkidle'}); await p.waitForTimeout(800); await p.click('button:has-text("Yeni")'); await p.waitForTimeout(600);
  await p.fill('[role=dialog] input[name="title"]','Deneme drilli'); const sSel=p.locator('[role=dialog] select').first(); const sopts=await sSel.evaluate(s=>[...s.options].map(o=>({v:o.value,t:o.textContent}))); await sSel.selectOption(sopts.find(o=>/Deneme seansi/.test(o.t))?.v ?? sopts[1].v);
  await p.fill('[role=dialog] input[name="duration"]','12'); await p.locator('[role=dialog] select').filter({has:p.locator('option[value="Teknik"]')}).first().selectOption('Teknik'); await p.fill('[role=dialog] input[name="sortOrder"]','1'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  note('drill.created',{row:await p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText).find(t=>t.includes('Deneme drilli'))?.replace(/\s+/g,' ').slice(0,120)||null)});
  // detail of a session shows its drills?
  await p.goto(U+'/app/sessions',{waitUntil:'networkidle'}); await p.waitForTimeout(800); await p.locator('table tbody tr:has-text("Pazartesi teknik seansi")').first().locator('button').nth(1).click(); await p.waitForTimeout(900); note('session.detail',{dialog:await dlg(p)});
  await c.close(); }
{ const {c,p}=await ctx(390,844); await login(p); await p.goto(U+'/app/plans',{waitUntil:'networkidle'}); await p.waitForTimeout(900); note('mobile',{scrollW:await p.evaluate(()=>[document.documentElement.scrollWidth, innerWidth])}); await p.screenshot({path:OUT+'/m-plans.png', fullPage:true}); await c.close(); }
note('pageerrors', errs); fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
