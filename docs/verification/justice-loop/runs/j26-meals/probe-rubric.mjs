import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-meals/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U='http://127.0.0.1:4326', OUT='/home/ubuntu/lhs/jt-runs/meals07-final/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,260));}; const errs=[]; const net=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'ko-KR'}); const p=await c.newPage(); p.on('pageerror',e=>errs.push(String(e).slice(0,120))); p.on('response',async r=>{ if(r.url().includes('/api/trpc/') && r.request().method()==='POST'){ net.push(r.status()+' '+r.url().split('/api/trpc/')[1].slice(0,26)); } }); return {c,p}; }
async function login(p,id='eval.role1@example.test',pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1800); return p.url(); }
const toasts=p=>p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast],[role=status]')].map(e=>e.innerText.trim()).filter(Boolean));
{ const {c,p}=await ctx(); note('login.wrong',{url:(await login(p,'eval.role1@example.test','nope')).replace(U,''), msg:/일치하지|올바르지|않습니다|match/.test(await p.evaluate(()=>document.body.innerText))});
  note('login.ok',{landed:(await login(p)).replace(U,''), nav:await p.evaluate(()=>[...document.querySelectorAll('aside a')].map(a=>a.textContent.trim()))});
  const dashText=await p.evaluate(()=>document.querySelector('main').innerText.replace(/\s+/g,' '));
  note('dashboard',{hasCalendar:/운영 캘린더|캘린더/.test(dashText), hasCategoryChart:/이달 분류별 식사 횟수/.test(dashText), order: ['이번 달 식사 기록','이달 분류별','운영 캘린더','최근 업데이트'].map(k=>dashText.indexOf(k))});
  await p.screenshot({path:OUT+'/dashboard.png', fullPage:true});
  for (const [route,key] of [['/recommendations','reco'],['/favorites','fav']]) { await p.goto(U+route,{waitUntil:'networkidle'}); await p.waitForTimeout(900); net.length=0; const btn=p.locator('button[data-business-action="ate-this"]').first(); const n=await p.locator('button[data-business-action="ate-this"]').count(); await btn.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1300); note('ate.'+key,{buttons:n, requests:net.slice(0,3), toasts:await toasts(p)}); }
  await p.goto(U+'/records',{waitUntil:'networkidle'}); await p.waitForTimeout(1000);
  note('calendar',{today:await p.evaluate(()=>document.querySelector('[data-today="true"]')?.dataset.date||null), dottedDays:await p.evaluate(()=>[...document.querySelectorAll('[data-has-events="true"]')].map(d=>d.dataset.date).filter(d=>d.startsWith('2026-09')))});
  await p.locator('[data-date="2026-09-06"]').click(); await p.waitForTimeout(900);
  note('dayPanel',{text:await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].pop()?.innerText.replace(/\s+/g,' ').slice(0,220)), thumbs:await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] img')].length)});
  await p.screenshot({path:OUT+'/records-day.png'});
  // last meal edit: open first record edit in the day panel, change memo
  const edit=p.locator('[role=dialog] button:has-text("편집")').first(); if(await edit.count()){ await edit.click(); await p.waitForTimeout(700); await p.fill('[role=dialog] textarea[name="memo"]','국물이 진했다 — 수정됨'); net.length=0; await p.locator('[role=dialog] button[type="submit"]').last().click(); await p.waitForTimeout(1500); note('lastMeal.edit',{requests:net.slice(0,2), toasts:await toasts(p)}); }
  await p.keyboard.press('Escape'); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(800);
  note('records.monthList',await p.evaluate(()=>[...document.querySelectorAll('main article, main li')].slice(0,2).map(e=>e.innerText.replace(/\s+/g,' ').slice(0,90))));
  await p.goto(U+'/meals',{waitUntil:'networkidle'}); await p.waitForTimeout(800); note('meals.edited', await p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText).find(t=>t.includes('수정됨'))?.replace(/\s+/g,' ').slice(0,90)||null));
  // injection
  await p.goto(U+'/favorites',{waitUntil:'networkidle'}); await p.waitForTimeout(600); await p.click('button:has-text("새로 만들기")'); await p.waitForTimeout(500);
  await p.fill('[role=dialog] input[name="name"]',"<img src=x onerror=window.__pwned=1>'); DROP TABLE x;--"); await p.locator('[role=dialog] select').filter({has:p.locator('option[value="한식"]')}).first().selectOption('한식'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  note('injection', await p.evaluate(()=>({pwned:window.__pwned===1, imgs:document.querySelectorAll('main img[src="x"]').length, dialogLeft:[...document.querySelectorAll('[role=dialog]')].pop()?.innerText.replace(/\s+/g,' ').slice(0,120)||null})));
  await p.locator('button:has-text("사용자")').first().click(); await p.waitForTimeout(400); await p.click('button[data-sign-out="true"]'); await p.waitForTimeout(1200); await p.goto(U+'/records',{waitUntil:'networkidle'}); await p.waitForTimeout(600); note('logout',{after:p.url().replace(U,'')});
  await c.close(); }
{ const {c,p}=await ctx(390,844); await login(p); await p.waitForTimeout(500);
  note('mobile.tabs', await p.evaluate(()=>[...document.querySelectorAll('[data-bottom-tabs] a')].map(a=>a.textContent.trim()+'→'+a.getAttribute('href'))));
  await p.locator('[data-bottom-tabs] a:has-text("기록")').click(); await p.waitForTimeout(1000); note('mobile.recordsTab',{url:p.url().replace(U,''), scrollW:await p.evaluate(()=>[document.documentElement.scrollWidth, innerWidth])}); await p.screenshot({path:OUT+'/m-records.png', fullPage:true});
  await p.locator('[data-bottom-tabs] a:has-text("추천")').click(); await p.waitForTimeout(900); await p.screenshot({path:OUT+'/m-reco.png', fullPage:true});
  await c.close(); }
note('pageerrors', errs);
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1));
await browser.close();
