import path from 'node:path';
import { forgeRoot } from './lib/assets.mjs';
import {spawn} from 'node:child_process';
import {open,writeFile,readFile} from 'node:fs/promises';
const { requestedPreviewPort } = await import(path.join(await forgeRoot(), 'scripts/preview.mjs'));
export async function previewFrontend(root,{port=requestedPreviewPort()}={}){
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Preview port must be an integer between 1 and 65535');
 const app=path.join(root,'generated-app'),url=`http://localhost:${port}`;
 const prior=await readFile(path.join(root,'forge/frontend-preview.json'),'utf8').then(JSON.parse).catch(()=>null);
 if(prior?.port===port&&prior?.pid){try{process.kill(prior.pid,0);const r=await fetch(url+'/generation.json');if(r.ok)return{...prior,reused:true};}catch{/* restart a stopped preview */}}
 const logPath=path.join(root,'forge/frontend-preview.log');const log=await open(logPath,'w');const child=spawn(process.execPath,['serve.mjs',String(port)],{cwd:app,detached:true,stdio:['ignore',log.fd,log.fd]});let failure=null;child.on('error',e=>failure=e.message);child.on('exit',code=>failure=`Static preview exited ${code}`);child.unref();await log.close();
 let ready=false;for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,100));if(failure)break;try{const r=await fetch(url+'/generation.json');if(r.ok){ready=true;break;}}catch{/* wait for listener */}}
 if(!ready||failure)return{status:'blocked',delivery:'frontend-only',url,code:'STATIC_PREVIEW_NOT_LISTENING',detail:failure??'Preview did not become ready',log:(await readFile(logPath,'utf8')).slice(-1500)};
 const result={status:'ok',delivery:'frontend-only',url,port,pid:child.pid,detail:'Static file preview only; no API or business server.'};await writeFile(path.join(root,'forge/frontend-preview.json'),JSON.stringify(result));return result;
}
