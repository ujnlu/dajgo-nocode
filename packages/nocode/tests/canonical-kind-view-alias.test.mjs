// `<Kind>View` must resolve to `Kind` for every canonical kind.
//
// TYPE_MAP was curated from a corpus frequency scan, so six of the eleven kinds happened
// to get a `<Kind>View` row (DetailView, CalendarView, TimelineView, ChartView,
// GalleryView, MapView) and five did not (ListView, FormView, BoardView, DashboardView,
// AttachmentsView) — nobody in the 417 shipped packs writes those five. A payload author
// does: complex-saas-03 (MPU OS) declared `AttachmentsView` over an entity with a `file`
// column and got `"documents": "List"` in view-registry.ts, i.e. a document library with
// no download cell, with every static gate green.
//
// Asserted as an invariant over CANONICAL_KINDS rather than as five more table rows, so a
// twelfth kind cannot reintroduce it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { CANONICAL_KINDS, TYPE_MAP, canonicalKindFor, canonicalKindNamed, kindDegradation } from '../scripts/archetype-map.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUBJECT = {
  entities: [{
    name: 'Doc',
    fields: [
      { name: 'title', type: 'text' },
      { name: 'file', type: 'file' },
      { name: 'cover', type: 'image' },
      { name: 'state', type: 'status', options: [{ value: 'a' }, { value: 'b' }] },
      { name: 'day', type: 'date' },
    ],
  }],
};
const viewOf = type => ({ id: 'v', type, entities: ['Doc'], columns: ['title'] });

test('every canonical kind is reachable by its own name and by <Kind>View', () => {
  for (const kind of CANONICAL_KINDS) {
    assert.equal(canonicalKindNamed(kind), kind, `bare ${kind}`);
    assert.equal(canonicalKindNamed(`${kind}View`), kind, `${kind}View`);
    assert.equal(canonicalKindFor(viewOf(`${kind}View`), SUBJECT), kind, `resolved ${kind}View`);
  }
});

test('AttachmentsView over an entity with a file column resolves to Attachments, not List', () => {
  assert.equal(canonicalKindFor(viewOf('AttachmentsView'), SUBJECT), 'Attachments');
  // and it is not reported as a degradation, because nothing was degraded
  assert.equal(kindDegradation(viewOf('AttachmentsView'), SUBJECT), null);
});

test('a name that is not a canonical kind is still unknown', () => {
  assert.equal(canonicalKindNamed('ShiftPlannerView'), null);
  assert.equal(canonicalKindNamed('View'), null);
  assert.equal(canonicalKindNamed(''), null);
  assert.equal(canonicalKindNamed(undefined), null);
  // `Attachment` singular is not the kind; only the exact canonical spelling counts.
  assert.equal(canonicalKindNamed('AttachmentView'), null);
});

test('the alias never overrides a curated TYPE_MAP row', () => {
  for (const [raw, kind] of Object.entries(TYPE_MAP)) {
    assert.equal(canonicalKindFor({ ...viewOf(raw) }, null), kind, raw);
  }
});

test('the 417-pack corpus scan holds no <Kind>View spelling, so no shipped pack changes', () => {
  const coverage = JSON.parse(readFileSync(path.join(HERE, '..', 'precomputed', 'type-coverage.json'), 'utf8'));
  const aliases = new Set(CANONICAL_KINDS.map(kind => `${kind}View`));
  const uncurated = coverage.fallback.filter(entry => aliases.has(entry.type));
  assert.deepEqual(uncurated, [], 'a shipped pack uses a <Kind>View spelling — re-measure before trusting the zero-regression claim');
});
