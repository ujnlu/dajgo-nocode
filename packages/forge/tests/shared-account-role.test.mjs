import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveAccountSignIn,accountActorActive} from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';
const entity={name:'User',fields:[{name:'email',sourceType:'email'},{name:'password',sourceType:'text'},{name:'role',sourceType:'select'}]};
const plan={entities:[entity],policies:['admin','worker'].map(role=>({kind:'role',id:role,definition:{subject:{entity:'User',roleField:'role'}}}))};
const signIn=role=>resolveAccountSignIn(plan,'worker@example.test','Test-only-123',()=>[{id:'u1',email:'worker@example.test',password:'Test-only-123',role}]);
test('accounts sharing a table receive their stored role, independent of declaration order',()=>{assert.equal(signIn('worker')?.role,'worker');assert.equal(signIn('admin')?.role,'admin');});
test('missing and undeclared account roles do not receive the first role',()=>{assert.equal(signIn(undefined),null);assert.equal(signIn('unlisted'),null);});
test('an issued identity loses access immediately when its persisted role changes',()=>{
 const actor=signIn('admin');
 assert.equal(accountActorActive(plan,actor,()=>[{id:'u1',role:'admin'}]),true);
 assert.equal(accountActorActive(plan,actor,()=>[{id:'u1',role:'worker'}]),false);
 assert.equal(accountActorActive(plan,actor,()=>[{id:'u1',role:'unlisted'}]),false);
});
