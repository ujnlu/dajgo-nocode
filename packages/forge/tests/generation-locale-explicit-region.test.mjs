import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGenerationLocale } from '../../shared/scripts/generation-locale.mjs';

// A Chinese-language request for a Brazilian municipality's fleet: the payload declares
// `zh-CN`, the prompt names 巴西. The market must keep deciding the money and the clock,
// and must stop rewriting the declared tag into `zh-BR`.
test('an explicit locale keeps its region while the market keeps the money', () => {
  const resolved = resolveGenerationLocale({ prompt: '为巴西市政府提供车队管理', locale: 'zh-CN' });
  assert.equal(resolved.locale, 'zh-CN');
  assert.equal(resolved.market, 'BR');
  assert.equal(resolved.currency, 'BRL');
  assert.equal(resolved.source, 'explicit');
});

test('a region-less explicit locale is still completed from the market', () => {
  const resolved = resolveGenerationLocale({ prompt: '为巴西市政府提供车队管理', locale: 'pt' });
  assert.equal(resolved.locale, 'pt-BR');
});

test('with no explicit locale the prompt still decides', () => {
  const resolved = resolveGenerationLocale({ prompt: '为巴西市政府提供车队管理' });
  assert.equal(resolved.market, 'BR');
  assert.equal(resolved.locale.split('-')[0], 'zh');
});
