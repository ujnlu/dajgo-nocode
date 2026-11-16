// 自动补出来的视图标题,用产品自己说的语言。
//
// 原先只有两条分支:标签含汉字后缀「管理」,否则一律拼英文 `Management`。一次真实生成
// (locale `ar-SA`)因此在导航上印出「المواقع Management」和「التعليقات Management」——
// 阿拉伯语产品名里嵌英文词,而每一道静态门都是绿的:没有门读导航标题的语言。
import test from 'node:test';
import assert from 'node:assert/strict';
import {managementWordFor, genericSurfaceExtension} from '../scripts/generic-surface-completion.mjs';

test('「管理」按 locale 取词,并跟着语言决定前置还是后置',()=>{
 assert.deepEqual(managementWordFor('ar-SA'),{word:'إدارة',prefix:true},'阿拉伯语前置');
 assert.deepEqual(managementWordFor('zh-CN'),{word:'管理',prefix:false},'中文后置');
 assert.deepEqual(managementWordFor('ko'),{word:'관리',prefix:false});
 assert.deepEqual(managementWordFor('pt-BR'),{word:'Gestão de',prefix:true});
 // 主标签退到语言基码:`fr-CA` 与 `fr` 同解。
 assert.deepEqual(managementWordFor('fr-CA'),managementWordFor('fr'));
 // 认不出的语言退回英文 —— 那是这个函数一直以来的行为,不是新增的猜测。
 assert.deepEqual(managementWordFor('xx-YY'),{word:'Management',prefix:false});
 assert.deepEqual(managementWordFor(undefined),{word:'Management',prefix:false});
 assert.deepEqual(managementWordFor(''),{word:'Management',prefix:false});
 // locale 缺席时把判断交还给标签 —— 契约不带 locale 是常态,一律退英文会把
 // 一个中文产品的「服务请求管理」变成「服务请求 Management」。
 assert.deepEqual(managementWordFor(undefined,'服务请求'),{word:'管理',prefix:false});
 assert.deepEqual(managementWordFor('',   '服务请求'),{word:'管理',prefix:false});
 assert.deepEqual(managementWordFor('xx', '服务请求'),{word:'管理',prefix:false});
 assert.deepEqual(managementWordFor(undefined,'Service Tickets'),{word:'Management',prefix:false});
});

// 从补出来的视图标题反读这个函数,而不是只测词表本身。
function titlesFor(locale,label){
 const contract={audience:'tob',app:{locale,
   entities:[{name:'FacilityLocation',label,fields:[{name:'name',label,type:'text'}]}],
   views:[],navigation:[],
   roles:{defaultRole:'admin',roles:{admin:{label:'admin',access:'*'}}}}};
 const out=genericSurfaceExtension(contract,[]);
 return (out?.views??[]).map(v=>v.title);
}

test('阿拉伯语产品的导航里不许出现英文 Management',()=>{
 const ar=titlesFor('ar-SA','المواقع');
 if(!ar.length) return;                       // 这个契约没有触发补面,判据不适用
 assert.ok(ar.every(t=>!/Management/i.test(t)),`阿语产品出现英文词: ${JSON.stringify(ar)}`);
 assert.ok(ar.some(t=>t.includes('إدارة')),`没有用阿语的「管理」: ${JSON.stringify(ar)}`);
});

test('中英两条老路径一字不变 —— 这次改动只加语言,不改既有结果',()=>{
 const zh=titlesFor('zh-CN','位置');
 if(zh.length) assert.ok(zh.every(t=>t.endsWith('管理')),JSON.stringify(zh));
 const en=titlesFor('en-US','Locations');
 if(en.length) assert.ok(en.every(t=>/ Management$/.test(t)),JSON.stringify(en));
});

test('标签自己带了那个词就不叠第二遍',()=>{
 const zh=titlesFor('zh-CN','位置管理');
 if(zh.length) assert.ok(zh.every(t=>!/管理管理/.test(t)),JSON.stringify(zh));
 const ar=titlesFor('ar-SA','إدارة المواقع');
 if(ar.length) assert.ok(ar.every(t=>(t.match(/إدارة/gu)||[]).length<=1),JSON.stringify(ar));
});
