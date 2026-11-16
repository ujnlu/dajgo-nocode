import assert from 'node:assert/strict';
import test from 'node:test';

import { extractContract, parseContractLiteral } from '../scripts/render-app.mjs';

// `client/src/contract.ts` is written by `JSON.stringify`, and for a long time it was read
// back by `JSON.parse` — which made every reader of the contract an assertion about how
// the file happened to be formatted.
//
// The generated app ships `"format": "prettier --write ."` in its own package.json. A run
// used it, prettier applied its default `quoteProps: "as-needed"` and took the quotes off
// every object key, and the next `verify` answered:
//
//   document-language  fail  读不出声明的 locale … Expected property name or '}' in JSON at position 4
//   navigation-access  fail  读不出 client/src/contract.ts
//
// Neither gate has anything to do with formatting and neither message named prettier, so
// the two findings read as damage to the contract rather than to its punctuation. One
// function is the choke point for all of it: `scaffold`, `render`, `fixtures`,
// `navigation-access`, `corpus-audit` and the locale `document-language` reads all parse
// the contract through `extractContract`.

const CONTRACT = {
  id: 'household_expense_tracker',
  name: 'Household Expense Tracker',
  subtitle: null,
  locale: 'zh-CN',
  entities: [{
    name: 'User',
    label: '用户',
    primaryField: 'displayName',
    fields: [
      { name: 'displayName', label: '显示名称', type: 'text', required: true },
      { name: 'email', label: '邮箱', type: 'email' },
    ],
  }],
  views: [{ id: 'members', path: '/household/members', title: '家庭成员', columns: ['displayName'] }],
  navigation: [{ view: 'members', label: '家庭成员', roles: [] }],
};

const module = literal => `import type { AppContract } from '@/business/types';\n\n`
  + `export const CONTRACT: AppContract = ${literal} as const;\n\n`
  + `export const VIEWS = CONTRACT.views;\n`;

// What prettier does to the generated literal, applied here rather than shelled out to:
// this repo has no node_modules, and the transformation under test is a punctuation one.
// Bare-key output is `quoteProps: "as-needed"`; the trailing comma is `trailingComma: "all"`,
// prettier's default since 3.0. Both appeared in the recorded file.
function formatted(value, indent = '  ') {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map(item => `${indent}  ${formatted(item, `${indent}  `)}`);
    return `[\n${items.join(',\n')},\n${indent}]`;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 0) return '{}';
    const rows = keys.map(key => {
      const bare = /^[A-Za-z_$][\w$]*$/u.test(key) ? key : JSON.stringify(key);
      return `${indent}  ${bare}: ${formatted(value[key], `${indent}  `)}`;
    });
    return `{\n${rows.join(',\n')},\n${indent}}`;
  }
  return JSON.stringify(value);
}

test('the formatted contract is not valid JSON, which is the whole problem', () => {
  const literal = formatted(CONTRACT, '');
  assert.throws(() => JSON.parse(literal), /JSON/u);
  assert.match(literal, /\n {2}id: "household_expense_tracker"/u, 'the keys should be bare');
});

test('a formatted contract reads back exactly as the generated one does', () => {
  // Strict, deliberately. A value built inside a vm context carries that realm's
  // prototypes, and a loose comparison cannot tell that apart from a plain object — which
  // is the difference every `instanceof` downstream would meet instead.
  assert.deepStrictEqual(extractContract(module(formatted(CONTRACT, ''))), CONTRACT);
});

test('the generated shape still reads back, and by the cheap path', () => {
  assert.deepEqual(extractContract(module(JSON.stringify(CONTRACT, null, 2))), CONTRACT);
});

test('a literal that is neither says so, and names both attempts', () => {
  assert.throws(
    () => parseContractLiteral('{ id: , }'),
    error => {
      assert.match(error.message, /RENDER_APP_CONTRACT_UNREADABLE/u);
      assert.match(error.message, /neither JSON/u);
      assert.match(error.message, /nor an object literal/u);
      return true;
    },
  );
});

test('the evaluation carries no globals of its own', () => {
  // Not a throw: `typeof` on an absent binding is `"undefined"`, which is the evidence.
  // The literal is data from a file this pipeline generated, and it is read in a context
  // that has nothing in it to reach.
  assert.deepEqual(parseContractLiteral('{ leaked: typeof process }'), { leaked: 'undefined' });
});

test('a file with no CONTRACT literal is still the other error', () => {
  assert.throws(() => extractContract('export const NOTHING = 1;\n'),
    /does not match the expected/u);
});
