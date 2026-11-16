// Executes the real map component with a hook/effect/host harness and a map adapter.
// This checks query routing, preserved input and host lifecycle, not WebGL rendering.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { tsxRuntimeTypeScript } from './paths.mjs';
const ts=tsxRuntimeTypeScript();
const source = readFileSync(new URL('../template-fragment/structures/geographic-map-view.tsx', import.meta.url), 'utf8');
function harness(declared=false) {
 const slots=[], effects=[], maps=[]; let cursor=0, tree;
 const query=()=>({data:[],isPending:false,isError:false,retries:0,refetch(){this.retries++;}});
 const all=query(), selected=query(); selected.data={records:[]};
 const jsx=(type,props)=>({type,props:props??{}});
 const walk=(node,fn)=>{if(Array.isArray(node))node.forEach(n=>walk(n,fn));else if(node&&typeof node==='object'){fn(node);walk(node.props?.children,fn);}};
 const react={useState(initial){const i=cursor++;slots[i]??={value:initial};return [slots[i].value,next=>slots[i].value=typeof next==='function'?next(slots[i].value):next];},useRef(initial){const i=cursor++;return slots[i]??=( {current:initial});},useMemo(fn){return fn();},useEffect(fn,deps){const i=cursor++;const old=slots[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});}};
 class Map {constructor(){this.handlers={};this.sources={};maps.push(this);}getPitch(){return 0;}getBearing(){return 0;}addControl(){}on(name,fn){this.handlers[name]=fn;}getSource(id){return this.sources[id];}getLayer(){return false;}addSource(id){this.sources[id]={setData(){}};}addLayer(){}hasImage(){return true;}addImage(){}getStyle(){return{layers:[],sources:{}};}queryRenderedFeatures(){return[];}easeTo(){}removeLayer(){}removeSource(){delete this.sources;}fitBounds(){}remove(){this.removed=true;}resize(){} }
 const externals={react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},'maplibre-gl':{default:{Map,NavigationControl:class{}}},'maplibre-gl/dist/maplibre-gl.css':{},'@/business':{ReadGate:'gate',ViewRoot:'root',usePermissions:()=>({canRead:true}),useRecords:()=>all,useDeclaredQuery:()=>selected,readableEntityFields:()=>[{name:'geometry'}],useRelationLabels:()=>({labelOf:(_,v)=>v}),useRelationLabelSources:()=>({rows:{}}),entityContract:()=>null},'./map-features':{mapGroupAliases:()=>new globalThis.Map(),filterMapRecords:(rows,_config,_fields,filters)=>rows.filter(row=>!filters.search||row.name.includes(filters.search)),mappedGeoJSON:rows=>({features:rows.map(row=>({geometry:{type:'Point'},properties:{rowId:row.id}})),bounds:null,groups:[],cluster:false,invalid:0}),markerImage(){},mapFilterValues:()=>[]},'./record-detail-dialog':{RecordDetailDialog:'detail'},'./copy':{pick:copy=>copy.en},'./design-system':{SECONDARY_ACTION:'',PRIMARY_ACTION:''},'./load-failure':{LoadFailure:'failure'},'./loading-state':{LoadingLines:'loading'},'./empty-state':{EmptyState:'empty'}};
 // CSS is compiled by Vite, not executed by this behavior-only VM.
 externals['./geographic-map.css']={};
 const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:name=>{assert.ok(name in externals,name);return externals[name];},ResizeObserver:class{observe(){}disconnect(){}}});
 const view={id:'map',title:'Map',entities:['places'],map:{geometryField:'geometry'},...(declared?{query:'visiblePlaces'}:{})};
 function render(){cursor=0;tree=exports.GeographicMapView({view});for(const slot of slots)if(slot&&'current'in slot&&slot.current?.host)slot.current=null;walk(tree,node=>{if(node.props?.ref)node.props.ref.current={host:true};});while(effects.length)effects.shift()();return tree;}
 const find=type=>{const found=[];walk(tree,node=>{if(node.type===type)found.push(node);});return found;};
 const text=()=>{const output=[];const collect=n=>{if(Array.isArray(n))n.forEach(collect);else if(typeof n==='string')output.push(n);else if(n?.props)collect(n.props.children);};collect(tree);return output.join(' ');};
 return {all,selected,maps,render,find,text,active:declared?selected:all};
}
for(const declared of [false,true])test(`map ${declared?'declared':'entity'} query failure retries only its source and recreates its host`,{skip:!ts&&'NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app'},()=>{
 const h=harness(declared); const rows=[{id:'a',name:'Harbor'}]; h.active.data=declared?{records:rows}:rows;
 h.render();assert.equal(h.maps.length,1);h.maps[0].handlers.load();h.render();
 h.find('input')[0].props.onChange({target:{value:'Harbor'}});h.render();
 h.active.isError=true;h.render();assert.equal(h.find('failure').length,1);assert.equal(h.find('empty').length,0);assert.ok(!h.text().includes('geographic features'));assert.equal(h.maps[0].removed,true);
 h.find('failure')[0].props.onRetry();assert.equal(h.active.retries,1);assert.equal((declared?h.all:h.selected).retries,0);
 h.active.isError=false;h.active.isPending=true;h.render();assert.equal(h.find('loading').length,1);assert.equal(h.find('empty').length,0);
 h.active.isPending=false;h.render();assert.equal(h.maps.length,2);assert.equal(h.find('input')[0].props.value,'Harbor');h.maps[1].handlers.load();h.render();assert.ok(h.text().includes('1 geographic features'));
 h.active.data=declared?{records:[]}:[];h.render();assert.equal(h.find('empty').length,1);
});
