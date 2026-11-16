import test from 'node:test';
import assert from 'node:assert/strict';
import {loginRedirectForError} from '../templates/web-db-user/client/src/lib/sessionExpiry.ts';
import {mintEvalSession,resolveEvalSession,lockedEvalSession,resetEvalSessions,evalSessionRecovery,revokeEvalSession} from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts';
const failure={data:{code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.list'}};
test('OAuth business-list 401 returns to its real provider, never the local gate',()=>{
 let calls=0;
 const result=loginRedirectForError(failure,'/contacts','',()=>{calls++;return '/oauth-entry';},{mode:null,state:'unknown'},'oauth');
 assert.equal(result,'/oauth-entry');assert.equal(calls,1);
});
test('a real idle-locked ticket survives a business refetch 401 and remains unlockable',()=>{
 resetEvalSessions();const now=Date.now();const actor={id:'eval:warehouse@sample.test',role:'manager'};
 const ticket=mintEvalSession(actor,{now:now-5000});
 assert.equal(resolveEvalSession(ticket,{now,idleMs:1000,retainOnIdle:true,touch:false}),null);
 assert.equal(lockedEvalSession(ticket,{now,idleMs:1000})?.id,actor.id);
 const result=loginRedirectForError(failure,'/shipments','',()=>'/oauth-entry',evalSessionRecovery(ticket,{now,idleMs:1000,retainOnIdle:true}),'local');
 assert.equal(result,null,'the PIN boundary must receive actor state without clearing the ticket');
 assert.equal(lockedEvalSession(ticket,{now,idleMs:1000})?.id,actor.id);
});

test('revoked local session identifies its login channel without becoming authenticated',()=>{
 resetEvalSessions();const actor={id:'account:Staff:recover',role:'manager'};const ticket=mintEvalSession(actor);
 revokeEvalSession(ticket);assert.equal(resolveEvalSession(ticket),null);
 assert.deepEqual(evalSessionRecovery(ticket),{mode:'local',state:'expired'});
 assert.match(loginRedirectForError(failure,'/staff','',()=>'/oauth-entry',evalSessionRecovery(ticket)),/^\/sign-in\?/);
 assert.equal(evalSessionRecovery('tampered-ticket'),null);
});
test('inactive account cannot claim a PIN lock and absolute-expired ticket cannot unlock',()=>{
 resetEvalSessions();const now=Date.now();const ticket=mintEvalSession({id:'revoked-person',role:'manager'},{now:now-5000});
 assert.deepEqual(evalSessionRecovery(ticket,{now,idleMs:1000,retainOnIdle:true,actorActive:()=>false}),{mode:'local',state:'expired'});
 assert.equal(lockedEvalSession(ticket,{now,idleMs:1000}),null);
 const absolute=mintEvalSession({id:'old-person',role:'manager'},{now:now-13*60*60*1000});
 assert.deepEqual(evalSessionRecovery(absolute,{now,idleMs:1000,retainOnIdle:true}),{mode:'local',state:'expired'});
 assert.equal(lockedEvalSession(absolute,{now,idleMs:1000}),null);
});
