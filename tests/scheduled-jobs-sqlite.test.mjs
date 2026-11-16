import test,{beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {loadDomainModuleDir} from './domain-modules.mjs';
process.env.VITEST='1';
const runtime=await mkdtemp(path.join(tmpdir(),'scheduled-declarative-'));
process.env.APP_DATA_DIR=path.join(runtime,'data');
// The domain modules import their siblings without an extension, which only the app's
// bundler resolves; the loader copies the closure with the specifiers rewritten. The
// worker below imports the same copy by absolute URL, so it takes the loader's directory
// rather than making a second one that could rewrite differently.
const {modules,dir}=await loadDomainModuleDir(['database','business-rules','plan','scheduled-jobs']);
const base=pathToFileURL(dir).href+'/';
const {domainDatabase:db}=modules.database;
const {businessRules:rules}=modules['business-rules'];
const {domainPlan:plan}=modules.plan;
const {runScheduledJobs,startScheduledJobs,stopScheduledJobs}=modules['scheduled-jobs'];
const fields=[{name:'name',sourceType:'text',logicalType:'string',nullable:false},{name:'expires',sourceType:'date',logicalType:'date',nullable:true},{name:'state',sourceType:'status',logicalType:'enum',options:['active','archived'],nullable:false},{name:'archived',sourceType:'datetime',logicalType:'datetime',nullable:true}];
for(const name of ['Permit','Calibration'])plan.entities.push({name,label:name,primaryField:'name',fields,stateField:'state'});
after(async()=>{stopScheduledJobs();await rm(runtime,{recursive:true,force:true});});
const now=Date.parse('2027-03-14T07:00:00Z');
const job=(id='archive',entity='Permit')=>({id,entity,dailyAt:'02:15',timezone:'America/New_York',where:[{field:'expires',operator:'dateBeforeToday'},{field:'state',operator:'notIn',values:['archived']}],set:{state:'archived',archived:{clock:'iso'}},auditAction:'scheduled:archive'});
const seed=(id,expires='2027-03-13',state='active',entity='Permit')=>db.prepare('INSERT INTO manus_records(entity,id,data,version,created_at,updated_at) VALUES(?,?,?,1,0,0)').run(entity,id,JSON.stringify({name:id,expires,state}));
const raw=(id,entity='Permit')=>JSON.parse(db.prepare('SELECT data FROM manus_records WHERE entity=? AND id=?').get(entity,id).data);
const count=table=>Number(db.prepare(`SELECT count(*) n FROM ${table}`).get().n);
beforeEach(()=>{rules.scheduledJobs=[];db.exec('DROP TRIGGER IF EXISTS fail_audit; DROP TRIGGER IF EXISTS fail_ledger; DELETE FROM manus_records; DELETE FROM manus_audit;');runScheduledJobs(now);db.exec('DELETE FROM manus_scheduled_runs;');});
test('DST skipped deadline catches up; same local day, reload and next day respect ledger',async()=>{
 seed('a');rules.scheduledJobs=[job()];assert.equal(runScheduledJobs(now-60000).completed.length,0);
 assert.equal(runScheduledJobs(now).completed[0].affected,1);assert.equal(raw('a').archived,new Date(now).toISOString());
 const reload=await import(base+'scheduled-jobs.ts?reload');assert.equal(reload.runScheduledJobs(now+60000).completed.length,0);
 assert.equal(runScheduledJobs(now+86400000).completed[0].affected,0);assert.equal(count('manus_scheduled_runs'),2);
});
test('strict invalid dates, today, future and already archived rows remain unchanged',()=>{
 for(const [id,date]of [['invalid','2027-02-30'],['junk','yesterday'],['today','2027-03-14'],['future','2028-01-01'],['blank','']])seed(id,date);
 seed('closed','2027-03-01','archived');seed('expired');rules.scheduledJobs=[job()];assert.equal(runScheduledJobs(now).completed[0].affected,1);
 for(const id of ['invalid','junk','today','future','blank'])assert.equal(raw(id).state,'active');assert.equal(raw('closed').archived,undefined);assert.equal(count('manus_audit'),1);
});
for(const table of ['manus_audit','manus_scheduled_runs'])test(`${table} SQL failure rolls back source, audit and ledger and allows retry`,()=>{
 seed('a');rules.scheduledJobs=[job()];db.exec(`CREATE TRIGGER ${table==='manus_audit'?'fail_audit':'fail_ledger'} BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'injected failure'); END;`);
 assert.equal(runScheduledJobs(now).failed.length,1);assert.equal(raw('a').state,'active');assert.equal(count('manus_audit'),0);assert.equal(count('manus_scheduled_runs'),0);
 db.exec(`DROP TRIGGER ${table==='manus_audit'?'fail_audit':'fail_ledger'}`);assert.equal(runScheduledJobs(now).completed[0].affected,1);
});
test('legacy false-sync callback is rejected before invocation or queued writes',async()=>{
 seed('a');let invoked=false;rules.scheduledJobs=[{...job(),run:function(){invoked=true;return Promise.resolve().then(()=>db.exec('DELETE FROM manus_records'));}}];
 assert.throws(()=>runScheduledJobs(now),/callbacks|declarative/);await new Promise(resolve=>setImmediate(resolve));assert.equal(invoked,false);assert.equal(count('manus_records'),1);assert.equal(count('manus_scheduled_runs'),0);
});
test('validates declaration/entity/field/enum/date and duplicate IDs before mutation',()=>{
 seed('a');for(const invalid of [{...job(),entity:'Missing'},{...job(),where:[{field:'missing',operator:'dateBeforeToday'}]},{...job(),set:{state:'typo'}},{...job(),set:{expires:'2027-02-30'}},{...job(),set:{state:()=>1}},{...job(),timezone:'invalid'},{...job(),dailyAt:'24:01'}]){rules.scheduledJobs=[invalid];assert.throws(()=>runScheduledJobs(now));assert.equal(raw('a').state,'active');}
 rules.scheduledJobs=[job(),job()];assert.throws(()=>runScheduledJobs(now));
});
test('another entity and timezone uses same declarative engine; repeated fall DST runs once',()=>{
 seed('c','2027-11-06','active','Calibration');rules.scheduledJobs=[{...job('calibration','Calibration'),dailyAt:'01:30'}];const first=Date.parse('2027-11-07T05:30:00Z');
 assert.equal(runScheduledJobs(first).completed[0].affected,1);assert.equal(runScheduledJobs(first+3600000).completed.length,0);assert.equal(raw('c','Calibration').state,'archived');
});
test('ordinary seam without scheduledJobs is compatible and tests have no timer',()=>{delete rules.scheduledJobs;assert.deepEqual(runScheduledJobs(now),{completed:[],failed:[],skipped:0});assert.equal(startScheduledJobs(),null);});
test('real competing processes and a fresh restart persist one shared execution',async()=>{
 const workerPath=path.join(runtime,'worker.mjs');await writeFile(workerPath,`const {domainDatabase:db}=await import(${JSON.stringify(base+'database.ts')});const {businessRules:r}=await import(${JSON.stringify(base+'business-rules.ts')});const {domainPlan:p}=await import(${JSON.stringify(base+'plan.ts')});const {runScheduledJobs:run}=await import(${JSON.stringify(base+'scheduled-jobs.ts')});p.entities.push({name:'Permit',fields:${JSON.stringify(fields)}});db.prepare('INSERT OR IGNORE INTO manus_records(entity,id,data,version,created_at,updated_at) VALUES(?,?,?,1,0,0)').run('Permit','one',JSON.stringify({expires:'2027-03-13',state:'active'}));r.scheduledJobs=[${JSON.stringify(job())}];console.log(JSON.stringify(run(${now})));`);
 const worker=(dataDir)=>new Promise((resolve,reject)=>{const env={...process.env,APP_DATA_DIR:path.join(runtime,dataDir)};delete env.VITEST;const args=[...process.execArgv.filter(x=>x!=='--test'),workerPath];const p=spawn(process.execPath,args,{env});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('exit',code=>code?reject(Error(err)):resolve(JSON.parse(out.trim())));});
 for(let attempt=0;attempt<5;attempt++){const dataDir=`disk-${attempt}`;const results=await Promise.all([worker(dataDir),worker(dataDir)]);assert.equal(results.reduce((n,r)=>n+r.completed.length,0),1);assert.equal((await worker(dataDir)).completed.length,0);}
});

test('compiled object options accept their value but reject their display label',()=>{
 const field=plan.entities.find(e=>e.name==='Calibration').fields.find(f=>f.name==='state');const held=field.options;field.options=[{value:'active',label:'Open'},{value:'archived',label:'Closed'}];
 try{seed('object-options','2027-03-13','active','Calibration');rules.scheduledJobs=[job('objects','Calibration')];assert.equal(runScheduledJobs(now).completed[0].affected,1);assert.equal(raw('object-options','Calibration').state,'archived');rules.scheduledJobs=[{...job('bad-label','Calibration'),set:{state:'Closed'}}];assert.throws(()=>runScheduledJobs(now),/option/);}finally{field.options=held;}
});

test('millisecond timestamp and ISO expiry agree across a local-day boundary',()=>{
 const entity={name:'Lease',primaryField:'name',fields:[...fields.filter(f=>f.name!=='expires'),{name:'expires',sourceType:'timestamp',logicalType:'datetime',nullable:true}]};plan.entities.push(entity);
 try{for(const [id,date] of [['epoch',Date.parse('2027-03-13T23:00:00Z')],['iso','2027-03-13T23:00:00Z'],['today',Date.parse('2027-03-14T06:59:00Z')],['bad',1e30]])seed(id,date,'active','Lease');rules.scheduledJobs=[job('epoch','Lease')];assert.equal(runScheduledJobs(now).completed[0].affected,2);assert.equal(raw('epoch','Lease').state,'archived');assert.equal(raw('today','Lease').state,'active');assert.equal(raw('bad','Lease').state,'active');}finally{plan.entities.pop();}
});
test('set cannot overwrite primary or blank required fields',()=>{
 seed('a');for(const set of [{name:'collision'},{name:''},{state:'   '}]){rules.scheduledJobs=[{...job(),set}];assert.throws(()=>runScheduledJobs(now));assert.equal(raw('a').name,'a');assert.equal(count('manus_scheduled_runs'),0);}
});
test('set rejects relationship, identity, derived and cross-record/account mutation scopes',()=>{
 const model=plan.entities.find(e=>e.name==='Permit');const state=model.fields.find(f=>f.name==='state');
 for(const metadata of [{unique:true},{validation:{unique:true}},{relation:'Other'},{derived:true},{assignedOnCreate:true},{filledBy:'actor'},{formula:'other'},{rollup:{entity:'Other',via:'parent',aggregate:'count'}},{sensitive:true}]){const before={...state};Object.assign(state,metadata);rules.scheduledJobs=[job()];assert.throws(()=>runScheduledJobs(now),JSON.stringify(metadata));for(const key of Object.keys(state))delete state[key];Object.assign(state,before);}
 for(const policy of [{kind:'role',id:'account',definition:{subject:{entity:'Permit'}}},{kind:'rule',id:'identity',definition:{type:'validation',entity:'Permit',effect:{unique:['state']}}}]){plan.policies.push(policy);try{rules.scheduledJobs=[job()];assert.throws(()=>runScheduledJobs(now));}finally{plan.policies.pop();}}
});

test('derived temporal maintenance accepts only the engine clock, never a forged date',()=>{
 const field=plan.entities.find(e=>e.name==='Calibration').fields.find(f=>f.name==='archived');field.derived=true;
 try{seed('stamp','2027-03-13','active','Calibration');rules.scheduledJobs=[job('clock','Calibration')];assert.equal(runScheduledJobs(now).completed[0].affected,1);assert.equal(raw('stamp','Calibration').archived,new Date(now).toISOString());const held={record:raw('stamp','Calibration'),audit:count('manus_audit'),ledger:count('manus_scheduled_runs')};for(const value of ['2000-01-01T00:00:00Z',null]){rules.scheduledJobs=[{...job('forged','Calibration'),set:{archived:value}}];assert.throws(()=>runScheduledJobs(now));assert.deepEqual({record:raw('stamp','Calibration'),audit:count('manus_audit'),ledger:count('manus_scheduled_runs')},held);}}finally{delete field.derived;}
});

// The product's own acceptance tests isolate each case in a savepoint, and a scheduling
// requirement is only provable if the job runs there. The refusal this replaces threw before
// a single row moved, so `success-persisted` was unreachable for every scheduled requirement.
test('runs inside a caller savepoint, undoes only its own job on failure and leaves the outer transaction open',()=>{
 db.exec('SAVEPOINT probe');
 try{
  seed('a');rules.scheduledJobs=[job()];
  assert.equal(runScheduledJobs(now).completed[0].affected,1);
  assert.equal(raw('a').state,'archived');assert.equal(count('manus_audit'),1);assert.equal(count('manus_scheduled_runs'),1);
  // A failing job releases its own savepoint work, not the caller's rows.
  seed('b','2027-03-13','active','Calibration');
  db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON manus_audit BEGIN SELECT raise(ABORT,'no audit'); END");
  rules.scheduledJobs=[job('second','Calibration')];
  const result=runScheduledJobs(now);
  assert.equal(result.failed.length,1);assert.equal(raw('b','Calibration').state,'active');
  assert.equal(count('manus_scheduled_runs'),1);assert.equal(db.isTransaction,true);
 }finally{db.exec('ROLLBACK TO SAVEPOINT probe');db.exec('RELEASE SAVEPOINT probe');}
 // The caller's rollback takes the scheduled work with it: the ledger is state like any other.
 assert.equal(db.isTransaction,false);assert.equal(count('manus_records'),0);assert.equal(count('manus_scheduled_runs'),0);
 assert.equal(runScheduledJobs(now).completed[0].affected,0);
});

// `schedule` -- the calendar the 30-second tick could not express. Semantics under test:
// runs once when the slot is reached, never again within it, catches up exactly one missed
// occurrence after downtime, and a job with no history waits for its first live slot.
const sh=iso=>Date.parse(`${iso}+08:00`);
const scheduled=(schedule,id='cal',entity='Permit')=>({...job(id,entity),dailyAt:undefined,schedule,timezone:'Asia/Shanghai'});
const ledger=()=>db.prepare('SELECT job_id,local_day,daily_at,schedule FROM manus_scheduled_runs ORDER BY local_day').all().map(row=>({...row}));
const runAt=iso=>runScheduledJobs(sh(iso));
test('daily 09:00: not at 08:59, once at 09:00, not at 09:30, again next day; two days down catches up once',()=>{
 seed('a');rules.scheduledJobs=[scheduled({every:'day',at:'09:00'})];
 assert.deepEqual(runAt('2027-03-14T08:59:00'),{completed:[],failed:[],skipped:1});
 assert.deepEqual(runAt('2027-03-14T09:00:00').completed,[{id:'cal',day:'2027-03-14',affected:1}]);
 assert.equal(raw('a').state,'archived');
 assert.equal(runAt('2027-03-14T09:30:00').completed.length,0);
 assert.equal(runAt('2027-03-14T23:59:00').completed.length,0);
 assert.deepEqual(runAt('2027-03-15T09:00:00').completed,[{id:'cal',day:'2027-03-15',affected:0}]);
 // Down through the 16th and 17th; the restart at 08:00 on the 18th replays the latest missed slot only.
 assert.deepEqual(runAt('2027-03-18T08:00:00').completed,[{id:'cal',day:'2027-03-17',affected:0}]);
 assert.equal(runAt('2027-03-18T08:30:00').completed.length,0);
 assert.deepEqual(runAt('2027-03-18T09:00:00').completed,[{id:'cal',day:'2027-03-18',affected:0}]);
 assert.deepEqual(ledger().map(row=>row.local_day),['2027-03-14','2027-03-15','2027-03-17','2027-03-18']);
 assert.deepEqual(ledger()[0],{job_id:'cal',local_day:'2027-03-14',daily_at:'09:00',schedule:'{"every":"day","at":"09:00"}'});
});
test('monthly on the 1st: waits for a live slot on a fresh ledger, runs once per month, two months down catches up once',()=>{
 seed('a');rules.scheduledJobs=[scheduled({every:'month',dayOfMonth:1})];
 // Installed mid-month: the 1st that already passed is not "missed", so seeded rows survive first boot.
 assert.equal(runAt('2027-03-15T10:00:00').completed.length,0);assert.equal(raw('a').state,'active');
 assert.equal(runAt('2027-03-31T23:59:00').completed.length,0);
 assert.deepEqual(runAt('2027-04-01T00:00:00').completed,[{id:'cal',day:'2027-04-01',affected:1}]);
 assert.equal(runAt('2027-04-01T00:30:00').completed.length,0);assert.equal(runAt('2027-04-20T12:00:00').completed.length,0);
 assert.deepEqual(runAt('2027-05-01T00:00:00').completed,[{id:'cal',day:'2027-05-01',affected:0}]);
 // Down across 1 June and 1 July: one catch-up keyed to July's slot, June's is not replayed.
 assert.deepEqual(runAt('2027-07-03T10:00:00').completed,[{id:'cal',day:'2027-07-01',affected:0}]);
 assert.equal(runAt('2027-07-03T10:30:00').completed.length,0);
 assert.deepEqual(runAt('2027-08-01T00:00:00').completed,[{id:'cal',day:'2027-08-01',affected:0}]);
 assert.deepEqual(ledger().map(row=>row.local_day),['2027-04-01','2027-05-01','2027-07-01','2027-08-01']);
});
test('monthly `at` holds the slot until the time, and the year boundary resolves December',()=>{
 seed('a');rules.scheduledJobs=[scheduled({every:'month',dayOfMonth:1,at:'08:00'})];
 assert.equal(runAt('2027-12-01T07:59:00').completed.length,0);
 assert.deepEqual(runAt('2027-12-01T08:00:00').completed,[{id:'cal',day:'2027-12-01',affected:1}]);
 assert.equal(runAt('2027-12-31T23:59:00').completed.length,0);
 assert.deepEqual(runAt('2028-01-01T08:00:00').completed,[{id:'cal',day:'2028-01-01',affected:0}]);
 assert.equal(runAt('2028-01-01T08:00:30').completed.length,0);
});
test('weekly on Monday 07:00: 2027-03-15 is a Monday; two weeks down catches up the latest Monday once',()=>{
 seed('a');rules.scheduledJobs=[scheduled({every:'week',dayOfWeek:1,at:'07:00'})];
 assert.equal(runAt('2027-03-15T06:59:00').completed.length,0);
 assert.deepEqual(runAt('2027-03-15T07:00:00').completed,[{id:'cal',day:'2027-03-15',affected:1}]);
 assert.equal(runAt('2027-03-17T07:00:00').completed.length,0);
 assert.deepEqual(runAt('2027-03-22T07:00:00').completed,[{id:'cal',day:'2027-03-22',affected:0}]);
 assert.deepEqual(runAt('2027-04-07T09:00:00').completed,[{id:'cal',day:'2027-04-05',affected:0}]);
 assert.equal(runAt('2027-04-07T09:30:00').completed.length,0);
});
test('schedule and where compose: the slot decides when, the predicates decide which rows',()=>{
 seed('expired','2027-03-13');seed('fresh','2027-06-30');seed('done','2027-03-01','archived');
 rules.scheduledJobs=[scheduled({every:'month',dayOfMonth:1})];
 assert.equal(runAt('2027-04-01T00:00:00').completed[0].affected,1);
 assert.equal(raw('expired').state,'archived');assert.equal(raw('fresh').state,'active');assert.equal(raw('done').archived,undefined);
 assert.equal(count('manus_audit'),1);
});
test('dailyAt is the same engine as schedule {every:"day"}: identical ledger rows and catch-up',()=>{
 seed('a');rules.scheduledJobs=[{...scheduled(undefined,'legacy'),dailyAt:'09:00',schedule:undefined}];
 assert.equal(runAt('2027-03-14T08:59:00').completed.length,0);
 assert.deepEqual(runAt('2027-03-14T09:00:00').completed,[{id:'legacy',day:'2027-03-14',affected:1}]);
 assert.deepEqual(runAt('2027-03-17T08:00:00').completed,[{id:'legacy',day:'2027-03-16',affected:0}]);
 assert.deepEqual(ledger()[0],{job_id:'legacy',local_day:'2027-03-14',daily_at:'09:00',schedule:'{"every":"day","at":"09:00"}'});
});
test('malformed schedules throw with the reason before any row, audit or ledger write',()=>{
 seed('a');
 for(const [schedule,reason] of [
  [{every:'hour'},/every must be "day", "week" or "month"/],
  [{every:'month'},/dayOfMonth, an integer 1-28/],
  [{every:'month',dayOfMonth:31},/1-28/],
  [{every:'month',dayOfMonth:1,dayOfWeek:1},/dayOfWeek applies to every: "week" only/],
  [{every:'week'},/dayOfWeek, an integer 0 \(Sunday\) to 6/],
  [{every:'week',dayOfWeek:7},/dayOfWeek/],
  [{every:'day',dayOfMonth:1},/dayOfMonth applies to every: "month" only/],
  [{every:'day',at:'9:00'},/at must be "HH:mm"/],
  [{every:'day',cron:'0 9 * * *'},/unknown key "cron"/],
  [[],/schedule must be an object/],
 ]){rules.scheduledJobs=[scheduled(schedule)];assert.throws(()=>runAt('2027-04-01T00:00:00'),reason,JSON.stringify(schedule));}
 for(const both of [{...scheduled({every:'day'}),dailyAt:'09:00'},{...scheduled(undefined)}]){rules.scheduledJobs=[both];assert.throws(()=>runAt('2027-04-01T00:00:00'),/exactly one of dailyAt or schedule/);}
 assert.equal(raw('a').state,'active');assert.equal(count('manus_audit'),0);assert.equal(count('manus_scheduled_runs'),0);
});
test('a ledger created before `schedule` existed gains the column in place',()=>{
 db.exec('DROP TABLE manus_scheduled_runs; CREATE TABLE manus_scheduled_runs (job_id TEXT NOT NULL, local_day TEXT NOT NULL, daily_at TEXT NOT NULL, timezone TEXT NOT NULL, completed_at INTEGER NOT NULL, affected INTEGER NOT NULL, PRIMARY KEY (job_id, local_day))');
 db.prepare('INSERT INTO manus_scheduled_runs(job_id,local_day,daily_at,timezone,completed_at,affected) VALUES(?,?,?,?,?,?)').run('cal','2027-03-13','09:00','Asia/Shanghai',0,0);
 seed('a');rules.scheduledJobs=[scheduled({every:'day',at:'09:00'})];
 // History exists and the 14th's slot is missed: the restart catches it up on the old table, now widened.
 assert.deepEqual(runAt('2027-03-15T08:00:00').completed,[{id:'cal',day:'2027-03-14',affected:1}]);
 assert.deepEqual(ledger().map(row=>row.schedule),[null,'{"every":"day","at":"09:00"}']);
});
