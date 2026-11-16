import { forgeFile, sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Copy the production pure module with its relative shared dependency intact.
const root=fs.mkdtempSync(path.join(os.tmpdir(),'reminder-window-'));
fs.mkdirSync(path.join(root,'server/manus-domain'),{recursive:true});fs.mkdirSync(path.join(root,'shared'));
fs.copyFileSync(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/reminders.ts'),path.join(root,'server/manus-domain/reminders.ts'));
fs.copyFileSync(await forgeFile('templates/web-db-user/shared/recurrence.ts'),path.join(root,'shared/recurrence.ts'));
let source=fs.readFileSync(path.join(root,'server/manus-domain/reminders.ts'),'utf8').replace("'../../shared/recurrence'","'../../shared/recurrence.ts'");fs.writeFileSync(path.join(root,'server/manus-domain/reminders.ts'),source);
const {dueReminders}=await import(path.join(root,'server/manus-domain/reminders.ts'));
const reminder={id:'deadline',entity:'Invoice',dateField:'due',offsetDays:-3,integration:'mail',title:'Due',window:{days:3,timezone:'UTC'},recurrence:{frequencyField:'freq',rules:{month:{unit:'month'}}}};
test('window catches late startup and dedupes by occurrence, not sweep date',()=>{
 const row={id:'1',due:'2026-08-05',freq:'month'};
 const a=dueReminders(reminder,[row],Date.parse('2026-09-02T12:00Z'));
 const b=dueReminders(reminder,[row],Date.parse('2026-09-03T12:00Z'));
 assert.equal(a.length,1);assert.equal(a[0].record.due,'2026-09-05');assert.equal(a[0].dedupeKey,b[0].dedupeKey);
 assert.equal(dueReminders(reminder,[row],Date.parse('2026-09-06T12:00Z')).length,0);
});
test('per-record zero-day window and disabled reminders remain respected',()=>{
 assert.equal(dueReminders({...reminder,window:{daysField:'lead',days:3}},[{id:'1',due:'2026-09-05',lead:0}],Date.parse('2026-09-03T12:00Z')).length,0);
 assert.equal(dueReminders({...reminder,unless:{field:'enabled',values:['false']}},[{id:'1',due:'2026-09-05',enabled:false}],Date.parse('2026-09-03T12:00Z')).length,0);
});

test('exact-day reminders preserve date-only values and cross DST in calendar days',()=>{
 const previous=process.env.TZ;process.env.TZ='America/New_York';
 try{
  const exact={id:'week',entity:'Delivery',dateField:'due',offsetDays:-7,integration:'inbox',title:'Due'};
  const rows=[{id:'date',due:'2026-03-14'},{id:'time',due:'2026-03-14T12:00:00-04:00'}];
  const morning=dueReminders(exact,rows,Date.parse('2026-03-07T08:00:00-05:00'));
  assert.deepEqual(morning.map(x=>x.record.id),['date','time']);
  const evening=dueReminders(exact,rows,Date.parse('2026-03-07T23:00:00-05:00'));
  assert.deepEqual(evening.map(x=>x.dedupeKey),morning.map(x=>x.dedupeKey));
  assert.equal(dueReminders(exact,rows,Date.parse('2026-03-08T08:00:00-04:00')).length,0);
 }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
