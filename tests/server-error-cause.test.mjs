import assert from 'node:assert/strict';
import test from 'node:test';
import {
  serverErrorDetail,
  withoutStackFrames,
} from '../packages/shared/scripts/browser-qa-collector.mjs';

// Recorded run (user-pasted Mac run, v10 generated-tob): the 400 that explained the
// whole failure reached the model as a 200-character slice of the tRPC envelope,
// cut inside the stack — `...{"code":"BAD_REQUEST","httpStatus":400,"stack":"TRPCError:
// MemorialDeceased.slug is required\n at executeRepositor`. The cause survived by
// luck of position, and the same slice appeared twice more as console noise.
const TRPC_BODY = JSON.stringify([
  {
    error: {
      json: {
        message: 'MemorialDeceased.slug is required',
        code: -32600,
        data: {
          code: 'BAD_REQUEST',
          httpStatus: 400,
          path: 'manusDomain.create',
          stack: `TRPCError: MemorialDeceased.slug is required\n    at executeRepositoryCreate (repository.ts:445:11)\n${'    at frame\n'.repeat(30)}`,
        },
      },
    },
  },
]);

test('the stated cause and its code replace the envelope', () => {
  assert.equal(serverErrorDetail(TRPC_BODY), 'BAD_REQUEST: MemorialDeceased.slug is required');
});

test('no answer contributes stack frames to the handoff', () => {
  for (const body of [TRPC_BODY, JSON.stringify({ message: 'boom', stack: 'Error: boom\n    at x (y.ts:1:1)' })]) {
    const detail = serverErrorDetail(body);
    assert.doesNotMatch(detail, /\bat \w+ \(/u);
    assert.doesNotMatch(detail, /"stack"/u);
  }
});

test('distinct causes in one batch are all reported once', () => {
  const detail = serverErrorDetail(JSON.stringify([
    { error: { json: { message: 'A is required', data: { code: 'BAD_REQUEST' } } } },
    { error: { json: { message: 'A is required', data: { code: 'BAD_REQUEST' } } } },
    { error: { json: { message: 'not allowed', data: { code: 'FORBIDDEN' } } } },
  ]));

  assert.equal(detail, 'BAD_REQUEST: A is required; FORBIDDEN: not allowed');
});

test('a non-JSON answer keeps its first line', () => {
  assert.equal(serverErrorDetail('<pre>Not Found</pre>\n'), '<pre>Not Found</pre>');
  assert.equal(serverErrorDetail('Error: EADDRINUSE\n    at listen (net.js:1:1)'), 'Error: EADDRINUSE');
});

test('an unexplained answer stays bounded and says it was cut', () => {
  const detail = serverErrorDetail('x'.repeat(500));

  assert.equal(detail.length, 200);
  assert.ok(detail.endsWith('…'), 'a cut detail must show it was cut');
});

test('an empty or unreadable body contributes nothing', () => {
  assert.equal(serverErrorDetail(''), '');
  assert.equal(serverErrorDetail(undefined), '');
});

test('a console error keeps its message and drops the app frames', () => {
  const text = '[API Mutation Error] TRPCClientError: MemorialDeceased.slug is required\n'
    + '    at TRPCClientError2.from (http://127.0.0.1:4191/@fs/app/node_modules/.vite/deps/chunk.js?v=e45d4b81:202:20)\n'
    + '    at Object.error (http://127.0.0.1:4191/@fs/app/client/src/main.tsx:54:13)';

  assert.equal(
    withoutStackFrames(text),
    '[API Mutation Error] TRPCClientError: MemorialDeceased.slug is required',
  );
  assert.equal(withoutStackFrames('Uncaught TypeError: x is not a function'), 'Uncaught TypeError: x is not a function');
});
