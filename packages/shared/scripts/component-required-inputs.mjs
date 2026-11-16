// The API card a batch receives lists only the category's shared bindings, so a
// component whose Props declare an extra required prop shipped a card that cannot
// render it: a recorded run followed the card exactly and crashed at runtime on
// EntityDetail's missing fieldDefinitions, past every pre-browser gate. The props
// interface is the authority; read the required members from it.
const MEMBER = /(?:^|\n)\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\s*(\?)?\s*:/gu;

function interfaceHeader(source, interfaceName) {
  return new RegExp(`(?:export\\s+)?interface\\s+${interfaceName}\\b`, 'u').exec(source);
}

function propsInterfaceBody(source, componentName) {
  // EntityForm declares `export type EntityFormProps = EntityFormBaseProps & ...`
  // and keeps its members in an unexported interface. An interface-only lookup read
  // it as having no props at all, so the API card fell back to the category's shared
  // bindings -- which is exactly how a card told the model to pass BusinessFieldMap
  // to a component whose fields are an array. Follow one alias hop.
  let header = interfaceHeader(source, `${componentName}Props`);
  if (!header) {
    const alias = new RegExp(
      `export\\s+type\\s+${componentName}Props\\b[^=]*=\\s*([A-Za-z_$][\\w$]*)`,
      'u',
    ).exec(source);
    if (!alias) return null;
    header = interfaceHeader(source, alias[1]);
    if (!header) return null;
  }
  // `extends Base<{ readonly title: string }>` puts a brace before the body, and its
  // members belong to the type argument, not to the component.
  let angle = 0;
  let open = -1;
  for (let index = header.index + header[0].length; index < source.length; index += 1) {
    const character = source[index];
    if (character === '<') angle += 1;
    else if (character === '>') angle -= 1;
    else if (character === '{' && angle <= 0) {
      open = index;
      break;
    }
  }
  if (open === -1) return null;
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return null;
}

// Only top-level members are props; anything inside a nested object type belongs to
// that type, not to the component.
function topLevelMembers(body) {
  const members = [];
  let depth = 0;
  let line = '';
  let previous = '';
  for (const character of body) {
    if (character === '{' || character === '(' || character === '[') depth += 1;
    if (character === '}' || character === ')' || character === ']') depth -= 1;
    // A generic argument list can span lines: BusinessActions<\n TRecord,\n ...>.
    // Without tracking it, the newline split cut `actions` off at "BusinessActions<".
    // `=>` is an arrow, not a closing bracket.
    if (character === '<') depth += 1;
    if (character === '>' && previous !== '=') depth -= 1;
    previous = character;
    if ((character === ';' || character === '\n') && depth === 0) {
      members.push(line);
      line = '';
      continue;
    }
    line += character;
  }
  members.push(line);
  return members;
}

export function requiredInputsFromSource(source, componentName) {
  const body = propsInterfaceBody(source, componentName);
  if (body === null) return [];
  const required = [];
  for (const member of topLevelMembers(body)) {
    MEMBER.lastIndex = 0;
    const match = MEMBER.exec(member);
    if (!match || match[2]) continue;
    required.push(match[1]);
  }
  return [...new Set(required)];
}

// Reads the props interfaces of the components an app actually selected, so the API
// card carries every prop the component requires instead of only the category's
// shared bindings. Kept beside the catalog rather than inside it: the interface is
// the authority, and a copy in the catalog can only drift from it.
export async function componentRequiredInputs(businessComponentsRoot, catalogEntries) {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const required = {};
  for (const entry of catalogEntries ?? []) {
    if (!entry?.name || !entry?.copyRoot) continue;
    let source;
    try {
      source = await readFile(
        path.join(businessComponentsRoot, entry.copyRoot, 'index.tsx'),
        'utf8',
      );
    } catch {
      continue;
    }
    const inputs = requiredInputsFromSource(source, entry.name);
    if (inputs.length > 0) required[entry.name] = inputs;
  }
  return required;
}

// requiredInputsFromSource answers "which props must be passed". It does not answer
// "what shape does each one take", and that gap crashed a recorded run: the card
// listed `fields` for both EntityList and EntityForm, the model passed `[]` to both,
// and EntityForm -- whose Props redeclare fields as an array -- worked while
// EntityList, which inherits `fields: BusinessFieldMap`, threw `fields.map is not a
// function` in the browser. One binding name, two incompatible shapes, no way to
// tell them apart from the card. The type text is right there in the interface.
export function propTypesFromSource(source, componentName) {
  const body = propsInterfaceBody(source, componentName);
  if (body === null) return {};
  const types = {};
  for (const member of topLevelMembers(body)) {
    const match = /^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\s*(\??)\s*:([\s\S]+)$/u.exec(member);
    if (!match) continue;
    const type = match[3].replace(/\s+/gu, ' ').trim().replace(/;$/u, '');
    if (type) types[match[1]] = { optional: match[2] === '?', type };
  }
  return types;
}

export async function componentPropTypes(businessComponentsRoot, catalogEntries) {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const types = {};
  for (const entry of catalogEntries ?? []) {
    if (!entry?.name || !entry?.copyRoot) continue;
    let source;
    try {
      source = await readFile(
        path.join(businessComponentsRoot, entry.copyRoot, 'index.tsx'),
        'utf8',
      );
    } catch {
      continue;
    }
    const parsed = propTypesFromSource(source, entry.name);
    if (Object.keys(parsed).length > 0) types[entry.name] = parsed;
  }
  return types;
}
