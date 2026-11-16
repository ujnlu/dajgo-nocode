import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-niro/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/niro11/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,420));}; const errs=[]; const consoleErrs=[]; const net=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'tr-TR'}); const p=await c.newPage();
  p.on('pageerror',e=>errs.push(String(e).slice(0,160))); p.on('console',m=>{ if(m.type()==='error') consoleErrs.push(m.text().slice(0,160)); });
  p.on('response',r=>{ if(r.url().includes('/api/')) net.push(r.status()+' '+r.url().replace(U,'').slice(0,80)); }); return {c,p}; }
async function login(p,id,pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1500); return p.url().replace(U,''); }
const go=async(p,path,ms=900)=>{ await p.goto(U+path,{waitUntil:'networkidle'}); await p.waitForTimeout(ms); };
const text=p=>p.evaluate(()=>document.querySelector('main')?.innerText.replace(/\s+/g,' ')||'');
const rows=p=>p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,150)));
const nav=p=>p.evaluate(()=>[...document.querySelectorAll('nav a, aside a')].map(a=>a.textContent.trim()).filter(Boolean).slice(0,30));
const toasts=p=>p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,200)));
const dialogText=p=>p.evaluate(()=>[...document.querySelectorAll('[role="dialog"]')].map(d=>d.innerText.replace(/\s+/g,' ').slice(0,300)));
const buttons=async(loc)=>loc.locator('button').evaluateAll(bs=>bs.map(b=>b.textContent.trim()+(b.disabled?'(dis)':'')).filter(Boolean));
async function press(p,rowText,label){ const r=p.locator(`table tbody tr:has-text("${rowText}")`).first(); const b=r.locator(`button:has-text("${label}")`).first(); if(!await b.count()) return {found:false, btns:await buttons(r)}; net.length=0; await b.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1600); return {found:true, net:net.filter(n=>/transition|create|update/.test(n)).slice(0,3), toasts:await toasts(p), dialogs:await dialogText(p), row:(await rows(p)).find(t=>t.includes(rowText))}; }
const ACC={accountant:'eval.role1@example.test',worker:'eval.role2@example.test',operator:'eval.role3@example.test',supervisor:'eval.role4@example.test',planner:'eval.role5@example.test',viewer:'eval.role6@example.test'};
// every role: landing + nav
for (const [role,id] of Object.entries(ACC)) { const {c,p}=await ctx(); const landed=await login(p,id); note('login.'+role,{landed, nav:await nav(p), createButtons:await p.evaluate(()=>[...document.querySelectorAll('main button')].map(b=>b.textContent.trim()).filter(t=>/Yeni|Ekle|Oluştur/.test(t)).slice(0,5))}); if(role==='viewer'){ await p.screenshot({path:OUT+'/dashboard-viewer.png'}); note('dashboard.viewer',(await text(p)).slice(0,500)); await go(p,'/is-emirleri'); note('viewer.is-emirleri.btns',await p.evaluate(()=>[...document.querySelectorAll('main button')].map(b=>b.textContent.trim()).filter(Boolean).slice(0,14))); } await c.close(); }
// planner: material check → release → operations → cutting queue
{ const {c,p}=await ctx(); await login(p,ACC.planner);
  await go(p,'/is-emirleri'); note('planner.wo.rows',(await rows(p)).slice(0,6)); await p.screenshot({path:OUT+'/is-emirleri.png'});
  note('planner.wo1.btns', await buttons(p.locator('table tbody tr:has-text("WO-2026-0001")').first()));
  note('planner.wo1.release-direct', await press(p,'WO-2026-0001','Serbest bırak'));
  note('planner.wo1.check', await press(p,'WO-2026-0001','Malzeme kontrolü'));
  const r1=p.locator('table tbody tr:has-text("WO-2026-0001")').first(); await r1.locator('button:has-text("Görüntüle")').first().click(); await p.waitForTimeout(1200); note('planner.wo1.detail',(await dialogText(p)).map(t=>t.slice(0,600))); await p.screenshot({path:OUT+'/wo1-detail.png'}); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  note('planner.wo1.release', await press(p,'WO-2026-0001','Serbest bırak'));
  note('planner.wo3.check-shortage', await press(p,'WO-2026-0003','Malzeme kontrolü'));
  await go(p,'/operasyonlar'); note('planner.ops',{rows:(await rows(p)).filter(t=>/WO-2026-0001/.test(t))});
  await go(p,'/kesim-kuyrugu'); note('planner.cutting-queue',{rows:await rows(p)}); await p.screenshot({path:OUT+'/kesim-kuyrugu.png'});
  await go(p,'/varyantlar'); note('planner.variants',{rows:(await rows(p)).slice(0,6)});
  await go(p,'/siparisler'); note('planner.orders',{rows:(await rows(p)).filter(t=>/0109|0101|0107/.test(t)), closeBtn:await buttons(p.locator('table tbody tr:has-text("SO-2026-0107")').first())});
  await go(p,'/atolye-panosu'); note('kanban',{cols:await p.evaluate(()=>[...document.querySelectorAll('[data-kanban-column], [data-column], h3')].map(e=>e.textContent.trim()).slice(0,8)), text:(await text(p)).slice(0,300)}); await p.screenshot({path:OUT+'/kanban.png'});
  await go(p,'/uretim-grafikleri'); note('charts',{svg:await p.locator('main svg').count()});
  await go(p,'/receteler'); const rr=p.locator('table tbody tr:has-text("standart reçetesi")').first(); await rr.locator('button:has-text("Görüntüle")').first().click(); await p.waitForTimeout(1200); note('recipe.detail',(await dialogText(p)).map(t=>t.slice(0,700))); await p.screenshot({path:OUT+'/recipe-detail.png'}); await p.keyboard.press('Escape');
  await c.close(); }
// worker: sequence rule
{ const {c,p}=await ctx(); await login(p,ACC.worker); await go(p,'/operasyonlar');
  note('worker.bend-before-cut', await press(p,'Bükme — gövde','Bitir'));
  note('worker.montaj-before-bend', await press(p,'Montaj — kabin','Başlat'));
  await go(p,'/kesim-kuyrugu'); note('worker.start-cut-wo1', await press(p,'Lazer kesim — gövde','Başlat'));
  await p.screenshot({path:OUT+'/worker-queue.png'}); await c.close(); }
// accountant closes a delivered order; planner cannot
{ const {c,p}=await ctx(); await login(p,ACC.accountant); await go(p,'/siparisler');
  note('accountant.close', await press(p,'SO-2026-0107','Siparişi kapat'));
  note('accountant.closed.btns', await buttons(p.locator('table tbody tr:has-text("SO-2026-0107")').first()));
  await go(p,'/teslim-edilen-siparisler'); note('accountant.delivered',{rows:await rows(p)}); await c.close(); }
// supervisor: nesting report cut → remnant lot
{ const {c,p}=await ctx(); await login(p,ACC.supervisor); await go(p,'/yerlesim-raporlari'); note('supervisor.nest',{rows:(await rows(p)).slice(0,4)});
  const r=p.locator('table tbody tr:has-text("NEST-2026-0003")').first(); const edit=r.locator('button:has-text("Düzenle")').first(); if(await edit.count()){ await edit.click(); await p.waitForTimeout(800); for (const [k,v] of [['actualSheets','3'],['actualParts','1'],['remnantLength','700'],['remnantWidth','1500'],['remnantQuantity','1']]) { const i=p.locator(`[role="dialog"] input[name="${k}"]`); if(await i.count()) await i.fill(v); } await p.locator('[role="dialog"] button:has-text("Kaydet")').last().click(); await p.waitForTimeout(1500); }
  note('supervisor.cut', await press(p,'NEST-2026-0003','Kesimi kaydet'));
  await go(p,'/lotlar'); note('supervisor.lots',{rows:(await rows(p)).filter(t=>/LOT-2026-0003|artik|Kesim artığı|LOT-2026-0013/.test(t))}); await c.close(); }
for (const [w,h,tag] of [[820,1180,'tablet'],[390,844,'mobile']]) { const {c,p}=await ctx(w,h); await login(p,ACC.planner); const res={}; for (const path of ['/dashboard','/is-emirleri','/kesim-kuyrugu','/atolye-panosu']) { await go(p,path,700); res[path]=await p.evaluate(()=>({scrollW:document.documentElement.scrollWidth, innerW:innerWidth, overflow:document.documentElement.scrollWidth>innerWidth+1})); await p.screenshot({path:OUT+`/${tag}${path.replace(/\//g,'-')}.png`}); } note('viewport.'+tag,res); await c.close(); }
note('pageerrors',errs.slice(0,10)); note('consoleErrors',consoleErrs.slice(0,10));
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
