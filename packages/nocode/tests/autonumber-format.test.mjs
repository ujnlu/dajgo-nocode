import { sharedFile, scratchDir } from './paths.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { valueForField, planFixtures } from '../scripts/fixtures.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const { formattedAutonumber } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/autonumber-format.ts'));

test('dated document numbers reset only the daily sequence, including a clean database', () => {
  const format = { prefix: 'PMP', date: 'YYYYMMDD', padding: 4 };
  const now = new Date('2026-09-03T10:00:00Z');
  assert.equal(formattedAutonumber([], format, now), 'PMP202609030001');
  assert.equal(formattedAutonumber(['PMP202609020099','PMP202609030007'], format, now), 'PMP202609030008');
  assert.equal(formattedAutonumber(['PMP202609030999'], format, now), 'PMP202609031000');
});

test('the same declaration serves non-medical document numbers and optional dates', () => {
  assert.equal(formattedAutonumber(['INV2026090012'], { prefix: 'INV', date: 'YYYYMM', padding: 4 }, new Date('2026-09-03')), 'INV2026090013');
  assert.equal(formattedAutonumber(['WO-009'], { prefix: 'WO-', padding: 3 }), 'WO-010');
  assert.equal(formattedAutonumber([], undefined), undefined);
});

test('malformed date formats and unbounded padding fail rather than silently change the identifier', () => {
  assert.throws(() => formattedAutonumber([], { date: 'YYDD', padding: 4 }), /format/i);
  assert.throws(() => formattedAutonumber([], { padding: 1000000 }), /padding/i);
});

test('declared separators preserve punctuation and continue only matching sequences', () => {
  const format={prefix:'DOC',date:'YYYYMM',padding:4,separator:'-'};
  assert.equal(formattedAutonumber(['DOC-202609-0007','DOC-202608-9999','DOC-202609-x'],format,new Date('2026-09-03')),'DOC-202609-0008');
  assert.equal(formattedAutonumber([],{prefix:'AGR',date:'YYYY',padding:1,separator:'-'},new Date('2026-09-03')),'AGR-2026-1');
  assert.equal(formattedAutonumber([],{padding:2,separator:'/'},new Date('2026-09-03')),'01');
});

test('no-separator declaration retains all legacy prefix and date combinations', () => {
  const stamp=new Date('2026-02-04T15:00:00Z');
  for (const prefix of [undefined,'','INV','WO-']) for (const date of [undefined,'YYYY','YYYYMM','YYYYMMDD']) for (const padding of [1,3,5]) {
    const formattedDate=date ? {YYYY:'2026',YYYYMM:'202602',YYYYMMDD:'20260204'}[date] : '';
    const expected=`${prefix??''}${formattedDate}${'1'.padStart(padding,'0')}`;
    assert.equal(formattedAutonumber([],{prefix,date,padding},stamp),expected);
  }
});

test('fixtures respect explicit numeric and punctuated formats instead of inventing prefixes', () => {
  const value=(format,index=0)=>valueForField({name:'code',type:'autonumber',ownerEntity:'Record',autonumberFormat:format},index,false,{},'Record');
  assert.equal(value({padding:4},2),'0003');
  assert.equal(value({prefix:'PO-',padding:3}),'PO-001');
  assert.equal(value({prefix:'DOC',padding:3,separator:'/'},7),'DOC/008');
  assert.equal(value({padding:2,separator:'-'}),'01');
  assert.throws(()=>value({padding:10000}),/padding/);
  assert.throws(()=>value({date:'YYYYDD'}),/format/);
});

test('sourceType autonumber uses the explicit format even when its UI type is text', () => {
  for (const type of ['text','autonumber']) {
    assert.equal(valueForField({name:'number',type,sourceType:'autonumber',ownerEntity:'Ticket',
      autonumberFormat:{prefix:'LAB',separator:'-',padding:3}},2,false,new Map(),'Fallback'), 'LAB-003');
  }
});

test('real fixture planning numbers primary and secondary sourceType fields without rewriting ordinary text identity', async () => {
  const root=await scratchDir('autonumber-planner-');
  const definitions=[
    {name:'Dispatch',label:'Dispatch',primaryField:'code',fields:[{name:'code',label:'Code',type:'text',sourceType:'autonumber',autonumberFormat:{prefix:'DIS',separator:'-',padding:4}},
      {name:'tracking',label:'Tracking',type:'text',sourceType:'autonumber',autonumberFormat:{prefix:'TRK',separator:'/',padding:3}}]},
    {name:'Specimen',label:'Specimen',primaryField:'code',fields:[{name:'code',label:'Code',type:'autonumber',autonumberFormat:{prefix:'LAB-',padding:3}}]},
    {name:'Contact',label:'Contact',primaryField:'name',fields:[{name:'name',label:'Name',type:'text'}]},
  ];
  const views=definitions.map(e=>({id:`${e.name}-list`,title:e.label,type:'ListView',entity:e.name,path:`/${e.name.toLowerCase()}`}));
  const app={name:'Numbered records',locale:'en',entities:definitions,views,actions:[],queries:[],workflows:[],stateMachines:[],policies:[],navigation:[],
    roles:{defaultRole:'operator',roles:{operator:{access:'*'}}}};
  await mkdir(path.join(root,'industry'),{recursive:true}); await mkdir(path.join(root,'client/src'),{recursive:true});
  await writeFile(path.join(root,'industry/final-app-definition.json'),JSON.stringify({id:'numbered-records',version:1,audience:'tob',app}));
  await writeFile(path.join(root,'client/src/contract.ts'),`export const CONTRACT: AppContract = ${JSON.stringify({...app,id:'numbered-records'},null,2)} as const;\n`);
  const result=await planFixtures(root);
  assert.equal(result.status,'planned',JSON.stringify(result));
  const planned=JSON.parse(await readFile(path.join(root,'industry/planning-response.json'),'utf8')).fixtures;
  for(const entity of ['Dispatch','Specimen']) {
    const records=planned.entities.find(row=>row.entity===entity).records; assert.ok(records.length>=2);
    records.forEach((row,index)=>{
      assert.equal(row.code, entity==='Dispatch'?`DIS-${String(index+1).padStart(4,'0')}`:`LAB-${String(index+1).padStart(3,'0')}`);
      if(entity==='Dispatch')assert.equal(row.tracking,`TRK/${String(index+1).padStart(3,'0')}`);
    });
  }
  const contacts=planned.entities.find(row=>row.entity==='Contact').records;
  assert.ok(contacts.length>=2 && contacts.every(row=>typeof row.name==='string' && !/^CON-\d+$/.test(row.name)));
});

test('a prefix that already ends with the separator is not doubled', () => {
  const format = { prefix: 'REQ-', date: 'YYYYMM', padding: 4, separator: '-' };
  assert.equal(formattedAutonumber([], format, new Date('2026-09-05')), 'REQ-202609-0001');
  assert.equal(formattedAutonumber(['REQ-202609-0003'], format, new Date('2026-09-05')), 'REQ-202609-0004');
  assert.equal(formattedAutonumber([], { prefix: 'BX-', padding: 3, separator: '-' }), 'BX-001');
  // Trimmed once: a prefix that is nothing but the separator keeps one of them.
  assert.equal(formattedAutonumber([], { prefix: '--', padding: 2, separator: '-' }), '--01');
});
