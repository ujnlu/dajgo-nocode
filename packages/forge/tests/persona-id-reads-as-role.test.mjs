import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// `persona-developer` 这样的内部标识不该印在屏幕上。
//
// 归属和审计存的是 `persona-<roleId>`,它是真实的值不是占位符,但它是内部标识。一份 nocode
// 产物的验收把它和关系字段的内部 id 记在同一条:「新建记录详情/导出暴露 initial-customer-1、
// initial-product-2、persona-developer 等内部标识」。关系那一半由 `RelationLabels` 解掉了,
// 这一半是另一条路径 —— 它不是关系字段,只是一个恰好存着标识串的普通列,所以走 `formatFieldValue`。
//
// 读源码而不是跑函数:`record-fields.tsx` 是 `.tsx` 且 import 了 `@/contract`,node 直接
// 导入不了。钉的是三件必须同时成立的事,任何一件破了,产品就会重新把标识印出来 —— 或者更糟,
// 替产品发明一个岗位名。
const FILE = 'templates/web-db-user/client/src/components/structures/record-fields.tsx';
const source = (await readFile(new URL(`../${FILE}`, import.meta.url), 'utf8'))
  // 注释先剥掉:这些标识在解释它们的注释里也出现,不剥就会拿注释当实现。
  .replace(/\/\*[\s\S]*?\*\//gu, ' ').replace(/^\s*\/\/.*$/gmu, ' ');

test('前缀匹配后去契约里查那个角色,而不是把后缀当名字印出来', () => {
  assert.match(source, /value\.startsWith\('persona-'\)/u, '得先认出这个前缀');
  assert.match(source, /CONTRACT\.roles\.find\(/u,
    '名字只能来自契约声明的角色,不能从标识串里切出来当人话');
});

test('查不到就原样印,不发明词', () => {
  // `role?.label` 为空时不 return,于是落回下面原本的格式化。写成 `?? named[1]` 就是
  // 拿标识的后半截冒充岗位名 —— 印错一个岗位比印出一个 id 更难被发现。
  assert.match(source, /if \(role\?\.label\) return role\.label;/u,
    '只有查到 label 才替换');
  assert.doesNotMatch(source, /return\s+(?:role\?\.label\s*\?\?|named\[1\])/u,
    '不能把标识的后缀当作角色名的兜底');
});

test('带后缀的写法也认得出角色', () => {
  // `persona-member:member` 是同一个前缀的另一种写法,角色在冒号之前。
  assert.ok(source.includes('(?::.*)?'), '正则要放过冒号后面那一截');
});
