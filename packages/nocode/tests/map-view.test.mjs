import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalKindFor} from '../scripts/archetype-map.mjs';
test('declared MapView remains a geographic surface, never a table fallback',()=>{
 assert.equal(canonicalKindFor({id:'survey-map',type:'MapView',entity:'Survey',columns:['name'],map:{geometryField:'shape'}}),'Map');
 assert.equal(canonicalKindFor({id:'ordinary',type:'EntityList',entity:'Invoice',columns:['amount']}),'List');
 for (const type of ['ChatView','ConversationView','MessagingView','InboxView']) {
  assert.equal(canonicalKindFor({id:type,type,entity:'Message',columns:['body']}),'List');
 }
 for (const type of ['FlowBuilderView','WorkflowBuilderView','ProcessBuilderView','AutomationBuilderView']) {
  assert.equal(canonicalKindFor({id:type,type,entity:'Workflow',columns:['name']}),'Form');
 }
 for (const type of ['AggregateReportView','AnalyticsReportView','AggregateDashboardView']) {
  assert.equal(canonicalKindFor({id:type,type,entity:'Metric',columns:['value']}),'Chart');
 }
});

import {mappedGeoJSON,markerImage} from '../template-fragment/structures/map-features.ts';
test('ecological survey geometry, labels and status styling use only declared fields',()=>{
 const rows=[{id:'bird',shape:JSON.stringify({type:'Point',coordinates:[174.2,-41.4]}),title:'Nesting ground',species:'habitat',review:'closed',region:'north',secret:'private'}];
 const config={geometryField:'shape',labelField:'title',categoryField:'species',statusField:'review',groupField:'region',categories:[{value:'habitat',shape:'triangle',color:'#006633'}],statuses:[{value:'closed',color:'#884411'}]};
 const result=mappedGeoJSON(rows,config,['shape','title','species','review','region']);
 assert.equal(result.features[0].properties.shape,'triangle');assert.equal(result.features[0].properties.color,'#884411');assert.equal(result.features[0].properties.label,'Nesting ground');assert.deepEqual(result.groups,['north']);assert.doesNotMatch(JSON.stringify(result),/private|secret/);
 const masked=mappedGeoJSON(rows,config,['shape']);assert.deepEqual(masked.features[0].properties,{rowId:'bird',label:'',group:'',color:'#64748b',shape:'circle'});
 assert.equal(mappedGeoJSON(rows,config,['title']).denied,true);assert.equal(mappedGeoJSON(rows,config,['title']).features.length,0);
});
test('parcel and route collections preserve geometry and group visibility independently',()=>{
 const parcel={type:'Polygon',coordinates:[[[10,40],[12,40],[12,42],[10,40]]]};const route={type:'LineString',coordinates:[[11,41],[13,43]]};
 const rows=[{id:'survey',geo:{type:'FeatureCollection',features:[{type:'Feature',properties:{private:'hidden'},geometry:parcel},{type:'Feature',properties:{},geometry:route}]},project:'one'},{id:'stations',geo:{type:'MultiPoint',coordinates:[[14,42],[15,43]]},project:'two'}];
 const config={geometryField:'geo',groupField:'project'};
 const full=mappedGeoJSON(rows,config,['geo','project']);assert.deepEqual(full.features.map(f=>f.geometry.type),['Polygon','LineString','Point','Point']);assert.doesNotMatch(JSON.stringify(full),/private|hidden/);
 const hidden=mappedGeoJSON(rows,config,['geo','project'],['one']);assert.equal(hidden.features.length,2);assert.deepEqual(hidden.groups,['one','two']);assert.ok(hidden.features.every(f=>f.properties.rowId==='stations'));
});
test('invalid geometry is reported, remains atomic per record and is never coerced into a point',()=>{
 const rows=[{id:'bad',geo:{type:'GeometryCollection',geometries:[{type:'Point',coordinates:[1,2]},{type:'Point',coordinates:['3',4]}]}},{id:'open',geo:{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[2,2]]]}},{id:'out',geo:{type:'Point',coordinates:[181,1]}},{id:'good',geo:{type:'Point',coordinates:[0,0]}}];
 const result=mappedGeoJSON(rows,{geometryField:'geo'},['geo']);assert.equal(result.invalid,3);assert.equal(result.features.length,1);assert.equal(result.features[0].properties.rowId,'good');
});
test('date-line survey bounds take the short geographic interval',()=>{
 const result=mappedGeoJSON([{id:'a',geo:{type:'Point',coordinates:[179,10]}},{id:'b',geo:{type:'Point',coordinates:[-178,12]}}],{geometryField:'geo'},['geo']);assert.deepEqual(result.bounds,[[179,10],[182,12]]);
});
test('100000 mapped points preserve identifiers and trigger clustering only past the declared boundary',()=>{
 const rows=Array.from({length:100000},(_,i)=>({id:String(i),geometry:{type:'Point',coordinates:[i%180,(i%160)-80]}}));
 const mapped=mappedGeoJSON(rows,{geometryField:'geometry',clusterThreshold:50000},['geometry']);assert.equal(mapped.features.length,100000);assert.equal(mapped.features.at(-1).properties.rowId,'99999');assert.equal(mapped.cluster,true);
 assert.equal(mappedGeoJSON(rows.slice(0,50000),{geometryField:'geometry',clusterThreshold:50000},['geometry']).cluster,false);
});
test('local icons have distinct actual raster shapes without external requests',()=>{
 const masks=['circle','square','triangle'].map(shape=>markerImage(shape));
 for(const mask of masks){assert.equal(mask.data.length,24*24*4);assert.equal(mask.data[3],0);assert.ok(mask.data.some(value=>value===255));}
 assert.notDeepEqual(masks[0].data,masks[1].data);assert.notDeepEqual(masks[1].data,masks[2].data);
});
import {filterMapRecords,mapFilterValues} from '../template-fragment/structures/map-features.ts';
test('utility network filters mapped categories/status and ignores unreadable private text',()=>{
 const rows=[{id:'a',title:'North valve',kind:'water',state:'open',secret:'needle'},{id:'b',title:'South meter',kind:'gas',state:'closed',secret:'needle'}];
 const config={geometryField:'geometry',labelField:'title',categoryField:'kind',statusField:'state'};
 assert.deepEqual(filterMapRecords(rows,config,['title','kind','state'],{category:'water',status:'open',search:'north'}).map(r=>r.id),['a']);
 assert.equal(filterMapRecords(rows,config,['title','kind','state'],{search:'needle'}).length,0);
 assert.deepEqual(mapFilterValues(rows,'kind',['title']),[]);
 assert.deepEqual(mapFilterValues(rows,'state',['state']),['closed','open']);
 assert.deepEqual(filterMapRecords(rows,config,['title','kind','state'],{}),rows);
});
import { pathToFileURL } from 'node:url';
import { forgeFile } from './paths.mjs';
import { readFile } from 'node:fs/promises';
const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));
test('independent ecology declaration preserves exact map field mapping and ordinary lists stay unmapped',()=>{
 const map={geometryField:'shape',labelField:'title',categoryField:'species',statusField:'review',groupField:'region',categories:[{value:'bird',color:'#118833',shape:'triangle'}]};
 const contract=projectContract({app:{entities:[{name:'Survey',fields:[]}],views:[{id:'ecology',type:'MapView',entity:'Survey',map},{id:'ledger',type:'EntityList',entity:'Survey'}],roles:{roles:{admin:{access:'*'}}}}});
 assert.deepEqual(contract.views[0].map,map);assert.equal(contract.views[1].map,undefined);
});
test('map control sizing is a normally imported stylesheet carried into the build',async()=>{
 const source=await readFile(new URL('../template-fragment/structures/geographic-map-view.tsx',import.meta.url),'utf8');
 assert.match(source,/import ['"]\.\/geographic-map\.css['"]/);
 assert.doesNotMatch(source,/<style>/);
 const css=await readFile(new URL('../template-fragment/structures/geographic-map.css',import.meta.url),'utf8');
 assert.match(css,/\.domain-map\s+\.maplibregl-ctrl-group\s+button\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
 assert.equal(css.replace(/\/\*[\s\S]*?\*\//g,'').match(/\{/g)?.length,1,'only the existing scoped rule moves; no theme or geometry changes');
});
test('declared map filterFields narrow by any readable column and stay silent on private ones',()=>{
 const rows=[{id:'a',title:'Pont vieux',commune:'c1',river:'Garonne',year:2013,secret:'x'},{id:'b',title:'Quai',commune:'c2',river:'Garonne',year:1875,secret:'x'},{id:'c',title:'Moulin',commune:'c1',river:'Pique',year:2013,secret:'x'}];
 const config={geometryField:'geometry',labelField:'title'};
 const readable=['title','commune','river','year'];
 assert.deepEqual(filterMapRecords(rows,config,readable,{values:{commune:'c1',year:'2013'}}).map(r=>r.id),['a','c']);
 assert.deepEqual(filterMapRecords(rows,config,readable,{values:{river:'Pique'}}).map(r=>r.id),['c']);
 assert.deepEqual(filterMapRecords(rows,config,readable,{values:{commune:'',river:''}}).map(r=>r.id),['a','b','c']);
 assert.deepEqual(filterMapRecords(rows,config,readable,{values:{secret:'x'}}),[],'a column the actor cannot read never matches');
 assert.deepEqual(mapFilterValues(rows,'year',readable),['1875','2013']);
});
test('a relation dropdown matches by the label the reader sees, so id-stored and name-stored rows filter together',()=>{
 const rows=[{id:'a',commune:'c1'},{id:'b',commune:'Montréjeau'},{id:'c',commune:'c2'}];
 const labelOf=(field,raw)=>field==='commune'?({c1:'Montréjeau',c2:'Fos'}[raw]??''):raw;
 assert.deepEqual(filterMapRecords(rows,{geometryField:'g'},['commune'],{values:{commune:'Montréjeau'},labelOf}).map(r=>r.id),['a','b']);
 assert.deepEqual(filterMapRecords(rows,{geometryField:'g'},['commune'],{values:{commune:'Fos'},labelOf}).map(r=>r.id),['c']);
});
test('a declared overlay entity survives projection with its colour, and a bad colour is dropped rather than kept',()=>{
 const map={geometryField:'geometry',labelField:'title',overlay:{entity:'Zone',geometryField:'boundary',labelField:'name',color:'#1d4ed8'}};
 const contract=projectContract({app:{entities:[{name:'Observation',fields:[]},{name:'Zone',fields:[]}],views:[{id:'map',type:'Map',entity:'Observation',map}],roles:{roles:{admin:{access:'*'}}}}});
 assert.deepEqual(contract.views[0].map.overlay,{entity:'Zone',geometryField:'boundary',labelField:'name',color:'#1d4ed8'});
 const loose=projectContract({app:{entities:[{name:'Observation',fields:[]}],views:[{id:'map',type:'Map',entity:'Observation',map:{geometryField:'geometry',overlay:{entity:'Zone',geometryField:'boundary',color:'blue'}}}],roles:{roles:{admin:{access:'*'}}}}});
 assert.deepEqual(loose.views[0].map.overlay,{entity:'Zone',geometryField:'boundary'});
 const none=projectContract({app:{entities:[{name:'Observation',fields:[]}],views:[{id:'map',type:'Map',entity:'Observation',map:{geometryField:'geometry',overlay:{entity:'Zone'}}}],roles:{roles:{admin:{access:'*'}}}}});
 assert.equal(none.views[0].map.overlay,undefined);
});
