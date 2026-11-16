import test from 'node:test';
import assert from 'node:assert/strict';
import { transitionReceiptFor, periodStateEditable } from '../templates/web-db-user/client/src/business/declared-state.ts';
const receipt={title:'Result',fields:['reference']};
const machine=(entity,field,from=['draft'],extra={})=>({entity,field,lifecycle:true,states:['draft','done'],transitions:[{from,to:'done',receipt}],...extra});
for(const field of ['status','state','approval']) {
 test(`${field}: explicit and wildcard receipts follow this entity and current origin`,()=>{
  const m=machine('Document',field);
  assert.deepEqual(transitionReceiptFor([machine('Other',field),m],'Document',{[field]:'draft'},'done'),receipt);
  assert.equal(transitionReceiptFor([m],'Document',{[field]:'rejected'},'done'),undefined);
  assert.deepEqual(transitionReceiptFor([machine('Document',field,['*'])],'Document',{[field]:'rejected'},'done'),receipt);
 });
 test(`${field}: period editability uses declared field and respects denied states`,()=>{
  const entities=[{name:'Inspection',stateField:field}];
  assert.equal(periodStateEditable(entities,[],'Inspection',{[field]:'draft'},['draft']),true);
  assert.equal(periodStateEditable(entities,[],'Inspection',{[field]:'done'},['draft']),false);
 });
}
test('receipt selects matching secondary machine and ignores classification order',()=>{
 const machines=[machine('Document','category',[],{lifecycle:false,transitions:[]}),machine('Document','status',['open']),machine('Document','approval',['pending'])];
 assert.deepEqual(transitionReceiptFor(machines,'Document',{category:'red',status:'closed',approval:'pending'},'done'),receipt);
});
test('no receipt is invented for missing declarations, wrong entity or a no-op',()=>{
 assert.equal(transitionReceiptFor([machine('Document','state',['*'])],'Document',{state:'done'},'done'),undefined);
 assert.equal(transitionReceiptFor([machine('Document','state')],'Other',{state:'draft'},'done'),undefined);
 assert.equal(transitionReceiptFor([machine('Document','state',['draft'],{transitions:[{from:['draft'],to:'done'}]})],'Document',{state:'draft'},'done'),undefined);
});
test('uses unique contract lifecycle fallback but fails closed for missing or ambiguous state metadata',()=>{
 assert.equal(periodStateEditable([], [machine('Inspection','approval')], 'Inspection',{approval:'draft'},['draft']),true);
 assert.equal(periodStateEditable([], [], 'Inspection',{status:'draft'},['draft']),false);
 assert.equal(periodStateEditable([], [machine('Inspection','approval'),machine('Inspection','state')], 'Inspection',{approval:'draft',state:'done'},['draft']),false);
});
test('declared state field takes precedence; unrestricted periods need a current record',()=>{
 assert.equal(periodStateEditable([{name:'Inspection',stateField:'approval'}],[machine('Inspection','status')],'Inspection',{status:'draft',approval:'done'},['draft']),false);
 assert.equal(periodStateEditable([],[],'Inspection',{},undefined),true);
 assert.equal(periodStateEditable([],[],'Inspection',undefined,undefined),false);
 assert.equal(periodStateEditable([],[],'Inspection',{status:'draft'},[]),false);
});
test('first resolved edge without receipt does not borrow a later machine receipt',()=>{
 const first=machine('Document','status',['draft'],{transitions:[{from:['draft'],to:'done'}]});
 assert.equal(transitionReceiptFor([first,machine('Document','approval')],'Document',{status:'draft',approval:'draft'},'done'),undefined);
});
