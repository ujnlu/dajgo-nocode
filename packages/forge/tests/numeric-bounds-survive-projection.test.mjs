import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectContract } from '../scripts/open-shell.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const template = file => readFileSync(path.join(here, '../templates/web-db-user/client/src', file), 'utf8');

// A range the pack states, and the three places that could not see it.
//
// `projectContract` rebuilds every field key by key, so it is an allowlist: a key missing
// from it does not reach `contract.ts` and nothing downstream can ask about it. `min` and
// `max` were missing. The pack carried them, `final-app-definition.json` carried them, and
// `client/src/contract.ts` did not — so two consumers behaved as if the contract had said
// nothing, neither of them wrongly:
//
//   the create form rendered `<input type="number">` with no bounds on a field whose
//   range the contract had stated;
//
//   the seed generator drew every currency column from one 1200-19200 band. An acceptance
//   review of a delivered barbershop read that off the page — 「预约价格达到 R$2,830-9,380,
//   与服务价格 R$45-65 明显矛盾」 — while the pack had declared `min: 45, max: 65` on the
//   service price all along.
//
// The unit test that would have caught neither is worth naming, because it was written:
// the generator's own `numericScale` was asserted against a hand-built field object
// carrying `min`/`max`, and it passed, because the defect was never in the consumer. Only
// a scaffold showed it — `price: 1200` in `industry/fixture-plan.json` against
// `"min": 45` in the same app's `final-app-definition.json`.
//
// So these assert the seam rather than either end of it: the projection emits the keys,
// the type the generated file is checked against declares them, and the form binds them.

test('a declared numeric range survives the contract projection', () => {
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Service',
        label: '服务项目',
        fields: [
          { name: 'title', label: '项目名称', type: 'text', required: true },
          { name: 'price', label: '价格', type: 'currency', required: true, min: 45, max: 65 },
          { name: 'minutes', label: '时长', type: 'number' },
        ],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
      views: [{ id: 'services', type: 'EntityList', title: '服务项目', entity: 'Service' }],
    },
  });
  const byName = Object.fromEntries(projected.entities[0].fields.map(field => [field.name, field]));
  assert.equal(byName.price.min, 45, 'the projection rebuilds fields key by key and dropped `min`');
  assert.equal(byName.price.max, 65, 'the projection rebuilds fields key by key and dropped `max`');
  // A field that declares no range must not acquire one.
  assert.equal(byName.minutes.min, undefined);
  assert.equal(byName.minutes.max, undefined);
});

test('a bound of zero is a bound', () => {
  // `min: 0` is the reason this is `Number.isFinite` and not a truthy check: a stock count
  // or a percentage floors at zero, and a falsy guard would silently drop exactly that.
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Stock', label: '库存', fields: [{ name: 'onHand', label: '在库', type: 'number', min: 0, max: 500 }],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
      views: [{ id: 'stock', type: 'EntityList', title: '库存', entity: 'Stock' }],
    },
  });
  assert.equal(projected.entities[0].fields[0].min, 0);
});

test('the type the generated contract is checked against declares them', () => {
  // `contract.ts` is emitted as `export const CONTRACT: AppContract = {...}`, so a key the
  // projection writes and `FieldContract` does not declare fails `tsc` on the generated
  // file — and the only repair from inside the app is editing a file the generator
  // rewrites. Same failure the `filledBy` key hit before its line was added.
  const types = template('business/types.ts');
  assert.match(types, /readonly min\?: number;/u);
  assert.match(types, /readonly max\?: number;/u);
});

test('the form binds the bounds to the control that enforces them', () => {
  const form = template('components/structures/entity-form.tsx');
  assert.match(form, /min=\{NUMERIC\.has\(type\) \? field\.min : undefined\}/u);
  assert.match(form, /max=\{NUMERIC\.has\(type\) \? field\.max : undefined\}/u);
});
