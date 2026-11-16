import test from 'node:test';
import assert from 'node:assert/strict';
import {appTsx} from '../scripts/render-app.mjs';
const contract={name:'Field work',entities:[],views:[{id:'home',path:'/home',title:'Home',entities:[],actions:[]}],navigation:[{view:'home',label:'Home',roles:[]}],roles:[]};
test('declared mobile tabs use permission-aware navigation and reserve content clearance',()=>{
 const source=appTsx(contract,'tob',{},false,{}, {type:'bottom-tabs',views:['home']});
 assert.match(source,/data-bottom-tabs/);assert.match(source,/viewIds=\{\["home"\]\}/);assert.match(source,/safe-area-inset-bottom/);assert.match(source,/pb-24 lg:pb-20/);assert.match(source,/min-h-\[48px\]/);
});
test('ordinary desktop products preserve their shell',()=>{assert.doesNotMatch(appTsx(contract,'tob'),/data-bottom-tabs/);});
