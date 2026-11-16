import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-igreja/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/igreja03/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,300));};
const errs=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'pt-BR',acceptDownloads:true}); const p=await c.newPage(); p.on('pageerror',e=>errs.push(String(e).slice(0,120))); return {c,p}; }
async function login(p,id,pw='EvalOnly!2026'){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]',pw); await p.click('button[type="submit"]'); await p.waitForTimeout(1800); return p.url(); }
const text=p=>p.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
// D1.1/D1.2/D5.5 logins
{ const {c,p}=await ctx(); note('login.wrong', {url: await login(p,'pastor@example.test','wrong'), msg:(await text(p)).match(/não correspondem[^.]*/)?.[0]||null});
  note('login.nonexistent', {url: await login(p,'nobody@example.test'), msg:(await text(p)).match(/não correspondem[^.]*/)?.[0]||null});
  for (const id of ['eval.role1@example.test','pastor@example.test','treasurer@example.test','secretary@example.test']) { await c.clearCookies(); const url=await login(p,id); const nav=await p.evaluate(()=>[...document.querySelectorAll('nav a, aside a')].map(a=>a.textContent.trim())); note('login.'+id.split('@')[0], {landed:url.replace(U,''), nav}); }
  await c.close(); }
// D1.3-5 / D5.2 role isolation
{ for (const [id,role] of [['pastor@example.test','pastor'],['treasurer@example.test','tesoureiro'],['secretary@example.test','secretario']]) { const {c,p}=await ctx(); await login(p,id); const out={};
  for (const r of ['/membros','/novos-convertidos','/financeiro','/relatorios','/mensagens']) { await p.goto(U+r,{waitUntil:'networkidle'}); await p.waitForTimeout(600); const t=await text(p); out[r]={denied:/Sem acesso/.test(t), rows:await p.locator('table tbody tr').count(), write:await p.locator('main button:has-text("Novo"), main button:has-text("Editar")').count()}; }
  note('roles.'+role, out); await c.close(); } }
// D1.6-8 secretary member CRUD, D1.11-13 believer lifecycle, D6.1
{ const {c,p}=await ctx(); await login(p,'secretary@example.test');
  await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(600); await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  await p.fill('[role=dialog] input[name="nome"]','Marcos Vinícius Prado'); await p.fill('[role=dialog] input[name="telefone"]','+55 11 5550-0999'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600); note('member.create', {inListAfterReload: await p.locator('table tbody tr:has-text("Marcos Vinícius Prado")').count()});
  const row=p.locator('table tbody tr:has-text("Marcos Vinícius Prado")').first(); await row.locator('button:has-text("Editar")').click(); await p.waitForTimeout(500); await p.fill('[role=dialog] input[name="endereco"]','Rua Nova, 10'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1200); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
  await row.locator('button:has-text("Ver")').click(); await p.waitForTimeout(600); note('member.edit', {detailHasAddress: /Rua Nova, 10/.test(await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].pop()?.innerText||''))}); await p.keyboard.press('Escape');
  await p.goto(U+'/novos-convertidos',{waitUntil:'networkidle'}); await p.waitForTimeout(600); await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  const createHasStatus=await p.evaluate(()=>!![...document.querySelectorAll('[role=dialog] select')].find(s=>[...s.options].some(o=>o.value==='membro')));
  await p.fill('[role=dialog] input[name="nome"]','Helena Duarte Reis'); await p.fill('[role=dialog] input[name="dataConversao"]','2026-09-01'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
  const nrow=p.locator('table tbody tr:has-text("Helena Duarte Reis")').first(); note('believer.create', {createFormOffersStatusChoice: createHasStatus, rowText:(await nrow.innerText()).replace(/\s+/g,' ').slice(0,80)});
  await nrow.locator('button:has-text("Editar")').click(); await p.waitForTimeout(500); note('believer.editOptions', await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] select')].map(s=>[...s.options].map(o=>o.value)).find(o=>o.includes('congregado'))||null)); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await nrow.locator('button:has-text("Registrar batismo")').click(); await p.waitForTimeout(600); const acc=p.locator('[data-confirm-accept]'); if(await acc.count()) await acc.first().click(); await p.waitForTimeout(1500); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
  note('believer.baptized', {rowText:(await p.locator('table tbody tr:has-text("Helena Duarte Reis")').first().innerText()).replace(/\s+/g,' ').slice(0,80)});
  await p.locator('table tbody tr:has-text("Helena Duarte Reis")').first().locator('button:has-text("Editar")').click(); await p.waitForTimeout(500); note('believer.afterBaptismEditOptions', await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] select')].map(s=>[...s.options].map(o=>o.value)).find(o=>o.includes('membro'))||null)); await p.keyboard.press('Escape');
  await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(600); note('believer.memberCreatedByWorkflow', {count: await p.locator('table tbody tr:has-text("Helena Duarte Reis")').count()});
  // D1.14/15 exports
  for (const [k,sel] of [['xlsx','button[data-export-capability="export.xlsx"]'],['pdf','button[data-document-capability="document.pdf"]'],['csv','button[data-export-capability="export.csv"]']]) { try { const [dl]=await Promise.all([p.waitForEvent('download',{timeout:15000}), p.click(sel)]); const path=OUT+'/'+dl.suggestedFilename(); await dl.saveAs(path); note('export.'+k,{file:dl.suggestedFilename(), bytes:fs.statSync(path).size}); } catch(e){ note('export.'+k,{error:String(e).slice(0,80)}); } await p.waitForTimeout(500); }
  // D6.3 send WhatsApp
  await p.goto(U+'/mensagens',{waitUntil:'networkidle'}); await p.waitForTimeout(600); await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  await p.fill('[role=dialog] input[name="titulo"]','Teste de envio'); await p.fill('[role=dialog] textarea[name="conteudo"]','Mensagem de teste para a membresia.'); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
  const mrow=p.locator('table tbody tr:has-text("Teste de envio")').first(); await mrow.locator('button[data-business-action="send-whatsapp"]').click(); await p.waitForTimeout(1500); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(600);
  note('whatsapp.send', {rowAfter:(await p.locator('table tbody tr:has-text("Teste de envio")').first().innerText()).replace(/\s+/g,' ').slice(0,90)});
  // D5.4 injection
  await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(500); await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  await p.fill('[role=dialog] input[name="nome"]',"<img src=x onerror=window.__pwned=1> Robert'); DROP TABLE membros;--"); await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500);
  note('injection', await p.evaluate(()=>({pwned:window.__pwned===1, escapedRow:!!([...document.querySelectorAll('table tbody tr')].map(r=>r.innerText).find(t=>t.includes('DROP'))), imgs:document.querySelectorAll('table img[src="x"]').length})));
  // D5.1 logout
  await p.locator('button:has-text("Secretário(a)")').first().click(); await p.waitForTimeout(400); await p.click('button[data-sign-out="true"]'); await p.waitForTimeout(1200); const afterLogout=p.url(); await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(700); note('logout', {landed:afterLogout.replace(U,''), protectedAfter:p.url().replace(U,''), rows:await p.locator('table tbody tr').count()});
  await c.close(); }
// D6.2 anonymous donation as treasurer + summary
{ const {c,p}=await ctx(); await login(p,'treasurer@example.test'); await p.goto(U+'/financeiro',{waitUntil:'networkidle'}); await p.waitForTimeout(600);
  const before=(await text(p)).match(/R\$ ?[\d.,]+/g)?.slice(0,3);
  await p.click('button:has-text("Novo")'); await p.waitForTimeout(500);
  const donorRequired=await p.evaluate(()=>{const d=[...document.querySelectorAll('[role=dialog]')].pop(); const l=[...d.querySelectorAll('label')].find(l=>/Membro/.test(l.textContent)); return l? l.textContent.includes('*') : null;});
  await p.fill('[role=dialog] input[name="descricao"]','Oferta PIX anônima — teste'); await p.locator('[role=dialog] select').filter({has:p.locator('option[value="Oferta"]')}).first().selectOption('Oferta'); await p.fill('[role=dialog] input[name="valor"]','150'); await p.fill('[role=dialog] input[name="data"]','2026-09-05'); await p.locator('[role=dialog] select').filter({has:p.locator('option[value="PIX"]')}).first().selectOption('PIX');
  const cb=p.locator('[role=dialog] input[name="anonimo"], [role=dialog] [role=checkbox]').first(); if(await cb.count()) await cb.click();
  await p.click('[role=dialog] button[type="submit"]'); await p.waitForTimeout(1500); await p.reload({waitUntil:'networkidle'}); await p.waitForTimeout(700);
  note('donation.anonymous', {donorRequired, rowAfter:(await p.locator('table tbody tr:has-text("Oferta PIX anônima")').first().innerText().catch(()=>'MISSING')).replace(/\s+/g,' ').slice(0,100)});
  await p.goto(U+'/dashboard',{waitUntil:'networkidle'}); await p.waitForTimeout(1200); note('dashboard.total', (await text(p)).match(/Total arrecadado R\$ ?[\d.,]+/)?.[0]||null);
  await p.goto(U+'/relatorios',{waitUntil:'networkidle'}); await p.waitForTimeout(1200); note('report.anonymous', (await text(p)).match(/Contribuições anônimas[^R]*/)?.[0]?.slice(0,120)||null);
  await c.close(); }
note('pageerrors', errs);
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1));
await browser.close();
