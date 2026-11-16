import assert from 'node:assert/strict';
import test from 'node:test';
import { contributionBodyField, oneChoiceSubmission, newestContributions } from '../template-fragment/structures/related-content.ts';

test('a contribution displays its prose even when its identity is the author name', () => {
  assert.equal(contributionBodyField([{name:'name',type:'text'},{name:'message',type:'longText'}], 'name'), 'message');
  assert.equal(contributionBodyField([{name:'title',type:'text'}], 'title'), 'title');
});
test('only a bound relation and one closed choice qualify for immediate submission', () => {
  const fields=[{name:'parent',type:'relation'},{name:'choice',type:'select',options:['Like','Thank']}];
  assert.equal(oneChoiceSubmission(fields,'parent')?.name,'choice');
  assert.equal(oneChoiceSubmission([...fields,{name:'note',type:'text'}],'parent'),null);
  assert.equal(oneChoiceSubmission([{name:'choice',options:['A']}],'parent'),null);
});
test('newest content sorts ISO and numeric timestamps without mutating input', () => {
  const rows=[{id:'a',at:'2026-01-01'},{id:'b',at:Date.parse('2026-01-03')},{id:'c',at:'2026-01-02'}];
  assert.deepEqual(newestContributions(rows,[{name:'at',type:'datetime'}]).map(x=>x.id),['b','c','a']);
  assert.equal(rows[0].id,'a');
});
