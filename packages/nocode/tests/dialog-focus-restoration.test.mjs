// Controlled dialogs (record detail, import, image preview) do not always render a
// `DialogTrigger`. Radix can only restore focus to a trigger it knows about, so the
// shared content primitive must remember the real opener before autofocus moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { forgeRoot } from '../scripts/lib/assets.mjs';

test('database dialogs restore focus to their connected opener without overriding callers', async () => {
  const forge = await forgeRoot();
  const source = await readFile(
    path.join(forge, 'templates/web-db-user/client/src/components/ui/dialog.tsx'),
    'utf8',
  );
  const start = source.indexOf('function DialogContent(');
  const end = source.indexOf('\nfunction DialogHeader', start);
  const content = start >= 0 && end > start ? source.slice(start, end) : '';

  assert.ok(content, 'DialogContent implementation was not found');
  assert.match(content, /onOpenAutoFocus/u, 'opening autofocus must be composed');
  assert.match(content, /onCloseAutoFocus/u, 'closing autofocus must be composed');
  assert.match(content, /document\.activeElement/u, 'the opener must be captured before dialog autofocus');
  assert.match(content, /\.isConnected/u, 'a removed opener must fall back to Radix behavior');
  assert.match(content, /defaultPrevented/u, 'a caller that handles focus must keep control');
  const close = content.slice(content.indexOf('const handleCloseAutoFocus'), content.indexOf('\n  return ('));
  assert.match(close, /queueMicrotask/u, 'Radix must get the first opportunity to restore its trigger');
  assert.match(close, /document\.activeElement === document\.body/u,
    'the fallback must not override an already focused destination');
  assert.doesNotMatch(close, /event\.preventDefault/u, 'the fallback must not cancel native close autofocus');
  assert.match(close, /interactedOutside/u, 'outside interaction must suppress the fallback');
  assert.match(content, /onInteractOutside\?\.\(event\)/u, 'outside interaction callbacks must be composed');
  assert.match(content, /!modal && !event\.defaultPrevented/u,
    'only accepted nonmodal outside interactions suppress focus return');
});
