import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const COLLECTOR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/scripts/browser-qa-collector.mjs',
);

// Mirrors the in-page dedupe, which cannot be imported: it is serialized into
// page.evaluate. The source assertion below pins the collector to this shape.
function duplicateSemanticSections(sections) {
  const duplicates = [];
  for (let index = 0; index < sections.length; index += 1) {
    const current = sections[index];
    if (
      sections.some(
        (candidate, candidateIndex) =>
          candidateIndex !== index &&
          candidate.headingText === current.headingText &&
          candidate.signature === current.signature &&
          !candidate.node.contains(current.node) &&
          !current.node.contains(candidate.node),
      ) &&
      !duplicates.includes(current.headingText)
    ) {
      duplicates.push(current.headingText);
    }
  }
  return duplicates;
}

function node(children = []) {
  const self = {
    children,
    contains: other => other === self || children.some(child => child.contains(other)),
  };
  return self;
}

// The scaffolded family slice is a <section data-page-family> wrapping a
// <section data-view-id> per View. The outer section's querySelector('h1,h2,h3')
// descends into the inner one, so a family with a single View resolves to the same
// heading and the same leading text on both -- and a recorded release reported
// "duplicateSemanticSections: Memórias que atravessam gerações." for a page that
// rendered that heading exactly once.
test('a section wrapping a section is nesting, not duplicated content', () => {
  const inner = node();
  const outer = node([inner]);
  const heading = 'Memórias que atravessam gerações.';

  assert.deepEqual(
    duplicateSemanticSections([
      { node: outer, headingText: heading, signature: heading },
      { node: inner, headingText: heading, signature: heading },
    ]),
    [],
  );
});

test('two sibling sections with the same heading and body are still duplicates', () => {
  const heading = 'Planos';

  assert.deepEqual(
    duplicateSemanticSections([
      { node: node(), headingText: heading, signature: 'A B C' },
      { node: node(), headingText: heading, signature: 'A B C' },
    ]),
    [heading],
  );
});

test('siblings sharing a heading but not a body are not duplicates', () => {
  assert.deepEqual(
    duplicateSemanticSections([
      { node: node(), headingText: 'Planos', signature: 'basic' },
      { node: node(), headingText: 'Planos', signature: 'premium' },
    ]),
    [],
  );
});

test('a duplicated heading is reported once, however many copies exist', () => {
  const sections = [1, 2, 3].map(() => ({
    node: node(),
    headingText: 'Depoimentos',
    signature: 'same',
  }));

  assert.deepEqual(duplicateSemanticSections(sections), ['Depoimentos']);
});

test('the collector excludes nested pairs from the comparison it ships', async () => {
  const source = await readFile(COLLECTOR, 'utf8');

  assert.match(source, /!candidate\.node\.contains\(current\.node\)/u);
  assert.match(source, /!current\.node\.contains\(candidate\.node\)/u);
  assert.match(
    source,
    /return \{ node: section, headingText, signature \};/u,
    'the comparison needs the node, so the map must keep it',
  );
});
