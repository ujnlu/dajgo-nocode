// 模板里那段「读另一张表」的写法,是这个 seam 唯一会静默失败的地方。
//
// 模板自称主要用途是「a refusal that has to read other rows」,而正确写法此前没有任何
// 地方写着。只按 id 查会 fail-closed:关系字段的值有两种形状(种子写 primaryField、
// 表单写行 id),单键查找漏掉约一半真实记录 → 当成「关联行不存在」→ 拒绝写入,
// 读起来完全像规则在正常工作。实测踩过一次。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {sharedFile} from './paths.mjs';

const TEMPLATE = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/business-rules.ts');
const source = await readFile(TEMPLATE, 'utf8');

test('模板提供的是两个键都认的读取器,不是让每个产品重抄 SQL',()=>{
 assert.match(source,/export function relatedRecord/u);
 assert.match(source,/if \(row\.id === reference\) return record/u);
 assert.match(source,/if \(record\[primaryField\] !== reference\) continue/u,
   '读取器必须同时认行 id 与 primaryField —— 这正是 repository.ts 自己的惯例');
 assert.match(source,/primaryField/u);
 // 把「为什么」也留在文件里:只有写法没有理由,下一个人会把它简化回单键。
 assert.match(source,/fail-closed|拒绝这次写入/u);
});

test('示例里的拒绝带得出是哪一条查不到',()=>{
 // 一句没有引用值的 throw,读日志的人分不清「指错了」和「规则本身坏了」。
 assert.match(source,/找不到预订 \$\{String\(input\.reservation\)\}/u);
 assert.match(source,/DomainRepositoryError/u);
});

test('模板本身仍然是空规则 —— 读取器不用就不查询',()=>{
 assert.match(source,/export const businessRules: BusinessRules = \{\};/u,
   '默认必须仍是空对象:没有自己规则的产品行为一字不变');
 const uncommented = source.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
 assert.match(uncommented,/export function relatedRecord/u);
 assert.match(uncommented,/domainDatabase/u);
});

test('判据读的是产品自己,不是「和模板一字不差」',async()=>{
 const {businessRulesUnwritten} = await import('../scripts/lib/stated-rules.mjs');
 // 模板一改字节,所有更早生成的 root 就与新模板不同 —— 旧判据会对它们报「写了规则」。
 const older = 'type X = 1;\nexport const businessRules: BusinessRules = {};\n';
 assert.equal(businessRulesUnwritten(older, source), true,
   '与当前模板字节不同、但仍是空对象的产品,必须仍判为「没写」');
 // 注释删光只留空对象,同样骗不过。
 assert.equal(businessRulesUnwritten('export const businessRules: BusinessRules = {};', source), true);
 // 真写了规则的才算写了。
 const written = 'export const businessRules: BusinessRules = { beforeCreate() {} };';
 assert.equal(businessRulesUnwritten(written, source), false);
 // 出厂模板本身当然算「没写」。
 assert.equal(businessRulesUnwritten(source, source), true);
});
