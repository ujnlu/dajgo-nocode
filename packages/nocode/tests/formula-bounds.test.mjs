import { sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {formulaValuesFor} = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/formula-fields.ts'));
test('bounded formulas preserve zero and refuse missing operands',()=>{
 const fields=[{name:'available',formula:{op:'max',left:'paid - charged',right:0}}];
 assert.equal(formulaValuesFor(fields,{paid:100,charged:60}).available,40);
 assert.equal(formulaValuesFor(fields,{paid:100,charged:110}).available,0);
 assert.equal(formulaValuesFor(fields,{paid:100}).available,null);
});
