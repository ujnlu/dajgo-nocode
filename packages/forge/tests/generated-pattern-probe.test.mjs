// 生成的行为探针给声明了 validation.pattern 的必填列一个符合模式的值 —— 否则 'domain-behaviour-probe' 撞上
// 契约自己的拒绝（「CNPJ tem um formato incorreto」），product-tests 门把契约正确的产品判死。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sampleFromPattern } from '../../shared/scripts/lib/pattern-sample.mjs';

test('the probe generator consults validation.pattern before falling back to the probe literal', async () => {
  const source = await readFile(new URL('../../shared/scripts/compile-database-provider.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ sampleFromPattern \} from '\.\/lib\/pattern-sample\.mjs';/u);
  const at = source.indexOf("if (typeof field.validation?.pattern === 'string') {");
  const literal = source.indexOf("return \"'domain-behaviour-probe'\";");
  assert.ok(at > 0 && literal > at, '模式取样要在回落到探针字面量之前');
});

test('the sampler shipped beside the generator yields values the common patterns accept', () => {
  for (const pattern of ['^[0-9]{2}\\.[0-9]{3}\\.[0-9]{3}/0001-[0-9]{2}$', '^[0-9A-F]{16}$', '^BR-[0-9]{4}$', '^\\+55 [0-9]{2} 9[0-9]{4}-[0-9]{4}$']) {
    const value = sampleFromPattern(pattern, 1);
    assert.ok(typeof value === 'string' && new RegExp(pattern, 'u').test(value), `${pattern} → ${value}`);
  }
});
