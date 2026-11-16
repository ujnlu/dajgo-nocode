import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const mainUrl=new URL('../templates/web-db-user/client/src/main.tsx',import.meta.url);
// Execute the real cache handler, not a replacement of its decision logic.
async function run(error,pathname='/contacts',recovery={mode:'local',state:'expired'},previousMode='local',recoveryFails=false){
 const source=await readFile(mainUrl,'utf8');
 const handler=source.match(/const redirectToLoginIfUnauthorized = \(error: unknown\) => \{[\s\S]*?\n\};/)?.[0];
 assert.ok(handler,'main must wire the shared unauthorized handler for query and mutation caches');
 let helper;
 try{helper=await import('../templates/web-db-user/client/src/lib/sessionExpiry.ts');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
 class TRPCClientError extends Error{constructor(data){super(data.message??'Unrelated translated message');this.data=data;}}
 const storage=new Map([['manus-test-persona','expired-ticket'],['manus-cookie','oauth-state']]);
 const location={pathname,search:'?scope=mine',href:'unchanged'};
 let actorUpdates=0;
 const context={TRPCClientError,window:{location,sessionStorage:{removeItem:key=>storage.delete(key)}},getLoginUrl:()=>'/oauth-entry',
  loginRedirectForError:helper?.loginRedirectForError,isSessionFailure:helper?.isSessionFailure,
  recoveringSession:null,lastAuthenticationMode:previousMode,
  trpcClient:{manusDomain:{actor:{query:async()=>{if(recoveryFails)throw new Error('Network unavailable');return {authentication:recovery,security:{pinLocked:recovery?.state==='locked'}};}}}},
  queryClient:{setQueriesData(){actorUpdates++;}},
 };
 vm.runInNewContext(handler.replace('(error: unknown)','(error)')+';globalHandler=redirectToLoginIfUnauthorized;',context);
 context.globalHandler(error instanceof Error?error:new TRPCClientError(error));
 await context.recoveringSession;
 return {location,storage,source,actorUpdates};
}
for(const path of ['manusDomain.list','manusDomain.update','manusDomain.action'])test(`${path}: explicit expired session redirects preserving requested page`,async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path});
 assert.equal(result.location.href,'/sign-in?reason=session-expired&next=%2Fcontacts%3Fscope%3Dmine');
 assert.equal(result.storage.has('manus-test-persona'),false);
 assert.equal(result.storage.get('manus-cookie'),'oauth-state');
});
test('unrelated warehouse URL also returns through local sign-in',async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.query'},'/shipments');
 assert.equal(result.location.href,'/sign-in?reason=session-expired&next=%2Fshipments%3Fscope%3Dmine');
});
for(const error of [{code:'FORBIDDEN',httpStatus:403},{code:'INTERNAL_SERVER_ERROR',httpStatus:500},{message:'Please login (10001)'},new Error('Failed to fetch')])test(`does not log out ${error.code??error.message}`,async()=>{
 const result=await run(error);assert.equal(result.location.href,'unchanged');assert.equal(result.storage.get('manus-test-persona'),'expired-ticket');
});
test('failed credential and PIN entry stay on the current screen',async()=>{
 for(const path of ['manusDomain.evalSignIn','manusDomain.accountSignIn','manusDomain.evalUnlock']){
  const result=await run({code:'UNAUTHORIZED',httpStatus:401,path});assert.equal(result.location.href,'unchanged');
 }
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.list'},'/login');assert.equal(result.location.href,'unchanged');
});
test('OAuth errors keep their configured login provider',async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'auth.me'},'/contacts',{mode:null,state:'unknown'},'oauth');
 assert.equal(result.location.href,'/oauth-entry');
});

test('explicit HTTP 401 works without a message or application code',async()=>{
 const result=await run({httpStatus:401,path:'manusDomain.get'});
 assert.match(result.location.href,/^\/sign-in\?reason=session-expired/);
});
test('conflicting forbidden status is not treated as an expired login',async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:403,path:'manusDomain.get'});
 assert.equal(result.location.href,'unchanged');
});

test('OAuth business-list failures follow actual cached OAuth identity',async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.list'},'/contacts',{mode:null,state:'unknown'},'oauth');
 assert.equal(result.location.href,'/oauth-entry');assert.equal(result.storage.get('manus-test-persona'),'expired-ticket');
});
test('PIN-locked business refetch updates the actor boundary without clearing its ticket',async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.list'},'/shipments',{mode:'local',state:'locked'});
 assert.equal(result.location.href,'unchanged');assert.equal(result.storage.get('manus-test-persona'),'expired-ticket');assert.equal(result.actorUpdates,1);
});
test('unknown identity and an already recovered active session are never guessed expired',async()=>{
 for(const recovery of [{mode:null,state:'unknown'},{mode:'local',state:'active'}]){
  const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.list'},'/shipments',recovery,null);
  assert.equal(result.location.href,'unchanged');assert.equal(result.storage.get('manus-test-persona'),'expired-ticket');
 }
});

test('failed recovery fetch never clears credentials or forces a login',async()=>{
 const result=await run({code:'UNAUTHORIZED',httpStatus:401,path:'manusDomain.list'},'/contacts',{mode:'local',state:'expired'},'local',true);
 assert.equal(result.location.href,'unchanged');assert.equal(result.storage.get('manus-test-persona'),'expired-ticket');assert.equal(result.actorUpdates,0);
});
