// A consumer product derived from a prompt had no landing page, because it had no View
// for one to render into.
//
// `dajgo-nocode` decides the home page from the contract: `AUDIENCE === 'toc'` plus a
// View that canonicalises to `Dashboard` gives `ToCLandingView`, and nothing else does.
// The shipped ToC packs all declare such a View by hand, so the path was covered for the
// 198 packs and uncovered for every product a user describes in their own words — derive
// synthesised one `EntityList` per entity and stopped, so the app opened on a table of
// the visitor's own submissions and the marketing page did not exist. Measured on three
// self-authored PRDs: two of them declared no `views` at all and rendered a 900px page
// with a permission notice on it.
//
// Two things are asserted here and they fail differently: the Dashboard has to exist, and
// it has to be *titled* rather than named after the product.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';

async function derive(payload, locale = 'zh-CN') {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-toc-home-'));
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(
    path.join(root, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale, languageSource: 'script' } } }),
  );
  const result = await deriveDomain(root, payload, { prompt: '做一个咖啡订阅的官网' });
  // The written pack is what scaffold reads, so the Views are read back off disk
  // rather than off the return value — the file is the artefact the next stage opens.
  const written = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  return { ...result, views: written.app.views ?? [] };
}

const COFFEE = {
  name: '拾光烘焙所',
  audience: 'toc',
  locale: 'zh-CN',
  entities: [
    {
      name: 'CoffeeBean', label: '当季豆单', primaryField: 'name',
      fields: [
        { name: 'name', label: '名称', type: 'text', required: true },
        { name: 'photo', label: '图片', type: 'image' },
        { name: 'origin', label: '产地', type: 'text' },
      ],
    },
    {
      name: 'SubscriptionRequest', label: '订阅申请', primaryField: 'contact',
      fields: [
        { name: 'contact', label: '联系人', type: 'text', required: true },
        { name: 'phone', label: '联系电话', type: 'text', required: true },
      ],
    },
  ],
};

test('a consumer payload that declares no views still gets a page to land on', async () => {
  const result = await derive(COFFEE);
  const { views } = result;
  const home = views.find(view => view.type === 'Dashboard');
  assert.ok(home, `a toc product must be given a Dashboard to render its landing page into; got ${
    views.map(view => `${view.id}:${view.type}`).join(', ')}`);

  // Every entity, because the landing page composes its sections from what the View
  // names and a page that names one entity is a page about one entity.
  assert.deepEqual([...(home.entities ?? [])].sort(), ['CoffeeBean', 'SubscriptionRequest']);

  // The lists are still there — the Dashboard is added to them, not instead of them.
  assert.ok(views.some(view => view.type === 'EntityList' && view.entity === 'CoffeeBean'));
});

test('the home View is titled 首页, not named after the product', async () => {
  // The header already says 拾光烘焙所 in the brand, immediately left of the nav. Titling
  // the View with the product name printed it twice, 40 pixels apart, and the nav's first
  // item read as a second logo rather than as a link.
  const result = await derive(COFFEE);
  const { views } = result;
  const home = views.find(view => view.type === 'Dashboard');
  assert.equal(home.title, '首页');
  assert.notEqual(home.title, COFFEE.name);
});

test('an English consumer product is titled in English', async () => {
  // 标签跟着 `locale` 走：一份 `en-US` 的载荷配中文标签现在会被 `derive` 拒绝（那正是它拦的
  // 缺陷），所以这个英文产品的标签也写成英文——这条测试量的是首页标题，不是语言。
  const english = {
    ...COFFEE,
    name: 'Lightwell Roasters',
    locale: 'en-US',
    entities: COFFEE.entities.map((entity, index) => ({
      ...entity,
      label: ['Seasonal beans', 'Subscriptions'][index] ?? `Collection ${index + 1}`,
      fields: (entity.fields ?? []).map(field => ({
        ...field,
        label: {
          名称: 'Name', 图片: 'Photo', 产地: 'Origin', 烘焙度: 'Roast level', 价格: 'Price',
          状态: 'Status', 订阅人: 'Subscriber', 周期: 'Cycle', 下次配送: 'Next delivery',
          联系人: 'Contact', 联系电话: 'Phone', 备注: 'Note', 地址: 'Address',
        }[field.label] ?? field.label,
        ...(field.options
          ? { options: field.options.map((option, at) => ({ ...option, value: `Option ${at + 1}` })) }
          : {}),
      })),
    })),
  };
  const result = await derive(english, 'en-US');
  const { views } = result;
  assert.equal(views.find(view => view.type === 'Dashboard')?.title, 'Home');
});

test('a business product is not given a consumer landing page', async () => {
  // `ToCLandingView` is a marketing page. A `tob` product's Dashboard is a different
  // component with a different job, and synthesising one here would put a hero and a call
  // to action on an operations console.
  const result = await derive({ ...COFFEE, audience: 'tob' });
  const { views } = result;
  assert.ok(!views.some(view => view.type === 'Dashboard'),
    'only a consumer payload gets a synthesised landing page');
  assert.ok(views.some(view => view.type === 'EntityList'), 'the lists are still derived');
});

test('a payload that declares its own views keeps them untouched', async () => {
  const result = await derive({
    ...COFFEE,
    views: [{ id: 'beans', type: 'EntityList', title: '豆单', entity: 'CoffeeBean' }],
  });
  const { views } = result;
  assert.deepEqual(views.map(view => view.id), ['beans']);
});
