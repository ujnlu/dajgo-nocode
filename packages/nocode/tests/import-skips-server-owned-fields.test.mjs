// 批量导入的映射表不该要求服务端自己铸的列:自动编号、派生列、服务端类型。新建表单早就按同一份
// 谓词把它们移出去了;导入没跟上,一份考勤台的 Excel 导入 5 行全部被「记录编号必填未映射」挡下。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// 按测试文件自己的位置找源码,不按 cwd:从仓库根跑套件时 cwd 不是 no-code/dajgo-nocode。
const source = await readFile(new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url),'utf8');

test('导入映射表排除 generatedOnCreate / derived / 服务端类型三类字段',()=>{
 const at = source.indexOf('<RecordImportDialog');
 const block = source.slice(at, source.indexOf('/>', at));
 assert.match(block, /!field\.generatedOnCreate/u, '自动编号在客户端契约上是 `generatedOnCreate: true`,type 仍是 text');
 assert.match(block, /!field\.derived/u);
 assert.match(block, /!isServerOwned\(field\.type\)/u, '与新建表单共用 form-sections 的同一份谓词,不许再抄一份类型名单');
 assert.match(block, /filledBy/u, '原有的 filledBy 排除不能丢');
});
