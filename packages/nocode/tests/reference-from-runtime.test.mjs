import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {sharedFile,scratchDir,tsxRuntimeRoot,tsxRuntimeTypeScript,tsxRuntimeRequire,TSX_RUNTIME_SKIP} from './paths.mjs';
const runtime = tsxRuntimeRoot();
const ts = runtime ? tsxRuntimeTypeScript() : null;
const tsx = runtime ? tsxRuntimeRequire().resolve('tsx/cli') : null;
const options=ts&&tsx?{}:{skip:TSX_RUNTIME_SKIP};;
const {compileDomainPlan}=await import(pathToFileURL(await sharedFile('scripts','domain-plan.mjs')).href);
function contract(parent='Project',child='Assignment'){
 const text=name=>({name,type:'text'}),rel=(name,relation,extra={})=>({name,type:'relation',relation,...extra});
 const entities=[{name:'Organization',primaryField:'name',fields:[text('name')]},{name:'Person',primaryField:'name',fields:[text('name'),rel('tenancyRef','Organization')]},{name:parent,primaryField:'name',fields:[text('name'),rel('tenancyRef','Organization'),rel('person','Person')]},{name:child,primaryField:'name',fields:[text('name'),rel('tenancyRef','Organization'),rel('parent',parent),rel('person','Person',{referenceFrom:{via:'parent',field:'person'}})]}];
 return {schemaVersion:1,app:{entities,roles:{defaultRole:'manager',roles:{manager:{subject:{entity:'Person',tenantField:'tenancyRef',bindRelations:false},entities:{Organization:{read:false},Person:{read:false},[parent]:{read:'record.tenancyRef == user.tenantId',update:'record.tenancyRef == user.tenantId'},[child]:{read:'record.tenancyRef == user.tenantId',create:true,update:'record.tenancyRef == user.tenantId'}}}}}}};
}
test('compiler preserves explicit referenceFrom and rejects malformed direct relation declarations',()=>{
 const c=contract();assert.deepEqual(compileDomainPlan(c).entities.find(e=>e.name==='Assignment').fields.find(f=>f.name==='person').referenceFrom,{via:'parent',field:'person'});
 for(const bad of [null,{}, {via:'missing',field:'person'},{via:'parent',field:'missing'},{via:'parent',field:'tenancyRef'},{via:'parent',field:'person',extra:true}]){const c=contract();c.app.entities[3].fields[3].referenceFrom=bad;assert.throws(()=>compileDomainPlan(c),/referenceFrom/);}
 for(const multiplicity of [{entity:'Project',many:true},{entity:'Project',multiple:true},{entity:'Project',cardinality:'many'}]){const c=contract();c.app.entities[3].fields[2].relation=multiplicity;assert.throws(()=>compileDomainPlan(c),/referenceFrom/);}
 for(const position of [[3,2],[2,2],[3,3]]){const c=contract();c.app.entities[position[0]].fields[position[1]].type='multiSelect';assert.throws(()=>compileDomainPlan(c),/referenceFrom/);}
});
for(const [parent,child] of [['Project','Assignment'],['Job','Timesheet']])test(`actual SQLite ${parent} inherited relation boundaries`,options,async()=>{
 const dir=await scratchDir('reference-from-runtime-');await fs.cp(await sharedFile('ProviderAdapters','local-sqlite','server','manus-domain'),path.join(dir,'server/manus-domain'),{recursive:true});
 // recurrence is imported by reminders through repository.
 // Resolve common shared files through the same template path helper as other runtime tests.
 const {templateFile}=await import('./paths.mjs');await fs.cp(await templateFile('shared'),path.join(dir,'shared'),{recursive:true});
 const plan=compileDomainPlan(contract(parent,child));await fs.writeFile(path.join(dir,'package.json'),'{"type":"module"}');await fs.writeFile(path.join(dir,'server/manus-domain/plan.ts'),'export const domainPlan='+JSON.stringify(plan)+';');
 await fs.writeFile(path.join(dir,'probe.ts'),`
import assert from 'node:assert/strict';import {domainRepository as repo} from './server/manus-domain/repository';import {domainDatabase as db} from './server/manus-domain/database';import {businessRules as rules} from './server/manus-domain/business-rules';import {domainPlan as plan} from './server/manus-domain/plan';
const P=${JSON.stringify(parent)},C=${JSON.stringify(child)},actor={id:'login',role:'manager',subjectId:'manager',subjectEntity:'Person',tenantId:'org'};
function seed(entity,id,data,tenant='org'){db.prepare('INSERT INTO manus_records(entity,id,tenant_id,owner_id,version,data,created_at,updated_at) VALUES(?,?,?,?,1,?,1,1)').run(entity,id,tenant,actor.id,JSON.stringify(data));}
seed('Organization','org',{name:'Organization'});seed('Person','manager',{name:'Manager',tenancyRef:'org'});seed('Person','aaa-collision',{name:'assigned',tenancyRef:'org'});seed('Person','assigned',{name:'Assigned display name',tenancyRef:'org'});seed('Person','other',{name:'Other',tenancyRef:'org'});seed('Person','foreign',{name:'Foreign',tenancyRef:'alien'},'alien');seed(P,'parent',{name:'Parent display name',tenancyRef:'org',person:'assigned'});seed(P,'other-parent',{name:'Other parent',tenancyRef:'org',person:'other'});seed(P,'foreign-parent',{name:'Foreign parent',tenancyRef:'alien',person:'foreign'},'alien');
const input={name:'Next period',tenancyRef:'org',parent:'parent',person:'assigned'};const snapshot=()=>JSON.stringify({rows:db.prepare('SELECT * FROM manus_records ORDER BY entity,id').all(),audit:db.prepare('SELECT * FROM manus_audit ORDER BY id').all()});
function rejected(fn,label){const before=snapshot();assert.throws(fn,label);assert.equal(snapshot(),before,label+' must be atomic');}
rules.authorizeMutation=ctx=>{if(ctx.entity===P&&ctx.phase==='mutation'){assert.equal(db.isTransaction,true);assert.deepEqual(ctx.input,{});}return true;};
const row=repo.create(C,input,actor);assert.equal(row.person,'assigned');assert.throws(()=>repo.get('Person','assigned',actor));
rejected(()=>repo.create(C,{...input,person:'other'},actor),'arbitrary same tenant target');rejected(()=>repo.create(C,{...input,person:'foreign',parent:'foreign-parent'},actor),'foreign parent');rejected(()=>repo.create(C,input,{...actor,tenantId:'alien'}),'spoofed actor tenant');rejected(()=>repo.create(C,{...input,tenancyRef:'alien'},actor),'destination tenant');rejected(()=>repo.create(C,{...input,parent:'Parent display name'},actor),'parent alias');rejected(()=>repo.create(C,{...input,person:'Assigned display name'},actor),'target alias');
const grant=plan.policies.find(p=>p.id==='manager').definition.entities[P];const oldUpdate=grant.update;grant.update=false;rules.authorizeMutation=()=>true;rejected(()=>repo.create(C,input,actor),'true veto cannot grant parent manage');grant.update=oldUpdate;
rules.authorizeMutation=ctx=>!(ctx.entity===P&&ctx.phase==='mutation');rejected(()=>repo.create(C,input,actor),'parent mutation veto');rules.authorizeMutation=ctx=>!(ctx.entity===P&&ctx.phase==='capability');rejected(()=>repo.create(C,input,actor),'parent capability veto');delete rules.authorizeMutation;
rules.authorizeMutation=ctx=>{if(ctx.entity===P)throw new Error('capability unavailable');return true;};rejected(()=>repo.create(C,input,actor),'throwing parent veto');delete rules.authorizeMutation;
plan.policies.find(p=>p.id==='manager').definition.entities.Person.read=true;rejected(()=>repo.create(C,{...input,person:'other'},actor),'readable target still obeys declaration');plan.policies.find(p=>p.id==='manager').definition.entities.Person.read=false;rejected(()=>repo.create(C,{...input,person:'manager'},actor),'own subject cannot bypass declared source');
grant.updateFields=['name'];assert.equal(repo.create(C,{...input,name:'Copy read-only source'},actor).person,'assigned');delete grant.updateFields;
const parentTenantField=plan.entities.find(e=>e.name===P).fields.find(f=>f.name==='tenancyRef');parentTenantField.name='differentTenant';rejected(()=>repo.create(C,input,actor),'different named tenant field unsupported and atomic');parentTenantField.name='tenancyRef';
const oldRead=grant.read;grant.read=false;rejected(()=>repo.create(C,input,actor),'unreadable parent');grant.read=oldRead;
rules.beforeCreate=data=>({...data,parent:'other-parent'});rejected(()=>repo.create(C,input,actor),'hook rewrites effective parent');delete rules.beforeCreate;
rejected(()=>repo.update(C,row.id,{parent:'other-parent'},row.version,actor),'update effective parent with unchanged target');
rules.beforeUpdate=data=>({...data,parent:'other-parent'});rejected(()=>repo.update(C,row.id,{name:'Hook move'},row.version,actor),'update hook rewrites effective parent');delete rules.beforeUpdate;
const next=repo.update(C,row.id,{name:'Renamed'},row.version,actor);assert.equal(next.person,'assigned');
const field=plan.entities.find(e=>e.name===C).fields.find(f=>f.name==='person');const declaration=field.referenceFrom;delete field.referenceFrom;rejected(()=>repo.create(C,input,actor),'no declaration compatible denial');field.referenceFrom={via:'parent',field:'tenancyRef'};rejected(()=>repo.create(C,input,actor),'bad runtime declaration');field.referenceFrom=declaration;
db.prepare('UPDATE manus_records SET tenant_id=? WHERE entity=? AND id=?').run('alien','Person','assigned');rejected(()=>repo.create(C,input,actor),'stored target tenant');db.prepare('UPDATE manus_records SET tenant_id=? WHERE entity=? AND id=?').run('org','Person','assigned');
for(const [entity,id] of [[P,'parent'],['Person','manager']]){db.prepare('UPDATE manus_records SET tenant_id=? WHERE entity=? AND id=?').run('alien',entity,id);rejected(()=>repo.create(C,input,actor),'stored parent or subject tenant');db.prepare('UPDATE manus_records SET tenant_id=? WHERE entity=? AND id=?').run('org',entity,id);}
seed(C,'foreign-destination',{name:'Moved tenant',tenancyRef:'org',parent:'parent',person:'assigned'},'alien');rejected(()=>repo.update(C,'foreign-destination',{person:'assigned',parent:'other-parent'},1,actor),'stored destination tenant');
const loginEntity={name:'LoginAccount',primaryField:'name',fields:[{name:'name',sourceType:'text',logicalType:'string'},{name:'tenancyRef',sourceType:'relation',logicalType:'relation',relation:'Organization'}]};plan.entities.push(loginEntity);seed('LoginAccount','login-account',{name:'Separate login account',tenancyRef:'org'});const policy=plan.policies.find(p=>p.id==='manager');policy.definition.subject.entity='LoginAccount';const loginActor={...actor,subjectEntity:'LoginAccount',subjectId:'login-account'};assert.equal(repo.create(C,{...input,name:'Separate subject'},loginActor).person,'assigned');
for(const invalid of [{sourceType:'multiSelect'},{logicalType:'string'},{relation:{entity:'Organization',many:true}}]){const field=loginEntity.fields[1];const original={...field};Object.assign(field,invalid);rejected(()=>repo.create(C,input,loginActor),'separate subject requires single tenant relation');Object.assign(field,original);}
policy.definition.subject.entity='Person';
assert.equal(repo.create(C,{...input,name:'Exact id collision'},actor).person,'assigned');
db.prepare('DELETE FROM manus_records WHERE entity=? AND id=?').run('Person','assigned');rejected(()=>repo.create(C,input,actor),'deleted target');console.log('verified');
`);
 const run=spawnSync(process.execPath,[tsx,path.join(dir,'probe.ts')],{env:{...process.env,APP_DATA_DIR:path.join(dir,'data')},encoding:'utf8',timeout:30000});assert.equal(run.status,0,run.stdout+run.stderr);
});
