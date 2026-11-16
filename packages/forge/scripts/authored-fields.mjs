// Field names on the page that the contract does not declare.
//
// A delivered app's record detail rendered `页码 / 6`, `请输入姓名、手机号 / 宴会销售
// 机会 · active` and `销售机会标题 / 宴会销售机会 · active` as if they were the record's
// fields. They are UI strings -- a paginator, a search placeholder, a heading -- bound
// through the field markers, so browser QA counted them as bound fields and the page
// read as a form full of nonsense.
//
// Nothing caught it. `markers` checks that the attributes exist; the browser pass reads
// a `[data-field-name]` and looks for a value beside it, and finds one. Neither asks
// whether the name is a field of anything. The contract knows, and this is a file read.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

// `data-field-name="x"`, `fieldProps('x')`, `<FieldPair field="x"`. The literal forms
// only: a name computed at runtime is not resolvable here, and guessing at one is how
// a check starts failing pages that are correct.
const USES = [
  /data-field-name\s*=\s*["']([^"']+)["']/gu,
  /\bfieldProps\(\s*['"]([^'"]+)['"]/gu,
  /<FieldPair[^>]*?\bfield\s*=\s*["']([^"']+)["']/gsu,
];

export function fieldNamesIn(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gu, '$1');
  const names = new Map();
  for (const pattern of USES) {
    for (const match of code.matchAll(pattern)) {
      const name = match[1];
      if (!names.has(name)) names.set(name, code.slice(0, match.index).split('\n').length);
    }
  }
  return names;
}

export async function strayFieldGate(appRoot) {
  const contract = await readFile(
    path.join(appRoot, 'industry/final-app-definition.json'), 'utf8',
  ).then(text => JSON.parse(text)).catch(() => null);
  if (!contract) return { gate: 'fields', status: 'skip', detail: 'no contract yet' };
  const app = contract.app ?? {};
  const fieldsOf = new Map((app.entities ?? []).map(entity => [
    entity.name,
    new Set((entity.fields ?? []).map(field => field.name)),
  ]));
  // Which entity a page is about, by the View it renders. A View with no entity, or a
  // file that is not a View, is not held to a projection.
  const entityOfView = new Map((app.views ?? [])
    .filter(view => view.entity)
    .map(view => [view.id, view.entity]));

  const viewsDir = path.join(appRoot, 'client/src/pages/views');
  const problems = [];
  for (const entry of await readdir(viewsDir).catch(() => [])) {
    if (!/\.[jt]sx$/u.test(entry)) continue;
    const viewId = entry.replace(/\.[jt]sx$/u, '');
    const entity = entityOfView.get(viewId);
    if (!entity) continue;
    const declared = fieldsOf.get(entity);
    if (!declared || declared.size === 0) continue;
    const source = await readFile(path.join(viewsDir, entry), 'utf8').catch(() => '');
    for (const [name, line] of fieldNamesIn(source)) {
      // A page may render a related entity's fields beside its own -- a photo's
      // submitter on a memorial page. Declared anywhere in the contract is enough;
      // what this catches is a name no entity has.
      if ([...fieldsOf.values()].some(set => set.has(name))) continue;
      problems.push({ file: `client/src/pages/views/${entry}`, line, field: name, entity });
    }
  }
  if (problems.length === 0) return { gate: 'fields', status: 'pass' };
  return {
    gate: 'fields',
    status: 'fail',
    detail: `${problems.length} field marker(s) name something no entity declares. `
      + 'A UI string bound through `data-field-name` counts as a bound field to browser '
      + 'QA, so a paginator or a search placeholder renders as a record field and passes.',
    decide:
      'Bind the entity\'s own fields — `entityFields(<Entity>)` from `@/business` returns '
      + 'them in contract order. If the label is chrome rather than a field, it does not '
      + 'take a field marker.',
    problems: problems.slice(0, 30),
    ...(problems.length > 30 ? { omitted: problems.length - 30 } : {}),
  };
}
