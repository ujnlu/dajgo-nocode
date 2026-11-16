import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// `viewPresentation` is not advisory prose: sync-visual-adoption turns it into the
// desktop and mobile regions of the visualStructureContract that lands on
// app.design and reaches the batch brief. A batch conversion left 46 regions across
// 21 packs pointing at views their app-definition had dropped -- toc-hotel offered
// regions for hotel-page, hotel-booking-form and hotel-my-bookings against a pack
// whose only views are hotel-home, stay-inquiry, my-stay-inquiries and
// stay-inquiry-queue, so every region of its structure contract named nothing.
const PACKS_ROOT = fileURLToPath(new URL('../packages/shared/IndustryPacks/', import.meta.url));

const viewIds = (views, into = new Set()) => {
  for (const view of views ?? []) {
    if (view?.id) into.add(view.id);
    if (Array.isArray(view.children)) viewIds(view.children, into);
  }
  return into;
};

test('every visual recommendation region names a view its pack declares', async () => {
  const problems = [];
  let regions = 0;
  for (const audience of ['tob', 'toc']) {
    for (const name of await readdir(path.join(PACKS_ROOT, audience))) {
      const dir = path.join(PACKS_ROOT, audience, name);
      const app = JSON.parse(await readFile(path.join(dir, 'app-definition.json'), 'utf8')).app ?? {};
      const recommendation = JSON.parse(
        await readFile(path.join(dir, 'visual-recommendation.json'), 'utf8'),
      );
      const declared = viewIds(app.views);
      const entities = new Set((app.entities ?? []).map(entity => entity.name));
      const presented = recommendation.viewPresentation ?? [];
      // normalizeRegions rejects an empty list and any duplicate id outright.
      assert.ok(presented.length > 0, `${audience}/${name} has no viewPresentation`);
      const seen = new Set();
      for (const region of presented) {
        regions++;
        const id = region.id ?? region.viewId;
        if (seen.has(id)) problems.push(`${audience}/${name} repeats region ${id}`);
        seen.add(id);
        if (!declared.has(id)) problems.push(`${audience}/${name} region ${id} is not a declared view`);
      }
      for (const item of recommendation.entityPresentation ?? []) {
        if (!entities.has(item.entityName)) {
          problems.push(`${audience}/${name} presents entity ${item.entityName} which is not declared`);
        }
      }
    }
  }
  assert.ok(regions > 3000, `expected the whole catalog, counted ${regions} regions`);
  assert.deepEqual(problems, [], `visual recommendations name missing views or entities:\n${problems.slice(0, 12).join('\n')}`);
});
