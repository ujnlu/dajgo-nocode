import test from 'node:test';
import assert from 'node:assert/strict';
import {translateContract} from '../templates/web-db-user/client/src/business/contract-translation.ts';
const source={locale:'ar-SA',name:'بلاغ',entities:[{name:'Incident',label:'بلاغ',fields:[{name:'status',label:'الحالة',options:['جديد'],optionLabels:{'جديد':'جديد'}}]}],roles:[{id:'worker',label:'موظف'}],stateMachines:[{entity:'Incident',field:'status',fieldLabel:'الحالة',states:['جديد'],transitions:[{from:['جديد'],to:'closed',label:'إغلاق'}]}],actions:[{id:'close',label:'إغلاق'}],views:[],navigation:[],translations:{'en-US':{name:'Incident',roles:{worker:'Employee'},entities:{Incident:{fields:{status:'Status'},optionLabels:{status:{'جديد':'New'}}}},transitions:{'إغلاق':'Close'},actions:{close:'Close'}}}};
test('labels change while persisted option values, transition targets and permissions remain unchanged',()=>{
 const translated=translateContract(source,'en-US');assert.equal(translated.locale,'en-US');assert.equal(translated.entities[0].fields[0].optionLabels['جديد'],'New');assert.deepEqual(translated.entities[0].fields[0].options,['جديد']);assert.equal(translated.roles[0].label,'Employee');assert.equal(translated.stateMachines[0].transitions[0].label,'Close');assert.equal(translated.stateMachines[0].transitions[0].to,'closed');assert.equal(source.roles[0].label,'موظف');
});
test('undeclared language does not change data or locale',()=>{assert.equal(translateContract(source,'xx-YY'),source);});
test('dashboard metrics, query captions and declared chart titles change together',()=>{
 const dashboard={...source,views:[{id:'home',title:'الرئيسية',metrics:[{label:'إجمالي',queryLabel:'جديد',entity:'Incident',aggregate:'count'}],charts:[{id:'trend',title:'اتجاه',chartType:'line',xField:'date'}]}],translations:{'en-US':{metrics:{'إجمالي':'Total'},queries:{'جديد':'New'},charts:{trend:'Trend'}}}};
 const translated=translateContract(dashboard,'en-US');assert.equal(translated.views[0].metrics[0].label,'Total');assert.equal(translated.views[0].metrics[0].queryLabel,'New');assert.equal(translated.views[0].charts[0].title,'Trend');assert.equal(translated.views[0].charts[0].xField,'date');
});
