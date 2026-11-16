import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { forgeFile, templateFile } from './paths.mjs';
import { pathToFileURL } from 'node:url';
const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));
const base=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,base),'utf8');
test('standalone form uses supported field projection with no dangling permissions adapter',()=>{
 const s=read('template-fragment/structures/entity-view-adapters.tsx');
 assert.doesNotMatch(s,/withWritableOptions|permissions\.writableOptions/);
 assert.match(s,/const formFields = createFormFieldsFor\(fields, \[\.\.\.\(lifecycle \? \[lifecycle\.field\] : \[\]\), \.\.\.Object\.keys\(born\)\], primaryFieldNameOf\(entity\)\)/);
 assert.match(s,/usePermissions\(entity\)/);
});
test('explicit horizontal scrolling survives projection and ordinary tables keep the default layout',async()=>{
 const types=fs.readFileSync(await templateFile('client', 'src', 'business', 'types.ts'),'utf8');
 const contract=projectContract({app:{entities:[{name:'Asset',fields:[]}],views:[{id:'wide',type:'EntityList',entity:'Asset',config:{responsiveTable:'scroll'}},{id:'ordinary',type:'EntityList',entity:'Asset'}],roles:{roles:{admin:{access:'*'}}}}});
 assert.equal(contract.views[0].responsiveTable,'scroll');
 assert.equal(contract.views[1].responsiveTable,undefined);
 assert.match(types,/readonly responsiveTable\?: 'scroll'/);
 assert.match(read('template-fragment/structures/record-table.tsx'),/readonly mobileLayout\?: 'stack' \| 'scroll'/);
});
