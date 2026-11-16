import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-rdw/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/rdw17/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,420));}; const errs=[]; const consoleErrs=[]; const net=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'pt-BR'}); const p=await c.newPage();
  p.on('pageerror',e=>errs.push(String(e).slice(0,160))); p.on('console',m=>{ if(m.type()==='error') consoleErrs.push(m.text().slice(0,160)); });
  p.on('response',r=>{ if(r.url().includes('/api/')) net.push(r.status()+' '+r.url().replace(U,'').slice(0,80)); }); return {c,p}; }
async function login(p,id,pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1500); return p.url().replace(U,''); }
const go=async(p,path,ms=900)=>{ await p.goto(U+path,{waitUntil:'networkidle'}); await p.waitForTimeout(ms); };
const text=p=>p.evaluate(()=>document.querySelector('main')?.innerText.replace(/\s+/g,' ')||'');
const rows=p=>p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ').slice(0,170)));
const toasts=p=>p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,200)));
const dialogs=p=>p.evaluate(()=>[...document.querySelectorAll('[role="dialog"]')].map(d=>d.innerText.replace(/\s+/g,' ').slice(-260)));
const buttons=async(loc)=>loc.locator('button').evaluateAll(bs=>bs.map(b=>b.textContent.trim()).filter(Boolean));
async function press(p,rowText,label){ const r=p.locator(`table tbody tr:has-text("${rowText}")`).first(); const b=r.locator(`button:has-text("${label}")`).first(); if(!await b.count()) return {found:false, btns:await buttons(r)}; net.length=0; await b.click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1600); return {found:true, net:net.filter(n=>/transition|create|update/.test(n)).slice(0,3), toasts:await toasts(p), row:(await rows(p)).find(t=>t.includes(rowText))}; }
const ACC={agent:'eval.role1@example.test',manager:'eval.role2@example.test'};
for (const [role,id] of Object.entries(ACC)) { const {c,p}=await ctx(); const landed=await login(p,id); note('login.'+role,{landed, nav:await p.evaluate(()=>[...document.querySelectorAll('nav a, aside a')].map(a=>a.textContent.trim()).filter(Boolean).slice(0,16)), darkToggle:await p.locator('button[aria-label*="tema"], button[aria-label*="Tema"], button[aria-label*="theme"], [data-theme-toggle]').count(), manifest:await p.locator('link[rel="manifest"]').count()}); await p.screenshot({path:OUT+`/landing-${role}.png`}); await c.close(); }
{ const {c,p}=await ctx(); await login(p,ACC.agent);
  await go(p,'/conversas'); note('agent.abertas',{rows:await rows(p), tabs:await p.evaluate(()=>[...document.querySelectorAll('main a, main button')].map(e=>e.textContent.trim()).filter(t=>/Abertas|Fechadas|Todas/.test(t)).slice(0,6))}); await p.screenshot({path:OUT+'/conversas.png'});
  await go(p,'/conversas-fechadas'); note('agent.fechadas',{rows:await rows(p)});
  await go(p,'/mensagens'); note('agent.mensagens',{rows:await rows(p), links:await p.evaluate(()=>[...document.querySelectorAll('main table a[href^="http"]')].map(a=>({href:a.getAttribute('href'),color:getComputedStyle(a).color,text:a.textContent.trim().slice(0,40)})).slice(0,4))}); await p.screenshot({path:OUT+'/mensagens.png'});
  // duplicate message refused via UI
  const nb=p.locator('main button[data-business-action="create"]').first(); if(await nb.count()){ await nb.click(); await p.waitForTimeout(700); const sel=p.locator('[role="dialog"] select'); note('msg.form.selects',await sel.evaluateAll(ss=>ss.map(s=>[...s.options].map(o=>o.textContent.trim()).slice(0,6))));
    const conv=p.locator('[role="dialog"] select:has(option:has-text("Orçamento atacado"))').first(); if(await conv.count()) await conv.selectOption({label:'Orçamento atacado'});
    const dir=p.locator('[role="dialog"] select:has(option[value="recebida"])').first(); if(await dir.count()) await dir.selectOption('recebida'); const kind=p.locator('[role="dialog"] select:has(option[value="texto"])').first(); if(await kind.count()) await kind.selectOption('texto');
    await p.fill('[role="dialog"] textarea[name="body"], [role="dialog"] input[name="body"]','Segue a foto do produto que quero em quantidade.').catch(()=>{}); await p.fill('[role="dialog"] input[name="whatsappMessageId"]','wamid.HBgLNTU1MjE5OTg3NjAxODIVAgASGBQzQTAy').catch(()=>{});
    net.length=0; await p.locator('[role="dialog"] button:has-text("Salvar")').last().click(); await p.waitForTimeout(1500); note('msg.duplicate',{net:net.filter(n=>!n.startsWith('200')).slice(0,2), dialogs:await dialogs(p)}); await p.screenshot({path:OUT+'/msg-duplicada.png'});
    await p.fill('[role="dialog"] input[name="whatsappMessageId"]','wamid.NOVO-'+Date.now()).catch(()=>{}); await p.fill('[role="dialog"] textarea[name="body"], [role="dialog"] input[name="body"]','Consegue enviar em 48h? Endereço: https://maps.example/loja-centro').catch(()=>{}); net.length=0; await p.locator('[role="dialog"] button:has-text("Salvar")').last().click(); await p.waitForTimeout(1500); note('msg.created',{net:net.slice(0,2), toasts:await toasts(p), row:(await rows(p)).find(t=>/48h/.test(t))}); }
  await go(p,'/conversas'); note('agent.abertas.after',{rows:(await rows(p)).filter(t=>/Orçamento/.test(t))});
  await go(p,'/contatos'); note('agent.contatos',{rows:await rows(p), avatars:await p.locator('main img').count()}); await p.screenshot({path:OUT+'/contatos.png'});
  await go(p,'/etiquetas'); note('agent.etiquetas',{rows:await rows(p)});
  await go(p,'/transmissoes'); note('agent.transmissoes.btns',await buttons(p.locator('table tbody tr:has-text("Black Friday")').first()));
  await go(p,'/fluxos'); note('agent.fluxos',{rows:(await rows(p)).slice(0,4), btns:await buttons(p.locator('table tbody tr').first())});
  await c.close(); }
{ const {c,p}=await ctx(); await login(p,ACC.manager); await go(p,'/transmissoes'); note('manager.transmissoes',{rows:await rows(p)});
  note('manager.schedule-past', await press(p,'Black Friday','Agendar envio')); note('manager.schedule-dialog', await dialogs(p)); await p.screenshot({path:OUT+'/agendar.png'}); if(await p.locator('[role="dialog"]').count()){ await p.keyboard.press('Escape'); await p.waitForTimeout(500); }
  note('manager.send-now', await press(p,'Revenda: novo catálogo','Enviar agora')); await p.screenshot({path:OUT+'/transmissao-enviada.png'});
  note('manager.sent.btns',await buttons(p.locator('table tbody tr:has-text("Revenda: novo catálogo")').first()));
  await go(p,'/envios'); note('manager.envios',{rows:(await rows(p)).filter(t=>/Revenda: novo/.test(t))});
  await go(p,'/mensagens'); note('manager.mensagens.after',{rows:(await rows(p)).filter(t=>/catálogo de outubro/.test(t))});
  await go(p,'/agenda-transmissoes'); note('agenda',(await text(p)).slice(0,300)); await p.screenshot({path:OUT+'/agenda.png'});
  await go(p,'/volume'); note('volume',{svg:await p.locator('main svg').count()}); await c.close(); }
for (const [w,h,tag] of [[390,844,'mobile'],[360,780,'compact']]) { const {c,p}=await ctx(w,h); await login(p,ACC.agent); const res={}; for (const path of ['/conversas','/mensagens','/contatos','/transmissoes']) { await go(p,path,700); res[path]=await p.evaluate(()=>({scrollW:document.documentElement.scrollWidth, innerW:innerWidth, overflow:document.documentElement.scrollWidth>innerWidth+1, bottomTabs:document.querySelectorAll('[data-bottom-tabs], nav[aria-label*="principal"] a, nav a').length})); await p.screenshot({path:OUT+`/${tag}${path.replace(/\//g,'-')}.png`}); } note('viewport.'+tag,res); await c.close(); }
note('pageerrors',errs.slice(0,10)); note('consoleErrors',consoleErrs.slice(0,10));
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
