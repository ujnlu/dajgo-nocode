// 关系选择器按标识也能搜:名字给人读,代码给人找。
//
// 实测一份销售台:「输入产品代码快速定位产品」,选择器只按显示名过滤,`PRD-00003` 一个都搜不到 ——
// 而主字段就是那个代码。`useRelationOptions` 现在把与显示名不同的主字段值另带一份 `identity`,
// 表单的过滤两边都认,选项上把代码印在名字旁边。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { templateFile } from './paths.mjs';

const records = await readFile(await templateFile('client', 'src', 'business', 'records.ts'), 'utf8');
const form = await readFile(await templateFile('client', 'src', 'components', 'structures', 'entity-form.tsx'), 'utf8');

test('relation options carry the identity when it differs from the display name', () => {
  assert.match(records, /Record<string, readonly \{ id: string; label: string; identity\?: string \}\[\]>/u);
  assert.match(records, /const identityField = CONTRACT\.entities\.find\(candidate => candidate\.name === entity\)\?\.primaryField;/u);
  assert.match(records, /const identity = identityField && identityField !== label \? row\[identityField\] : undefined;/u);
});

test('the picker filters by name or identity and shows the identity beside the name', () => {
  assert.match(form, /\|\| \(typeof identity === 'string' && identity\.toLocaleLowerCase\(CONTRACT\.locale \?\? undefined\)\.includes\(needle\)\)/u);
  assert.match(form, /\{option\.label\}\{\(option as \{ identity\?: string \}\)\.identity \? <span className="ms-2 text-muted-foreground">/u);
});
