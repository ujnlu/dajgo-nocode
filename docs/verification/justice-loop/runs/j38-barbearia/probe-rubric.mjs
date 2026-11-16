import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-barbearia/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/barbearia/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,400));}; const errs=[]; const cerr=[]; const net=[];
async function ctx(w=390,h=844){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'pt-BR'}); const p=await c.newPage();
  p.on('pageerror',e=>errs.push(String(e).slice(0,150))); p.on('console',m=>{ if(m.type()==='error') cerr.push(m.text().slice(0,150)); });
  p.on('response',r=>{ if(r.url().includes('/api/')) net.push(r.status()+' '+r.url().replace(U,'').slice(0,60)); }); return {c,p}; }
const go=async(p,path,ms=1100)=>{ await p.goto(U+path,{waitUntil:'networkidle'}); await p.waitForTimeout(ms); };
const body=p=>p.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
const rows=p=>p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,130)));
const toasts=p=>p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,150)));
async function login(p,id,pw='EvalOnly!2026'){ await go(p,'/login',900); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1600); return p.url().replace(U,''); }
async function pick(p,value){ const sel=p.locator(`select:has(option:has-text("${value}"))`).first(); if(await sel.count()){ const label=await sel.locator(`option:has-text("${value}")`).first().textContent(); await sel.selectOption({label}); return 'select'; }
  const combos=p.locator('input[type="search"]:visible, [role="combobox"]:visible'); for (let i=0;i<await combos.count();i++){ const c=combos.nth(i); await c.click(); await c.fill(value.slice(0,5)); await p.waitForTimeout(600); const o=p.locator(`[role="option"]:has-text("${value}")`).first(); if(await o.count()){ await o.click(); await p.waitForTimeout(300); return 'combo'; } } return 'none'; }
// 1) anonymous visitor on a phone: the public half
{ const {c,p}=await ctx(); await go(p,'/');
  note('anon.root',{url:p.url().replace(U,''), text:(await body(p)).slice(0,320)});
  await go(p,'/dashboard'); const t=await body(p);
  note('anon.booking',{isForm:/Agend|Serviço|Barbeiro|Data|Horário/.test(t), fields:await p.evaluate(()=>[...document.querySelectorAll('main input, main select, main textarea')].map(i=>i.name||i.getAttribute("aria-label")).filter(Boolean)), text:t.slice(0,260)});
  await p.screenshot({path:OUT+'/anon-booking.png',fullPage:true});
  await go(p,'/services'); note('anon.services',{rows:await rows(p), text:(await body(p)).slice(0,300)}); await p.screenshot({path:OUT+'/services.png'});
  await go(p,'/barbers'); note('anon.barbers',{rows:await rows(p)}); await p.screenshot({path:OUT+'/barbers.png'});
  await go(p,'/appointments'); note('anon.appointments',{denied:/sem permissão|no permission|无权|Acesso|não tem/i.test(await body(p)), text:(await body(p)).slice(0,220)});
  note('theme', await p.evaluate(()=>({bg:getComputedStyle(document.body).backgroundColor, accent:getComputedStyle(document.documentElement).getPropertyValue("--primary")||getComputedStyle(document.documentElement).getPropertyValue("--accent"), font:getComputedStyle(document.body).fontFamily.slice(0,50)})));
  // the whole public booking flow on a phone
  await go(p,'/dashboard');
  await p.fill('main input[name="cliente"]','Otávio Ramos').catch(()=>{});
  await p.fill('main input[name="telefone"]','+55 11 97777-3311').catch(()=>{});
  const sv=await pick(p,'Corte+Barba'); const bb=await pick(p,'Rafael Imperial'); const hr=await pick(p,'11:00');
  await p.fill('main input[name="data"]','2026-09-14').catch(()=>{});
  net.length=0; const save=p.locator('main button:has-text("Salvar"), main button[type="submit"]').last();
  await save.click(); await p.waitForTimeout(1900);
  note('anon.submit',{picks:{sv,bb,hr}, net:net.filter(n=>/create/.test(n)).slice(0,2), toasts:await toasts(p), after:(await body(p)).slice(0,300)});
  await p.screenshot({path:OUT+'/anon-submitted.png',fullPage:true});
  note('anon.overflow', await p.evaluate(()=>({scrollW:document.documentElement.scrollWidth, innerW:innerWidth, overflow:document.documentElement.scrollWidth>innerWidth+1})));
  await c.close(); }
// 2) owner on desktop
{ const {c,p}=await ctx(1440,900); const landed=await login(p,'eval.role2@example.test');
  note('owner.login',{landed, nav:await p.evaluate(()=>[...document.querySelectorAll('nav a, aside a')].map(a=>a.textContent.trim()).filter(Boolean).slice(0,12))});
  await go(p,'/appointments'); note('owner.today',{rows:(await rows(p)).slice(0,6)}); await p.screenshot({path:OUT+'/owner-today.png'});
  await go(p,'/agenda'); note('owner.calendar',(await body(p)).slice(0,320)); await p.screenshot({path:OUT+'/owner-calendar.png'});
  await go(p,'/historico'); note('owner.historico',{rows:(await rows(p)).slice(0,4)});
  await go(p,'/appointments'); const r=p.locator('table tbody tr').first();
  const btn=r.locator('button:has-text("Marcar como atendido")').first();
  if(await btn.count()){ net.length=0; await btn.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1500);
    note('owner.concluir',{net:net.filter(n=>/transition/.test(n)).slice(0,2), toasts:await toasts(p), row:(await rows(p))[0]}); }
  await go(p,'/services'); note('owner.services',{rows:await rows(p)});
  await c.close(); }
// 3) the eval客户 account
{ const {c,p}=await ctx(390,844); const landed=await login(p,'eval.role1@example.test');
  note('client.login',{landed, text:(await body(p)).slice(0,200)}); await c.close(); }
note('pageerrors',errs.slice(0,6)); note('consoleErrors',cerr.slice(0,6));
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
