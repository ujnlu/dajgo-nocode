// Split out of verify-generated-app.mjs, which imports the TypeScript compiler and
// therefore cannot be loaded by the template test suite. These are pure predicates
// over contract + source text; keeping them here is what makes them testable.

export const ACTION_MUTATION_KIND = {
  create: "create",
  update: "update",
  update_status: "transition",
  transition: "transition",
  delete: "remove",
  remove: "remove",
};

const MUTATION_PATTERNS = {
  create: /manusDomain\.create\.useMutation/u,
  update: /manusDomain\.update\.useMutation/u,
  transition: /manusDomain\.transition\.useMutation/u,
  remove: /manusDomain\.remove\.useMutation/u,
};

// The project-level check concatenates every source, so one View wiring create
// satisfied `create` for the whole app while every other entity ran on local state.
// Once families own separate slices that is a real gap, not a theoretical one, so
// ask the question per entity against the sources that actually render its Views.
// An entity with no such source is omitted: that is a coverage question other gates
// own, and answering it here would only misattribute the failure.
export function mutationWiringByEntity(app, productionSources) {
  const wiring = {};
  for (const view of app?.views ?? []) {
    if (typeof view?.entity !== "string" || !view.entity) continue;
    const covering = (productionSources ?? []).filter(item => item.source.includes(view.id));
    if (covering.length === 0) continue;
    const entry = (wiring[view.entity] ??= { create: false, update: false, transition: false, remove: false });
    for (const [kind, pattern] of Object.entries(MUTATION_PATTERNS)) {
      entry[kind] ||= covering.some(item => pattern.test(item.source));
    }
  }
  return wiring;
}

export function entityMutationGaps(app, wiringByEntity) {
  const gaps = [];
  for (const action of app?.actions ?? []) {
    const kind = ACTION_MUTATION_KIND[action?.type];
    if (!kind || typeof action.entity !== "string") continue;
    const entry = (wiringByEntity ?? {})[action.entity];
    if (!entry || entry[kind] === true) continue;
    gaps.push(
      `${action.entity} declares ${action.type} but the sources rendering its Views never call manusDomain.${kind}.useMutation; wire the server action instead of local state`,
    );
  }
  return gaps;
}

export function verifyPreBrowserInteractionContract(app, interaction) {
  // The interaction gate throws before it can report wiring, so a failed run hands
  // this gate no evidence at all. Reading that absence as "missing wiring" invents
  // causes: a recorded run reported that no product source calls
  // manusDomain.create.useMutation while four authored slices did, and sent the
  // repair away from the search-binding failure that actually happened.
  if (!interaction || typeof interaction !== 'object') {
    return { status: 'not-evaluated', reason: 'interaction integrity did not complete' };
  }
  const actionTypes = new Set((app?.actions ?? []).map(action => action.type));
  const viewTypes = new Set((app?.views ?? []).map(view => view.type));
  const expected = {
    create: actionTypes.has('create'),
    update: actionTypes.has('update'),
    transition: [...actionTypes].some(type => ['update_status', 'transition'].includes(type)),
    remove: [...actionTypes].some(type => ['delete', 'remove'].includes(type)),
    detail: viewTypes.has('EntityDetail'),
  };
  const verified = interaction?.mutationWiring ?? {};
  const problems = Object.entries(expected)
    .filter(([, required]) => required)
    .filter(([kind]) => verified[kind] !== true)
    .map(([kind]) =>
      kind === 'detail'
        ? 'missing detail interaction wiring before browser QA: the contract declares an EntityDetail View, but no product source reaches it. Any one of these satisfies it: render the EntityDetail View region with data-view-id="<its view id>", declare a dynamic route such as path="/memorial/:id", or expose a control whose text names the detail (查看 / 详情 / view / details)'
        : `missing ${kind} interaction wiring before browser QA: no product source calls manusDomain.${kind}.useMutation, so the ${kind} action cannot reach the server and would only mutate local state`,
    );
  // An entity absent from the map has no source rendering its Views yet; that is a
  // coverage question other gates own, and failing here would only misattribute it.
  const byEntity = interaction?.mutationWiringByEntity ?? {};
  problems.push(...entityMutationGaps(app, byEntity));
  if (problems.length > 0) {
    throw new Error(`PRE_BROWSER_INTERACTION_GAP:\n${problems.join('\n')}`);
  }
  return { expected, verified, byEntity };
}

function escapePattern(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

// The gate told the model to "render a detail region or declare a dynamic route",
// but the only shape it accepted was a <button> whose text contained 查看/详情/
// view/details. A portal that opens a record by clicking its card, and tracks the
// selection in state rather than a route, could satisfy the sentence perfectly and
// still fail forever — the message and the check disagreed. Accept the region the
// message names: the EntityDetail View's own rendered surface, literal or
// runtime-bound, the same marker every other contract audit reads.
export function detailRegionRendered(app, productionSources) {
  const detailViewIds = (app?.views ?? [])
    .filter(view => view?.type === "EntityDetail" && typeof view.id === "string")
    .map(view => view.id);
  if (detailViewIds.length === 0) return false;
  return detailViewIds.some(viewId =>
    (productionSources ?? []).some(item => {
      const source = item?.source ?? "";
      const literal = new RegExp(
        `data-(?:view-id|contract-view)\\s*=\\s*["']${escapePattern(viewId)}["']`,
        "u",
      ).test(source);
      const runtimeBound =
        /data-(?:view-id|contract-view)\s*=\s*\{[^}]+\}/u.test(source) && source.includes(viewId);
      return literal || runtimeBound;
    }),
  );
}

// A record whose `values` bag is missing crashes the first business component that
// renders it, and a render throw replaces the whole product with the error page. The
// compiler is the only gate that ever reads that shape, and it stops reading at an
// assertion: `Type '{ id: string; values: unknown; }[]' is not assignable to
// 'BusinessRecord[]'` is repaired with `as BusinessRecord[]` far more often than by
// building the record, after which typecheck, tests and build all pass and the preview
// is blank. Nothing else in the pipeline can see it -- browser QA only sees it when the
// list is non-empty on the route it visits -- so read the assertion itself. The
// compiled contract surfaces assert nothing about this type, so a hit is always
// authored code. Only two shapes are reported: an assertion whose target is the record
// type, and one sitting on a `records` binding, where `as any` is the same claim.
const RECORD_SHAPE_ASSERTION =
  /\bas\s+(?:unknown\s+as\s+)?(?:readonly\s+)?BusinessRecord(?:\s*\[\s*\])?/gu;
const ASSERTED_RECORDS_BINDING =
  /\brecords\s*=\s*\{[^{}]*\bas\s+(?:unknown|any)\b[^{}]*\}/gu;

export function assertedRecordShapes(source) {
  const found = new Set();
  for (const pattern of [RECORD_SHAPE_ASSERTION, ASSERTED_RECORDS_BINDING]) {
    for (const match of String(source ?? "").matchAll(pattern)) {
      found.add(match[0].replace(/\s+/gu, " ").trim().slice(0, 80));
    }
  }
  return [...found];
}
