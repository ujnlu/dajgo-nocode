import path from 'node:path';
import { readFile, writeFile, mkdir, cp, readdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readDelivery, validateDeliveryDecision, requestHash } from './delivery-decision.mjs';
const runtime=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../frontend-runtime');
const kinds=new Set(['dashboard','records','scan','paste','reports','budgets','categories','vendors','members','profile','settings','activity','notifications']);
export function frontendRoute(request, decision){const result=validateDeliveryDecision(request,decision);return result.status==='ok'&&result.delivery==='frontend-only';}
const deliveryBlocked=(code,detail)=>({status:'blocked',stage:'delivery-decision',code,detail});
async function frontendGuard(root){const result=await readDelivery(root);return result.status!=='ok'?result:result.delivery!=='frontend-only'?deliveryBlocked('DELIVERY_MODE_MISMATCH','A frontend manifest cannot override server delivery.'):result;}
async function manifestBinding(root,m,delivery){try{const binding=JSON.parse(await readFile(path.join(root,'forge/frontend-manifest.delivery.json'),'utf8'));return binding.requestHash===delivery.requestHash&&binding.decisionHash===delivery.decisionHash&&binding.manifestHash===requestHash(JSON.stringify(m));}catch{return false;}}
// 运行时会往这些集合里写：`audit` 写 activities、`notify` 写 notifications、saveRecord 读
// settings.largePurchase。清单里少任何一个，交付出去的第一次保存就是 TypeError（`s.activities`
// 是 undefined），在浏览器里表现为「点保存没反应」。validateManifest 只管声明得对不对；补齐是
// 这里的事 —— 派生出来的清单缺哪个集合，都不该让交付带着一条必崩的写入路径。
const WRITTEN_COLLECTIONS=['groups','users','categories','vendors','records','budgets','activities','notifications','invitations'];
export function completeSeed(seed={}){
 const out={...seed};
 for(const name of WRITTEN_COLLECTIONS)if(!Array.isArray(out[name]))out[name]=[];
 out.settings={largePurchase:200,...(out.settings??{})};
 if(!Number.isFinite(Number(out.settings.largePurchase))||Number(out.settings.largePurchase)<=0)out.settings.largePurchase=200;
 out.revision=Number.isFinite(Number(out.revision))?Number(out.revision):0;
 return out;
}
export function validateManifest(m){
 if(m?.schemaVersion!==1||!m.id||!m.name||!Array.isArray(m.views)||!m.seed) throw Error('frontend manifest requires schemaVersion, id, name, views and seed');
 for(const name of ['groupLabel','recordLabel'])if(m[name]!==undefined&&(!/^[\p{L}\p{N} _-]{1,24}$/u.test(m[name])))throw Error('invalid display label');
 const paths=new Set(),viewKinds=new Set();for(const v of m.views){if(!kinds.has(v.kind)||!/^\/[a-z0-9/-]+$/.test(v.path)||paths.has(v.path)||viewKinds.has(v.kind))throw Error('invalid or duplicate frontend view: '+v.path);paths.add(v.path);viewKinds.add(v.kind);}
 if(!m.roles?.includes('owner')||!m.roles.includes('member'))throw Error('manifest roles require owner/member');
 for(const r of m.seed.records??[]){if(!Number.isFinite(r.amount)||r.amount<=0)throw Error('record amount must be positive');}
 for(const u of m.seed.users??[]){if(!u.email||!u.password||!m.roles.includes(u.role))throw Error('invalid demo user');}
 return m;
}
export async function readFrontend(root){try{return validateManifest(JSON.parse(await readFile(path.join(root,'forge/frontend-manifest.json'),'utf8')))}catch(e){if(e.code==='ENOENT')return null;throw e;}}
export async function deriveFrontend(root,filename){
 const delivery=await frontendGuard(root);if(delivery.status!=='ok')return delivery;
 const m=validateManifest(JSON.parse(await readFile(filename,'utf8')));
 await writeFile(path.join(root,'forge/frontend-manifest.json'),JSON.stringify(m,null,2));
 await writeFile(path.join(root,'forge/frontend-manifest.delivery.json'),JSON.stringify({...delivery,manifestHash:requestHash(JSON.stringify(m))}));
 return{status:'ok',delivery:'frontend-only',manifest:'forge/frontend-manifest.json',views:m.views.length,records:m.seed.records.length,next:'nocode scaffold <root>'};
}
export async function scaffoldFrontend(root){const delivery=await frontendGuard(root);if(delivery.status!=='ok')return delivery;const m=await readFrontend(root);if(!m)return{status:'blocked',code:'FRONTEND_MANIFEST_REQUIRED',detail:'This request excludes the server. Derive a declarative frontend manifest; never enable a server stack.',next:'nocode derive <root> --frontend-manifest <manifest.json>'};if(!await manifestBinding(root,m,delivery))return deliveryBlocked('FRONTEND_MANIFEST_STALE','Re-derive the manifest for the current request and decision.');const app=path.join(root,'generated-app');const existing=await readdir(app).catch(error=>{if(error.code==='ENOENT')return [];throw error;});if(existing.some(f=>['server','drizzle','supabase','prisma'].includes(f)))return deliveryBlocked('FRONTEND_OUTPUT_CONFLICT','Existing server output cannot be reused as frontend-only output. Use a clean run root.');await mkdir(app,{recursive:true});await cp(runtime,app,{recursive:true});await mkdir(path.join(app,'data'),{recursive:true});const {seed,...config}=m;await writeFile(path.join(app,'config.json'),JSON.stringify(config,null,2));await writeFile(path.join(app,'data/seed.json'),JSON.stringify(completeSeed(seed),null,2));const escape=s=>s.replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));const html=await readFile(path.join(app,'index.html'),'utf8');await writeFile(path.join(app,'index.html'),html.replaceAll('__APP_NAME__',escape(m.name)));await writeFile(path.join(app,'manifest.json'),JSON.stringify({name:m.name,short_name:m.shortName??m.name,start_url:'/',scope:'/',display:'standalone',background_color:'#f7f8fb',theme_color:'#6555c8',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}]}));const digest=createHash('sha256');for(const f of(await readdir(runtime)).sort())digest.update(await readFile(path.join(runtime,f)));await writeFile(path.join(app,'generation.json'),JSON.stringify({generator:'dajgo-nocode/frontend',requestHash:delivery.requestHash,decisionHash:delivery.decisionHash,manifestHash:createHash('sha256').update(JSON.stringify(m)).digest('hex'),runtimeHash:digest.digest('hex'),delivery:'frontend-only'}));return{status:'ok',delivery:'frontend-only',appRoot:app,views:m.views.length,source:'no-code/dajgo-nocode/frontend-runtime',simulations:['identity','AI review'],next:'nocode fixtures <root> --apply'};}
export async function verifyFrontend(root){const delivery=await frontendGuard(root);if(delivery.status!=='ok')return delivery;const app=path.join(root,'generated-app');const m=await readFrontend(root);const {spawnSync}=await import('node:child_process');const syntax=[];for(const f of(await readdir(app)).filter(f=>f.endsWith('.js')||f.endsWith('.mjs'))){const p=spawnSync(process.execPath,['--check',path.join(app,f)],{encoding:'utf8'});syntax.push({file:f,pass:p.status===0,error:p.status? p.stderr:undefined});}const built=spawnSync(process.execPath,['build.mjs'],{cwd:app,encoding:'utf8'});const forbidden=(await readdir(app)).filter(f=>['server','drizzle','supabase','prisma'].includes(f));const report={status:syntax.every(x=>x.pass)&&built.status===0&&!forbidden.length?'ok':'blocked',delivery:'frontend-only',gates:{syntax,build:{pass:built.status===0,output:built.stdout+ built.stderr},noBackend:{pass:forbidden.length===0,forbidden},manifest:{pass:true,views:m.views.length}},score:null,limitations:'Static verification. PRD behavior requires browser evidence; no official score.'};await mkdir(path.join(root,'forge'),{recursive:true});await writeFile(path.join(root,'forge/frontend-verify.json'),JSON.stringify(report,null,2));return report;}
export async function frontendCommand(command,root,options={}){
 const delivery=await readDelivery(root);if(delivery.status!=='ok')return delivery;
 const m=await readFrontend(root);
 if(delivery.delivery==='server'){
   const generated=await readFile(path.join(root,'generated-app/generation.json'),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
   if(options.manifest||m||generated?.delivery==='frontend-only')return deliveryBlocked('DELIVERY_MODE_MISMATCH','A frontend manifest cannot override server delivery. Use a clean run root or explicitly remove the stale declaration.');
   return null;
 }
 if(command==='derive')return options.manifest?deriveFrontend(root,options.manifest):deliveryBlocked('FRONTEND_MANIFEST_REQUIRED','Use derive --frontend-manifest for frontend-only delivery.');
 if(!m)return scaffoldFrontend(root);
 if(!await manifestBinding(root,m,delivery))return deliveryBlocked('FRONTEND_MANIFEST_STALE','Re-derive the manifest for the current request and decision.');
 if(command!=='scaffold'){
   let generated;try{generated=JSON.parse(await readFile(path.join(root,'generated-app/generation.json'),'utf8'));}catch{return deliveryBlocked('FRONTEND_GENERATION_REQUIRED','Scaffold the current frontend declaration first.');}
   if(generated.requestHash!==delivery.requestHash||generated.decisionHash!==delivery.decisionHash||generated.manifestHash!==requestHash(JSON.stringify(m)))return deliveryBlocked('FRONTEND_GENERATION_STALE','Scaffold the current frontend declaration first.');
 }
 if(command==='scaffold')return scaffoldFrontend(root);
 if(command==='fixtures'){if(options.apply)await writeFile(path.join(root,'generated-app/data/seed.json'),JSON.stringify(m.seed,null,2));return{status:'ok',delivery:'frontend-only',applied:!!options.apply,records:m.seed.records.length,users:m.seed.users.length};}
 if(command==='verify')return verifyFrontend(root);
 if(command==='preview'){const {previewFrontend}=await import('./frontend-preview.mjs');return previewFrontend(root,options);}
 if(command==='smoke'||command==='judge'){const {checkFrontend}=await import('./frontend-browser.mjs');return checkFrontend(root,{...options,command});}
 return null;
}
