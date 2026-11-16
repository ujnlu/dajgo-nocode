import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
import {cp,mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {compileDomainPlan} from '../../shared/scripts/domain-plan.mjs';
import {installDatabaseProvider} from '../../shared/scripts/compile-database-provider.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
let repo,db,root;
const director={id:'director-1',role:'director'};
const lead={id:'lead-1',role:'lead',tenantId:'office-a'};
const fixture=(accessLevel='agent',office='office-a')=>({name:'Member',email:'member@example.test',password:'AccountTest!2026',accessLevel,office,approval:'approved'});
const count=()=>repo.rows('Member').length;
const forbidden=fn=>assert.throws(fn,error=>error.code==='FORBIDDEN');
test.before(async()=>{
 root=await mkdtemp(path.join(os.tmpdir(),'shared-account-runtime-'));
 process.env.APP_DATA_DIR=path.join(root,'data');
 register('./adapter-resolver.mjs',import.meta.url);
 const fields=[['name','text'],['email','email'],['password','text'],['accessLevel','text'],['office','text'],['approval','text']].map(([name,type])=>({name,label:name,type,required:true}));
 fields.find(f=>f.name==='accessLevel').options=['agent','lead','director'].map(value=>({value}));
 const subject={entity:'Member',roleField:'accessLevel',tenantField:'office',activeWhen:{field:'approval',values:['approved']}};
 const roles=Object.fromEntries(['agent','lead','director'].map(role=>[role,{subject:{...subject},entities:{Member:{read:true,create:role!=='agent',update:true,delete:role==='director',...(role==='lead'?{scope:'tenant',manageRoles:['agent']}:{}),...(role==='agent'?{updateFields:['name','password']}: {})}}}]));
 const plan=compileDomainPlan({app:{entities:[{name:'Member',label:'Members',primaryField:'name',fields}],roles:{defaultRole:'agent',roles}}});
 await mkdir(path.join(root,'server'),{recursive:true});
 await cp(path.join(ROOT,'packages/forge/templates/web-db-user/shared'),path.join(root,'shared'),{recursive:true});
 await writeFile(path.join(root,'server/routers.ts'),await readFile(path.join(ROOT,'packages/forge/templates/web-db-user/server/routers.ts'),'utf8'));
 await writeFile(path.join(root,'package.json'),JSON.stringify({type:'module',scripts:{},dependencies:{}}));
 await writeFile(path.join(root,'.gitignore'),'');
 await installDatabaseProvider({outputRoot:root,providerAdaptersRoot:path.join(ROOT,'packages/shared/ProviderAdapters'),target:{provider:'local-sqlite'},plan});
 ({domainRepository:repo}=await import(pathToFileURL(path.join(root,'server/manus-domain/repository.ts'))));
 ({domainDatabase:db}=await import(pathToFileURL(path.join(root,'server/manus-domain/database.ts'))));
});
test.after(()=>db?.close?.());
test('generated provider refuses role escalation before any row or version changes',()=>{
 const row=repo.create('Member',fixture(),director);
 for(const role of ['lead','director']){
  const before=count();forbidden(()=>repo.create('Member',fixture(role),lead));assert.equal(count(),before);
  forbidden(()=>repo.update('Member',row.id,{accessLevel:role},row.version,lead));
  assert.equal(repo.get('Member',row.id,director).version,row.version);
 }
});
test('higher-role account password reset and downgrade are forbidden and edit affordance agrees',()=>{
 const higher=repo.create('Member',fixture('director'),director);
 forbidden(()=>repo.update('Member',higher.id,{password:'HijackTest!'},higher.version,lead));
 forbidden(()=>repo.update('Member',higher.id,{accessLevel:'agent'},higher.version,lead));
 assert.equal(repo.get('Member',higher.id,director)._canUpdate,true);
 assert.equal(repo.get('Member',higher.id,lead)._canUpdate,false);
});
test('declared account tenant governs read scope when an administrator creates or moves an account',()=>{
 const local=repo.create('Member',fixture(),director);
 const foreign=repo.create('Member',fixture('agent','office-b'),director);
 assert.ok(repo.list('Member',lead).some(row=>row.id===local.id));
 assert.ok(!repo.list('Member',lead).some(row=>row.id===foreign.id));
 const moved=repo.update('Member',local.id,{office:'office-b'},local.version,director);
 assert.equal(moved.office,'office-b');
 assert.ok(!repo.list('Member',lead).some(row=>row.id===local.id));
});
test('lawful management works and empty password edits preserve the stored hash',()=>{
 const row=repo.create('Member',fixture(),lead);
 const stored=repo.rows('Member').find(item=>item.id===row.id);
 assert.match(stored.password,/^scrypt-v1\$/);
 assert.ok(!Object.hasOwn(repo.get('Member',row.id,lead),'password'));
 assert.ok(!Object.hasOwn(repo.list('Member',lead).find(item=>item.id===row.id),'password'));
 const saved=repo.update('Member',row.id,{name:'Managed member',password:''},row.version,lead);
 assert.equal(saved.name,'Managed member');
 assert.equal(repo.rows('Member').find(item=>item.id===row.id).password,stored.password);
});
