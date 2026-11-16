import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveWorkflowValue,workflowValueDefects} from '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/workflow-values.ts';
test('workflow ownership stamps the business subject independently of account and tenant',()=>{
 for(const [role,subjectId] of [['reviewer','person-37'],['technician','crew-82']]){
  const c={actor:{id:'login-8',role,tenantId:'workspace-9',subjectId},record:{owner:'forged-person'},now:1};
  assert.equal(resolveWorkflowValue('$user.subjectId',c),subjectId);
  assert.equal(resolveWorkflowValue('owner:{{ $user.subjectId }}',c),'owner:'+subjectId);
  assert.equal(resolveWorkflowValue('$user.id',c),'login-8');
  assert.equal(resolveWorkflowValue('$tenant.id',c),'workspace-9');
 }
});
test('an unbound subject cannot silently fall back to the login account',()=>{
 const c={actor:{id:'login-8',role:'member'},record:{subjectId:'forged'},now:1};
 assert.equal(resolveWorkflowValue('$user.subjectId',c),null);
 assert.equal(resolveWorkflowValue('{{ $user.subjectId }}',c),'');
 assert.deepEqual(workflowValueDefects('{{ $user.subjectId }}',[]),[]);
 assert.equal(workflowValueDefects('{{ $user.subject }}',[]).length,1);
});
