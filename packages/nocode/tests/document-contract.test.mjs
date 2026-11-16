import { sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createContractLayerProjections } = await import(await sharedFile('scripts/contract-layer-projections.mjs'));
const { compileDomainPlan } = await import(await sharedFile('scripts/domain-plan.mjs'));
import { barcode39 } from '../template-fragment/structures/barcode39.ts';

test('document declarations survive the same layer projection used by scaffold', () => {
  const documents = [{ id: 'parcel-label', entity: 'Parcel', kind: 'label', label: 'Shipping',
    fields: [{ label: 'Tracking', field: 'tracking' }], pageMm: [70, 50],
    filename: {fields:[{field:'tracking'}]} }];
  const layers = createContractLayerProjections({ app: { id: 'shipping', evalAccess: false,
    entities: [{ name: 'Parcel', primaryField: 'tracking', fields: [{ name: 'tracking', type: 'string' }] }],
    views: [], documents, roles: {} } });
  assert.deepEqual(compileDomainPlan(layers.domain).documents, documents);
});

test('Code39 keeps quiet zones and framing, and refuses unsupported payloads', () => {
  const code = barcode39('A');
  assert.equal(code.bars[0][0], 10);
  assert.ok(code.width - code.bars.at(-1)[0] - code.bars.at(-1)[1] >= 10);
  assert.equal(code.bars.length, 15); // start + data + stop, each has five bars
  assert.throws(() => barcode39(''), /Code 39/i);
  assert.throws(() => barcode39('患者'), /Code 39/i);
  assert.throws(() => barcode39('A'.repeat(81)), /Code 39/i);
});
test('SMTP can declare a per-message recipient without passing credential values into the plan',()=>{
 const app={id:'shipping',evalAccess:false,entities:[],views:[],roles:{},integrations:[{id:'email',kind:'smtp',config:{hostEnv:'SMTP_HOST',recipientFromPayload:true,password:'do-not-compile'}}]};
 const plan=compileDomainPlan(createContractLayerProjections({app}).domain);
 assert.deepEqual(plan.integrations[0].config,{hostEnv:'SMTP_HOST',recipientFromPayload:true});
});

test('a template source and its selection relation survive compilation', () => {
 const templateSource={entity:'FormTemplate',fileField:'file',selectionField:'template'};
 const app={id:'forms',evalAccess:false,roles:{},views:[],entities:[
  {name:'Entry',primaryField:'name',fields:[{name:'name',type:'string'},{name:'template',type:'relation',relationEntity:'FormTemplate'},{name:'body',type:'longText',templateSource}]},
  {name:'FormTemplate',primaryField:'name',fields:[{name:'name',type:'string'},{name:'file',type:'file'}]},
 ]};
 const plan=compileDomainPlan(createContractLayerProjections({app}).domain);
 assert.deepEqual(plan.entities.find(e=>e.name==='Entry').fields.find(f=>f.name==='body').templateSource,templateSource);
});
