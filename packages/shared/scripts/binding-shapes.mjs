// The shared bindings (records, fields, actions, permissions, state, labels) are
// declared once on BusinessComponentProps and inherited, so they never appear in a
// component's own props interface -- the place propTypesFromSource reads. A card
// built from binding names alone told a batch to pass `fields` to EntityList with no
// hint that it takes an object keyed by role; the batch passed an array and the
// browser threw `fields.map is not a function` past every pre-browser gate. Read the
// shapes off the contracts rather than transcribing them here, because a copy can
// only drift from the interface it copies.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { propTypesFromSource } from './component-required-inputs.mjs';

// An expansion longer than this trades one unreadable answer for another, and every
// card ships inside a brief part with a hard size cap.
const SHAPE_MAX_CHARS = 400;

function balancedFrom(source, start, open, close) {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === open) depth += 1;
    else if (source[index] === close) {
      depth -= 1;
      if (depth === 0) return source.slice(start + 1, index);
    }
  }
  return null;
}

// `TFields extends BusinessFieldMap = BusinessFieldMap` resolves to the default;
// without one the `extends` bound is the closest honest answer.
function typeParameterDefaults(source, interfaceName) {
  const header = new RegExp(`interface\\s+${interfaceName}\\s*<`, 'u').exec(source);
  if (!header) return {};
  const body = balancedFrom(source, header.index + header[0].length - 1, '<', '>');
  if (body === null) return {};
  const defaults = {};
  let depth = 0;
  let current = '';
  for (const character of `${body},`) {
    if ('<{(['.includes(character)) depth += 1;
    if ('>})]'.includes(character)) depth -= 1;
    if (character === ',' && depth === 0) {
      const match = /^\s*([A-Za-z_$][\w$]*)(?:\s+extends\s+([^=]+?))?(?:\s*=\s*([\s\S]+))?$/u.exec(
        current,
      );
      if (match) {
        const resolved = (match[3] ?? match[2] ?? '').replace(/\s+/gu, ' ').trim();
        if (resolved) defaults[match[1]] = resolved;
      }
      current = '';
      continue;
    }
    current += character;
  }
  return defaults;
}

function aliasBodies(source) {
  const aliases = {};
  for (const match of source.matchAll(/(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/gu)) {
    const body = source.slice(match.index + match[0].length);
    let depth = 0;
    let end = body.length;
    let previous = '';
    for (let index = 0; index < body.length; index += 1) {
      const character = body[index];
      if ('{(['.includes(character) || character === '<') depth += 1;
      else if ('})]'.includes(character) || (character === '>' && previous !== '=')) depth -= 1;
      // A union puts semicolons inside its object members; only a depth-0 one ends
      // the alias, and stopping at the first cut BusinessDataState mid-branch.
      else if (character === ';' && depth === 0) {
        end = index;
        break;
      }
      previous = character;
    }
    aliases[match[1]] = body.slice(0, end).replace(/\s+/gu, ' ').trim();
  }
  return aliases;
}

// `interface BusinessActions<TRecord extends BusinessRecord = BusinessRecord, ...>`
// has no base at all: that `extends` constrains a type parameter. Reading the header
// as one string matched it anyway, so BusinessActions inherited BusinessRecord's
// members and every card advertised `actions={{ id, values, onCreate }}` -- a shape
// the interface rejects (recorded run: TS2353 `'id' does not exist in type
// 'BusinessActions<...>'`). BusinessComponentProps took the same two phantom props,
// catalogue-wide. Step over the parameter list first; only what follows it can be a
// heritage clause.
function heritageBase(source, afterName) {
  let cursor = afterName;
  const opened = /^\s*</u.exec(source.slice(cursor));
  if (opened) {
    const open = cursor + opened[0].length - 1;
    let depth = 0;
    let previous = '';
    let closed = -1;
    for (let index = open; index < source.length; index += 1) {
      const character = source[index];
      if (character === '<') depth += 1;
      // A parameter default may be a function type, whose `=>` is not a closer.
      else if (character === '>' && previous !== '=') {
        depth -= 1;
        if (depth === 0) {
          closed = index;
          break;
        }
      }
      previous = character;
    }
    if (closed === -1) return null;
    cursor = closed + 1;
  }
  const bodyStart = source.indexOf('{', cursor);
  const heritage = source.slice(cursor, bodyStart === -1 ? source.length : bodyStart);
  return /^\s*extends\s+([A-Za-z_$][\w$]*)/u.exec(heritage)?.[1] ?? null;
}

function interfaceBodies(source) {
  const interfaces = {};
  const extendsByName = {};
  for (const match of source.matchAll(/(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/gu)) {
    const name = match[1];
    if (interfaces[name]) continue;
    // propTypesFromSource keys off `<name>Props`; rename in a copy so a plain
    // contract interface can be read by the same parser.
    const shimmed = source.replace(
      new RegExp(`interface\\s+${name}\\b`, 'u'),
      `interface ${name}Props`,
    );
    const members = propTypesFromSource(shimmed, name);
    if (Object.keys(members).length > 0) interfaces[name] = members;
    const base = heritageBase(source, match.index + match[0].length);
    if (base) extendsByName[name] = base;
  }
  // CoreEditableFieldDefinition extends CoreFieldDefinition, and rendering only its
  // own members hides the key and label a batch needs most.
  for (const [name, base] of Object.entries(extendsByName)) {
    if (interfaces[name] && interfaces[base]) {
      interfaces[name] = { ...interfaces[base], ...interfaces[name] };
    }
  }
  return interfaces;
}

export function buildTypePool(sources) {
  const combined = sources.join('\n');
  return {
    interfaces: interfaceBodies(combined),
    aliases: aliasBodies(combined),
    parameters: typeParameterDefaults(combined, 'BusinessComponentProps'),
  };
}

function renderInterface(members) {
  const rendered = Object.entries(members)
    .map(([name, member]) => `${name}${member.optional ? '?' : ''}: ${member.type}`)
    .join('; ');
  return rendered ? `{ ${rendered} }` : null;
}

function resolveParameters(type, parameters) {
  let resolved = type;
  // TCreatePayload defaults to TRecord["values"], so one pass leaves a parameter
  // name standing in the rendered shape.
  for (let pass = 0; pass < 5; pass += 1) {
    const before = resolved;
    for (const [parameter, argument] of Object.entries(parameters)) {
      resolved = resolved.replace(new RegExp(`\\b${parameter}\\b`, 'gu'), argument);
    }
    if (resolved === before) break;
  }
  return resolved;
}

// A closed set of literals is the one kind of type a batch cannot infer and must
// reproduce character for character. Left as a name -- `type?: CoreEditableFieldType`
// -- it reads as "some type", and a recorded run declared its own `FormField` with
// `type: string` and failed TS2322 against `readonly CoreEditableFieldDefinition[]`.
// These are cheap: three words, not a nested interface, so they are inlined wherever
// they appear rather than counting against the one-level rule above.
const VALUE_SET_MAX_CHARS = 220;

export function isValueSetAlias(body) {
  const text = String(body ?? '');
  // Splitting on `|` is only honest when no member can contain one.
  if (/[<>{}()[\]]/u.test(text)) return false;
  const members = text
    .split('|')
    .map(member => member.trim())
    .filter(Boolean);
  return (
    members.length > 1 &&
    members.every(member =>
      /^(['"]).*\1$|^-?\d+(?:\.\d+)?$|^(?:true|false|null|undefined)$/u.test(member),
    )
  );
}

export function inlineValueSets(type, pool) {
  const sets = Object.entries(pool?.aliases ?? {}).filter(
    ([, body]) => isValueSetAlias(body) && body.length <= VALUE_SET_MAX_CHARS,
  );
  let resolved = String(type ?? '');
  // A value set never names another, so one pass settles it.
  for (const [name, body] of sets) {
    // A union written across lines opens with a leading `|`; pasted mid-type it
    // reads as an empty first member.
    const members = body.replace(/^\s*\|\s*/u, '');
    resolved = resolved.replace(new RegExp(`\\b${name}\\b`, 'gu'), members);
  }
  return resolved;
}

// One level only. Expanding transitively would inline BusinessValue's whole union
// into every card; the point is to show the shape of the prop, not to restate the
// type system.
export function expandType(type, pool) {
  const resolved = resolveParameters(type, pool.parameters ?? {});
  // The prop is rarely the bare contract: records arrives as
  // `readonly DeepReadonly<BusinessRecord>[]`, and stopping at the wrapper still
  // leaves the batch guessing what a record holds. Substitute the first identifier
  // that names a contract, in place, keeping the wrapper visible.
  for (const match of resolved.matchAll(/[A-Za-z_$][\w$]*/gu)) {
    const rendered = pool.interfaces[match[0]]
      ? renderInterface(pool.interfaces[match[0]])
      : (pool.aliases[match[0]] ?? null);
    if (!rendered) continue;
    let after = match.index + match[0].length;
    // Expanding a generic identifier must consume its argument list, or the card
    // shows an object literal trailed by a dangling <Record<never, never>>.
    if (resolved[after] === '<') {
      const closed = balancedFrom(resolved, after, '<', '>');
      if (closed !== null) after += closed.length + 2;
    }
    const expanded = resolved.slice(0, match.index) + rendered + resolved.slice(after);
    // The pasted body carries its own contract's parameter names, which are the same
    // names passed as arguments here; a contract that renamed them leaves the name
    // visible rather than printing something false.
    const compact = resolveParameters(expanded, pool.parameters ?? {})
      .replace(/^\s*\|\s*/u, '')
      .replace(/\s+/gu, ' ')
      .trim();
    return inlineValueSets(compact.length <= SHAPE_MAX_CHARS ? compact : resolved, pool);
  }
  return inlineValueSets(resolved, pool);
}

export function sharedBindingShapesFromContracts(sources) {
  const pool = buildTypePool(sources);
  const shapes = {};
  for (const [name, member] of Object.entries(pool.interfaces.BusinessComponentProps ?? {})) {
    shapes[name] = { optional: member.optional, type: expandType(member.type, pool) };
  }
  return shapes;
}

// `appearance` is the one prop every component takes and no card can afford to
// print: expanding BusinessAppearance costs 526 characters, so the size cap dropped
// the whole expansion and each card shipped the opaque `BusinessAppearance<"table" |
// "cards", EntityListSlot>`. The variant union on that card is the per-component
// half and stays there; the nine knobs beside it are identical catalogue-wide, so
// they are published once. Until they were, the only radius vocabulary in the batch's
// context was the theme's (`--radius sharp|small|medium|soft`) and a recorded run
// wrote `radius: "soft"` and `elevation: "raised"` -- neither of which exists here.
const PER_COMPONENT_APPEARANCE_KEYS = new Set(['variant', 'classNames']);

export function appearanceKnobShapesFromContracts(sources) {
  const pool = buildTypePool(sources);
  const knobs = {};
  for (const [name, member] of Object.entries(pool.interfaces.BusinessAppearance ?? {})) {
    if (PER_COMPONENT_APPEARANCE_KEYS.has(name)) continue;
    knobs[name] = { optional: member.optional, type: expandType(member.type, pool) };
  }
  return knobs;
}

async function readAll(directory, filter) {
  let entries;
  try {
    entries = await readdir(directory);
  } catch {
    return [];
  }
  const sources = [];
  for (const entry of entries.filter(filter).sort()) {
    sources.push(await readFile(path.join(directory, entry), 'utf8').catch(() => ''));
  }
  return sources;
}

export async function sharedBindingShapes(businessComponentsRoot) {
  const sources = await readAll(path.join(businessComponentsRoot, 'contracts'), name =>
    name.endsWith('.ts'),
  );
  return sources.length === 0 ? {} : sharedBindingShapesFromContracts(sources);
}

export async function appearanceKnobShapes(businessComponentsRoot) {
  const sources = await readAll(path.join(businessComponentsRoot, 'contracts'), name =>
    name.endsWith('.ts'),
  );
  return sources.length === 0 ? {} : appearanceKnobShapesFromContracts(sources);
}

// Only the props a component redeclares or adds. EntityForm's `fields` is an array
// where the shared contract says object, and that disagreement is the whole reason
// this exists; repeating the seven shared shapes on every card would instead push
// the brief part back over its size cap.
export async function componentBindingShapeOverrides(
  businessComponentsRoot,
  catalogEntries,
  sharedShapes,
) {
  const contracts = await readAll(path.join(businessComponentsRoot, 'contracts'), name =>
    name.endsWith('.ts'),
  );
  const overrides = {};
  for (const entry of catalogEntries ?? []) {
    if (!entry?.name || !entry?.copyRoot) continue;
    const componentDirectory = path.join(businessComponentsRoot, entry.copyRoot);
    const source = await readFile(path.join(componentDirectory, 'index.tsx'), 'utf8').catch(
      () => null,
    );
    if (source === null) continue;
    const siblings = await readAll(path.join(path.dirname(componentDirectory), 'shared'), name =>
      /\.tsx?$/u.test(name),
    );
    const pool = buildTypePool([...contracts, source, ...siblings]);
    // `interface CommentsViewProps extends BatchBContentProps` declares only
    // `appearance` of its own; records, fields, state and labels come from a base in
    // core/shared -- neither this file nor the shared contract. Reading the members
    // written here left 34 batch-B and 10 governance components shipping a card that
    // named none of the bindings the batch has to pass, so the batch fell through to
    // contractSearch once per component, and that grep shows the same `extends`
    // rather than the base. One run then wrote `fields={{ primary }}` against a
    // closed literal whose keys are declared/title/value/status/... -- TS2353 x12.
    // buildTypePool already merges an interface with the base it extends.
    const own = pool.interfaces[`${entry.name}Props`] ?? propTypesFromSource(source, entry.name);
    if (Object.keys(own).length === 0) continue;
    const card = {};
    for (const [prop, member] of Object.entries(own)) {
      const type = expandType(member.type, pool);
      if (sharedShapes?.[prop]?.type === type) continue;
      card[prop] = { optional: member.optional, type };
    }
    if (Object.keys(card).length > 0) overrides[entry.name] = card;
  }
  return overrides;
}
