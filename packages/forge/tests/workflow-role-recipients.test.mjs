import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
process.env.VITEST='1';register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
plan.entities.push({name:'Person',primaryField:'name',fields:[{name:'name',sourceType:'text',logicalType:'string',nullable:false},{name:'role',sourceType:'text',logicalType:'string',nullable:false},{name:'enabled',sourceType:'boolean',logicalType:'boolean',nullable:false}]});
plan.entities.push({name:'Notice',primaryField:'title',fields:[{name:'title',sourceType:'text',logicalType:'string',nullable:false},{name:'recipient',sourceType:'relation',logicalType:'string',relation:'Person',nullable:false},{name:'task',sourceType:'text',logicalType:'string',nullable:false}]});
plan.policies.push({kind:'role',id:'reviewer',definition:{subject:{entity:'Person',roleField:'role'}}});
const workflow={id:'notify-reviewers',definition:{enabled:true},trigger:{type:'record_created',entity:'Task'},steps:[{type:'create_record',entity:'Notice',recipients:{role:'reviewer',field:'recipient'},values:{title:'Review {{ $record.title }}',task:'$record.id'}}]};
plan.workflows.push(workflow);
const {domainRepository:repo}=await import(dir+'repository.ts');
const actor={id:'persona-operator',role:'operator'};
test('newly added active role accounts receive notices while disabled and other roles do not',()=>{
 const first=repo.create('Person',{name:'Reviewer one',role:'reviewer',enabled:true},actor);
 repo.create('Person',{name:'Disabled reviewer',role:'reviewer',enabled:false},actor);
 repo.create('Person',{name:'Worker',role:'worker',enabled:true},actor);
 const task1=repo.create('Task',{title:'First report',status:'pending'},actor);
 assert.deepEqual(repo.list('Notice',actor).filter(row=>row.task===task1.id).map(row=>row.recipient),[first.id]);
 const next=repo.create('Person',{name:'Reviewer two',role:'reviewer',enabled:true},actor);
 const task2=repo.create('Task',{title:'Second report',status:'pending'},actor);
 const notices=repo.list('Notice',actor).filter(row=>row.task===task2.id);
 assert.deepEqual(new Set(notices.map(row=>row.recipient)),new Set([first.id,next.id]));
 assert.ok(notices.every(row=>row.title==='Review Second report'));
});
test('a malformed recipient declaration rolls back the source and every generated notice',()=>{
 const before=repo.rows('Task').length,notices=repo.rows('Notice').length;
 const previous=workflow.steps[0].recipients.field;workflow.steps[0].recipients.field='title';
 try {assert.throws(()=>repo.create('Task',{title:'Must roll back',status:'pending'},actor));assert.equal(repo.rows('Task').length,before);assert.equal(repo.rows('Notice').length,notices);}
 finally {workflow.steps[0].recipients.field=previous;}
});
test('role recipients never cross an established tenant boundary',()=>{
 const tenantA={...actor,tenantId:'tenant-a'},tenantB={...actor,tenantId:'tenant-b'};
 const first=repo.create('Person',{name:'Tenant A reviewer',role:'reviewer',enabled:true},tenantA);
 repo.create('Person',{name:'Tenant B reviewer',role:'reviewer',enabled:true},tenantB);
 const task=repo.create('Task',{title:'Tenant A report',status:'pending'},tenantA);
 assert.deepEqual(repo.list('Notice',actor).filter(row=>row.task===task.id).map(row=>row.recipient),[first.id]);
});

test('declared approval and tenant fields govern dynamic recipients, including after account changes',()=>{
 const person=plan.entities.find(entity=>entity.name==='Person');
 person.fields.push({name:'office',sourceType:'text',logicalType:'string',nullable:true},{name:'approval',sourceType:'text',logicalType:'string',nullable:true});
 const role=plan.policies.find(policy=>policy.id==='reviewer'),previous=role.definition.subject;
 role.definition.subject={...previous,tenantField:'office',activeWhen:{field:'approval',values:['approved']}};
 const tenantActor={...actor,tenantId:'declared-office-a'};
 try {
  const active=repo.create('Person',{name:'Approved',role:'reviewer',enabled:true,office:'declared-office-a',approval:'approved'},actor);
  const pending=repo.create('Person',{name:'Pending',role:'reviewer',enabled:true,office:'declared-office-a',approval:'pending'},actor);
  repo.create('Person',{name:'Other office',role:'reviewer',enabled:true,office:'declared-office-b',approval:'approved'},actor);
  repo.create('Person',{name:'Disabled approved',role:'reviewer',enabled:false,office:'declared-office-a',approval:'approved'},actor);
  const task=repo.create('Task',{title:'Approval policy report',status:'pending'},tenantActor);
  assert.deepEqual(repo.rows('Notice').filter(row=>row.task===task.id).map(row=>row.recipient),[active.id]);
  repo.update('Person',active.id,{role:'worker'},active.version,actor);
  repo.update('Person',pending.id,{approval:'approved'},pending.version,actor);
  const next=repo.create('Task',{title:'Updated approval report',status:'pending'},tenantActor);
  assert.deepEqual(repo.rows('Notice').filter(row=>row.task===next.id).map(row=>row.recipient),[pending.id]);
 } finally {role.definition.subject=previous;}
});
test('transition events and explicit commands both expand role recipients at execution time',()=>{
 const previous=workflow.trigger;
 workflow.trigger={type:'record_transitioned',entity:'Task',to:'done'};
 plan.actions.push({id:'notify-role-command',entity:'Task',type:'run_workflow',workflows:[workflow.id],label:'Notify',permission:null,definition:{}});
 try {
  const task=repo.create('Task',{title:'Transition report',status:'pending'},actor);
  assert.equal(repo.rows('Notice').filter(row=>row.task===task.id).length,0);
  const wanted=repo.rows('Person').filter(row=>row.role==='reviewer'&&row.enabled!==false).map(row=>row.id);
  repo.transition('Task',task.id,'done',task.version,actor);
  assert.deepEqual(new Set(repo.rows('Notice').filter(row=>row.task===task.id).map(row=>row.recipient)),new Set(wanted));
  const commandTask=repo.create('Task',{title:'Command report',status:'pending'},actor);
  repo.runAction('Task',commandTask.id,'notify-role-command',commandTask.version,actor);
  assert.deepEqual(new Set(repo.rows('Notice').filter(row=>row.task===commandTask.id).map(row=>row.recipient)),new Set(wanted));
 } finally {workflow.trigger=previous;plan.actions.pop();}
});
test('a failed recipient insert rolls back earlier recipients, source and audits',async()=>{
 const {domainDatabase:db}=await import(dir+'database.ts');
 const beforeRows=db.prepare('SELECT * FROM manus_records ORDER BY entity,id').all();
 const beforeAudit=db.prepare('SELECT * FROM manus_audit ORDER BY id').all();
 // The first generated notice succeeds, then the second insert really fails in SQLite.
 db.exec("CREATE TRIGGER reject_second_recipient BEFORE INSERT ON manus_records WHEN NEW.entity='Notice' AND EXISTS(SELECT 1 FROM manus_records WHERE entity='Notice' AND json_extract(data,'$.task')=json_extract(NEW.data,'$.task')) BEGIN SELECT RAISE(ABORT,'second recipient failed'); END;");
 try {
  assert.throws(()=>repo.create('Task',{title:'All recipients must roll back',status:'pending'},actor),/second recipient failed/);
  assert.deepEqual(db.prepare('SELECT * FROM manus_records ORDER BY entity,id').all(),beforeRows);
  assert.deepEqual(db.prepare('SELECT * FROM manus_audit ORDER BY id').all(),beforeAudit);
 } finally {db.exec('DROP TRIGGER reject_second_recipient');}
});

test('optional recipient steps still expand every active authorized recipient on success',()=>{
 workflow.steps[0].onInsertError='log_and_continue';
 try {
  const task=repo.create('Task',{title:'Optional notification success',status:'pending'},actor);
  const wanted=repo.rows('Person').filter(row=>row.role==='reviewer'&&row.enabled!==false).map(row=>row.id);
  assert.deepEqual(new Set(repo.rows('Notice').filter(row=>row.task===task.id).map(row=>row.recipient)),new Set(wanted));
 } finally {delete workflow.steps[0].onInsertError;}
});

test('optional recipient step storage failure restores all recipients but preserves the source',async()=>{
 const {domainDatabase:db}=await import(dir+'database.ts');
 const originalPrepare=db.prepare.bind(db),originalError=console.error;
 const previousNotices=repo.rows('Notice').map(row=>row.id).sort();
 let attempted=0;const failures=[];
 workflow.steps[0].onInsertError='log_and_continue';
 db.prepare=sql=>{
  const statement=originalPrepare(sql);
  if(/^INSERT INTO manus_records /.test(sql.trim())){
   const run=statement.run.bind(statement);
   statement.run=(...args)=>{
    if(args[0]!=='Notice'||++attempted!==2)return run(...args);
    db.exec('PRAGMA query_only=ON');
    try{return run(...args);}finally{db.exec('PRAGMA query_only=OFF');}
   };
  }
  return statement;
 };
 console.error=(...values)=>failures.push(values);
 try {
  const task=repo.create('Task',{title:'Optional recipients unavailable',status:'pending'},actor);
  assert.equal(repo.get('Task',task.id,actor).title,'Optional recipients unavailable');
  assert.equal(attempted,2);
  assert.deepEqual(repo.rows('Notice').map(row=>row.id).sort(),previousNotices);
  assert.equal(failures.length,1);
  assert.equal(failures[0][0],'record_insert_failed');
  assert.equal(failures[0][1].code,8);
  assert.equal(failures[0][1].effect,workflow.id);
 } finally {db.prepare=originalPrepare;console.error=originalError;delete workflow.steps[0].onInsertError;}
});
