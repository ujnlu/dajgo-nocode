// 能力计划装上的管线要算「已承接」:一份装了 xlsx 解析器的产品,交付说明不该再写「读取 Excel 记录而不执行」。
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {scratchDir} from './paths.mjs';
import {capabilityGapsHonoured} from '../scripts/verify.mjs';

async function appRoot(plan){
 const root=await scratchDir('gap-honoured-');
 await mkdir(path.join(root,'industry'),{recursive:true});
 await mkdir(path.join(root,'.manus'),{recursive:true});
 await writeFile(path.join(root,'industry/final-app-definition.json'),JSON.stringify({entities:[{name:'Row',fields:[]}]}));
 if(plan) await writeFile(path.join(root,'.manus/capability-plan.json'),JSON.stringify({capabilities:plan}));
 return root;
}
const excel={capability:'Excel 原生解析 / 图片识别录入',evidence:['读取 Excel']};

test('装了 import.xlsx 的产品,「读取 Excel」算承接,并写清是哪条管线',async()=>{
 const {honoured,remaining}=await capabilityGapsHonoured(await appRoot(['import.xlsx']),[excel]);
 assert.equal(remaining.length,0);
 assert.equal(honoured.length,1);
 assert.match(honoured[0].by.join(' '),/import\.xlsx/);
});

test('没装管线的产品,同一条仍是缺口 —— 判据锚在装没装,不锚在文案',async()=>{
 const {honoured,remaining}=await capabilityGapsHonoured(await appRoot([]),[excel]);
 assert.equal(honoured.length,0);
 assert.deepEqual(remaining,[excel]);
 const none=await capabilityGapsHonoured(await appRoot(null),[excel]);
 assert.deepEqual(none.remaining,[excel]);
});

test('一条条目装着两件事时,只承接被接住的那半,另一半留在缺口里',async()=>{
 const both={capability:'Excel 原生解析 / 图片识别录入',evidence:['Excel 导入','图片识别']};
 const {honoured,remaining}=await capabilityGapsHonoured(await appRoot(['import.xlsx']),[both]);
 assert.deepEqual(honoured[0].evidence,['Excel 导入']);
 assert.deepEqual(remaining[0].evidence,['图片识别']);
});
