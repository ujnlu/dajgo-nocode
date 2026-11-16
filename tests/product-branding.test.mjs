import assert from 'node:assert/strict';
import test from 'node:test';

import { productTitle } from '../packages/shared/scripts/create-vite-app.mjs';
import { compileContractApp } from '../packages/shared/scripts/compile-contract-app.mjs';

// Two screenshots of the same brief side by side: this template's page put
// `toc-restaurant` in the header and `核心内容` over the hero, while the contract it
// compiled from carried `苔庭` and `上海 · 城市庭院 · 晚餐小馆`. Both authored strings
// existed and neither reached the page.

test('the product is branded with its name, not its directory slug', () => {
  const appDefinition = { app: { name: '苔庭', subtitle: 'TAI TING' } };

  assert.equal(productTitle({ appDefinition, projectName: 'toc-restaurant' }), '苔庭');
  // An explicit --project-title is a person overriding on purpose.
  assert.equal(
    productTitle({ appDefinition, projectTitle: '  Tai Ting  ', projectName: 'toc-restaurant' }),
    'Tai Ting',
  );
  // Nothing authored: the slug is still better than an empty header.
  assert.equal(productTitle({ appDefinition: { app: {} }, projectName: 'toc-restaurant' }), 'toc-restaurant');
  assert.equal(productTitle({ projectName: 'toc-restaurant' }), 'toc-restaurant');
});

const compiled = (sections, projectTitle = '苔庭') => {
  return compileContractApp({
    template: 'web-persistent',
    audience: 'toc',
    projectTitle,
    components: ['PageSection'],
    appDefinition: {
      audience: 'toc',
      app: {
        id: 'toc_restaurant',
        name: '苔庭',
        locale: 'zh-CN',
        roles: [{ id: 'visitor', label: '访客' }],
        navigation: [{ label: '首页', view: 'restaurant-home', roles: [] }],
        views: [{ id: 'restaurant-home', type: 'PageSection', title: '首页', sections }],
        entities: [],
      },
    },
  });
};

// The compiler splits shared helpers into the runtime module and imports them back,
// so the eyebrow resolver is asserted where it is defined, not where it is used.
const shell = files => files['client/src/pages/Home.tsx'] ?? '';
const runtime = files => files['client/src/runtime/public-home-runtime.ts'] ?? '';

test('the header carries the product name the contract authored', () => {
  const source = shell(compiled([{ type: 'hero', title: '苔庭' }]));

  assert.match(source, /data-navigation-toggle="brand"[^>]*>苔庭</u);
  assert.doesNotMatch(source, /data-navigation-toggle="brand"[^>]*>toc-restaurant</u);
});

test('an authored section badge is the eyebrow; the category word is the fallback', () => {
  const files = compiled([{ type: 'hero', title: '苔庭', badge: '上海 · 城市庭院 · 晚餐小馆' }]);

  // The eyebrow is resolved at render time, so no site may print the category word
  // straight into the page over a badge the pack authored.
  assert.match(shell(files), /\{sectionEyebrow\(section\)\}/u);
  assert.doesNotMatch(shell(files), /\{contentCategoryLabel\(section\.type\)\}/u);
  assert.match(runtime(files), /export function sectionEyebrow\(section: \{ badge\?: string; type\?: string \}\)/u);
});

test('the resolver prefers the badge and falls back per section type', () => {
  const body = /export function sectionEyebrow[\s\S]*?\n\}/u.exec(runtime(compiled([{ type: 'hero', title: '苔庭' }])))?.[0] ?? '';

  assert.match(body, /section\.badge/u);
  assert.match(body, /contentCategoryLabel\(section\.type\)/u);
});

// A section with no authored badge keeps the behaviour it had.
test('an unbadged section still shows its category word', () => {
  assert.match(runtime(compiled([{ type: 'gallery', title: '主厨精选' }])), /function contentCategoryLabel/u);
});
