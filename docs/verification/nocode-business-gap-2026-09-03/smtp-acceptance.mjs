import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const app=process.env.LAB_TEST_APP;assert.ok(app);
process.env.VITEST='1';process.env.APP_DATA_DIR=path.join(app,'.manus/smtp-acceptance');
const require=createRequire(path.join(app,'package.json'));
const {register}=await import(pathToFileURL(require.resolve('tsx/esm/api')));const unregister=register();
const {enqueueOutbox,deliverDueOutbox,getOutbox,retryOutbox}=await import(pathToFileURL(path.join(app,'server/manus-domain/integrations.ts')));
test('SMTP wire acceptance, recipient rejection and explicit retry retain honest delivery status',async()=>{
 let reject=true;const messages=[],sockets=new Set();
 const server=createServer(socket=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.write('220 localhost SMTP acceptance\r\n');
  let buffer='',receiving=false,body='';
  socket.on('data',chunk=>{
   buffer+=chunk.toString();
   while(buffer.includes('\r\n')){
    const at=buffer.indexOf('\r\n'),line=buffer.slice(0,at);buffer=buffer.slice(at+2);
    if(receiving){if(line==='.') {receiving=false;messages.push(body);body='';socket.write('250 accepted\r\n');}else body+=line+'\r\n';continue;}
    if(/^EHLO|^HELO/u.test(line))socket.write('250 localhost\r\n');
    else if(/^RCPT TO:/u.test(line))socket.write(reject?'550 recipient refused\r\n':'250 recipient accepted\r\n');
    else if(line==='DATA'){receiving=true;socket.write('354 send content\r\n');}
    else if(line==='QUIT'){socket.end('221 goodbye\r\n');}
    else socket.write('250 ok\r\n');
   }
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const integration={id:'smtp-protocol-acceptance',kind:'smtp',config:{hostEnv:'GAP_SMTP_HOST',portEnv:'GAP_SMTP_PORT',fromEnv:'GAP_SMTP_FROM',recipientFromPayload:true,allowUnauthenticated:true,requireConfigured:true}};
 Object.assign(process.env,{GAP_SMTP_HOST:'127.0.0.1',GAP_SMTP_PORT:String(server.address().port),GAP_SMTP_FROM:'sender@example.test'});
 try {
  const id=enqueueOutbox([integration],{integration:integration.id,title:'Protocol acceptance',body:'Local protocol acceptance only',payload:{to:'receiver@example.test',__requireConfigured:true}});
  const refused=await deliverDueOutbox([integration]);assert.equal(refused.sent,0);assert.equal(messages.length,0);assert.notEqual(getOutbox(id).status,'sent');assert.match(getOutbox(id).lastError,/smtp delivery failed/);
  reject=false;retryOutbox(id);const delivered=await deliverDueOutbox([integration]);assert.equal(delivered.sent,1);assert.equal(getOutbox(id).status,'sent');assert.equal(getOutbox(id).adapter,'smtp');assert.equal(messages.length,1);assert.match(messages[0],/Local protocol acceptance only/);
  delete process.env.GAP_SMTP_HOST;const missing=enqueueOutbox([integration],{integration:integration.id,title:'Unconfigured',body:'Must not send',payload:{to:'receiver@example.test',__requireConfigured:true}});
  assert.equal((await deliverDueOutbox([integration])).sent,0);assert.notEqual(getOutbox(missing).status,'sent');assert.equal(messages.length,1);
 } finally {for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));for(const key of ['GAP_SMTP_HOST','GAP_SMTP_PORT','GAP_SMTP_FROM'])delete process.env[key];unregister();}
});
