// A photograph the records carry and no page shows.
//
// The picture in a product is a chain of four, and every link but the last is already
// checked. The contract declares a field typed `image`; `forge fixtures` refuses a plan
// that leaves it blank and `fixture-integrity` refuses one image repeated across a
// catalogue; the seed carries a URL per record. Then the page renders a table of text
// and the whole chain is worth nothing — a delivered product's records each held a
// photograph and not one page had an `<img>` in it.
//
// The one link this used to assert rather than read is the seed. It said outright that
// "`fixtures` seeded a distinct image URL into every record" while reading only the
// contract, and a measured run failed both gates at once on one field: `fixtures` said
// `vehicleImage`: 9 of 9 records are blank, and this said the photograph was in the data
// and the product never showed it. Two failing gates over one field, one of them false,
// and the repair each prescribes is the opposite of the other's — the line this gate
// hands over renders `<img src={undefined}>` nine times, which is the grey box with the
// alt text in it that the `fixtures` gate exists to refuse. So the seed is read now, and
// a field blank on every record is left to the gate that owns it.
//
// Nothing was asking. The browser pass inspects the images a page *does* render, so a
// page with none has nothing to inspect, and every other gate reads columns, fields,
// actions and markers, all of which that page had.
//
// So this asks the one question left: for each entity whose records carry a photograph,
// does any page that renders that entity render an image at all. One-directional like
// the other source gates — one `<img>`, one avatar, one CSS background anywhere in the
// pages of that entity clears it, and how the picture is framed stays the author's. What
// it cannot see it does not judge: the page's own imports are followed one level, both
// relative and `@/`, and a renderer further away than that is the browser pass's.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { mediaFieldsOf } from './fixture-integrity.mjs';
import { readJson } from './read-json.mjs';

// The same file `fixture-integrity` reads the records out of, so the two gates cannot
// disagree about what is in them.
const PLAN = 'industry/fixture-plan.json';

// Anything that puts a bitmap on the screen. `<img>` is the common one; an avatar and a
// CSS background are the two other shapes a photograph legitimately arrives in.
const RENDERS_IMAGE = [
  /<img\b/u,
  /<AvatarImage\b/u,
  /background-image\s*:/u,
  /\bbackgroundImage\s*:/u,
  /<picture\b/u,
];

const IMPORT = /\bfrom\s+['"]((?:\.|@\/)[^'"]*)['"]/gu;

// The scaffold's unwritten-View stub, as an attribute rather than as a word.
//
// `open-shell.mjs` writes it one way — `<p data-forge-placeholder="<view id>">` — and
// this used to look for the word anywhere in the page *plus everything it imports*. Both
// halves were wrong at once, and together they turned the gate off: dajgo-nocode's
// `ViewRenderer` opens with a comment reading "dajgo-nocode does not ship a
// `data-forge-placeholder` stub per View", every page of every product it generates
// imports it, and so every page read as an unwritten stub. Measured over seven generated
// app roots on disk, each with image fields and seeded photographs: `checked: 0` on all
// seven. The one page in a real run this gate ever reported was a hand-authored one,
// which is the only kind that does not import the renderer.
//
// So: the page's own source, and the shape the stub is actually written in. A sentence
// that mentions the marker is prose; an attribute is a stub.
const PLACEHOLDER = /data-forge-placeholder\s*=/u;

export function rendersImage(source) {
  return RENDERS_IMAGE.some(pattern => pattern.test(String(source ?? '')));
}

// The page plus what it is made of, one level down. `@/` is the app's own `client/src`,
// which is where a run puts the card component its pages share -- and a check that stops
// at the page boundary reports every page of a product that shares one.
async function pageWithParts(root, file) {
  const own = await readFile(path.join(root, file), 'utf8').catch(() => null);
  if (own === null) return null;
  if (PLACEHOLDER.test(own)) return null;
  const dir = path.dirname(path.join(root, file));
  let joined = own;
  for (const match of own.matchAll(IMPORT)) {
    const specifier = match[1];
    const base = specifier.startsWith('@/')
      ? path.join(root, 'client/src', specifier.slice(2))
      : path.resolve(dir, specifier);
    for (const extension of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
      const part = await readFile(base + extension, 'utf8').catch(() => null);
      if (part === null) continue;
      joined += `\n${part}`;
      break;
    }
  }
  return joined;
}

// The records behind the pages, by entity, or `null` when there is no plan to read.
//
// `null` and an entity the plan does not carry are the same answer — this gate goes on
// judging from the contract alone, which is what it did for every run before this. An
// entity the plan *does* carry is judged on what its records hold.
async function seededRecordsByEntity(root) {
  const plan = await readJson(path.join(root, PLAN));
  if (!plan) return null;
  const byEntity = new Map();
  for (const entry of plan.entities ?? []) {
    if (!entry?.entity) continue;
    byEntity.set(entry.entity, Array.isArray(entry.records) ? entry.records : []);
  }
  return byEntity;
}

function holdsValue(value) {
  return typeof value === 'string' && value.trim() !== '';
}

export async function unrenderedMediaGate(appRoot) {
  const root = path.resolve(appRoot);
  const definition = await readJson(path.join(root, 'industry/final-app-definition.json'));
  if (!definition) return { gate: 'photographs', status: 'skip', detail: 'no shipped contract' };
  const media = mediaFieldsOf(definition);
  if (media.size === 0) {
    // Whether a product *should* have had a photograph is mostly the brief's question --
    // it prints `photographs:` before page one, and a back office with none is a back
    // office. One case is not a judgement call, though: a consumer product is looked at
    // before it is read, and one whose contract has nowhere to put a picture will ship as
    // a wall of text however well the pages are written. Said as a warning rather than a
    // refusal, because the answer is a contract change and the person who asked for the
    // product may still want it this way.
    if (definition.audience !== 'toc') {
      return { gate: 'photographs', status: 'skip', detail: 'no entity declares an image field' };
    }
    const listed = [...new Set((definition.app?.views ?? [])
      .filter(view => view.entity)
      .map(view => view.entity))];
    return {
      gate: 'photographs',
      status: 'warn',
      detail: 'this is a consumer-facing product and no entity declares an `image` field, so '
        + 'no page can show a photograph of anything it sells, lists or commemorates'
        + (listed.length > 0 ? `: ${listed.slice(0, 8).join(', ')}` : ''),
      decide: 'Add the field to the entity a visitor comes to look at — `forge extend <root> '
        + '--stdin` with `{"entities":[{"name":"<Entity>","fields":[{"name":"photo",'
        + '"label":"照片","type":"image"}]}]}` — then `forge fixtures --apply` seeds one image '
        + 'URL per record and the page renders it. If the product genuinely presents no '
        + '物件, ignore this and draw the pack\'s `imagery.fallback` where a photograph would '
        + 'have been.',
    };
  }

  const seeded = await seededRecordsByEntity(root);
  const problems = [];
  const deferred = [];
  let checked = 0;
  for (const [entity, fields] of media) {
    const views = (definition.app?.views ?? []).filter(view => view.entity === entity && view.id);
    const sources = [];
    for (const view of views) {
      const source = await pageWithParts(root, `client/src/pages/views/${view.id}.tsx`);
      if (source === null) continue;
      sources.push({ view: view.id, source });
    }
    if (sources.length === 0) continue;
    checked += 1;
    if (sources.some(entry => rendersImage(entry.source))) continue;
    // Only the fields the seed actually carries. A field blank on every record is a
    // fixture defect, not a rendering one, and `fixtures` reports it by name — asking a
    // page to render it as well would ship one broken tile per row on top of the blank.
    const records = seeded?.get(entity) ?? null;
    const carried = records !== null && records.length > 0
      ? [...fields].filter(field => records.some(record => holdsValue(record?.[field])))
      : [...fields];
    if (carried.length === 0) {
      deferred.push({
        entity,
        fields: [...fields],
        to: 'fixtures',
        why: `no ${entity} record carries a value in ${[...fields].join(', ')}, so there is no `
          + 'photograph for a page to show yet. `fixtures` reports the blank field; this gate '
          + 'reports it again once it holds a URL',
      });
      continue;
    }
    problems.push({
      entity,
      fields: carried,
      pages: sources.map(entry => `client/src/pages/views/${entry.view}.tsx`),
      problem: `every ${entity} record carries ${carried.join(', ')} and none of its `
        + `${sources.length} page(s) renders an image: no \`<img>\`, no avatar, no CSS `
        + 'background. The photograph is in the data and the product never shows it',
    });
  }
  if (problems.length === 0) {
    return {
      gate: 'photographs',
      status: 'pass',
      checked,
      ...(deferred.length > 0
        ? {
          deferred,
          detail: `${deferred.length} entit(ies) declare a photograph that no page renders and `
            + 'no record holds. Left to the `fixtures` gate, which names the blank field: a page '
            + 'rendering it today would draw a broken tile per row',
        }
        : {}),
    };
  }
  return {
    gate: 'photographs',
    status: 'fail',
    detail: `${problems.length} entit(ies) carry a photograph per record that no page renders. `
      + 'The contract declares the field, the seed holds a URL on records this gate read, and '
      + 'the pages show text.',
    ...(deferred.length > 0 ? { deferred } : {}),
    decide: 'Render it where the record is shown — a card, a row thumbnail, a header on the '
      + 'detail surface — sized for what the picture is worth rather than as a 24px square in '
      + 'a table cell. `<img src={String(record.values.<field>)} alt={...} loading="lazy" />` '
      + 'is the whole of it; the seeded URLs are remote, so give the element a fixed aspect so '
      + 'a slow or blocked image does not move the layout.',
    problems,
  };
}
