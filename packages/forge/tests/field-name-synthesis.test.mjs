// A field that arrived with a label and no name, run rather than read.
//
// `extend` requires camelCase on every field and nothing synthesized one, so a payload
// authored from a request written in Chinese had to invent one ascii identifier per field
// before it could compile. Measured on the 59-module 宴请酒店 PRD this repository keeps:
// 791 fields across 422 distinct labels, 8 of which the document already writes in ascii.
// The other 414 were a naming turn taken *while* enumerating the fields — which is the
// loop that shipped `if (fields.length >= 12) break;` and lost 客户回访's fields 13
// through 23 with every static gate green.
//
// The behaviour under test is arithmetic over strings, so these run the real function
// rather than grepping `derive-domain.mjs` for the call.

import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeFieldNames } from '../scripts/lib/contract-commands.mjs';

const entity = (name, fields, extra = {}) => ({ name, label: name, fields, ...extra });

test('a field with no name gets one, and a field with a name keeps it', () => {
  const notes = [];
  const { entities } = normalizeFieldNames([
    entity('Dish', [
      { name: 'dishName', label: '菜品名称', type: 'text' },
      { label: 'Order No', type: 'text' },
      { label: '助记码', type: 'text' },
    ]),
  ], undefined, notes);
  const names = entities[0].fields.map(field => field.name);
  assert.deepEqual(names, ['dishName', 'orderNo', 'field3']);
  // `field3` and not `field2`: the number is the field's position in the entity as
  // declared, so the same payload always produces the same name and a reader can find the
  // field it belongs to by counting.
  assert.deepEqual(notes, ['Dish.orderNo=Order No', 'Dish.field3=助记码']);
});

test('a synthesized name never collides with one the payload already wrote', () => {
  const { entities } = normalizeFieldNames([
    entity('Dish', [
      { name: 'price', label: '定价', type: 'currency' },
      { label: 'price', type: 'currency' },
      { label: 'Price', type: 'currency' },
    ]),
  ]);
  assert.deepEqual(entities[0].fields.map(field => field.name), ['price', 'price2', 'price3']);
});

test('a name that is present and wrong is still an error, not something to fix quietly', () => {
  // The case this must not touch. A `name` that is present may already be referenced by a
  // rule, a workflow step or a query somewhere else in the payload, and rewriting it here
  // would move the field out from under whatever points at it. `extend`'s own
  // `must be camelCase` still fires on this, which is the intended outcome.
  const { entities } = normalizeFieldNames([
    entity('Dish', [{ name: '助记码', label: '助记码', type: 'text' }]),
  ]);
  assert.equal(entities[0].fields[0].name, '助记码');
});

test('a primary field named by its label follows the field it names', () => {
  // A payload that never wrote the names cannot reference them, so `primaryField` has to be
  // allowed to name the field the only way that payload can: by its label. Without this it
  // becomes a dangling reference the moment the field beside it is called `field3`.
  const { entities, views } = normalizeFieldNames(
    [entity('Dish', [
      { label: '排序', type: 'text' },
      { label: '菜品名称', type: 'text' },
      { name: 'status', label: '状态', type: 'status' },
    ], { primaryField: '菜品名称', stateField: '状态' })],
    [{ id: 'dish-list', entity: 'Dish', columns: ['菜品名称', '状态', '排序'] }],
  );
  assert.equal(entities[0].primaryField, 'field2');
  assert.equal(entities[0].stateField, 'status');
  assert.deepEqual(views[0].columns, ['field2', 'status', 'field1']);
});

test('a reference that already names a real field is left exactly as it is', () => {
  const { entities, views } = normalizeFieldNames(
    [entity('Dish', [{ name: 'dishName', label: '菜品名称', type: 'text' }], { primaryField: 'dishName' })],
    [{ id: 'dish-list', entity: 'Dish', columns: ['dishName'] }],
  );
  assert.equal(entities[0].primaryField, 'dishName');
  assert.deepEqual(views[0].columns, ['dishName']);
});

test('nothing is invented for a payload that has no entities to name', () => {
  assert.deepEqual(normalizeFieldNames(undefined, undefined).entities, undefined);
  assert.deepEqual(normalizeFieldNames([], []).entities, []);
  // A View over an entity this payload does not declare is left alone rather than having
  // its columns resolved against the wrong entity's labels.
  const { views } = normalizeFieldNames(
    [entity('Dish', [{ label: '名称', type: 'text' }])],
    [{ id: 'other', entity: 'Elsewhere', columns: ['名称'] }],
  );
  assert.deepEqual(views[0].columns, ['名称']);
});
