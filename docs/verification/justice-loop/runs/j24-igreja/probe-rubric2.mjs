import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-igreja/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/igreja03/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R=JSON.parse(fs.existsSync(OUT+'/rubric-evidence.json')?fs.readFileSync(OUT+'/rubric-evidence.json','utf8'):'{}'); const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,300));};
const errs=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'pt-BR'}); const p=await c.newPage(); p.on('pageerror',e=>errs.push(String(e).slice(0,120))); return {c,p}; }
async function login(p,id,pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1800); return p.url(); }
const text=p=>p.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
{ const {c,p}=await ctx(); await login(p,'secretary@example.test');
  await p.goto(U+'/mensagens',{waitUntil:'networkidle'}); await p.waitForTimeout(600); await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  await p.fill('[role=dialog] input[name="titulo"]','Teste de envio'); await p.fill('[role=dialog] textarea[name="conteudo"]','Mensagem de teste para a membresia.');
  await p.locator('[role=dialog] select').filter({has:p.locator('option[value="Todos os membros"]')}).first().selectOption('Todos os membros');
  await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  const dlgErr=await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].pop()?.innerText.replace(/\s+/g,' ').slice(0,200)||null);
  await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
  const mrow=p.locator('table tbody tr:has-text("Teste de envio")').first(); note('whatsapp.created', {rows:await mrow.count(), dialogLeft:dlgErr});
  if (await mrow.count()) { await mrow.locator('button[data-business-action="send-whatsapp"]').click(); await p.waitForTimeout(1500); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
    note('whatsapp.send', {rowAfter:(await p.locator('table tbody tr:has-text("Teste de envio")').first().innerText()).replace(/\s+/g,' ').slice(0,90)}); }
  await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(500); await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  await p.fill('[role=dialog] input[name="nome"]',"<img src=x onerror=window.__pwned=1> Robert'); DROP TABLE membros;--"); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  note('injection', await p.evaluate(()=>({pwned:window.__pwned===1, escapedRow:!!([...document.querySelectorAll('table tbody tr')].map(r=>r.innerText).find(t=>t.includes('DROP'))), imgs:document.querySelectorAll('table img[src="x"]').length})));
  const inj=p.locator('table tbody tr:has-text("DROP")').first(); if(await inj.count()){ await inj.locator('button:has-text("Excluir")').click(); await p.waitForTimeout(400); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(700); }
  await p.locator('button:has-text("Secretário(a)")').first().click(); await p.waitForTimeout(400); await p.click('button[data-sign-out="true"]'); await p.waitForTimeout(1200); const afterLogout=p.url(); await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(700); note('logout', {landed:afterLogout.replace(U,''), protectedAfter:p.url().replace(U,''), rows:await p.locator('table tbody tr').count()});
  await c.close(); }
{ const {c,p}=await ctx(); await login(p,'treasurer@example.test'); await p.goto(U+'/financeiro',{waitUntil:'networkidle'}); await p.waitForTimeout(600);
  await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  const donorRequired=await p.evaluate(()=>{const d=[...document.querySelectorAll('[role=dialog]')].pop(); const l=[...d.querySelectorAll('label')].find(l=>/^Membro/.test(l.textContent.trim())); return l? l.textContent.includes('*') : null;});
  await p.fill('[role=dialog] input[name="descricao"]','Oferta PIX anônima — teste'); await p.locator('[role=dialog] select').filter({has:p.locator('option[value="Oferta"]')}).first().selectOption('Oferta'); await p.fill('[role=dialog] input[name="valor"]','150'); await p.fill('[role=dialog] input[name="data"]','2026-09-05'); await p.locator('[role=dialog] select').filter({has:p.locator('option[value="PIX"]')}).first().selectOption('PIX');
  const cb=p.locator('[role=dialog] input[name="anonimo"], [role=dialog] [role=checkbox]').first(); if(await cb.count()) await cb.click();
  await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500); const dlgErr=await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].pop()?.innerText.replace(/\s+/g,' ').slice(0,160)||null); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(700);
  note('donation.anonymous', {donorRequired, dialogLeft:dlgErr, rowAfter:(await p.locator('table tbody tr:has-text("Oferta PIX anônima")').first().innerText().catch(()=>'MISSING')).replace(/\s+/g,' ').slice(0,100)});
  await p.goto(U+'/dashboard',{waitUntil:'networkidle'}); await p.waitForTimeout(1200); note('dashboard.total', (await text(p)).match(/Total arrecadado R\$ ?[\d.,]+/)?.[0]||null);
  await p.goto(U+'/relatorios',{waitUntil:'networkidle'}); await p.waitForTimeout(1200); note('report.anonymous', (await text(p)).match(/Contribuições anônimas[^]{0,140}/)?.[0]?.replace(/\s+/g,' ')||null);
  await c.close(); }
note('pageerrors', errs);
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1));
await browser.close();
