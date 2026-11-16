// forge spells its own commands `forge <name>`. In a nocode install forge is vendored at
// `vendor/dajgo-forge/forge.mjs` and nothing on PATH answers to `forge`, so every one of
// those sentences names a command the reader cannot type — and forge writes them exactly
// where they are needed most, in the refusal that stopped the run.
//
// Measured on one refusal (`extend` against an unscaffolded root): four such names in a
// single paragraph — `forge scaffold <root>`, `forge derive <root> --stdin`, `forge
// extend`, `forge doctor <root>`. All four exist here under `nocode`.
//
// `structures-api.mjs`'s `withReachableFactsCommand` is this same repair applied by hand
// to the one sentence in the brief header; this is the rule it was an instance of.
import { COMMANDS } from '../commands.mjs';

const NAMES = COMMANDS.map(command => command.name).sort((a, b) => b.length - a.length);
const PATTERN = new RegExp(String.raw`\bforge (${NAMES.join('|')})\b`, 'gu');

// Only a name this CLI actually dispatches is rewritten: `forge drop`, `forge reconcile`
// and the rest have no nocode command behind them, so renaming them would invent one.
// They are left as forge wrote them rather than silently made to look typeable.
export function withTypeableCommands(text) {
  if (typeof text !== 'string' || text.length === 0) return text;
  return text.replace(PATTERN, (_match, name) => `nocode ${name}`);
}

// The same repair one layer out. `emit` prints forge's own result objects through, and the
// field that says what to do next is where forge names its commands — measured on a real
// run: `brief` returned `next: "forge scaffold <root> — it writes the brief you author
// against"`, the first command of every run, and `scaffold`'s `droppedShowcases.instead`
// named `forge extend`. Neither is inside backticks, so the free-text rewrite above does
// not reach them.
//
// Only the keys whose whole purpose is to tell the reader what to run are rewritten. A
// `detail` or a `why` explains what happened and may name forge as the actor doing it —
// "forge scaffold refuses that combination" stays true and stays as written.
const GUIDANCE_KEYS = new Set(['next', 'decide', 'instead', 'fix', 'ifReal']);
const BARE = new RegExp(String.raw`\bforge (${NAMES.join('|')})\b`, 'gu');

export function withTypeableGuidance(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(withTypeableGuidance);
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = GUIDANCE_KEYS.has(key) && typeof inner === 'string'
      ? inner.replace(BARE, (_m, name) => `nocode ${name}`)
      : withTypeableGuidance(inner);
  }
  return out;
}

// `brief` streams forge's stdout through chunk by chunk rather than emitting an object, so
// neither rewrite above reaches it — and its `next` is the first sentence of every run.
// One line at a time, parsed and put back only when it really was JSON, so a progress line
// or a stack trace passes through byte for byte.
export function withTypeableJsonLines(text) {
  if (typeof text !== 'string' || !text.includes('forge ')) return text;
  return text.split('\n').map(line => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return line;
    try {
      return JSON.stringify(withTypeableGuidance(JSON.parse(trimmed)));
    } catch {
      return line;
    }
  }).join('\n');
}
