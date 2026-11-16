import { loadChromium, executablePath } from '/home/ubuntu/lhs/dajago/wt-justice-feirao/no-code/dajgo-nocode/scripts/visual-judge.mjs';
import fs from 'node:fs';
const U=process.argv[2], OUT='/home/ubuntu/lhs/jt-runs/feirao/probe';
const chromium=await loadChromium(); const browser=await chromium.launch({headless:true, executablePath: await executablePath()});
const R={}; const note=(k,v)=>{R[k]=v; console.log(k,'::',JSON.stringify(v).slice(0,400));}; const errs=[]; const consoleErrs=[];
async function ctx(w=1440,h=900){ const c=await browser.newContext({viewport:{width:w,height:h},locale:'pt-BR'}); const p=await c.newPage();
  p.on('pageerror',e=>errs.push(String(e).slice(0,160))); p.on('console',m=>{ if(m.type()==='error') consoleErrs.push(m.text().slice(0,160)); }); return {c,p}; }
const go=async(p,path,ms=1200)=>{ await p.goto(U+path,{waitUntil:'networkidle'}); await p.waitForTimeout(ms); };
const bodyText=p=>p.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
{ const {c,p}=await ctx(); await go(p,'/');
  const txt=await bodyText(p);
  const LITERALS=['O Super Feirão Que Vai Limpar o Pátio Com Ofertas Abaixo da FIPE','Taxas reduzidas, facilidade na aprovação','EVENTO AUTOMOTIVO IMPERDÍVEL','Veículos abaixo da tabela FIPE','Aprovação facilitada','Entrada parcelada','Taxas especiais no evento','Estoque limitado','400+ veículos','Quem chega primeiro encontra as melhores oportunidades','+400 veículos','Taxas reduzidas','Ofertas abaixo da FIPE','Aprovação rápida','Receba as Melhores Ofertas Antes de Todo Mundo','Preencha seus dados e nossa equipe entrará em contato','QUERO PARTICIPAR DO FEIRÃO','Por Que Comprar no Feirão','Estoque variado','Facilidade no financiamento','Parcelas reduzidas','Troca facilitada','Condições válidas somente no evento','Como Funciona','PASSO 1','PASSO 2','PASSO 3','PASSO 4','Consegui aprovar meu carro muito mais rápido do que imaginava','As condições do feirão estavam muito melhores que nas lojas','Foi a melhor oportunidade que encontrei para trocar de veículo','As melhores oportunidades acabam primeiro','estoque limitado durante o evento','GARANTIR MINHA PARTICIPAÇÃO','Precisa de entrada','Posso usar meu veículo na troca','Como funciona a aprovação','Posso financiar em meu nome','As ofertas são válidas somente no evento','Seu Próximo Carro Pode Estar Aqui','Não espere o estoque acabar','QUERO PARTICIPAR','CHAMAR NO WHATSAPP','28, 29, 30 e 31 de maio'];
  const missing=LITERALS.filter(s=>!txt.includes(s));
  note('literals',{total:LITERALS.length, present:LITERALS.length-missing.length, missing});
  note('home.head',txt.slice(0,700));
  note('whatsapp.links', await p.evaluate(()=>[...document.querySelectorAll('a[href*="wa.me"], a[href*="chat.whatsapp"]')].map(a=>({href:a.getAttribute('href'), text:a.textContent.trim().slice(0,40), fixed:getComputedStyle(a.closest('div')||a).position})).slice(0,6)));
  note('theme', await p.evaluate(()=>{const s=getComputedStyle(document.documentElement); return {canvas:s.getPropertyValue('--background')||s.getPropertyValue('--canvas'), accent:s.getPropertyValue('--primary')||s.getPropertyValue('--accent'), font:getComputedStyle(document.body).fontFamily.slice(0,60), bodyBg:getComputedStyle(document.body).backgroundColor};}));
  note('images', await p.evaluate(()=>[...document.querySelectorAll('main img')].map(i=>({src:(i.currentSrc||i.src).slice(0,60), w:i.naturalWidth})).slice(0,5)));
  note('sections.headings', await p.evaluate(()=>[...document.querySelectorAll('main h1, main h2, main h3')].map(h=>h.textContent.trim().slice(0,60)).slice(0,20)));
  await p.screenshot({path:OUT+'/home-top.png'});
  await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight/2)); await p.waitForTimeout(800); await p.screenshot({path:OUT+'/home-mid.png'});
  await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight)); await p.waitForTimeout(800); await p.screenshot({path:OUT+'/home-bottom.png'});
  // FAQ accordion
  const acc=p.locator('main [data-state], main details, main button[aria-expanded]');
  note('faq.accordion',{controls:await acc.count()});
  const first=p.locator('main button[aria-expanded], main summary').first();
  if(await first.count()){ const before=await bodyText(p); await first.click(); await p.waitForTimeout(600); const after=await bodyText(p); note('faq.toggle',{changed:before.length!==after.length, delta:after.length-before.length}); await p.screenshot({path:OUT+'/faq-open.png'}); }
  await c.close(); }
{ const {c,p}=await ctx(); await go(p,'/cadastro');
  note('form.fields', await p.evaluate(()=>[...document.querySelectorAll('main input, main textarea, main select')].map(i=>i.name||i.getAttribute('aria-label')||i.placeholder).filter(Boolean)));
  note('form.submit', await p.evaluate(()=>[...document.querySelectorAll('main button')].map(b=>b.textContent.trim()).filter(Boolean).slice(0,6)));
  for (const [n,v] of [['nome','Ana Paula Ribeiro'],['whatsapp','(11) 98888-1234'],['cidade','São Paulo'],['veiculoDesejado','Onix 1.0 LTZ']]) await p.fill(`main input[name="${n}"]`,v).catch(()=>{});
  const btn=p.locator('main button:has-text("QUERO PARTICIPAR"), main button[type="submit"]').first();
  if(await btn.count()){ await btn.click(); await p.waitForTimeout(1600); }
  note('form.submitted',{toasts:await p.evaluate(()=>[...document.querySelectorAll('[data-sonner-toast]')].map(e=>e.innerText.replace(/\s+/g,' ').slice(0,120))), body:(await bodyText(p)).slice(0,240)});
  await p.screenshot({path:OUT+'/form.png'}); await c.close(); }
{ const {c,p}=await ctx(); await go(p,'/como-funciona'); note('timeline',(await bodyText(p)).slice(0,500)); await p.screenshot({path:OUT+'/timeline.png'});
  await go(p,'/veiculos'); note('veiculos',(await bodyText(p)).slice(0,400)); await p.screenshot({path:OUT+'/veiculos.png'}); await c.close(); }
for (const [w,h,tag] of [[390,844,'mobile'],[820,1180,'tablet']]) { const {c,p}=await ctx(w,h); const res={};
  for (const path of ['/','/cadastro','/como-funciona']) { await go(p,path,900); res[path]=await p.evaluate(()=>({scrollW:document.documentElement.scrollWidth, innerW:innerWidth, overflow:document.documentElement.scrollWidth>innerWidth+1})); await p.screenshot({path:OUT+`/${tag}${path==='/'?'-home':path.replace(/\//g,'-')}.png`,fullPage:path==='/'}); }
  note('viewport.'+tag,res); await c.close(); }
note('pageerrors',errs.slice(0,8)); note('consoleErrors',consoleErrs.slice(0,8));
fs.writeFileSync(OUT+'/rubric-evidence.json', JSON.stringify(R,null,1)); await browser.close();
