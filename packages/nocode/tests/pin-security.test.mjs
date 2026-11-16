import { sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
const { CredentialStore } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/credential-store.ts'));
const { hashAccountPasscode, verifyAccountPasscode } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts'));
const { mintEvalSession, resolveEvalSession, lockedEvalSession, resetEvalSessions, revokeEvalSessionsForActor } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts'));
const codec={hash:hashAccountPasscode,verify:verifyAccountPasscode};
test('a hash-only password declaration composes with PIN without hashing the hash again',()=>{
 const db=new DatabaseSync(':memory:');const passwordHash=codec.hash('PrivateTestPassword!');
 const store=new CredentialStore(db,[{identifier:'member@example.test'}],{hash:passwordHash},codec.hash('2468'),codec);
 assert.equal(store.verify('member@example.test','PrivateTestPassword!','2468'),true);
 assert.equal(store.verify('member@example.test',passwordHash,'2468'),false);
 assert.equal(db.prepare('SELECT password_hash FROM manus_credentials').get().password_hash,passwordHash);
 db.close();
});
test('password and PIN are independently required, persisted as hashes, and never written to audit',()=>{
 const db=new DatabaseSync(':memory:');const accounts=[{identifier:'owner@example.test'}];
 const store=new CredentialStore(db,accounts,'TestOnlyPassword!',codec.hash('2468'),codec);
 assert.equal(store.verify('owner@example.test','TestOnlyPassword!','2468'),true);
 assert.equal(store.verify('owner@example.test','wrong','2468'),false);
 assert.equal(store.verify('owner@example.test','TestOnlyPassword!','0000'),false);
 assert.throws(()=>store.change({id:'worker',role:'worker'},['admin'],'owner@example.test',{pin:'1357'}),/forbidden/);
 store.change({id:'owner',role:'admin'},['admin'],'owner@example.test',{pin:'1357'});
 const reopened=new CredentialStore(db,accounts,'TestOnlyPassword!',codec.hash('2468'),codec);
 assert.equal(reopened.verifyPin('owner@example.test','2468'),false);
 assert.equal(reopened.verifyPin('owner@example.test','1357'),true);
 for(const row of db.prepare('SELECT * FROM manus_credentials').all()) {
  assert.match(row.password_hash,/^scrypt-v1\$/);assert.match(row.pin_hash,/^scrypt-v1\$/);
 }
 assert.deepEqual(Object.keys(db.prepare('SELECT * FROM manus_security_audit').get()).sort(),['action','actor_id','at','id','identifier']);
 assert.equal(db.prepare('SELECT actor_id FROM manus_security_audit').get().actor_id,'owner');
 db.close();
});
test('background reads cannot renew a PIN session and exact two-minute expiry requires unlock',()=>{
 resetEvalSessions();const actor={id:'eval:owner@example.test',role:'admin'};
 const ticket=mintEvalSession(actor,{now:1000});
 const options={idleMs:120000,touch:false,retainOnIdle:true};
 assert.deepEqual(resolveEvalSession(ticket,{...options,now:100000}),actor);
 assert.equal(resolveEvalSession(ticket,{...options,now:121000}),null);
 assert.deepEqual(lockedEvalSession(ticket,{...options,now:121000}),actor);
 assert.equal(resolveEvalSession(ticket,{...options,now:121001,touch:true}),null,'activity cannot revive an already locked session');
 revokeEvalSessionsForActor(actor.id);
 assert.equal(lockedEvalSession(ticket,{...options,now:121002}),null);
});
