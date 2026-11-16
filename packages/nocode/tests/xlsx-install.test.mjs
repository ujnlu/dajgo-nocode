import test from 'node:test';
import assert from 'node:assert/strict';
import { forgeFile } from './paths.mjs';
import { pathToFileURL } from 'node:url';

test('installer accepts only the exact official pinned XLSX URL in addition to registry specs', async () => {
  const { installPackages } = await import(pathToFileURL(await forgeFile('scripts/install-components.mjs')));
  const good = 'xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
  // ENOENT at the manifest proves validation accepted the spec, without installing in a unit test.
  await assert.rejects(installPackages('/nonexistent-xlsx-test-app', [good]), { code: 'ENOENT' });
  for (const bad of [good + '?x=1', good + '#tag', good.replace('https:', 'http:'),
    good.replace('cdn.sheetjs.com', 'cdn.sheetjs.com.evil.test'), good.replace('xlsx@', 'other@'),
    good.replaceAll('0.20.3', '0.18.5'), good + ';echo hello',
    'xlsx@https://user@cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz',
    'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz']) {
    await assert.rejects(installPackages('/nonexistent-xlsx-test-app', [bad]), /INSTALL_PACKAGE_INVALID/);
  }
});
