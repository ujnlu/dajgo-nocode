// One section of `forge/brief.md`, so a run stops paying for all ten.
//
// The brief is the file SKILL.md tells a run to read whole, and it is ~11k tokens; a tool
// result stays in the context of every turn after it, so the second read costs the first one
// again. Its own header offers the way out — "One section: `forge facts <root> --section
// <name>`" — and that command is the wrong one twice over in this flow: nothing on PATH is
// called `forge` (it is vendored at `vendor/dajgo-forge/forge.mjs`), and `forge facts`
// queries the *precomputed pack corpus* rather than the brief, so on a derived pack — the
// expensive path, the one that produced this file — it answers
// `no precomputed bundle for tob/<slug>` and nothing else. Measured on a real derived run.
//
// So this reads the brief on disk, which always exists after `scaffold` and is always the
// file whose size is the problem. The fallback a measured run took instead was the sources:
// ~7,800 lines across 25 files, ~100k tokens, for facts the brief already carried — the hook
// signatures it opened `records.ts`, `actor.tsx` and `markers.tsx` for are printed in *What
// the scaffold leaves you*, a section it had already read once.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const BRIEF_FILE = 'forge/brief.md';

/** `## ` headings, in the order the brief writes them. */
export function sectionsOf(brief) {
  const sections = [];
  let current = null;
  for (const line of String(brief ?? '').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/u.exec(line);
    if (heading) {
      current = { name: heading[1], lines: [] };
      sections.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }
  return sections.map(section => ({ name: section.name, body: section.lines.join('\n').trim() }));
}

/**
 * Matched on a normalized substring, both ways.
 *
 * The names carry spaces, case and punctuation a caller has to retype exactly — and the
 * caller is reading them off a header comment. `scaffold leaves` finds *What the scaffold
 * leaves you*; a name that matches two sections is reported rather than guessed at, because
 * returning the first of two is how a caller ends up reading the wrong section and
 * concluding the brief does not carry the fact.
 */
export function matchSections(sections, query) {
  const wanted = String(query ?? '').trim().toLowerCase();
  if (!wanted) return sections;
  const exact = sections.filter(section => section.name.toLowerCase() === wanted);
  if (exact.length > 0) return exact;
  return sections.filter(section => section.name.toLowerCase().includes(wanted));
}

export async function briefSection(root, { section } = {}) {
  const file = path.join(root, BRIEF_FILE);
  const brief = await readFile(file, 'utf8').catch(() => null);
  if (brief === null) {
    return {
      status: 'blocked',
      detail: `no ${BRIEF_FILE} at ${root} — it is written by \`nocode scaffold\`, so this `
        + 'root has not been scaffolded yet.',
    };
  }
  const sections = sectionsOf(brief);
  const names = sections.map(entry => entry.name);
  if (!section) {
    return {
      status: 'ok',
      file: BRIEF_FILE,
      // The point of the listing is the comparison: this is what one section costs against
      // what the file costs.
      tokens: Math.ceil(Buffer.byteLength(brief) / 4),
      sections: sections.map(entry => ({ name: entry.name, tokens: Math.ceil(Buffer.byteLength(entry.body) / 4) })),
      next: `nocode facts ${root} --section "<name>"`,
    };
  }
  const matched = matchSections(sections, section);
  if (matched.length === 0) {
    return { status: 'blocked', detail: `no section matching "${section}"`, sections: names };
  }
  if (matched.length > 1) {
    return {
      status: 'blocked',
      detail: `"${section}" matches ${matched.length} sections; name one of them`,
      sections: matched.map(entry => entry.name),
    };
  }
  return { status: 'ok', file: BRIEF_FILE, section: matched[0].name, body: matched[0].body };
}
