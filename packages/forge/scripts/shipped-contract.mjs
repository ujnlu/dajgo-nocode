// The contract the scaffolded app actually ships with.
//
// Forge used to write its own entity-scoped projection to `<root>/industry/` and
// hand the brief to the model from that. `createViteApp` never read it. It
// re-derives the contract from the selection and then applies `promptScopePruning`,
// which for a 37-character prompt cut an agriculture pack from 24 views to two --
// `treatment-board` and `treatment-plan-management`, anchored on the one capability
// the prompt actually named. So the brief described eight entities across twenty-two
// views and the app on disk had nine entities across two, and the model would have
// spent the run authoring routes that were never scaffolded.
//
// The fix is not to reimplement the pruning. It is to stop having a second opinion:
// after scaffold, the brief is rebuilt from the file the product is compiled from.

import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

export function shippedContractPath(appRoot) {
  return path.join(appRoot, 'industry/final-app-definition.json');
}

// Missing is a state a run can be in, not a bug, so it gets a coded blocker like every
// other stage refusal. It used to raise the raw `ENOENT` from `readFile`, and a recorded
// run met it the way it is always met: `derive` had just refused the payload, so nothing
// was scaffolded, and the next command -- `extend`, which needs a contract to extend --
// printed a five-frame Node stack ending in `open()`. Nothing in it says which command
// writes the file it is missing, and the answer is not the same in both directions:
// before scaffold the domain is authored with `derive`, after it with `extend`.
export async function readShippedContract(appRoot) {
  const target = shippedContractPath(appRoot);
  let text;
  try {
    text = await readFile(target, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    // Which of the two directories this is, because the path in the message is only the
    // right one for one of them. `resolveAppRoot` falls back to the project root when
    // there is no `generated-app/`, so an unscaffolded root reports a contract missing
    // from `<root>/industry/`, which is not where `scaffold` would ever have put it. A
    // run told that goes looking for a file that was never going to be there, or reads
    // it as a scaffold that half-ran. Named outright instead: nothing has been scaffolded
    // here, and this is where it will land.
    const unscaffolded = path.basename(appRoot) !== 'generated-app'
      && await access(path.join(appRoot, 'generated-app')).then(() => false, () => true);
    throw new Error(
      `SHIPPED_CONTRACT_MISSING: no ${target}. `
      + (unscaffolded
        ? `This root has no \`generated-app/\` either, so nothing has been scaffolded here yet `
          + `and the contract will be written to ${path.join(appRoot, 'generated-app/industry/final-app-definition.json')}. `
        : '')
      + `That file is what \`forge scaffold\` compiles, `
      + 'and every command that reads the contract runs after it: `forge scaffold <root>`. '
      + 'If the domain itself is what is wrong or missing, `forge derive <root> --stdin` '
      + 'authors the pack, and it runs *before* scaffold -- `forge extend` adds to a contract '
      + 'that already exists and cannot create one. `forge doctor <root>` says which of the two '
      + 'this directory is.',
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`SHIPPED_CONTRACT_INVALID: ${target} is not readable JSON (${error.message}).`);
  }
}

// Entities as `resolveDomain` shapes them, so the brief renderer does not need to
// know which of the two sources it is reading. Provenance is recomputed against the
// prompt rather than carried over: the pruning may have kept an entity the prompt
// never named, and calling that `prompt` would misreport why it is in the product.
export function entitiesFromContract(contract, { promptNamed = new Set() } = {}) {
  const app = contract?.app ?? {};
  const rendered = new Set(
    (app.views ?? [])
      .flatMap(view => [view.entity, ...(view.entities ?? [])])
      .filter(Boolean),
  );
  return (app.entities ?? []).map(entity => {
    const name = entity.name ?? entity.id;
    return {
      name,
      label: entity.label ?? name,
      provenance: promptNamed.has(name) ? 'prompt' : 'pack-supplement',
      // An entity with no view is real in the schema and invisible in the product.
      // Saying so beats letting the model guess why it has no surface.
      rendered: rendered.has(name),
      primaryField: entity.primaryField ?? null,
      stateField: entity.stateField ?? null,
      fields: entity.fields ?? [],
    };
  });
}

export function viewsFromContract(contract) {
  return (contract?.app?.views ?? []).map(view => ({
    id: view.id,
    type: view.type,
    title: view.title,
    entities: [view.entity, ...(view.entities ?? [])].filter(Boolean),
    actions: (view.actions ?? []).map(action => (typeof action === 'string' ? action : action?.id))
      .filter(Boolean),
    // The exact field projection an `EntityList` is held to. Carried into the brief
    // because the author cannot satisfy a list they cannot see, and the file it lived
    // in is the one the brief tells them not to read.
    // Shape, not view type. `columns` means field names on an `EntityList` and a grid
    // column *count* on a `GalleryView` -- `pest-gallery` declares `columns: 3`, and
    // spreading that threw `(view.columns ?? []) is not iterable` from two files at
    // once. Both now read the shape that is actually there.
    columns: [
      ...(Array.isArray(view.columns) ? view.columns : []),
      ...(Array.isArray(view.cardFields) ? view.cardFields : []),
    ].filter(item => typeof item === 'string'),
    // The two things the pack says a surface *shows* rather than lists, and the two this
    // projection dropped. 105 Views in the catalogue declare `charts` and 88 declare
    // `metrics` -- each one an id, a title, the entity it reads and the aggregate it is
    // -- and none of it reached the brief. A delivered banquet back-office answered a
    // Dashboard declaring two donuts with no chart at all, and answered its declared
    // metrics with four tiles it made up: `当前记录 4 条`, `本月待办 12 项`, `完成率
    // 86.5%`, `影响客户 358 人`. Every number on that page is invented, and the contract
    // had the real ones.
    filterFields: Array.isArray(view.filterFields) ? view.filterFields : [],
    pageSize: view.pageSize ?? null,
    refreshSeconds: view.refreshSeconds ?? null,
    inbox: view.inbox ?? null,
    charts: (Array.isArray(view.charts) ? view.charts : [])
      .filter(chart => chart && typeof chart === 'object')
      .map(chart => ({
        id: chart.id ?? null,
        chartType: chart.chartType ?? null,
        title: chart.title ?? null,
        entity: chart.entity ?? null,
        xField: chart.xField ?? null,
        yField: chart.yField ?? null,
        aggregate: chart.aggregate ?? null,
      })),
    metrics: (Array.isArray(view.metrics) ? view.metrics : [])
      .filter(metric => metric && typeof metric === 'object')
      .map(metric => ({
        id: metric.id ?? null,
        label: metric.label ?? null,
        entity: metric.entity ?? null,
        field: metric.field ?? null,
        aggregate: metric.aggregate ?? null,
        // The rows the figure is over. Dropped here as well as in `open-shell.mjs`, and it
        // matters more in the brief: a reader deciding whether a declared metric is already
        // right cannot tell 「待付供应商项」 over the open ones from the same label over all
        // of them, and the count is the only thing on screen either way.
        query: metric.query ?? null,
      })),
  }));
}

export function navigationFromContract(contract) {
  return (contract?.app?.navigation ?? []).map(entry => ({
    view: entry.view ?? entry.viewId,
    label: entry.label,
    roles: entry.roles ?? [],
  }));
}
