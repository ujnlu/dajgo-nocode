import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {templateFile, tsxRuntimeTypeScript} from './paths.mjs';

const ts=tsxRuntimeTypeScript();
const runtime=ts?{}:{skip:'Numeric form runtime needs NOCODE_TSX_RUNTIME'};
const file=await templateFile('client/src/components/structures/entity-form.tsx');
const {formCopyFor}=await import(pathToFileURL(await templateFile('client/src/components/structures/entity-form-copy.ts')).href);
function render(type, mode='create', value=123.45, bounds={min:0,max:900}) {
  const changes=[];
  const jsx=(type,props)=>({type,props:props??{}});
  const externals={
    react:{useState:value=>[value,()=>{}]},
    'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},
    '@/business/localized-contract':{CONTRACT:{locale:'en'}},
    './signature-pad':{isSignatureField:()=>false,SignaturePad:'SignaturePad'},
    './upload-signature':{classifyUpload:()=>({}),withFileDigest:v=>v,withFileName:v=>v},
    './formula-preview':{evaluateFormula:()=>null,formatFormulaPreview:()=>'',formulaPreview:()=>null},
    '@/components/ui/checkbox':{Checkbox:'Checkbox'},
    '@/components/ui/textarea':{Textarea:'Textarea'},
    '@/components/ui/select':{Select:'Select',SelectContent:'SelectContent',SelectItem:'SelectItem',SelectTrigger:'SelectTrigger',SelectValue:'SelectValue'},
    '@/components/structures/entity-form-copy':{formCopyFor},
    './date-control':{controlValue:(_type,value)=>value==null?'':String(value)},
    '@/lib/utils':{cn:()=>''}, '@/business':{stateLabel:value=>value},
    '@/components/ui/input':{Input:'Input'}, '@/components/ui/label':{Label:'Label'},
  };
  const module={exports:{}};
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  // 未知模块直接抛,不给空对象。
//
// 原先是 `externals[name]??{}`：渲染器把 `CONTRACT` 从 `@/contract` 搬到
// `@/business/localized-contract` 之后,这里拿到的是一个空对象,于是报
// `Cannot read properties of undefined (reading 'locale')` —— 一条指向渲染器的错，
// 而真相是这张桩表落后了。静默的兜底把「桩表漂移」翻译成了「产品有 bug」。
const load=name=>{
  if(!Object.hasOwn(externals,name))throw new Error(`桩表缺少 ${name} —— 渲染器新增或改名了一个导入,把它补进 externals`);
  return externals[name];
};
vm.runInNewContext(`(function(require,module,exports){${code}\n})`,{console})(load,module,module.exports);
  const tree=module.exports.EntityForm({mode,fields:[{name:'measure',label:'Measured value',type,...bounds}],values:{measure:value},onChange:(...args)=>changes.push(args)});
  function nodes(tree){if(!tree||typeof tree!=='object')return[];if(Array.isArray(tree))return tree.flatMap(nodes);return[tree,...nodes(tree.props?.children)];}
  const input=nodes(tree).find(node=>node.type==='Input');assert.ok(input);
  return{props:input.props,changes};
}
for(const type of ['number','decimal','float','currency','money','percent','rating','duration']) {
  test(`${type} accepts fractional values in create and update controls without changing bounds`,runtime,()=>{
    for(const mode of ['create','update']) {
      const {props,changes}=render(type,mode);
      assert.equal(props.type,'number');assert.equal(props.step,'any');
      assert.equal(props.min,0);assert.equal(props.max,900);assert.equal(props.value,'123.45');
      props.onChange({target:{value:'123.45'}});assert.deepEqual(changes,[['measure',123.45]]);
      props.onChange({target:{value:''}});assert.deepEqual(changes.at(-1),['measure','']);
    }
  });
}
test('integer keeps an explicit unit step while unrelated controls acquire no numeric constraints',runtime,()=>{
  const integer=render('integer','create',3).props;assert.equal(integer.step,1);assert.equal(integer.value,'3');
  for(const type of ['text','date','email']) {
    const {props}=render(type,'create','value');assert.equal(props.step,undefined);assert.equal(props.min,undefined);assert.equal(props.max,undefined);
  }
});
