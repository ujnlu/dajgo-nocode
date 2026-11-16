// Telling the pruner what the prompt actually named, before it prunes.
//
// `promptScopePruning` anchors on `requirements[].contractKeys`, and those come from a
// mapper that scores a requirement against a view by substring overlap. On the
// memorial prompt -- 搜索逝者、上传照片、写记忆和评论、点亮蜡烛献花, five asks -- it
// produced *one* requirement anchored on one view, and pruning cut a 16-view pack to
// two: the candle wall and the candle form. Everything the prompt named except the
// candles was gone.
//
// Then it got worse than "gone". The retained `…-tributes` form declares
// `successTarget.viewId: …-memorial`, and `-memorial` was pruned, so the contract
// layer rejected the whole projection:
//
//   CONTRACT_LAYER_INVALID: surface digital-memorial-portal-tributes
//                           references unknown View digital-memorial-portal-memorial
//
// -- a stack trace out of `createViteApp`, 2.6 seconds in, with no coded blocker and
// no recovery. The prompt could not produce an application at all.
//
// Both are the same missing input, so both are fixed in the same place: before
// `createViteApp` runs, the entities the prompt named are added to the requirement's
// contract keys, and then the pruning is *simulated* to find any view reference the
// result would strand. Those targets are anchored too, and the simulation repeats
// until nothing is stranded. `promptScopePruning` is a pure function, so asking it
// what it would do costs a call and no I/O.
//
// This is the pruner's own escape hatch -- "Explicit prompt scope always wins: every
// view named by a requirement contract key is immutable" -- handed the facts the
// mapper could not find.

import path from 'node:path';
import { assetPaths } from './lib/assets.mjs';
import { pickRestorableView } from './restore-prompt-scope.mjs';

const MAX_ROUNDS = 6;

// Any View id a View points at: the success target of a form, the destinations of a
// list, the same fields on a nested region. Collected structurally rather than from a
// fixed key list, because the pack schema carries these under several names and a
// missed one is a stranded reference the contract layer will reject.
export function viewReferences(view, knownViewIds) {
  const found = new Set();
  const pending = [view];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && /viewId$/iu.test(key) && knownViewIds.has(value)) {
        found.add(value);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string' && /viewIds$/iu.test(key) && knownViewIds.has(item)) found.add(item);
          else if (item && typeof item === 'object') pending.push(item);
        }
      } else if (value && typeof value === 'object') {
        pending.push(value);
      }
    }
  }
  found.delete(view?.id);
  return found;
}

function withKeys(requirements, keys) {
  if (keys.size === 0 || (requirements ?? []).length === 0) return requirements;
  // Added to the first accepted requirement rather than as a new one: the pruner
  // refuses to run at all above eight requirements (`requirements-not-sparse`), and a
  // synthetic ninth would silently turn pruning off instead of steering it.
  const target = requirements.findIndex(item => item?.decision !== 'rejected');
  const index = target === -1 ? 0 : target;
  return requirements.map((item, position) => (position === index
    ? { ...item, contractKeys: [...new Set([...(item.contractKeys ?? []), ...keys])] }
    : item));
}

export async function anchorPromptScope({ selection, prompt, promptEntities, packId }) {
  const { packs } = await assetPaths();
  const definition = await import('node:fs/promises')
    .then(fs => fs.readFile(path.join(packs, packId, 'app-definition.json'), 'utf8'))
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!definition) return { selection, anchored: null };

  const { promptScopePruning } = await import(
    path.join((await assetPaths()).scripts, 'prompt-scope-pruning.mjs')
  );
  const views = definition.app?.views ?? [];
  const knownViewIds = new Set(views.map(view => view.id));
  const declared = new Set((definition.app?.entities ?? []).map(entity => entity.name));

  // One View per named entity, not `entity:<Name>`.
  //
  // Anchoring the entity looked simpler and was measurably worse: the pruner keeps
  // *every* surface whose primary entity is anchored, and for the eldercare pack that
  // meant all ten `--enterprise--` capability showcases -- the import wizard, the bulk
  // editor, the AI record summary -- came back with the roster. Five views became
  // sixteen, ten of them the pack extras pruning exists to remove.
  //
  // So the same choice `restore-prompt-scope` makes after the fact is made here
  // instead: the smallest surface that is *about* the entity, never a showcase and
  // never a composite that merely mentions it.
  const everything = new Set(declared);
  const keys = new Set();
  for (const name of promptEntities) {
    if (!declared.has(name)) continue;
    const view = pickRestorableView(views, name, everything);
    // No view is about it: the pack has none, and `forge extend` is that answer.
    if (view) keys.add(`view:${view.id}`);
  }

  // A consumer product's own content page, which no entity can anchor because it names
  // none.
  //
  // `PageSection` is 158 Views in the catalogue, every one ToC, 157 named by their pack's
  // own navigation, and each carries the page's body copy — 130 heroes, 120 feature
  // bands, 38 pricing tables. The anchoring above is entity-driven by design (see the
  // note on showcases), so a content page anchors on nothing and prunes away every time.
  // Measured on `toc/charity-event-landing`: the request 「公益活动落地页…活动介绍、成果
  // 数据、时间线、志愿者评价」 produced a product of two forms, with `charity-page` in
  // `prunedViewIds` — naming the View in the prompt did not save it either.
  //
  // What shipped instead is the landing `open-shell` synthesizes when a contract carries
  // no Dashboard to hang the front door on. That page is composed from entities, and
  // `toc-landing-view.tsx` records what that costs: **157 of 164** ToC landing Views draw
  // zero content sections, because 141 of those packs declare exactly one entity. So the
  // pack wrote the page, pruning removed it, and the replacement had nothing to say.
  //
  // Anchored by the content it carries, not by its archetype name: `sections` is the key
  // that makes it a page rather than a placeholder, so a `PageSection` declaring none is
  // still pruned. This adds at most one View per product and only on a consumer one —
  // the showcase blow-up the entity anchoring avoided cannot happen here, because a
  // showcase has no `sections` either.
  // `definition.audience`, not `definition.app.audience`. The wrapper holds the views and
  // the entities; the audience sits beside it at the top level, and reading it off `app`
  // is the same two-shapes mistake `viewEntities` and `appOf` in archetype-map.mjs were
  // written about — it answers `undefined` silently and the whole branch never runs.
  // Caught by scaffolding, not by a test: the anchor was added, the run was green, and
  // `charity-page` was still in `prunedViewIds`.
  if ((definition.audience ?? definition.app?.audience) === 'toc') {
    for (const view of views) {
      if (Array.isArray(view.sections) && view.sections.length > 0) keys.add(`view:${view.id}`);
    }
  }

  let current = { ...selection, requirements: withKeys(selection.requirements, keys) };
  const stranded = new Set();
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const record = promptScopePruning(definition, {
      prompt,
      requirements: current.requirements,
      template: selection.template,
    }).record;
    if (!record.applied) break;
    const retained = new Set(record.retainedViewIds ?? []);
    const missing = new Set();
    for (const view of views) {
      if (!retained.has(view.id)) continue;
      for (const target of viewReferences(view, knownViewIds)) {
        if (!retained.has(target)) missing.add(target);
      }
    }
    if (missing.size === 0) break;
    for (const id of missing) {
      stranded.add(id);
      keys.add(`view:${id}`);
    }
    current = { ...selection, requirements: withKeys(selection.requirements, keys) };
  }

  if (keys.size === 0) return { selection, anchored: null };
  return {
    selection: current,
    anchored: {
      views: [...keys].filter(key => key.startsWith('view:')).map(key => key.slice(5)),
      ...(stranded.size > 0 ? { strandedViews: [...stranded] } : {}),
      why: 'The requirement mapper found fewer anchors than the prompt named; these were added '
        + 'so prompt-scope pruning keeps what was asked for and strands no view reference.',
    },
  };
}
