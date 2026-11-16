import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';import {stripTypeScriptTypes} from 'node:module';
const detail=await readFile(new URL('../template-fragment/structures/record-detail-dialog.tsx',import.meta.url),'utf8');
const render=await readFile(new URL('../template-fragment/structures/field-render.tsx',import.meta.url),'utf8');
function exportPdf(fields,current,index,subject=null){
 // 切到「下一个顶层 export」为止，而不是写死 FieldValue：两者之间后来插进了
 // useRelationImageResolver，写死终点会把那个 export 一起切进来，vm 里就是
 // `Unexpected token 'export'`。下次再插新 helper 也不会再撞。
 const resolverStart=render.indexOf('export function useRelationResolver()');
 const resolverEnd=render.indexOf('\nexport ',resolverStart+1);
 const resolverSource=render.slice(resolverStart,resolverEnd);
 const runtime={useContext:()=>({index}),RelationLabelContext:{},useActor:()=>({subject})};
 vm.runInNewContext(stripTypeScriptTypes(resolverSource.replace('export function','function'))+';resolver=useRelationResolver();',runtime);
 const handler=detail.match(/  const downloadPdf = \(\) => \{[\s\S]*?\n  \};/)?.[0];assert.ok(handler);
 const captured=[];const context={current,fields,entity:'Entry',entityLabel:'Entry',primaryFieldNameOf:()=> 'code',formatFieldValue:v=>String(v??''),downloadRecordPdf:v=>captured.push(v),resolveRelation:runtime.resolver};
 vm.runInNewContext(handler+';downloadPdf();',context);return JSON.parse(JSON.stringify(captured[0]));
}
test('default PDF uses the same permitted relation labels as the detail page',()=>{
 const fields=[{name:'code',label:'Entry',type:'text'},{name:'card',label:'Card',type:'relation',relationEntity:'Card'},{name:'operator',label:'Operator',type:'relation',relationEntity:'Operator'}];
 const result=exportPdf(fields,{code:'R-14',card:'card-uuid',operator:'operator-self'},{Card:{'card-uuid':'CARD-83'}},{entity:'Operator',id:'operator-self',label:'07'});
 assert.deepEqual(result.fields,[['Entry','R-14'],['Card','CARD-83'],['Operator','07']]);
});
test('independent shipping relation resolves only available labels and retains unreadable fallback',()=>{
 const fields=[{name:'recipient',label:'Recipient',type:'relation',relationEntity:'Recipient'},{name:'depot',label:'Depot',type:'relation',relationEntity:'Depot'},{name:'code',label:'Code',type:'text'}];
 const result=exportPdf(fields,{code:'PK-32',recipient:'r-9',depot:'hidden-depot'},{Recipient:{'r-9':'Northern Clinic'}});
 assert.deepEqual(result.fields,[['Recipient','Northern Clinic'],['Depot','hidden-depot'],['Code','PK-32']]);
});
test('detail PDF hooks into existing context resolver without new relation reads',()=>{
 assert.match(detail,/const resolveRelation = useRelationResolver\(\)/);
 const handler=detail.match(/  const downloadPdf = \(\) => \{[\s\S]*?\n  \};/)?.[0];assert.doesNotMatch(handler,/fetch\(|trpc\.|useRecords|permissions/);
});
