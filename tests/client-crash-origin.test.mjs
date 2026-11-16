import assert from 'node:assert/strict';
import test from 'node:test';
import {
  consoleErrorDetail,
  crashOrigin,
} from '../packages/shared/scripts/browser-qa-collector.mjs';
import { browserQaProblemRepairs } from '../packages/shared/scripts/manus-app-workflow.mjs';

// Recorded run (digital-memorial-portal, complete-release): a crash in the shell
// produced 20 problems whose stated cause was
// "desktop.consoleErrors: %o\n\n%s\n\n%s\n TypeError: Cannot read properties of
// undefined (reading 'fullName')". The specifiers are React's console.error format,
// the frames naming the view were dropped, and 'fullName' is a field of an entity —
// so the one grep it invites lands in the contract, not in the file that threw.
const REACT_CRASH = "%o\n\n%s\n\n%s\n TypeError: Cannot read properties of undefined (reading 'fullName')\n"
  + '    at MemorialHero (http://127.0.0.1:4191/@fs/app/client/src/views/MemorialHero.tsx?t=1755600000000:41:32)\n'
  + '    at renderWithHooks (http://127.0.0.1:4191/@fs/app/node_modules/.vite/deps/chunk-K7BQ.js?v=e45d4b81:11548:26)\n'
  + '\n    at MemorialHero\n    at div\n    at App';

test('the crash names the file that threw, not only the property', () => {
  const detail = consoleErrorDetail(REACT_CRASH);

  assert.equal(
    detail,
    "TypeError: Cannot read properties of undefined (reading 'fullName')"
      + ' (src/views/MemorialHero.tsx:41 in MemorialHero)',
  );
});

test('the format specifiers React logged are not part of the cause', () => {
  assert.doesNotMatch(consoleErrorDetail(REACT_CRASH), /%[a-z]/u);
});

test('library frames never stand in for the app frame', () => {
  const inLibrary = 'TypeError: read of undefined\n'
    + '    at flush (http://127.0.0.1:4191/@fs/app/node_modules/.vite/deps/chunk-K7BQ.js?v=1:9:1)\n'
    + '    at ping (http://127.0.0.1:4191/@react-refresh:120:5)\n'
    + '    at TributeWall (http://127.0.0.1:4191/src/views/TributeWall.tsx:12:9)';

  assert.deepEqual(crashOrigin(inLibrary), ['src/views/TributeWall.tsx:12 in TributeWall']);
});

test('an uncaught page error reports the frame its stack carries', () => {
  const detail = consoleErrorDetail(
    "TypeError: Cannot read properties of undefined (reading 'fullName')\n"
      + '    at http://127.0.0.1:4191/client/src/lib/memorial.ts:18:24\n'
      + '    at MemorialPage (http://127.0.0.1:4191/client/src/views/MemorialPage.tsx:7:3)',
  );

  assert.equal(
    detail,
    "TypeError: Cannot read properties of undefined (reading 'fullName')"
      + ' (src/lib/memorial.ts:18; src/views/MemorialPage.tsx:7 in MemorialPage)',
  );
});

test('a console line with no frames is reported exactly as before', () => {
  assert.equal(consoleErrorDetail('Uncaught TypeError: x is not a function'), 'Uncaught TypeError: x is not a function');
  assert.equal(
    consoleErrorDetail('Failed to load resource: the server responded with a status of 500'),
    'Failed to load resource: the server responded with a status of 500',
  );
  assert.equal(consoleErrorDetail(undefined), '');
});

// browserQaFailureSummary gives each problem 240 characters, and the origin is the
// half that was missing, so a long sentence is what gets cut.
test('the origin survives the per-problem budget', () => {
  const detail = consoleErrorDetail(
    `TypeError: ${'context '.repeat(60)}\n    at MemorialHero (http://127.0.0.1:4191/src/views/MemorialHero.tsx:41:32)`,
  );

  assert.ok(detail.length <= 240, `problem line stays bounded, got ${detail.length}`);
  assert.ok(detail.endsWith('(src/views/MemorialHero.tsx:41 in MemorialHero)'), detail);
  assert.match(detail, /…/u, 'a cut sentence must show it was cut');
});

test('the located crash is still named as the cause of the run', () => {
  const repairs = browserQaProblemRepairs([`desktop.consoleErrors: ${consoleErrorDetail(REACT_CRASH)}`]);

  assert.deepEqual(repairs.map(repair => repair.code), ['client-crash']);
});
