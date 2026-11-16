import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { tsxRuntimeTypeScript } from './paths.mjs';

const ts = tsxRuntimeTypeScript();
const runtime = ts ? {} : {skip:'Document entry runtime needs NOCODE_TSX_RUNTIME'};
const file = new URL('../template-fragment/structures/record-document-actions.tsx', import.meta.url);
function render(documents, entity = 'Parcel') {
  const jsx = (type, props) => ({type, props: props ?? {}});
  const queryCalls = [];
  const externals = {
    react: {useState: value => [value, () => {}], useEffect() {}},
    'react/jsx-runtime': {jsx, jsxs:jsx, Fragment:'Fragment'},
    '@/business': {useActor:() => ({documents})},
    '@/lib/trpc': {trpc:{manusDomain:{document:{useQuery:(input, options) => {
      queryCalls.push({input, options}); return {data:undefined, isFetching:false};
    }}}}},
    './contract-i18n': {CONTRACT:{id:'delivery',locale:'en'}},
    './copy': {pick:copy=>copy.en},
    './record-pdf': {downloadRecordPdf:() => assert.fail('must not export during render')},
  };
  for (const [module, names] of Object.entries({button:['Button'], input:['Input'],label:['Label'],dialog:['Dialog','DialogContent','DialogHeader','DialogTitle','DialogDescription']})) {
    externals[`@/components/ui/${module}`] = Object.fromEntries(names.map(name=>[name,name]));
  }
  const code = ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const module = {exports:{}};
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`,{console})(name=>externals[name]??{},module,module.exports);
  const fallback = jsx('button',{children:'Unrestricted record export',onClick:()=>{}});
  const tree = module.exports.RecordDocumentActions({entity,id:'new-row',fallback,triggerLabel:'Download document'});
  return {tree,fallback,queryCalls};
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree,...nodes(tree.props?.children)];
}
for (const documents of [[],[{id:'other',entity:'Department',label:'Department label'}]]) {
  test(`unconfigured records retain their exact fallback (${documents.length})`,runtime,()=>{
    const result=render(documents); assert.equal(result.tree,result.fallback);
    assert.equal(result.queryCalls[0].options.enabled,false);
  });
}
test('declared customer document replaces unrestricted export even before document data loads',runtime,()=>{
  const result=render([{id:'delivery-slip',entity:'Parcel',kind:'receipt',label:'Delivery slip'}]);
  assert.ok(result.tree); assert.ok(!nodes(result.tree).includes(result.fallback));
  assert.ok(nodes(result.tree).some(node=>node.type==='Button'&&node.props.children==='Download document'));
  assert.equal(result.queryCalls[0].options.enabled,false);
});
test('multiple configured documents stay selectable instead of falling back to all readable fields',runtime,()=>{
  const result=render([{id:'delivery-slip',entity:'Parcel',label:'Delivery slip'},{id:'label',entity:'Parcel',label:'Shipping label'},{id:'other',entity:'Department',label:'Other'}]);
  assert.deepEqual(nodes(result.tree).filter(node=>node.type==='option'&&['delivery-slip','label','other'].includes(node.props.value)).map(node=>node.props.value),['delivery-slip','label']);
  assert.ok(!nodes(result.tree).includes(result.fallback));
});
for (const name of ['record-detail-dialog.tsx','entity-detail-view.tsx']) {
  test(`${name} places the generic export only inside the shared document fallback`,runtime,()=>{
    const source=ts.createSourceFile(name,readFileSync(new URL(`../template-fragment/structures/${name}`,import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    let generic=0;
    function visit(node, ancestors=[]) {
      if (ts.isJsxAttribute(node)&&node.name.getText(source)==='data-document-capability') {
        generic++;
        assert.ok(ancestors.some(parent=>ts.isJsxAttribute(parent)&&parent.name.getText(source)==='fallback'),'unrestricted export must not be a parallel entry');
        assert.ok(ancestors.some(parent=>ts.isJsxSelfClosingElement(parent)&&parent.tagName.getText(source)==='RecordDocumentActions'));
      }
      ts.forEachChild(node,child=>visit(child,[...ancestors,node]));
    }
    visit(source); assert.equal(generic,1);
  });
}
