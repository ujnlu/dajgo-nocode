import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const file=path.join(HERE,'../../shared/ProviderAdapters/local-sqlite/server/manus-domain/outbox-access.ts');
const { outboxVisibleTo, outboxRetryAllowed } = await import(pathToFileURL(file));
const actor={id:'employee-1',role:'personel'};
const own={entity:'Order',recordId:'one'};
const readable=(entity,id)=>entity==='Order' && id==='one';
test('notification read follows record authorization and refuses unrelated records',()=>{
 assert.equal(outboxVisibleTo({payload:own},actor,false,readable),true);
 assert.equal(outboxVisibleTo({payload:{entity:'Order',recordId:'other'}},actor,false,readable),false);
 assert.equal(outboxVisibleTo({payload:{}},actor,false,readable),false);
});
test('deleted and denied records stay hidden, including for administrator',()=>{
 assert.equal(outboxVisibleTo({payload:own},actor,true,()=>false),false);
 assert.equal(outboxVisibleTo({payload:{}},actor,true,readable),true);
});
test('declared recipients narrow record visibility, not widen it',()=>{
 const message={payload:{...own,recipientRoles:['owner'],recipientIds:['seller-2']}};
 assert.equal(outboxVisibleTo(message,actor,false,readable),false);
 assert.equal(outboxVisibleTo(message,{...actor,id:'seller-2'},false,readable),true);
 assert.equal(outboxVisibleTo(message,{...actor,role:'owner'},false,()=>false),false);
});
test('retry is only available to an administrator who may see the message',()=>{
 assert.equal(outboxRetryAllowed({payload:own},actor,false,readable),false);
 assert.equal(outboxRetryAllowed({payload:own},actor,true,readable),true);
 assert.equal(outboxRetryAllowed({payload:own},actor,true,()=>false),false);
});
