// `evalAccess: false` is the documented way a product says "no door" (`payload-help`:
// "`evalAccess: false` is how a product asks for no door at all"). `deriveDomain` copied the
// key with a truthiness check, so `false` never reached `app-definition.json`; `domain-plan.mjs`
// then saw nothing declared and synthesized a door for the only role. Measured on a no-login
// romantic site: the front page was a sign-in form and every anonymous read answered 401,
// while smoke and judge — which sign in through whatever door exists — stayed green.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-derive-evalaccess-'));

async function withBrief(appRoot) {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'pt-BR', languageSource: 'named' } } }),
  );
}

const site = {
  name: 'Constelação J',
  locale: 'pt-BR',
  audience: 'toc',
  entities: [{
    name: 'Photo',
    label: 'Foto',
    fields: [
      { name: 'titulo', label: 'Título', type: 'text' },
      { name: 'legenda', label: 'Legenda', type: 'text' },
    ],
  }],
  roles: { defaultRole: 'visitor', roles: { visitor: { entities: { Photo: { read: true, create: true, update: true, delete: true } } } } },
};

test('evalAccess: false reaches the compiled app definition as false', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  const result = await deriveDomain(appRoot, { ...site, evalAccess: false }, { prompt: 'site romântico sem login' });
  const written = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  assert.equal(written.app.evalAccess, false, 'a declaration of "no door" is not an absence');
});

test('an undeclared evalAccess stays absent, so the plan may still synthesize', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  const result = await deriveDomain(appRoot, site, { prompt: 'site romântico sem login' });
  const written = JSON.parse(await readFile(path.join(result.packDir, 'app-definition.json'), 'utf8'));
  assert.equal('evalAccess' in written.app, false);
});
