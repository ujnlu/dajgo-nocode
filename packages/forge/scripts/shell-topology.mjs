// The navigation the pack asked for, against the shell that shipped.
//
// `scaffold` writes `App.tsx` with `<header><ViewNav /><RoleSwitcher /></header>` and no
// className on either. A bare `<nav>` of inline anchors inside a `<header>` is a
// horizontal bar, so every product starts as a top bar whether or not that is right for
// it. `tob/restaurant-management` says, in the brief and in its reference image, `Use a
// persistent task-oriented sidebar on desktop`; a delivered product read that row --
// its navigation is task-named rather than an entity inventory, which is the other half
// of the same sentence -- restyled the header brown and gold, and left it across the
// top. Nothing anywhere read `layoutTopology`. It is printed by `render-brief.mjs` and
// checked by nobody.
//
// Used to be one-directional, like the overlay check next door: it fired only when the
// pack asked for a sidebar in so many words *and* the shell carried no sidebar signal at
// all. A product whose author built a persistent rail against a pack that said "top
// navigation" in as many words left the same trace and was never asked about, because
// the only fallback for a pack that did not ask for a sidebar was `chosen.shell` -- a
// property of the *direction's id*, not of this industry. `toc/digital-memorial-portal`
// said `Use a quiet top navigation ordered around 纪念馆检索 — 个人纪念馆 — 追忆与记忆`
// for every direction; the comp for `dense` (declared `rail` by construction) rendered a
// top bar, `shellFromSignature` read the render as `ambiguous` rather than a confident
// `topBar`, so the picture-wins escape hatch in `design.mjs` never fired either, and
// `restore.whereNavigationLives` told the page author to build the rail the pack had
// already ruled out. This gate passed: the shell that shipped matched `chosen.shell`,
// and nothing here ever compared either of them against `layoutTopology.navigation`
// unless it happened to contain the word "sidebar".
//
// So the pack's own case for a top bar is read too, in the same spirit as the sidebar
// case -- a positive claim in its own prose, not the mere absence of "sidebar" -- and
// checked against the same shell trace with the polarity flipped: a persistent rail
// where the pack asked for a top bar is the half of the catalogue that used to be
// invisible here.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';

const ASKS_FOR_SIDEBAR = /\bsidebar\b|\bside nav\b|\bleft rail\b|侧边栏|侧栏|左侧导航/iu;

// The pack's own case for the opposite shape, spoken for as plainly as the sidebar case
// above. "header" alone is left out on purpose: several sidebar-declaring packs still
// call their strip a header when describing what it contains, so the word alone says
// nothing about where it sits.
const ASKS_FOR_TOPBAR = /\btop nav(?:igation)?\b|\btop bar\b|\bhorizontal nav(?:igation)?\b|顶部导航|顶栏|水平导航/iu;

// What an author who decided leaves behind. Deliberately generous: the question is
// whether a decision was made, not whether it was made the way this file would.
const HAS_SIDEBAR_SHAPE = [
  /<aside\b/u,
  /\bsidebar\b/iu,
  /\bSidebarProvider\b|\bSidebarContent\b/u,
  // A two-column shell: the nav inside a grid or flex row is the other way to build one.
  /\bgrid-cols-\[[^\]]*\]/u,
  /\bflex-row\b/u,
  /\bmd:flex\b(?![^<]*flex-col)/u,
  // A fixed-width column — `w-64`, `w-[16rem]` — which is what a rail is measured in.
  //
  // It was `/\bw-\d+\s|\bw-\[\d/`, and `\b` sits happily after a hyphen: **`min-w-0`
  // matched**. That utility means "let this flex child shrink" and it is written into the
  // shipped ToC header (`flex w-full min-w-0 items-center`), so this gate reported
  // 「reads as a persistent sidebar instead」 for every consumer product built from it —
  // against a `<header>` with a horizontal `<ViewNav>` and no rail anywhere on the page.
  //
  // Two corrections. `(?<![\w-])` refuses a match that is the tail of `min-w-`/`max-w-`,
  // and `\d{2,}` refuses `w-1`…`w-9` (0.25rem to 2.25rem — spacing, never a column). A
  // real rail is two digits or a bracketed length. ToB detection does not lean on this
  // pattern at all: its shell imports `sidebar-nav`, whose source trips the `sidebar`
  // pattern above, so tightening here cannot make a genuine rail invisible.
  /(?<![\w-])w-(?:\d{2,}|\[\d)/u,
];

export async function navigationTopology(packId) {
  if (typeof packId !== 'string' || !packId.includes('/')) return null;
  // `packBundle` 而不是 `readPrecomputed`：打包后分片合成了一条流（`packs.jsonl.gz`），
  // 按文件名去找会在装好的包里读到 null，然后这一页安静地少一条导航拓扑。
  const { packBundle } = await import('./precompute.mjs');
  const bundle = await packBundle(packId);
  if (!bundle) return null;
  const rows = (bundle.visual ?? [])
    .filter(row => String(row?.section ?? '').startsWith('layoutTopology'));
  const navigation = rows.find(row => row.section.endsWith('navigation'))?.text ?? null;
  return navigation
    ? {
      navigation,
      asksForSidebar: ASKS_FOR_SIDEBAR.test(navigation),
      asksForTopBar: ASKS_FOR_TOPBAR.test(navigation),
    }
    : null;
}

// Where an author who extracted the shell would have put it.
//
// The patterns above are read on `App.tsx`, and `App.tsx` is not the only honest place to
// build a shell: an author who writes `components/AppShell.tsx` and renders `<AppShell>`
// has decided, and failing them would be the gate refusing a correct product. So one hop
// is followed, and only through imports whose name reads as the shell — not through the
// twelve page modules, because a page with `grid-cols-[1.5fr_.7fr]` in it is a two-column
// *section* and would clear a check about the product's navigation without having one.
const SHELL_MODULE = /shell|layout|sidebar|rail|nav|frame|chrome/iu;

async function shellSource(root) {
  const entry = path.join(root, 'client/src/App.tsx');
  const app = await readFile(entry, 'utf8').catch(() => null);
  if (app === null) return null;
  const sources = [app];
  const src = path.join(root, 'client/src');
  for (const match of app.matchAll(/from\s+['"]([^'"]+)['"]/gu)) {
    const specifier = match[1];
    if (!specifier.startsWith('@/') && !specifier.startsWith('.')) continue;
    if (!SHELL_MODULE.test(specifier)) continue;
    const base = specifier.startsWith('@/')
      ? path.join(src, specifier.slice(2))
      : path.resolve(path.dirname(entry), specifier);
    for (const candidate of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
      const found = await readFile(`${base}${candidate}`, 'utf8').catch(() => null);
      if (found !== null) {
        sources.push(found);
        break;
      }
    }
  }
  return sources.join('\n');
}

export async function shellTopologyGate(appRoot) {
  const root = path.resolve(appRoot);
  const definition = await readJson(path.join(root, 'industry/final-app-definition.json'));
  // The shipped contract carries the pack as `audience` + `sourceName` rather than as
  // the `tob/x` id everything else uses; a derived local pack has the same shape.
  const packId = definition?.audience && definition?.sourceName
    ? `${definition.audience}/${definition.sourceName}`
    : null;
  const topology = await navigationTopology(packId);
  // The pack's `layoutTopology` speaks for the industry and is the only authority here,
  // checked in whichever direction it actually spoke. It is absent for every derived pack
  // — `forge derive` authors a domain, not a catalogue row — which is exactly the case
  // where this gate has nothing to check against, and correctly `skip`s rather than
  // guessing: there used to be a second authority here, a fallback onto whichever shell a
  // user's chosen `forge design` comp happened to draw, but that comp no longer exists —
  // there is no picture left to consult, and no honest way to reconstruct one page authors
  // never saw. A derived pack's shell is now entirely the page author's own decision,
  // unchecked by this gate, same as any other judgement call this flow leaves unenforced.
  const asks = topology?.asksForSidebar
    ? { wants: 'sidebar', severity: 'warn', why: `the pack asks for a sidebar: "${topology.navigation}"` }
    : topology?.asksForTopBar
      ? { wants: 'topBar', severity: 'warn', why: `the pack asks for a top bar: "${topology.navigation}"` }
      : null;
  if (!asks) {
    return { gate: 'shell', status: 'skip', detail: 'this pack does not ask for a sidebar' };
  }
  const shell = await shellSource(root);
  if (shell === null) return { gate: 'shell', status: 'skip', detail: 'no App.tsx yet' };
  const hasSidebarShape = HAS_SIDEBAR_SHAPE.some(pattern => pattern.test(shell));
  if (asks.wants === 'sidebar' ? hasSidebarShape : !hasSidebarShape) {
    return { gate: 'shell', status: 'pass' };
  }
  return {
    gate: 'shell',
    status: asks.severity,
    detail: asks.wants === 'sidebar'
      ? `${asks.why}, and \`client/src/App.tsx\` has no sidebar shape in it`
      : `${asks.why}, and \`client/src/App.tsx\` reads as a persistent sidebar instead`,
    decide: asks.wants === 'sidebar'
      ? 'The shell forge writes is `<header><ViewNav /><RoleSwitcher /></header>` with no '
        + 'className on either, which is a top bar because an unstyled nav of anchors is one — '
        + 'not because anything decided it should be. `App.tsx` is yours: give `ViewNav` a '
        + 'column layout in an `<aside>` beside `<Router />`. A shell extracted into its own '
        + 'module counts — this reads `App.tsx` and any import whose name says shell, layout, '
        + 'sidebar, rail, nav, frame or chrome. This is a warn, not a failure, because a top '
        + 'bar can be the better answer for a product with few destinations — but it should '
        + 'be an answer.'
      : 'The pack asked for a top bar and `App.tsx` (or a module it imports whose name says '
        + 'shell, layout, sidebar, rail, nav, frame or chrome) has a persistent left rail in '
        + 'it instead — an `<aside>`, a `sidebar` class, or a two-column grid or flex row '
        + 'around the nav. Fold `ViewNav` back into the horizontal `<header>` `App.tsx` '
        + 'shipped with, or restyle whatever replaced it the same way. This is a warn, not a '
        + 'failure, because a persistent rail can be the better answer for a product that '
        + 'grew past a handful of destinations — but it should be a choice made about this '
        + 'product, not the leftover default of a direction archetype that names its shell '
        + 'before it has seen the pack.',
  };
}
