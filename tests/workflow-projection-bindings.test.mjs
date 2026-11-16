import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

process.env.VITEST = '1';
register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(`${base}plan.ts`);
const text = (name, extra = {}) => ({name, sourceType:'text', logicalType:'string', nullable:true, ...extra});
const number = (name, extra = {}) => ({name, sourceType:'number', logicalType:'number', nullable:true, ...extra});
const models = ['Shipment', 'LabRun'];
plan.entities = models.flatMap(entity => [
  {name:entity, primaryField:'name', stateField:'state', fields:[text('name'), text('state'), text('catalog', {relation:`${entity}Catalog`, sourceType:'relation'}),
    number('units'), number('unitRate'), number('total', {formula:'units * unitRate', readOnly:true}),
    number('lineTotal', {rollup:{entity:`${entity}Line`, via:'parent', aggregate:'sum', field:'amount'}, readOnly:true}), text('secret', {sensitive:true})]},
  {name:`${entity}Catalog`, primaryField:'name', fields:[text('name'), number('rate'), text('secret', {sensitive:true})]},
  {name:`${entity}Line`, primaryField:'name', fields:[text('name'), text('parent', {relation:entity, sourceType:'relation'}), number('amount')]},
  {name:`${entity}Result`, primaryField:'name', fields:[text('name'), text('source'), number('amount'), number('lineTotal'), number('rate'), text('secretCopy')]},
]);
plan.policies = [{kind:'role', id:'manager', definition:{access:'*'}},
  {kind:'role', id:'restricted', definition:{entities:Object.fromEntries(plan.entities.map(e => [e.name,
    e.name.endsWith('Catalog') ? {read:false} : {read:true, create:true, update:true, transitions:true, actions:true}]))}}];
plan.stateMachines = models.map(entity => ({entity, field:'state', states:[{value:'draft'}, {value:'ready'}], transitions:[{from:['draft'],to:'ready'}]}));
plan.workflows = [];
plan.actions = [];
const { domainRepository: repo, applyCreateWorkflowValues } = await import(`${base}repository.ts`);
const { domainDatabase: db } = await import(`${base}database.ts`);
const { workflowRequirementRefusal } = await import(`${base}workflow-bindings.ts`);
const actor = {id:'workflow-operator', role:'manager'};
test.after(() => db.close());
test.afterEach(() => {plan.workflows = []; plan.actions = [];});
let sequence = 0;
function fixture(entity) {
  const name = `${entity}-${++sequence}`;
  const catalog = repo.create(`${entity}Catalog`, {name:`Catalog ${name}`, rate:17.5, secret:'DO_NOT_EXPORT'}, actor);
  const row = repo.create(entity, {name, state:'draft', catalog:catalog.id, units:3, unitRate:12.25, secret:'PRIVATE_SOURCE'}, actor);
  repo.create(`${entity}Line`, {name:'A',parent:row.id,amount:8.25}, actor);
  repo.create(`${entity}Line`, {name:'B',parent:row.id,amount:-1.75}, actor);
  return {row, catalog};
}
function workflow(entity, trigger, overrides = {}) {
  const step = {type:'create_record', entity:`${entity}Result`, bindings:{linkedRate:{via:'catalog',field:'rate'}},
    requires:[{field:'linkedRate',operator:'>',value:0}], values:{name:'$record.name', source:'$record.id', amount:'$record.total', lineTotal:'$record.lineTotal', rate:'$record.linkedRate'}, ...overrides};
  const wf = {id:`copy-${entity}`,definition:{enabled:true},trigger:{type:trigger,entity,field:'state',to:'ready'},steps:[step]};
  plan.workflows.push(wf); return wf;
}
const results = (entity, id) => repo.rows(`${entity}Result`).filter(row => row.source === id);
function snapshot() {return ['manus_records','manus_audit'].map(table => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());}

for (const entity of models) {
  for (const door of ['transition','update','action']) {
    test(`${entity}: ${door} combines authorized computed source and current bound relation without discarding either`, () => {
      const {row,catalog} = fixture(entity);
      repo.update(`${entity}Catalog`, catalog.id, {rate:19.25}, catalog.version, actor);
      const wf = workflow(entity, door==='action'?'record_command':'record_transitioned');
      if (door==='action') {
        plan.actions.push({id:'copy',entity,workflows:[wf.id],definition:{type:'run_workflow'}});
        repo.runAction(entity,row.id,'copy',row.version,actor);
      } else if (door==='update') repo.update(entity,row.id,{state:'ready'},row.version,actor);
      else repo.transition(entity,row.id,'ready',row.version,actor);
      const made = results(entity,row.id); assert.equal(made.length,1);
      assert.equal(made[0].amount,36.75); assert.equal(made[0].lineTotal,6.5); assert.equal(made[0].rate,19.25);
    });
  }
  test(`${entity}: created record uses formula and binding, while no child rows sum to zero`, () => {
    const {catalog} = fixture(entity); workflow(entity,'record_created');
    const row = repo.create(entity,{name:'New source',state:'draft',catalog:catalog.id,units:4,unitRate:3.75},actor);
    const made = results(entity,row.id); assert.equal(made.length,1);
    assert.equal(made[0].amount,15); assert.equal(made[0].lineTotal,0); assert.equal(made[0].rate,17.5);
  });
  test(`${entity}: unmet requirement is strict even with optional insert policy`, () => {
    const {row} = fixture(entity);
    workflow(entity,'record_transitioned',{onInsertError:'log_and_continue', requires:[{field:'linkedRate',operator:'>',value:100}]});
    const before=snapshot(); assert.throws(() => repo.transition(entity,row.id,'ready',row.version,actor));
    assert.deepEqual(snapshot(),before);
  });
  test(`${entity}: denied bound relation refuses and rolls back source and audit`, () => {
    const {row} = fixture(entity); workflow(entity,'record_transitioned'); const before=snapshot();
    assert.throws(() => repo.transition(entity,row.id,'ready',row.version,{...actor,role:'restricted'}),{code:'FORBIDDEN'});
    assert.deepEqual(snapshot(),before);
  });
  test(`${entity}: raw sensitive fields cannot be copied through the workflow`, () => {
    const {row} = fixture(entity);
    workflow(entity,'record_transitioned',{bindings:undefined,requires:undefined,values:{name:'No secrets',source:'$record.id',secretCopy:'$record.secret'}});
    repo.transition(entity,row.id,'ready',row.version,actor);
    assert.equal(results(entity,row.id)[0].secretCopy,null);
  });
  test(`${entity}: pre-insert bindings read current related values and preserve sequential assignments`, () => {
    const {catalog} = fixture(entity);
    plan.workflows.push({id:'prepare',definition:{enabled:true},trigger:{type:'record_created',entity},steps:[{type:'update_record',
      bindings:{rateFromCatalog:{via:'catalog',field:'rate'}},requires:[{field:'rateFromCatalog',operator:'>',value:0}],
      values:{unitRate:'$record.rateFromCatalog',units:'$record.unitRate'}}]});
    const row = repo.create(entity,{name:'Preinsert',state:'draft',catalog:catalog.id,units:2,unitRate:1},actor);
    assert.equal(row.unitRate,17.5); assert.equal(row.units,17.5);
  });
  test(`${entity}: pre-insert denied relation and unmet requirement refuse before persistent writes`, () => {
    const {catalog} = fixture(entity);
    const step={type:'update_record',bindings:{rateFromCatalog:{via:'catalog',field:'rate'}},
      requires:[{field:'rateFromCatalog',operator:'>',value:100}],values:{unitRate:'$record.rateFromCatalog'}};
    plan.workflows.push({id:'prepare-refusal',definition:{enabled:true},trigger:{type:'record_created',entity},steps:[step]});
    const input={name:'Refused',state:'draft',catalog:catalog.id,units:1}; const before=snapshot();
    assert.throws(()=>repo.create(entity,input,actor),{code:'BAD_REQUEST'});
    assert.throws(()=>repo.create(entity,input,{...actor,role:'restricted'}),{code:'FORBIDDEN'});
    assert.deepEqual(snapshot(),before);
  });
  test(`${entity}: public create stores the actual pending ID through sequential workflow values`, () => {
    plan.workflows.push({id:'self-id',definition:{enabled:true},trigger:{type:'record_created',entity},
      steps:[{type:'update_record',values:{name:'$record.id'}}]});
    const row=repo.create(entity,{name:'Caller label',state:'draft',units:2,unitRate:3},actor);
    assert.equal(row.name,row.id); assert.equal(repo.get(entity,row.id,actor).name,row.id);
  });
}

test('plain pre-insert assignments retain ordering and pending record ID', () => {
  const steps=[{type:'update_record',values:{price:1200,charged:'$record.price',link:'$record.id'}}];
  const workflows=[{definition:{enabled:true},trigger:{type:'record_created',entity:'Line'},steps}];
  const result=applyCreateWorkflowValues(workflows,'Line',{price:1000},actor,undefined,'new-id',record=>({...record}));
  assert.deepEqual(result,{price:1200,charged:1200,link:'new-id'});
});
test('workflow field comparisons read independent values and fail closed for missing or invalid names', () => {
  const requirement={field:'occurred',operator:'>=',valueField:'minimum',message:'Before allowed date'};
  assert.equal(workflowRequirementRefusal([requirement],{occurred:'2026-08-31',minimum:'2026-08-02'}),undefined);
  assert.equal(workflowRequirementRefusal([requirement],{occurred:'2026-08-01',minimum:'2026-08-02'}),'Before allowed date');
  for (const valueField of ['absent','',42]) assert.equal(workflowRequirementRefusal([{...requirement,valueField}],{occurred:'2026-08-31'}),'Before allowed date');
  assert.equal(workflowRequirementRefusal([{field:'amount',operator:'>',value:0}],{amount:1}),undefined);
});

test('projected values and bindings retain source-tenant recipient filtering for an unscoped operator', () => {
  plan.entities.push({name:'Reviewer',primaryField:'name',fields:[text('name'),text('role'),text('enabled',{sourceType:'boolean',logicalType:'boolean'})]});
  plan.policies.push({kind:'role',id:'reviewer',definition:{subject:{entity:'Reviewer',roleField:'role'}}});
  const resultEntity=plan.entities.find(row=>row.name==='ShipmentResult');
  resultEntity.fields.push(text('recipient',{sourceType:'relation',relation:'Reviewer'}));
  const first=repo.create('Reviewer',{name:'Same tenant',role:'reviewer',enabled:true},{...actor,tenantId:'office-a'});
  const second=repo.create('Reviewer',{name:'Second same tenant',role:'reviewer',enabled:true},{...actor,tenantId:'office-a'});
  repo.create('Reviewer',{name:'Different tenant',role:'reviewer',enabled:true},{...actor,tenantId:'office-b'});
  const catalog=repo.create('ShipmentCatalog',{name:'Tenant catalog',rate:6},{...actor,tenantId:'office-a'});
  const row=repo.create('Shipment',{name:'Tenant shipment',state:'draft',catalog:catalog.id,units:3,unitRate:4},{...actor,tenantId:'office-a'});
  const wf=workflow('Shipment','record_command',{recipients:{role:'reviewer',field:'recipient'}});
  plan.actions.push({id:'distribute',entity:'Shipment',workflows:[wf.id],definition:{type:'run_workflow'}});
  repo.runAction('Shipment',row.id,'distribute',row.version,actor);
  const made=results('Shipment',row.id);
  assert.deepEqual(new Set(made.map(result=>result.recipient)),new Set([first.id,second.id]));
  assert.ok(made.every(result=>result.amount===12 && result.rate===6));
});
