import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
process.env.VITEST='1';register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
const format={prefix:'DOC-',padding:4,scope:'shared-document-number'};
// 「报价编号按城市独立序列」：同一列，按记录里某个字段的值各起一条序列。
plan.entities.push({
 name:'CityQuote',label:'CityQuote',primaryField:'number',deletion:{mode:'soft',managerRoles:['operator']},fields:[
 {name:'number',label:'number',sourceType:'autonumber',logicalType:'string',nullable:false,autonumberFormat:{prefix:'COT-',padding:4,scopeBy:'cidade'}},
 {name:'cidade',label:'cidade',sourceType:'text',logicalType:'string',nullable:false},
 {name:'title',label:'title',sourceType:'text',logicalType:'string',nullable:false},
 ]});
// 关系列的两种拼法（种子写目标的标识、表单写目标的 id）要落到同一条序列上。
plan.entities.push({
 name:'CityRef',label:'CityRef',primaryField:'nome',fields:[{name:'nome',label:'nome',sourceType:'text',logicalType:'string',nullable:false}]});
plan.entities.push({
 name:'CityQuoteRel',label:'CityQuoteRel',primaryField:'number',deletion:{mode:'soft',managerRoles:['operator']},fields:[
 {name:'number',label:'number',sourceType:'autonumber',logicalType:'string',nullable:false,autonumberFormat:{prefix:'REL-',padding:3,scopeBy:'cidade'}},
 {name:'cidade',label:'cidade',sourceType:'relation',logicalType:'relation',nullable:false,relation:'CityRef'},
 ]});
for(const name of ['InvoiceNumber','ReceiptNumber','IndependentNumber','NumericNumber'])plan.entities.push({
 name,label:name,primaryField:'number',deletion:{mode:'soft',managerRoles:['operator']},fields:[
 {name:'number',label:'number',sourceType:'autonumber',logicalType:'string',nullable:false,...(name==='NumericNumber'?{}:{autonumberFormat:{...format,...(name==='IndependentNumber'?{scope:'independent'}:{})}})},
 {name:'title',label:'title',sourceType:'text',logicalType:'string',nullable:false},
 ]});
plan.entities.push({name:'CityNumber',label:'CityNumber',primaryField:'number',deletion:{mode:'soft',managerRoles:['operator']},fields:[
 {name:'number',label:'number',sourceType:'autonumber',logicalType:'string',nullable:false,autonumberFormat:{prefix:'{city}-',padding:4,scopeBy:'city'}},
 {name:'city',label:'city',sourceType:'text',logicalType:'string',nullable:false},
 ]});
const {domainRepository:repo}=await import(dir+'repository.ts');
const {domainDatabase:db}=await import(dir+'database.ts');
const actor={id:'number-operator',role:'operator'};
const create=(entity='InvoiceNumber')=>repo.create(entity,{title:'Document'},actor);
test('entities with the same scope share one sequence while another scope starts independently',()=>{
 assert.equal(create().number,'DOC-0001');assert.equal(create('ReceiptNumber').number,'DOC-0002');
 assert.equal(create('IndependentNumber').number,'DOC-0001');
});
test('purging the highest document never releases its shared number',()=>{
 const row=create();assert.equal(row.number,'DOC-0003');
 repo.remove('InvoiceNumber',row.id,row.version,actor);repo.purge('InvoiceNumber',row.id,actor);
 assert.equal(create('ReceiptNumber').number,'DOC-0004');
 assert.ok(db.prepare('SELECT 1 FROM manus_autonumber_reservations WHERE scope=? AND value=?').get(format.scope,row.number));
});
test('purging a legacy trash document permanently remembers its otherwise unreserved number',()=>{
 const snapshot={id:'legacy-number',number:'DOC-0500',title:'Imported legacy',version:1,createdAt:0,updatedAt:0};
 db.prepare('INSERT INTO manus_trash(entity,id,snapshot,deleted_by,deleted_at) VALUES(?,?,?,?,?)').run('ReceiptNumber',snapshot.id,JSON.stringify(snapshot),actor.id,0);
 repo.purge('ReceiptNumber',snapshot.id,actor);
 assert.equal(create().number,'DOC-0501');
});
test('failed creates roll back their reservation and audit, and restoring preserves the original number',()=>{
 const before=db.prepare('SELECT * FROM manus_autonumber_reservations ORDER BY scope,value').all();
 const count=repo.rows('InvoiceNumber').length;
 db.exec("CREATE TRIGGER reject_number_audit BEFORE INSERT ON manus_audit WHEN NEW.entity='InvoiceNumber' AND NEW.action='create' BEGIN SELECT RAISE(ABORT,'number audit failed'); END;");
 try {assert.throws(()=>create(),/number audit failed/);assert.equal(repo.rows('InvoiceNumber').length,count);assert.deepEqual(db.prepare('SELECT * FROM manus_autonumber_reservations ORDER BY scope,value').all(),before);}
 finally {db.exec('DROP TRIGGER reject_number_audit');}
 const row=create();assert.equal(row.number,'DOC-0502');repo.remove('InvoiceNumber',row.id,row.version,actor);
 const restored=repo.restore('InvoiceNumber',row.id,actor);assert.equal(restored.number,row.number);
 assert.equal(create('ReceiptNumber').number,'DOC-0503');
});
test('unformatted autonumbers also remain reserved after purge',()=>{
 const row=create('NumericNumber');assert.equal(row.number,1);repo.remove('NumericNumber',row.id,row.version,actor);repo.purge('NumericNumber',row.id,actor);
 assert.equal(create('NumericNumber').number,2);
});

test('scopeBy 让同一列按记录字段的值各起一条序列，删除后的号也只在自己那条序列里保留',()=>{
 const mk=(cidade)=>repo.create('CityQuote',{title:'Cotação',cidade},actor);
 assert.equal(mk('Macaé').number,'COT-0001');
 assert.equal(mk('Macaé').number,'COT-0002');
 assert.equal(mk('Piracicaba').number,'COT-0001','另一座城市从 1 开始');
 const third=mk('Macaé'); assert.equal(third.number,'COT-0003');
 repo.remove('CityQuote',third.id,third.version,actor);
 assert.equal(mk('Macaé').number,'COT-0004','回收站里的 COT-0003 仍占着 Macaé 的号');
 assert.equal(mk('Piracicaba').number,'COT-0002','Piracicaba 不受 Macaé 的删除影响');
});

test('scopeBy 落在关系列上时，写 id 与写目标标识算同一座城市',()=>{
 const city=repo.create('CityRef',{nome:'Piracicaba'},actor);
 assert.equal(repo.create('CityQuoteRel',{cidade:'Piracicaba'},actor).number,'REL-001','按标识写');
 assert.equal(repo.create('CityQuoteRel',{cidade:city.id},actor).number,'REL-002','按 id 写，续同一条序列');
 assert.equal(repo.create('CityQuoteRel',{cidade:'Piracicaba'},actor).number,'REL-003');
});

// 分区之上再加前缀模板:`{city}` 换成该行的值,两座城市各自从 0001 起而主字段值不撞车。
test('a {field} prefix template spells the partition into the number',()=>{
 const mk=(city)=>repo.create('CityNumber',{title:'Q',city},actor);
 assert.equal(mk('Macaé').number,'Macaé-0001');assert.equal(mk('Macaé').number,'Macaé-0002');
 assert.equal(mk('Piracicaba').number,'Piracicaba-0001');assert.equal(mk('Macaé').number,'Macaé-0003');
 const row=mk('Piracicaba');assert.equal(row.number,'Piracicaba-0002');
 repo.remove('CityNumber',row.id,row.version,actor);repo.purge('CityNumber',row.id,actor);
 assert.equal(mk('Piracicaba').number,'Piracicaba-0003');
});
