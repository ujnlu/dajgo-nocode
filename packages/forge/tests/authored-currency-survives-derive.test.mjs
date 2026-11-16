// The currency a product's money is in, and the one layer that could not say it.
//
// Everything downstream has read `app.currency` for as long as it has existed:
// `open-shell.mjs` copies it into `client/src/contract.ts`, `business/types.ts` declares
// it on `AppContract`, and `record-fields.tsx`'s `contractCurrency()` prefers it over the
// locale's region convention. 21 of the 416 shipped packs declare one and are honoured.
//
// An authored domain could not. `deriveDomain` assembles the pack's `app` object as a
// whitelist and the key was not on it, so the only currency a derived product could ever
// have was whatever its locale's region implies — the same failure class as `min`/`max`
// (see `numeric-bounds-survive-projection.test.mjs`), and it fails the same silent way: no
// gate reports a key that never arrives.
//
// Measured on the eight-PRD evaluation set: five of the eight products declare `currency`
// fields — 69 of them — and none could declare a currency. One of the five records the
// consequence in its own delivery report: a lab console holding amounts in USD *and* IQD,
// resolved to `zh-CN`, printed `¥` on a column headed (USD). Its only lever was the locale
// itself, so it shipped `zh-Hans` — a language subtag with no region — purely so the
// region lookup would fail and the amounts would come out as unsigned numbers. A product
// degrading its own declared language to route around a missing key is a compiler gap.
//
// These assert the seam rather than either end of it, because that is where it broke: the
// payload reaches `final-app-definition.json`, the projection carries it into
// `contract.ts`, and the component prefers it. A unit test of any single layer passes
// today and passed before the fix.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';
import { projectContract } from '../scripts/open-shell.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const template = file => readFileSync(path.join(here, '../templates/web-db-user/client/src', file), 'utf8');
const root = () => mkdtemp(path.join(tmpdir(), 'forge-derive-currency-'));

async function withBrief(appRoot) {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', currency: 'CNY', languageSource: 'named' } } }),
  );
}

// The shape the lab console had: a Chinese interface over amounts that are not in the
// interface language's currency.
const ledger = {
  name: '实验室计费',
  locale: 'zh-CN',
  entities: [{
    name: 'Charge',
    label: '收费记录',
    fields: [
      { name: 'title', label: '项目名称', type: 'text' },
      { name: 'amount', label: '金额', type: 'currency' },
      { name: 'state', label: '状态', type: 'status', options: [{ value: '待收' }, { value: '已收' }] },
    ],
  }],
};

test('a declared currency reaches the compiled app definition', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  const result = await deriveDomain(appRoot, { ...ledger, currency: 'USD' }, { prompt: '实验室收费管理' });
  const written = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  assert.equal(written.app.currency, 'USD',
    'the app object is a whitelist; a key missing from it cannot be asked about downstream');
  // …and the locale is untouched by it. The whole point is that the two are separate
  // facts: the product below is Chinese and its money is in dollars.
  assert.equal(written.app.locale, 'zh-CN');
});

test('no declared currency leaves the key absent, and the locale convention decides', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  const result = await deriveDomain(appRoot, ledger, { prompt: '实验室收费管理' });
  const written = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  assert.equal('currency' in written.app, false,
    'absent is a legitimate answer — a product whose money is in its own region\'s currency wants the convention');
});

test('a currency that is not an ISO 4217 code is refused rather than dropped', async () => {
  // Dropped is the failure being fixed. `open-shell.mjs` applies the same `^[A-Za-z]{3}$`
  // test before it writes the contract, so a value that fails here would vanish there with
  // nothing said — and the author, still holding the payload, would never learn why the
  // column came out in yuan.
  for (const bad of ['dollars', 'US', 'USDX', 42, {}]) {
    const appRoot = await root();
    await withBrief(appRoot);
    await assert.rejects(
      () => deriveDomain(appRoot, { ...ledger, currency: bad }, { prompt: '实验室收费管理' }),
      /DERIVE_INVALID: `currency`/u,
      `${JSON.stringify(bad)} must be refused, not silently ignored`,
    );
  }
  // Case and surrounding space are the author's, not a defect.
  const appRoot = await root();
  await withBrief(appRoot);
  const result = await deriveDomain(appRoot, { ...ledger, currency: ' iqd ' }, { prompt: '实验室收费管理' });
  const written = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  assert.equal(written.app.currency, 'IQD');
});

test('the contract projection carries the currency into the file the components read', () => {
  const projected = projectContract({
    app: {
      currency: 'USD',
      locale: 'zh-CN',
      entities: [{
        name: 'Charge',
        label: '收费记录',
        fields: [{ name: 'amount', label: '金额', type: 'currency' }],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
      views: [{ id: 'charges', type: 'EntityList', title: '收费记录', entity: 'Charge' }],
    },
  });
  assert.equal(projected.currency, 'USD',
    'projectContract rebuilds key by key; a key it does not name never reaches contract.ts');
  assert.equal(projected.locale, 'zh-CN');
});

test('the component prefers a declared currency over the locale\'s region convention', () => {
  // The far end of the seam, read from source because it is TSX. Order matters and is the
  // whole fix: a region map is a convention about where a reader is, and a declared
  // currency is a fact about the business.
  const fields = template('components/structures/record-fields.tsx');
  const resolver = /function contractCurrency\([\s\S]*?\n\}/u.exec(fields)?.[0] ?? '';
  assert.ok(resolver, 'contractCurrency no longer exists to check');
  assert.match(resolver, /const declared = \(CONTRACT as \{ currency\?: string \}\)\.currency;/u);
  assert.ok(
    resolver.indexOf('declared') < resolver.indexOf('REGION_CURRENCY'),
    'a declared currency has to be consulted before the locale\'s region convention',
  );
  // A region the map does not know formats as a plain number rather than in an invented
  // currency, which is the behaviour the lab console was reaching for by shortening its
  // own locale — and which it should never have had to reach for.
  assert.match(resolver, /\?\?\s*null;/u, 'an unknown region must resolve to no currency, not to a default');

  // …and the type the generated file is checked against declares the key, or the product
  // fails `tsc` on a contract the compiler just wrote.
  assert.match(template('business/types.ts'), /readonly currency\?: string;/u);
});

test('the payload help names the key, since nothing else can tell an author it exists', async () => {
  // The key is only reachable by being documented: `derive` takes an authored object and
  // there is no schema an author reads instead. `min`/`max` were in exactly this position.
  const { payloadHelp } = await import('../scripts/payload-help.mjs');
  const derive = payloadHelp('derive');
  assert.match(derive.shape, /currency\?: ISO 4217 code/u);
  assert.match(derive.note, /ISO 4217/u);
  assert.match(derive.note, /only needed when the two disagree/u);
});
