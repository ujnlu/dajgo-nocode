import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { unrenderedMediaGate } from '../scripts/unrendered-media.mjs';

// A product whose records carry a photograph, in the smallest shape that has one.
const CONTRACT = {
  app: {
    entities: [{
      name: 'Property',
      label: '法拍房源',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '标的编号', type: 'text' },
        { name: 'photo', label: '房源照片', type: 'image' },
      ],
    }],
    views: [{ id: 'property-list', type: 'EntityList', entity: 'Property', title: '精选房源' }],
  },
};

async function app(pageSource, { parts = {}, records = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-imagery-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await mkdir(path.join(root, 'client/src/components'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify(CONTRACT));
  if (records) {
    await writeFile(
      path.join(root, 'industry/fixture-plan.json'),
      JSON.stringify({ entities: [{ entity: 'Property', mode: 'initial-data', records }] }),
    );
  }
  await writeFile(path.join(root, 'client/src/pages/views/property-list.tsx'), pageSource);
  for (const [file, source] of Object.entries(parts)) {
    await writeFile(path.join(root, 'client/src', file), source);
  }
  return root;
}

const TEXT_ONLY = `
import { useRecords } from '@/business';
export default function PropertyList() {
  const { data } = useRecords('Property', {});
  return <table>{data?.map(record => <tr key={record.id}><td>{String(record.values.code)}</td></tr>)}</table>;
}
`;

test('a photograph in every record and no page that shows it is a failure', async () => {
  const result = await unrenderedMediaGate(await app(TEXT_ONLY));
  assert.equal(result.status, 'fail');
  const [problem] = result.problems;
  assert.equal(problem.entity, 'Property');
  assert.deepEqual(problem.fields, ['photo']);
  assert.deepEqual(problem.pages, ['client/src/pages/views/property-list.tsx']);
  assert.match(result.decide, /<img src=\{String\(record\.values/u, 'the fix is the line to write');
});

test('one rendered image anywhere in the entity\'s pages clears it', async () => {
  for (const rendered of [
    '<img src={String(record.values.photo)} alt="" loading="lazy" />',
    '<AvatarImage src={String(record.values.photo)} />',
    '<div style={{ backgroundImage: `url(${record.values.photo})` }} />',
  ]) {
    const source = TEXT_ONLY.replace('<td>{String(record.values.code)}</td>', `<td>${rendered}</td>`);
    const result = await unrenderedMediaGate(await app(source));
    assert.equal(result.status, 'pass', rendered);
  }
});

// Measured, on one run's own output: `fixtures` reported `vehicleImage`: 9 of 9 records
// are blank and this gate reported the same field as a photograph the product never
// shows. Both cannot be true, and the repair this one prescribes —
// `<img src={String(record.values.vehicleImage)} />` — is the broken tile the other gate
// exists to refuse. The blank field belongs to `fixtures`; this defers and says so.
test('a media field blank on every record is left to the `fixtures` gate', async () => {
  const result = await unrenderedMediaGate(await app(TEXT_ONLY, {
    records: [{ code: 'A-1' }, { code: 'A-2', photo: '  ' }],
  }));
  assert.equal(result.status, 'pass');
  assert.equal(result.problems, undefined);
  assert.deepEqual(result.deferred.map(entry => entry.entity), ['Property']);
  assert.match(result.detail, /fixtures/u, 'the gate that owns it, named');
});

// The other half: the seed does carry the photograph, so the finding is real and the
// line it hands over renders something.
test('a photograph the seed carries and no page renders is still a failure', async () => {
  const result = await unrenderedMediaGate(await app(TEXT_ONLY, {
    records: [{ code: 'A-1', photo: 'https://images.unsplash.com/photo-1' }, { code: 'A-2' }],
  }));
  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems[0].fields, ['photo']);
  assert.doesNotMatch(result.detail, /seeded a distinct image URL into every record/u);
});

// No plan on disk is not evidence of a blank field -- `verify` runs against app roots
// whose fixtures were never written through this pipeline at all.
test('no fixture plan leaves the contract as the only evidence, and it still fails', async () => {
  assert.equal((await unrenderedMediaGate(await app(TEXT_ONLY))).status, 'fail');
});

// The accident that turned this gate off everywhere.
//
// `open-shell.mjs` writes the unwritten-View stub as an attribute, and this looked for
// the *word* in the page plus everything it imports. dajgo-nocode's `ViewRenderer` opens
// with a comment saying it does not ship such a stub, every page it generates imports it,
// and so every page read as a stub and was skipped: `checked: 0` measured on seven
// generated app roots on disk, each with image fields and seeded photographs.
test('a page is a placeholder by the attribute in its own source, not by the word anywhere', async () => {
  const mentionsIt = await app(TEXT_ONLY, {
    parts: {
      'components/property-card.tsx':
        '// this renderer does not ship a `data-forge-placeholder` stub per View\n'
        + 'export const PropertyCard = () => <span />;\n',
    },
  });
  const withImport = `import { PropertyCard } from '@/components/property-card';\n${TEXT_ONLY}`;
  const result = await unrenderedMediaGate(await app(withImport, {
    parts: {
      'components/property-card.tsx':
        '// this renderer does not ship a `data-forge-placeholder` stub per View\n'
        + 'export const PropertyCard = () => <span />;\n',
    },
  }));
  assert.equal(result.status, 'fail', 'a comment in an imported file is prose, not a stub');
  assert.equal(result.checked, undefined);
  assert.equal((await unrenderedMediaGate(mentionsIt)).status, 'fail');

  // The real stub still is one, and it is skipped.
  const stub = await app('export default function P() { return <p data-forge-placeholder="property-list">Unwritten</p>; }');
  const skipped = await unrenderedMediaGate(stub);
  assert.equal(skipped.status, 'pass');
  assert.equal(skipped.checked, 0, 'an unwritten View is not a page that failed to draw its photograph');
});

// The shape that would make this gate lie: one card component behind every page. The
// page itself renders no image and the product is full of them.
test('the picture may live one import away, relative or `@/`', async () => {
  const viaAlias = await app(
    `import { PropertyCard } from '@/components/property-card';\n${TEXT_ONLY}`,
    { parts: { 'components/property-card.tsx': 'export const PropertyCard = () => <img src={photo} alt="" />;' } },
  );
  assert.equal((await unrenderedMediaGate(viaAlias)).status, 'pass');

  const viaRelative = await app(
    `import { PropertyCard } from '../../components/property-card';\n${TEXT_ONLY}`,
    { parts: { 'components/property-card.tsx': 'export const PropertyCard = () => <img src={photo} alt="" />;' } },
  );
  assert.equal((await unrenderedMediaGate(viaRelative)).status, 'pass');
});

// The case the delivered 法拍 product was: consumer-facing, four pages of listings, and a
// contract with nowhere to put a photograph of any of them.
test('a consumer product with nothing to photograph is warned about by name', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-imagery-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({
    audience: 'toc',
    app: {
      entities: [{ name: 'Property', fields: [{ name: 'code', type: 'text' }] }],
      views: [{ id: 'listings', type: 'EntityList', entity: 'Property' }],
    },
  }));
  const result = await unrenderedMediaGate(root);
  assert.equal(result.status, 'warn');
  assert.match(result.detail, /Property/u, 'the entity a visitor comes to look at');
  assert.match(result.decide, /forge extend/u);
});

test('a contract with nothing to photograph is skipped, not failed', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-imagery-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ app: { entities: [{ name: 'Invoice', fields: [{ name: 'no', type: 'text' }] }], views: [] } }),
  );
  const result = await unrenderedMediaGate(root);
  assert.equal(result.status, 'skip');
  assert.match(result.detail, /no entity declares an image field/u);
});

// Before any of that: the brief is where a product finds out it has no photographs at
// all, which is the case that ships an app of eight tables.
test('the brief names this product\'s photographs, or says it has none and what to do', async () => {
  const { buildBrief } = await import('../scripts/brief.mjs');
  const { renderVariable } = await import('../scripts/render-brief.mjs');
  const line = async prompt => renderVariable(await buildBrief({ prompt }))
    .split('\n')
    .find(entry => entry.startsWith('photographs:'));

  const memorial = await line(
    '为殡仪馆做一个数字纪念馆运营后台：逝者档案管理、访客上传照片、悼念留言与记忆的审核与删除。',
  );
  assert.match(memorial, /MemorialDeceased\.mainPhoto/u, 'the fields, named');

  const backOffice = await line('做一个内部对账台账：凭证、科目、期间结转。');
  assert.match(backOffice, /^photographs: none/u);
  assert.match(backOffice, /forge extend/u, 'and the command that adds the field');
  assert.match(backOffice, /"type":"image"/u, 'and the field to add');
});

test('a derived domain gets the imagery slot the catalogue packs have', async () => {
  const { deriveDomain } = await import('../scripts/derive-domain.mjs');
  const { readJson } = await import('../scripts/read-json.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-imagery-'));

  const withoutPhoto = await deriveDomain(root, {
    name: '法拍研选',
    audience: 'toc',
    entities: [{
      name: 'Property',
      label: '法拍房源',
      primaryField: 'code',
      fields: [{ name: 'code', label: '标的编号', type: 'text', required: true }],
    }],
  });
  assert.deepEqual(withoutPhoto.photographs.fields, []);
  assert.match(withoutPhoto.photographs.note, /forge derive|forge extend/u);
  const bare = await readJson(path.join(withoutPhoto.packDir, 'visual-recommendation.json'));
  assert.match(bare.imagery.role, /declares no `image` field/u);
  assert.ok(bare.imagery.fallback, 'and the fallback every catalogue pack carries');

  const withPhoto = await deriveDomain(root, {
    name: '法拍研选',
    audience: 'toc',
    entities: [{
      name: 'Property',
      label: '法拍房源',
      primaryField: 'code',
      fields: [
        { name: 'code', label: '标的编号', type: 'text', required: true },
        { name: 'photo', label: '房源照片', type: 'image' },
      ],
    }],
  });
  assert.deepEqual(withPhoto.photographs.fields, ['Property.photo']);
  const filled = await readJson(path.join(withPhoto.packDir, 'visual-recommendation.json'));
  assert.match(filled.imagery.role, /Property\.photo/u);
});

test('`forge payload derive` names `image` among the field types', async () => {
  const { payloadHelp } = await import('../scripts/payload-help.mjs');
  const help = payloadHelp('derive');
  assert.match(help.types, /`image`/u);
  assert.match(help.types, /a person looks at/u, 'and when to declare it');
});
