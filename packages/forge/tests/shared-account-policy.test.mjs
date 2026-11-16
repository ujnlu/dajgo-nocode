import test from 'node:test';
import assert from 'node:assert/strict';
import * as accounts from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';

export function accountPlan() {
  return {
    entities: [{name:'Member',primaryField:'name',fields:[
      {name:'name',sourceType:'text'},{name:'email',sourceType:'email'},
      {name:'password',sourceType:'text'},{name:'accessLevel',sourceType:'text'},
      {name:'approval',sourceType:'text'},{name:'active',sourceType:'boolean'},
    ]}],
    policies: ['agent','lead','director'].map(role=>({kind:'role',id:role,definition:{
      subject:{entity:'Member',roleField:'accessLevel',activeWhen:{field:'approval',values:['approved']}},
      entities:{Member:{read:true,create:role!=='agent',update:true,
        ...(role==='lead'?{manageRoles:['agent']}:{})}},
    }})),
  };
}
const lead={id:'lead-1',role:'lead'};
const row=(level='agent',extra={})=>({id:'member-1',name:'Account',email:'account@example.test',password:'test-only-pass',accessLevel:level,approval:'approved',active:true,...extra});

test('a limited manager may create and edit an account with a permitted role',()=>{
  assert.equal(typeof accounts.accountManagementProblem,'function');
  assert.equal(accounts.accountManagementProblem(accountPlan(),'Member',row(),undefined,lead),undefined);
  assert.equal(accounts.accountManagementProblem(accountPlan(),'Member',{name:'Renamed'},row(),lead),undefined);
});
test('management rejects higher-role creation, promotion and edits to existing higher-role accounts',()=>{
  assert.equal(typeof accounts.accountManagementProblem,'function');
  for (const level of ['lead','director','undeclared']) {
    assert.ok(accounts.accountManagementProblem(accountPlan(),'Member',row(level),undefined,lead));
    assert.ok(accounts.accountManagementProblem(accountPlan(),'Member',{accessLevel:level},row(),lead));
    assert.ok(accounts.accountManagementProblem(accountPlan(),'Member',{password:'changed'},row(level),lead));
    assert.ok(accounts.accountManagementProblem(accountPlan(),'Member',{accessLevel:'agent'},row(level),lead));
  }
});
test('empty manageRoles grants none and malformed mapping cannot grant management',()=>{
  assert.equal(typeof accounts.accountManagementProblem,'function');
  const p=accountPlan();p.policies[1].definition.entities.Member.manageRoles=[];
  assert.ok(accounts.accountManagementProblem(p,'Member',row(),undefined,lead));
  const missing=accountPlan();for(const r of missing.policies)delete r.definition.subject.roleField;
  assert.ok(accounts.accountManagementProblem(missing,'Member',row(),undefined,lead));
});
test('ordinary account management without narrowing and non-account entities remain unchanged',()=>{
  assert.equal(typeof accounts.accountManagementProblem,'function');
  assert.equal(accounts.accountManagementProblem(accountPlan(),'Member',row('lead'),undefined,{id:'d',role:'director'}),undefined);
  assert.equal(accounts.accountManagementProblem(accountPlan(),'Document',{name:'Work'},undefined,lead),undefined);
});

test('shared account roles come from the declared discriminator, independent of policy order',()=>{
  for (const role of ['agent','lead','director']) {
    const p=accountPlan(); p.policies.reverse();
    const resolved=accounts.resolveAccountSignIn(p,'account@example.test','test-only-pass',()=>[row(role)]);
    assert.equal(resolved?.role,role);
  }
});
test('unknown or absent discriminator cannot fall back to another role',()=>{
  for(const value of [undefined,'administrator','']) {
    assert.equal(accounts.resolveAccountSignIn(accountPlan(),'account@example.test','test-only-pass',()=>[row('agent',{accessLevel:value})]),null);
  }
});
test('only explicitly allowed account states may sign in, and the active boolean still narrows',()=>{
  for(const extra of [{approval:'pending'},{approval:'disabled'},{approval:undefined},{approval:'approved',active:false}]) {
    assert.equal(accounts.resolveAccountSignIn(accountPlan(),'account@example.test','test-only-pass',()=>[row('agent',extra)]),null);
  }
});
test('live account role and approval changes revoke a session while an unchanged manager remains valid',()=>{
  const p=accountPlan();const actor={id:'account:Member:member-1',role:'lead',subjectId:'member-1',subjectEntity:'Member'};
  assert.equal(accounts.accountActorActive(p,actor,()=>[row('lead')]),true);
  assert.equal(accounts.accountActorActive(p,actor,()=>[row('agent')]),false);
  assert.equal(accounts.accountActorActive(p,actor,()=>[row('lead',{approval:'pending'})]),false);
});

test('an explicit account tenant supplies login scope and tenant managers cannot move accounts across tenants',()=>{
  const p=accountPlan();for(const policy of p.policies)policy.definition.subject.tenantField='office';
  p.policies[1].definition.entities.Member.scope='tenant';
  const current=row('agent',{office:'office-a'});
  const manager={...lead,tenantId:'office-a'};
  assert.equal(accounts.accountManagementProblem(p,'Member',current,undefined,manager),undefined);
  assert.ok(accounts.accountManagementProblem(p,'Member',{office:'office-b'},current,manager));
  assert.ok(accounts.accountManagementProblem(p,'Member',row('agent',{office:'office-b'}),undefined,manager));
  const resolved=accounts.resolveAccountSignIn(p,current.email,current.password,()=>[current]);
  assert.equal(resolved?.tenantId,'office-a');
  assert.equal(accounts.resolveAccountSignIn(p,current.email,current.password,()=>[row()]),null);
});

test('evaluation account bindings observe explicit approval and tenant declarations too',()=>{
 const p=accountPlan();for(const policy of p.policies)policy.definition.subject.tenantField='office';
 const approved=row('lead',{office:'office-a'}),pending={...approved,approval:'pending'};
 for(const account of [{identifier:approved.email,role:'lead'}, {identifier:approved.email,role:'lead',subject:{entity:'Member',id:approved.id}}]) {
  const actor=accounts.evaluationAccountActor(p,account,()=>[approved]);
  assert.equal(actor?.tenantId,'office-a');assert.equal(accounts.accountActorActive(p,actor,()=>[approved]),true);
  assert.equal(accounts.evaluationAccountActor(p,account,()=>[pending]),null);
  assert.equal(accounts.accountActorActive(p,actor,()=>[{...approved,office:'office-b'}]),false);
 }
});
test('explicit approval and tenant policies cannot bypass the last-active protected-role guard',()=>{
 const p=accountPlan();for(const policy of p.policies)policy.definition.subject.tenantField='office';
 p.policies[1].definition.subject.protectLastActive=true;
 const entity=p.entities[0],current=row('lead',{office:'office-a'});
 const actor={id:'external-admin',role:'director'};
 const refused=next=>accounts.accountMutationRefusal(p,entity,current,next,actor,()=>[current]);
 assert.ok(refused({...current,approval:'pending'}));assert.ok(refused({...current,office:'office-b'}));
 const otherTenant=row('lead',{id:'other-office',office:'office-b'});
 assert.ok(accounts.accountMutationRefusal(p,entity,current,null,actor,()=>[current,otherTenant]));
 const otherActive=row('lead',{id:'same-office',office:'office-a'});
 assert.equal(accounts.accountMutationRefusal(p,entity,current,null,actor,()=>[current,otherActive]),null);
});
