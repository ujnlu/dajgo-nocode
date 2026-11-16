import assert from 'node:assert/strict';
import test from 'node:test';
import { actorBoundRelationFields, applyActorSubjectRelations, stripActorSubjectRelations } from '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts';
const entity={name:'WorkItem',fields:[{name:'requester',sourceType:'relation',relation:'Person'},{name:'handler',sourceType:'relation',relation:{entity:'Person'}}]};
const plan={entities:[entity],policies:[{kind:'role',id:'requester',definition:{subject:{entity:'Person'},entities:{WorkItem:{read:'record.requester == user.subjectId',create:true}}}}]};
const actor={id:'account-1',role:'requester',subjectId:'person-1'};
test('two links to one subject retain their distinct business roles',()=>{
 assert.deepEqual(actorBoundRelationFields(plan,entity,'requester'),['requester']);
 assert.deepEqual(applyActorSubjectRelations(plan,entity,{requester:'forged',handler:'person-2'},actor,{entity:'Person',id:'person-1',label:'Person One'}),{requester:'person-1',handler:'person-2'});
 assert.deepEqual(stripActorSubjectRelations(plan,entity,{requester:'forged',handler:'person-2'},'requester'),{handler:'person-2'});
});
test('missing subject strips forged identity without binding the other relationship',()=>{
 assert.deepEqual(applyActorSubjectRelations(plan,entity,{requester:'forged',handler:'person-2'},actor,null),{handler:'person-2'});
});
test('legacy single relationship and broad subject grants preserve binding',()=>{
 const broad={...plan,policies:[{kind:'role',id:'requester',definition:{subject:{entity:'Person'},entities:{WorkItem:{read:true}}}}]};
 assert.deepEqual(actorBoundRelationFields(broad,entity,'requester'),['requester','handler']);
});
test('create does not accept a reviewer-owned relationship from a submitter',async()=>{
 const {stripForeignCreateFields}=await import('../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts');
 const declared={...entity,fields:[entity.fields[0],{...entity.fields[1],filledBy:'reviewer'}]};
 assert.deepEqual(stripForeignCreateFields(declared,{requester:'person-1',handler:'person-2'},'requester'),{requester:'person-1'});
 assert.deepEqual(stripForeignCreateFields(declared,{handler:'person-2'},'reviewer'),{handler:'person-2'});
});
test('a privileged account subject can explicitly leave relation choices unbound',()=>{
 const policy={...plan,policies:[{kind:'role',id:'requester',definition:{subject:{entity:'Person',bindRelations:false},entities:{WorkItem:{read:true}}}}]};
 assert.deepEqual(actorBoundRelationFields(policy,entity,'requester'),[]);
});
test('an entity can bind its author while a privileged role retains other relation choices',()=>{
 const policy={...plan,policies:[{kind:'role',id:'requester',definition:{subject:{entity:'Person',bindRelations:false},entities:{WorkItem:{read:true,actorFields:['requester']}}}}]};
 assert.deepEqual(actorBoundRelationFields(policy,entity,'requester'),['requester']);
 assert.deepEqual(applyActorSubjectRelations(policy,entity,{requester:'forged',handler:'person-2'},actor,{entity:'Person',id:'person-1',label:'One'}),{requester:'person-1',handler:'person-2'});
 assert.deepEqual(applyActorSubjectRelations(policy,entity,{requester:'forged',handler:'person-2'},actor,null),{handler:'person-2'});
});
test('shared-table evaluation subjects follow the declared role field',async()=>{
 const {personaSubjectOwnership}=await import('../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts');
 const policies=['admin','worker'].map(id=>({id,kind:'role',definition:{subject:{entity:'Person',roleField:'role'}}}));
 const data=new Map([['Person\0worker-1',{role:'worker'}],['Person\0admin-1',{role:'admin'}]]);
 assert.deepEqual(personaSubjectOwnership(policies,new Map([['Person',['worker-1','admin-1']]]),data),[{entity:'Person',id:'admin-1',ownerId:'persona-admin'},{entity:'Person',id:'worker-1',ownerId:'persona-worker'}]);
});
