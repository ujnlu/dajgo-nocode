import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-barbearia/no-code/dajgo-nocode/scripts/visual-judge.mjs';
const U=process.argv[2]||process.argv[1]; const chromium=await loadChromium();
const b=await chromium.launch({headless:true, executablePath: await executablePath()});
const c=await b.newContext({viewport:{width:390,height:844},locale:'pt-BR'}); const p=await c.newPage();
const net=[]; p.on('response',r=>{ if(r.url().includes('/api/')) net.push(r.status()+' '+r.url().replace(U,'').slice(0,40)); });
const body=()=>p.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
async function pick(v){ const s=p.locator(`select:has(option:has-text("${v}"))`).first(); if(await s.count()){ const l=await s.locator(`option:has-text("${v}")`).first().textContent(); await s.selectOption({label:l}); return true; } return false; }
await p.goto(U+'/dashboard',{waitUntil:'networkidle'}); await p.waitForTimeout(1200);
// 1) 必填未填就提交
await p.locator('main button:has-text("Salvar"), main button[type="submit"]').last().click(); await p.waitForTimeout(1200);
console.log('required ::', JSON.stringify({ text:(await body()).slice(0,240), stillOnForm: (await body()).includes('Seu nome') }));
// 2) 与种子冲突的时段：Rafael Imperial 06/09 09:00 已被 Lucas 占用
await p.fill('main input[name="cliente"]','Teste Conflito').catch(()=>{});
await p.fill('main input[name="telefone"]','+55 11 90000-1111').catch(()=>{});
await pick('Corte'); await pick('Rafael Imperial'); await pick('09:00');
await p.fill('main input[name="data"]','2026-09-06').catch(()=>{});
net.length=0; await p.locator('main button:has-text("Salvar"), main button[type="submit"]').last().click(); await p.waitForTimeout(2000);
console.log('conflict ::', JSON.stringify({ net:net.filter(n=>/create/.test(n)), toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,180))), text:(await body()).slice(0,300) }));
// 3) 注入型输入
await p.fill('main input[name="cliente"]','<img src=x onerror=alert(1)>').catch(()=>{});
await pick('11:00'); net.length=0;
await p.locator('main button:has-text("Salvar"), main button[type="submit"]').last().click(); await p.waitForTimeout(1800);
console.log('injection ::', JSON.stringify({ net:net.filter(n=>/create/.test(n)), imgInjected:await p.locator('main img[src="x"]').count(), toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.slice(0,80))) }));
await b.close();
