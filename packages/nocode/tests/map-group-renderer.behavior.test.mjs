// Executes the real map component with a hook/effect/host harness and a map adapter.
// This checks query routing, preserved input and host lifecycle, not WebGL rendering.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { tsxRuntimeTypeScript } from './paths.mjs';
const ts=tsxRuntimeTypeScript();
import * as projection from '../template-fragment/structures/map-features.ts';
const source = readFileSync(new URL('../template-fragment/structures/geographic-map-view.tsx', import.meta.url), 'utf8');
function harness(declared=false) {
 const slots=[], effects=[], maps=[]; let cursor=0, tree;
 const query=()=>({data:[],isPending:false,isError:false,retries:0,refetch(){this.retries++;}});
 const relationSource={rows:{Expedition:[{id:'p1',title:'Atlantic expedition'}]}};
 const all=query(), selected=query(); selected.data={records:[]};
 const jsx=(type,props)=>({type,props:props??{}});
 const walk=(node,fn)=>{if(Array.isArray(node))node.forEach(n=>walk(n,fn));else if(node&&typeof node==='object'){fn(node);walk(node.props?.children,fn);}};
 const react={useState(initial){const i=cursor++;slots[i]??={value:initial};return [slots[i].value,next=>slots[i].value=typeof next==='function'?next(slots[i].value):next];},useRef(initial){const i=cursor++;return slots[i]??=( {current:initial});},useMemo(fn){return fn();},useEffect(fn,deps){const i=cursor++;const old=slots[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});}};
 class Map {constructor(){this.handlers={};this.sources={};maps.push(this);}getPitch(){return this.pitch??0;}getBearing(){return this.bearing??0;}easeTo(values){Object.assign(this,values);this.handlers.pitch?.();this.handlers.rotate?.();}addControl(){}on(name,fn){this.handlers[name]=fn;}getSource(id){return this.sources[id];}getLayer(){return false;}addSource(id){this.sources[id]={setData(){}};}addLayer(){}hasImage(){return true;}addImage(){}getStyle(){return{layers:[],sources:{}};}queryRenderedFeatures(){return[];}removeLayer(){}removeSource(){delete this.sources;}fitBounds(){}remove(){this.removed=true;}resize(){} }
 // 样式表没有运行时导出,所以按后缀放行而不是逐个点名:上游给 geographic-map-view.tsx 加
 // `import './geographic-map.css'` 时,只更新了 geographic-map-recovery 的点名桩,这个文件
 // 就红了 —— 点名法的失效方式就是漏掉一个,而漏掉的那个报成 AssertionError: ./geographic-map.css。
 const externals={react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},'maplibre-gl':{default:{Map,NavigationControl:class{}}},'maplibre-gl/dist/maplibre-gl.css':{},'@/business':{ReadGate:'gate',ViewRoot:'root',usePermissions:()=>({canRead:true}),useRecords:()=>all,useDeclaredQuery:()=>selected,readableEntityFields:()=>[{name:'geometry'},{name:'project',type:'relation',relationEntity:'Expedition'}],useRelationLabels:()=>({labelOf:(_,v)=>v}),useRelationLabelSources:()=>relationSource,entityContract:()=>({primaryField:'title'})},'./map-features':projection,'./record-detail-dialog':{RecordDetailDialog:'detail'},'./copy':{pick:copy=>copy.en},'./design-system':{SECONDARY_ACTION:'secondary',PRIMARY_ACTION:'primary'},'./load-failure':{LoadFailure:'failure'},'./loading-state':{LoadingLines:'loading'},'./empty-state':{EmptyState:'empty'}};
 const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:name=>{if(name.endsWith('.css'))return{};assert.ok(name in externals,name);return externals[name];},ResizeObserver:class{observe(){}disconnect(){}}});
 const view={id:'map',title:'Map',entities:['places'],map:{geometryField:'geometry',groupField:'project'},...(declared?{query:'visiblePlaces'}:{})};
 function render(){cursor=0;tree=exports.GeographicMapView({view});for(const slot of slots)if(slot&&'current'in slot&&slot.current?.host)slot.current=null;walk(tree,node=>{if(node.props?.ref)node.props.ref.current={host:true};});while(effects.length)effects.shift()();return tree;}
 const find=type=>{const found=[];walk(tree,node=>{if(node.type===type)found.push(node);});return found;};
 const text=()=>{const output=[];const collect=n=>{if(Array.isArray(n))n.forEach(collect);else if(typeof n==='string')output.push(n);else if(n?.props)collect(n.props.children);};collect(tree);return output.join(' ');};
 return {relationSource,all,selected,maps,render,find,text,active:declared?selected:all};
}
test('actual map renderer canonicalizes authorized project aliases before rendering group toggles',{skip:!ts&&'NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app'},()=>{
 const h=harness();h.all.data=[{id:'buoy',project:'Atlantic expedition',geometry:{type:'Point',coordinates:[-20,30]}},{id:'transect',project:'p1',geometry:{type:'LineString',coordinates:[[-20,30],[-19,31]]}}];
 h.render();const groups=h.find('input').filter(n=>n.props.type==='checkbox');assert.equal(groups.length,1);assert.ok(h.text().includes('2 geographic features'));
 groups[0].props.onChange({target:{checked:false}});h.render();assert.equal(h.find('empty').length,1);
});
test('camera buttons follow actual pitch/bearing events including mouse changes',{skip:!ts&&'NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app'},()=>{
 const h=harness();h.all.data=[{id:'x',geometry:{type:'Point',coordinates:[1,2]}}];h.render();h.maps[0].handlers.load();h.render();
 const button=label=>h.find('button').find(n=>n.props.children===label);assert.equal(button('2D').props['aria-pressed'],true);
 button('3D tilt').props.onClick();h.render();assert.equal(button('3D tilt').props['aria-pressed'],true);assert.notEqual(button('3D tilt').props.className,button('2D').props.className);
 const map=h.maps[0];map.pitch=0;map.bearing=35;map.handlers.pitch();map.handlers.rotate();h.render();assert.equal(button('2D').props['aria-pressed'],true);assert.equal(button('Rotate').props['aria-pressed'],true);
 button('2D').props.onClick();h.render();assert.equal(button('Rotate').props['aria-pressed'],false);assert.equal(button('3D tilt').props['aria-pressed'],false);
});
test('delayed authorized aliases preserve unchecked state and restore every matching feature',{skip:!ts&&'NOT VERIFIED: TypeScript runtime missing'},()=>{
 const h=harness();h.relationSource.rows={};h.all.data=[{id:'a',project:'Atlantic expedition',geometry:{type:'Point',coordinates:[1,2]}},{id:'b',project:'p1',geometry:{type:'Point',coordinates:[3,4]}}];
 const groups=()=>h.find('input').filter(n=>n.props.type==='checkbox');h.render();assert.equal(groups().length,2);
 groups()[0].props.onChange({target:{checked:false}});h.render();assert.equal(groups()[0].props.checked,false);assert.ok(h.text().includes('1 geographic features'));
 h.relationSource.rows={Expedition:[{id:'p1',title:'Atlantic expedition'}]};h.render();assert.equal(groups().length,1);assert.equal(groups()[0].props.checked,false);assert.ok(h.text().includes('0 geographic features'));
 groups()[0].props.onChange({target:{checked:true}});h.render();assert.equal(groups()[0].props.checked,true);assert.ok(h.text().includes('2 geographic features'));
});
