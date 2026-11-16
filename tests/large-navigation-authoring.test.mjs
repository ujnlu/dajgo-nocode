// The four surfaces that turned one QA rule into a delivered header of sixteen
// undifferentiated links.
//
// The rule itself is reasonable: past twelve destinations a navigation has to say how
// big it is, and the count has to be legible. What made it expensive was that nothing
// said so before the nav was written, the scaffolded floor carried the attribute on an
// element whose text is link labels and so failed the rule by construction, and the
// repair guidance for a mislabelled navigation link named only the way to declare it a
// business action -- so a measured run deleted the links instead.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const brief = async navigationCount => {
  const { renderBrief } = await import('../packages/forge/scripts/render-brief.mjs');
  const navigation = Array.from({ length: navigationCount }, (unused, index) => ({
    view: `view-${index}`, label: `视图 ${index}`, roles: ['visitor', 'admin'],
  }));
  return renderBrief({
    schemaVersion: 1,
    authoringContract: { notYours: { statefulFields: [] } },
    domain: {
      selectedPacks: ['toc/x'], audience: 'toc', entities: [],
      scopeSource: 'scaffolded-contract',
      prompt: { chars: 40, sparse: false },
      shippedViews: navigation.map(entry => ({ id: entry.view, type: 'EntityList', title: entry.label })),
      navigation,
    },
    knowledge: {
      perEntity: {},
      roles: [{ id: 'visitor', label: '访客', isDefault: true }, { id: 'admin', label: '管理员' }],
      referenceViews: [],
    },
    componentMenu: {},
    budget: { bySection: {} },
  }, '');
};

test('a navigation past the flat-row limit is designed for in the brief, not discovered in QA', async () => {
  const large = await brief(16);
  assert.match(large, /16 destinations reach one role/u);
  // Both halves, because the attribute alone is the failure this note exists to stop.
  assert.match(large, /data-navigation-total=\{16\}/u);
  assert.match(large, /rendering that number as text/u);
  // And the shape is named as the author's, so the answer is a design and not a span.
  assert.match(large, /data-navigation-toggle="true"/u);
  assert.match(large, /sr-only.+passes the string check/su);
});

test('a navigation inside the limit says nothing about counts', async () => {
  const small = await brief(6);
  assert.doesNotMatch(small, /destinations reach one role/u);
  assert.doesNotMatch(small, /data-navigation-total/u);
});

test('the scaffolded floor renders the count it declares', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  // The attribute and the number it stands for on one element, so the element's own
  // text carries the count the collector reads back off it.
  //
  // Asserted as "the attribute, and the number inside that element" rather than as one
  // exact shape. It used to demand a bare `>{reachable.length}<`, which is narrower
  // than the rule: the brief's own examples are `共 16 个页面` and `16 destinations`,
  // because the count exists for a reader looking at a navigation too big to take in.
  // The floor now renders that sentence, in the product's language, so there is nothing
  // for an author to rewrite -- and rewriting it by hand is what produced
  // `data-navigation-total is 15, but the contract authorizes 14`.
  //
  // The sentence itself is computed above the JSX, not inlined in it, and its wording now
  // lives one file further out in `nav-fit.ts` -- so the assertion follows it there too.
  // It moved because a source grep cannot see the defect it had: with `collapse={false}`
  // nothing is ever hidden, and the localized ratio rendered "17 of 17" while being
  // spelled exactly as this test demanded. `tests/nav-fit.test.mjs` runs that function
  // over the numbers instead. What is still this file's to check is the wiring: the `<p>`
  // renders the computed variable, and that variable is fed the two live counts.
  const element = /data-navigation-total=\{totalReachable\}>([\s\S]{0,80}?)<\/p>/u.exec(source);
  assert.ok(element, 'the count element is gone');
  assert.match(element[1], /\{countText\}/u, 'and it renders the computed sentence, not a bare digit');
  const countDefinition = /const countText = ([\s\S]{0,600}?);\n/u.exec(source)?.[1] ?? '';
  assert.ok(countDefinition, 'countText must be defined');
  assert.match(countDefinition, /\btotalReachable\b/u, 'derived from the live count across both navigation planes, not a literal');
  assert.match(countDefinition, /\bshown\.length\b/u,
    'and from how many are actually on screen, which is what lets the sentence stop claiming a ratio when nothing is hidden');
  // And only where the rule applies -- a four-page product showing a bare "4" is noise.
  assert.match(source, /reachable\.length > LARGE_NAVIGATION/u);
  // The nav itself no longer carries it: its text is link labels, never the count.
  assert.doesNotMatch(source, /<nav className=\{className\} data-navigation-total/u);
});

// The overflow panel, and the three things about it that a person cannot see and browser
// QA can.
//
// Reported on a delivered 18-View blog console: a horizontal scrollbar under the header
// and 「共 18 个页面」 sitting in the header beside the product's name -- 「不应该有啊」.
// Both are the same decision. The count line was the header's because there was nowhere
// else to put it, and 「更多 N」 opened nothing: it appended the hidden destinations to
// the row that had just been measured as too narrow to hold them. Once the toggle opens a
// panel, the count is that panel's first line and the header at rest is the name and the
// destinations that fit.
//
// What that must not break is the audit. `browser-qa-collector.mjs` looks for the count
// element *first* and only then looks for something to click:
//
//     const countSurface = page.locator('[data-navigation-total]').first();
//     const navigationToggle = page.locator('[data-navigation-toggle="true"]').first();
//     if (await countSurface.count() > 0 && !await countSurface.isVisible() && ...) click
//
// A locator matching nothing skips the click, and the run then reports the count as
// missing on a product that renders it correctly one click away. Every popover primitive
// in this template unmounts its content when closed, which is exactly that state -- so
// this panel is hidden and not unmounted, and that is what the first assertion pins.
test('the overflow panel is hidden when closed, never unmounted', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );

  assert.match(source, /hidden=\{!expanded\}/u,
    'the closed panel goes display:none; a panel that does not exist cannot be opened by the audit');
  const code = source.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /\{expanded && \(/u,
    'rendering the panel only while open is the shape that fails the count audit');

  // The count line is the panel's, once there is a panel. `collapse={false}` -- the
  // sidebar column, which scrolls rather than collapsing -- has neither and keeps it.
  // Every inline render of the count, whatever else guards it. `ViewNav` grew a
  // `countPlacement` prop after this was written — the line now reads `{overflowing &&
  // !collapsing && countPlacement === 'before' && countLine}` and there are two of them —
  // so pinning one exact expression pinned a spelling rather than the rule. The rule is
  // that the header keeps the count only when nothing collapsed it into a panel, and it
  // has to hold for however many placements exist.
  const inline = [...source.matchAll(/^\s*\{overflowing[^\n]*countLine\}/gmu)].map(match => match[0]);
  assert.ok(inline.length > 0, 'the count is never rendered outside the panel');
  for (const render of inline) {
    assert.match(render, /!collapsing/u,
      `the header keeps the count only when nothing collapsed it into a panel: ${render.trim()}`);
  }
  const panel = source.slice(source.indexOf('hidden={!expanded}'));
  assert.match(panel.slice(0, 900), /\{countLine\}/u, 'and the panel renders it');
});

// Two structural facts, both invisible in a screenshot and both load-bearing.
test('the toggle stays inside the measured row and the panel stays outside it', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  const render = source.slice(source.lastIndexOf('  return ('));
  const toggle = render.indexOf('data-navigation-toggle="true"');
  const closesNav = render.indexOf('</nav>');
  const panel = render.indexOf('hidden={!expanded}');
  assert.ok(toggle !== -1 && closesNav !== -1 && panel !== -1, 'the render lost one of its three parts');

  // `useMeasuredFit` asks whether the nav's *last child* carries the toggle marker, and
  // reserves the room it needs from that answer. A toggle rendered anywhere else makes
  // the measurement reserve nothing and the row overflow by exactly one button.
  assert.ok(toggle < closesNav, 'the toggle is a child of the row it collapses');
  // And the panel is not, because below `lg` that row is `overflow-x-auto`: a menu
  // absolutely positioned inside a scroll box is clipped by it, and one you have to drag
  // the row sideways to read is the failure this replaced.
  assert.ok(panel > closesNav, 'the panel hangs outside the scrolling row');
  assert.match(render.slice(panel - 400, panel + 900), /position: 'fixed'/u,
    'fixed is the one position that needs no relative ancestor -- this file cannot require the shell to have one');
});

// Traced from a real generated app's own source, byte-identical to this template except
// for the scaffold banner: a Turkish dealer-management product with thirteen reachable
// destinations for its base role -- one past `LARGE_NAVIGATION` -- rendered this file's
// own overflow toggle as "更多 1", and it wrapped 更 / 1 / 多 down three lines. The
// button carries no className of its own from the caller and the count `<p>` carries
// none at all, so both were exactly as unstyled as the header above promises -- but
// unstyled and wrapped one character at a time are not the same failure, and only one
// of them is still legible. `whitespace-nowrap` closes the gap without giving either
// element an opinion about anything else.
test('the overflow toggle and the count it renders never wrap one character at a time', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );

  assert.match(source, /TOUCH_FLOOR = '[^']*\bwhitespace-nowrap\b[^']*'/u,
    'the floor every link and the toggle button render with keeps text on one line');
  const countElement = /<p aria-live="polite"[^>]*>/u.exec(source)?.[0] ?? '';
  assert.match(countElement, /className=\{COUNT_FLOOR\}/u,
    'the count line carries no className of its own from any caller, so it needs its own default');
});

// Traced from a real generated app's own screenshot: a sidebar whose "共 19 个页面"
// rendered the same size and weight as the page title above it, overlapping the first
// nav link directly below with no room between them -- because the count `<p>` carried
// no font-size of its own and inherited whatever heading-level style the sidebar shell
// declared one or two levels up. Legible text is not the same guarantee as text that
// cannot collide with its neighbours; this closes the second one the way `whitespace-
// nowrap` above closed the first.
test('the count line cannot inherit a heading-sized style from its container', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );

  assert.match(source, /COUNT_FLOOR = '[^']*\btext-sm\b[^']*'/u,
    'a bare font-size floor, so the line reads as a caption rather than whatever size its container happens to declare');
  // Muted, not the same weight of ink as the page title it sits under -- and muted
  // against the rail it is painted on. 455905a1 measured the page's `--muted-foreground`
  // on the compiled dark rail at 3.29:1, so the line reads `--business-rail-muted` (solved
  // by `compile-theme.mjs` against the rail) and falls back to the page token only where
  // no theme was compiled. Both halves are the floor: the rail token first, the baseline
  // token as the fallback, or an app with no compiled theme would have no muted at all.
  assert.match(source,
    /COUNT_FLOOR = '(?:[^']|'\s*\n\s*\+\s*')*text-\[var\(--business-rail-muted,var\(--muted-foreground\)\)\]/u,
    'muted against the rail it sits on, with the page token as the fallback');
  // `--muted-foreground` has to actually exist wherever this file ships -- a fallback
  // naming a token no generated app defines would be no floor at all.
  const tokens = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/index.css'),
    'utf8',
  );
  assert.match(tokens, /--color-muted-foreground:/u, 'the token this class reads is a baseline every app defines');
});

// The same screenshot that showed the wrapped toggle also showed it, once repaired,
// still reading "destinations 14" / "More 2" in an Arabic product -- English, because
// `zh ? Chinese : English` has exactly one other branch. `design-image-prompt.mjs`
// carried the identical shape for the comp prompt's language line, traced and closed
// earlier in the same session; this is the runtime chrome side of the same bug.
test('a locale this file has real copy for is not left in English', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );

  // The table is copied from SHELL_CHROME_COPY, not reinvented -- ar above all, since
  // it is the locale the recorded incident actually declared.
  assert.match(source, /ar: \{ countTemplate:/u, 'Arabic has its own entry, not the English fallback');
  for (const language of ['ar', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'tr']) {
    assert.match(source, new RegExp(`\\b${language}: \\{ countTemplate:`, 'u'), `${language} is covered`);
  }
  // zh keeps its own branch untouched -- the one locale already proven correct -- and
  // an uncovered locale still falls back to English rather than to a raw locale code
  // or to nothing at all.
  assert.match(source, /const zh = language === 'zh'/u);
  // The two non-table branches moved into `nav-fit.ts` with the rest of the sentence, so
  // the assertion follows them: an uncovered locale must still fall back to English rather
  // than to a raw locale code or to nothing at all. `tests/nav-fit.test.mjs` additionally
  // *runs* both branches over real numbers, which is the check that caught the ratio
  // rendering "17 of 17"; this one is only that the strings did not quietly vanish in the
  // move, and that this file still picks the table entry to hand over.
  assert.match(source, /navCountText\(totalReachable, shown\.length, covered, zh\)/u,
    'ViewNav hands the sentence its own two live counts and the locale entry it resolved');
  const fit = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/nav-fit.ts'),
    'utf8',
  );
  // Both of these now say the total *when nothing is hidden* and a ratio when something is:
  // 「共 30 个页面」 over a single search result was an acceptance review's finding, and
  // `tests/nav-fit.test.mjs` runs the function over both numbers rather than grepping it.
  assert.match(fit, /`\$\{total\} destinations`/u, 'the fallback for a genuinely uncovered locale');
  assert.match(fit, /`共 \$\{total\} 个页面`/u, 'and zh still leads with the total it always did');
});

test('a navigation link misread as a command is told how to stay a link', async () => {
  // Anchored on the repair entry itself, not the first mention of the category: the
  // category name also appears in the reporting list, hundreds of lines earlier.
  for (const [file, anchor] of [
    ['packages/shared/scripts/manus-app-workflow.mjs', "code: 'unverifiedBusinessActionTargets'"],
    ['packages/forge/scripts/repair.mjs', "'unverified-action': {"],
  ]) {
    const source = await readFile(path.join(root, file), 'utf8');
    const start = source.indexOf(anchor);
    assert.notEqual(start, -1, `${file} no longer carries ${anchor}`);
    const guidance = source.slice(start, start + 2500);
    assert.match(guidance, /viewTargetProps|ViewLink/u, `${file} never names the navigation answer`);
    assert.match(guidance, /[Dd]eleting the link/u, `${file} never names the cost of deleting it`);
  }
});

// The panel hangs outside `<nav>` on purpose, and that purpose collided with the audit
// that has to read it.
//
// `expandRoleNavigation` presses `data-all-navigation-toggle` and then counts destinations
// through `ROLE_NAVIGATION_TARGET_SELECTOR` -- three container forms, all of which the
// panel lacked. So the click landed, the panel opened, and every destination inside it was
// still invisible to the audit: measured across three bench lanes, `role-navigation-mismatch`
// for each role whose entries overflowed, with `actual` equal to exactly the leading run
// that fit the rail (admin 7 of 18, storeManager 6 of 10) and `expected` the role's whole
// authorized set. Read as a renderer defect it says "the nav drops eleven pages"; the nav
// drops nothing, and the marker was the whole of it.
//
// Asserted against the collector's own exported selector rather than against the string
// `role="navigation"`: the two have to agree, and a copy of the answer here is a second
// answer waiting to drift.
test('the overflow panel is a container the role-navigation audit reads', async () => {
  const source = await readFile(
    path.join(root, 'packages/forge/templates/web-db-user/client/src/business/ViewNav.tsx'),
    'utf8',
  );
  const { ROLE_NAVIGATION_TARGET_SELECTOR } = await import(
    '../packages/shared/scripts/browser-qa-collector.mjs'
  );
  // `nav [data-view-target]` -> `nav`, and so on: what the audit accepts as the container.
  const containers = ROLE_NAVIGATION_TARGET_SELECTOR
    .split(',')
    .map(selector => selector.trim().replace(/\s*\[data-view-target\]$/u, ''));
  assert.ok(containers.length >= 2, `the selector no longer names containers: ${ROLE_NAVIGATION_TARGET_SELECTOR}`);

  const render = source.slice(source.lastIndexOf('  return ('));
  const panelAt = render.indexOf('hidden={!expanded}');
  assert.ok(panelAt !== -1, 'the panel is gone');
  // The opening tag only -- its children are the `ViewLink`s, and a marker on one of those
  // is not a container.
  const openingTag = render.slice(render.lastIndexOf('<', panelAt), render.indexOf('>', panelAt) + 1);
  const satisfied = containers.some(container => {
    if (container === 'nav') return /^<nav[\s>]/u.test(openingTag);
    const attribute = container.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/u);
    if (!attribute) return false;
    return new RegExp(`${attribute[1]}="${attribute[2] ?? '[^"]*'}"`, 'u').test(openingTag);
  });
  assert.ok(satisfied,
    'the panel carries none of the containers the role audit reads, so every destination that '
      + `overflows into it reads as missing from the navigation: ${openingTag}`);
});
