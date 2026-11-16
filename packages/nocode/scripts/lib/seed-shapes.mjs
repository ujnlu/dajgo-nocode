// What a column's own seed rows say a value looks like — so `smoke` can type one the product
// will take.
//
// `smoke` fills every free-text control with a `QA-<Entity>-<epoch>` sentinel: distinctive,
// recognisable after a reload, and the wrong shape for any column a business rule actually
// checks. A barbershop queue refused it three times over — «Telefon 05 ile başlamalı ve 11
// haneli olmalı», a four-digit PIN, a phone that must be unique — and the create flow ended
// inconclusive on a product whose form was working. The seed rows already show the shape:
// twelve phones all `05` + nine digits, twelve PINs all four digits. Read that shape and type
// a fresh value in it; keep the sentinel everywhere the shape is not this strict, and always
// on the primary field, which is what the flow recognises the row by afterwards.
//
// Deliberately narrow. Two shapes and nothing else:
//   digits   every value a digit string of one length (≥ 4): keep the longest common prefix
//            (so `05…` stays `05…`), draw the rest
//   coded    every value `<LETTERS><sep>?<digits>` with one letter prefix and one digit width
//            (`SRV-0001`, `INV2026001`): keep the prefix and separator, draw the digits
// Mixed shapes, free prose, names, addresses: null, and the sentinel stays. A value the seeds
// agree on this tightly is a format; anything looser is content, and content the sentinel does
// fine.
const DIGITS = /^\d+$/u;
const CODED = /^([A-Za-z]{1,8})([-_/ ]?)(\d{2,12})$/u;

function drawDigits(count) {
  let out = '';
  for (let index = 0; index < count; index += 1) out += String(Math.floor(Math.random() * 10));
  return out;
}

function commonPrefix(values) {
  let prefix = values[0] ?? '';
  for (const value of values) {
    let index = 0;
    while (index < prefix.length && index < value.length && prefix[index] === value[index]) index += 1;
    prefix = prefix.slice(0, index);
    if (!prefix) break;
  }
  return prefix;
}

/** A generator for one column, or null when its seed values do not share a strict shape. */
export function shapeOfValues(values) {
  const strings = (values ?? []).filter(value => typeof value === 'string' && value.trim() !== '').map(value => value.trim());
  if (strings.length < 2) return null;
  if (strings.every(value => DIGITS.test(value))) {
    const lengths = new Set(strings.map(value => value.length));
    if (lengths.size !== 1) return null;
    const length = strings[0].length;
    if (length < 4) return null;
    // Keep the shared lead (a country/carrier prefix), never the whole value.
    const lead = commonPrefix(strings).slice(0, Math.max(0, length - 2));
    return { kind: 'digits', length, lead, draw: () => lead + drawDigits(length - lead.length) };
  }
  const coded = strings.map(value => CODED.exec(value));
  if (coded.every(Boolean)) {
    const prefixes = new Set(coded.map(match => match[1]));
    const separators = new Set(coded.map(match => match[2]));
    const widths = new Set(coded.map(match => match[3].length));
    if (prefixes.size === 1 && separators.size === 1 && widths.size === 1) {
      const [prefix] = prefixes; const [separator] = separators; const [width] = widths;
      return { kind: 'coded', prefix, separator, width, draw: () => `${prefix}${separator}${drawDigits(width)}` };
    }
  }
  // skeleton  every value the same length with the same non-digit characters at the same
  //           positions and at least four digits (`412.556.789-01`, `(11) 3210-4455`,
  //           `05-3212-1234`): keep the skeleton and the shared lead, draw the digits.
  const lengths = new Set(strings.map(value => value.length));
  if (lengths.size === 1 && strings[0].replace(/\D/gu, '').length >= 4) {
    const skeleton = strings[0].split('').map(char => (/\d/u.test(char) ? '#' : char)).join('');
    if (skeleton.includes('#') && strings.every(value => value.split('').map(char => (/\d/u.test(char) ? '#' : char)).join('') === skeleton)
      && /[^#]/u.test(skeleton)) {
      const lead = commonPrefix(strings).slice(0, Math.max(0, skeleton.length - 2));
      return {
        kind: 'skeleton', skeleton, lead,
        draw: () => lead + skeleton.slice(lead.length).split('').map(char => (char === '#' ? drawDigits(1) : char)).join(''),
      };
    }
  }
  return null;
}

/**
 * Per entity, the columns whose seed rows share a strict shape: `Map<entity, Map<field, shape>>`.
 * Reads the applied fixture plan (`industry/fixture-plan.json`: `{ entities: [{ entity, records }] }`),
 * and never the primary field — the flow recognises its row by the sentinel it typed there.
 */
export function seedShapesByEntity(fixturePlan, { primaryFieldOf = () => null } = {}) {
  const byEntity = new Map();
  const entries = Array.isArray(fixturePlan?.entities) ? fixturePlan.entities
    : Array.isArray(fixturePlan?.fixtures?.entities) ? fixturePlan.fixtures.entities : [];
  for (const entry of entries) {
    const entity = entry?.entity;
    const records = Array.isArray(entry?.records) ? entry.records : [];
    if (!entity || records.length < 2) continue;
    const primary = primaryFieldOf(entity);
    const fields = new Set(records.flatMap(record => Object.keys(record ?? {})));
    const shapes = new Map();
    for (const field of fields) {
      if (field === primary) continue;
      const shape = shapeOfValues(records.map(record => record?.[field]));
      if (shape) shapes.set(field, shape);
    }
    if (shapes.size > 0) byEntity.set(entity, shapes);
  }
  return byEntity;
}
