import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
process.env.VITEST='1';
register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
plan.entities.push({name:'Notice',label:'Notice',primaryField:'title',fields:[{name:'title',sourceType:'text',logicalType:'string',nullable:false},{name:'task',sourceType:'text',logicalType:'string',nullable:false}]});
plan.workflows.push({id:'changed',definition:{enabled:true},trigger:{type:'record_transitioned',entity:'Task',to:'done'},steps:[{type:'create_record',entity:'Notice',values:{title:'Finished {{ $record.title }}',task:'$record.id'}}]});
plan.actions.push({id:'finish',entity:'Task',type:'run_workflow',workflows:['finish-flow'],label:'Finish',permission:null,definition:{}});
plan.workflows.push({id:'finish-flow',definition:{enabled:true},trigger:{type:'record_command',entity:'Task',actionId:'finish'},steps:[{type:'set_state',field:'status',to:'done'}]});
const {domainRepository:repo}=await import(dir+'repository.ts');
const actor={id:'operator-test',role:'operator'};
const notices=id=>repo.list('Notice',actor).filter(n=>n.task===id);
for(const door of ['transition','update','action']){
 test(`${door} emits one durable notice, without firing on unrelated edits`,()=>{
  const task=repo.create('Task',{title:door,status:'pending'},actor);
  assert.equal(notices(task.id).length,0);
  const edit=repo.update('Task',task.id,{title:door+' edited'},task.version,actor);
  assert.equal(notices(task.id).length,0);
  if(door==='transition')repo.transition('Task',edit.id,'done',edit.version,actor);
  else if(door==='update')repo.update('Task',edit.id,{status:'done'},edit.version,actor);
  else repo.runAction('Task',edit.id,'finish',edit.version,actor);
  assert.equal(notices(task.id).length,1);
  assert.equal(notices(task.id)[0].title,'Finished '+door+' edited');
 });
}
test('a failed downstream notice rolls back state, version and audit',()=>{
 // 缺的这个必填字段,源记录上必须**没有同名列**。`createFromWorkflow` 会把源记录上同名的值
 // 补进缺失的必填字段(声明了关系绑定却没列字段的通知/流水工作流,靠这条才写得进去),
 // 所以拿 `title` 当缺口是测不出来的:Task 自己有 `title`,补上去就创建成功了。
 // `Notice.task` 是必填,而 Task 上没有名为 `task` 的列 —— 这才是一个真的写不进去的下游。
 const invalid={id:'invalid',definition:{enabled:true},trigger:{type:'record_transitioned',entity:'Task',to:'done'},steps:[{type:'create_record',entity:'Notice',values:{title:'Rollback notice'}}]};
 plan.workflows.push(invalid);
 try{for(const door of ['transition','update','action']){
  const task=repo.create('Task',{title:'Rollback '+door,status:'pending'},actor);const history=repo.history('Task',task.id,actor);
  assert.throws(()=>door==='transition'?repo.transition('Task',task.id,'done',task.version,actor):door==='update'?repo.update('Task',task.id,{status:'done'},task.version,actor):repo.runAction('Task',task.id,'finish',task.version,actor));
  assert.equal(repo.get('Task',task.id,actor).status,'pending');assert.equal(repo.get('Task',task.id,actor).version,task.version);assert.deepEqual(repo.history('Task',task.id,actor),history);assert.equal(notices(task.id).length,0);
 }}finally{plan.workflows.pop();}
});
test('history preserves commit order when two events share a timestamp',async()=>{
 const {domainDatabase:db}=await import(dir+'database.ts');
 const task=repo.create('Task',{title:'Rapid workflow',status:'pending'},actor);
 const insert=db.prepare('INSERT INTO manus_audit (id, entity, record_id, action, actor_id, at, detail) VALUES (?, ?, ?, ?, ?, ?, ?)');
 const at=Date.now()+1000;
 insert.run('z-first','Task',task.id,'transition:first',actor.id,at,JSON.stringify({status:'processing'}));
 insert.run('a-second','Task',task.id,'transition:second',actor.id,at,JSON.stringify({status:'done'}));
 assert.deepEqual(repo.history('Task',task.id,actor).slice(-2).map(e=>e.state),['processing','done']);
});
