import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-igreja/no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/igreja03/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
async function login(p,id){ await p.goto(U+'/login',{waitUntil:'networkidle'}); await p.fill('input[name="identifier"]',id); await p.fill('input[type="password"]','EvalOnly!2026'); await p.click('button[type="submit"]'); await p.waitForTimeout(1500); }
{ const c=await browser.newContext({viewport:{width:1440,height:900},locale:'pt-BR'}); const p=await c.newPage(); await login(p,'pastor@example.test');
  await p.goto(U+'/mensagens',{waitUntil:'networkidle'}); await p.waitForTimeout(800);
  console.log('SEGMENTS', JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('[data-summary-segment]')].map(s=>({v:s.dataset.summarySegment,bg:getComputedStyle(s).backgroundColor})))));
  await p.screenshot({path:OUT+'/f-mensagens.png'});
  await p.goto(U+'/dashboard',{waitUntil:'networkidle'}); await p.waitForTimeout(1200);
  console.log('TREND', await p.evaluate(()=>{ const h=[...document.querySelectorAll('h2')].find(x=>/Tendência/.test(x.textContent)); return h? h.textContent+' | '+(h.nextElementSibling?.textContent||'') : 'none'; }));
  await p.screenshot({path:OUT+'/f-dashboard.png', fullPage:true});
  await p.goto(U+'/novos-convertidos',{waitUntil:'networkidle'}); await p.waitForTimeout(800);
  console.log('PASSWORD BTN', JSON.stringify(await p.evaluate(()=>{ const b=document.querySelector('[data-own-password-trigger]'); if(!b) return null; const r=b.getBoundingClientRect(); return {inSlot: !!b.closest('[data-own-account-slot]'), fixed:getComputedStyle(b).position, x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width)}; })));
  console.log('TABLE overflow', JSON.stringify(await p.evaluate(()=>{const t=document.querySelector('table'); let el=t; while(el && el!==document.body){ if(el.scrollWidth>el.clientWidth+1) return {sw:el.scrollWidth, cw:el.clientWidth}; el=el.parentElement;} return 'fits';})));
  await p.screenshot({path:OUT+'/f-novos.png'});
  await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(800); await p.screenshot({path:OUT+'/f-membros.png'});
  await p.goto(U+'/financeiro',{waitUntil:'networkidle'}); await p.waitForTimeout(800); await p.screenshot({path:OUT+'/f-financeiro.png'});
  await p.goto(U+'/relatorios',{waitUntil:'networkidle'}); await p.waitForTimeout(1000); await p.screenshot({path:OUT+'/f-relatorios.png', fullPage:true});
  await c.close(); }
{ const c=await browser.newContext({viewport:{width:375,height:812},locale:'pt-BR'}); const p=await c.newPage(); await login(p,'secretary@example.test');
  await p.goto(U+'/membros',{waitUntil:'networkidle'}); await p.waitForTimeout(800); console.log('MOBILE scrollW', await p.evaluate(()=>[document.documentElement.scrollWidth, innerWidth])); await p.screenshot({path:OUT+'/f-m-membros.png'});
  await p.click('button:has-text("Menu")').catch(()=>{}); await p.waitForTimeout(500); await p.screenshot({path:OUT+'/f-m-menu.png'});
  await c.close(); }
await browser.close();
