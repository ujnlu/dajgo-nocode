import assert from 'node:assert/strict';
import test from 'node:test';

import { compileContractApp } from '../packages/shared/scripts/compile-contract-app.mjs';
import {
  attachPageFamilyPresentationRuntime,
  createPageFamilyPresentationFiles,
} from '../packages/shared/scripts/create-vite-app.mjs';

// A generated restaurant site was indistinguishable from pure compiler output, and it
// was: the public shell imported pageFamilyChromeForView and never called it, so every
// `.chrome.tsx` the batch was required to author — and graded for authoring — rendered
// nowhere. The operational shell mounted it; the public one did not.

const shellFor = ({ audience = 'toc', forms = false } = {}) => compileContractApp({
  template: 'web-persistent',
  audience,
  projectTitle: '苔庭',
  components: forms ? ['EntityForm'] : ['PageSection'],
  appDefinition: {
    audience,
    app: {
      id: 'x', name: '苔庭', locale: 'zh-CN',
      roles: [{ id: 'visitor', label: '访客' }, { id: 'admin', label: '管理员' }],
      navigation: [
        { label: '首页', view: 'v-home', roles: [] },
        ...(forms ? [{ label: '订座', view: 'v-form', roles: [] }] : []),
      ],
      entities: forms
        ? [{ name: 'Lead', label: '线索', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text', required: true }] }]
        : [],
      views: [
        { id: 'v-home', type: 'PageSection', title: '首页', sections: [{ type: 'hero', title: '苔庭', badge: '上海 · 城市庭院' }] },
        ...(forms ? [{ id: 'v-form', type: 'EntityForm', title: '订座', entity: 'Lead', actions: ['create'] }] : []),
      ],
    },
  },
})['client/src/pages/Home.tsx'];

test('every shell shape mounts the family chrome', () => {
  for (const options of [{ forms: false }, { forms: true }, { audience: 'tob', forms: true }]) {
    const shell = attachPageFamilyPresentationRuntime(shellFor(options));

    assert.match(shell, /<ActiveFamilyChrome family=\{activePageFamily\} \/>/u, JSON.stringify(options));
  }
});

// Two heroes on one page is duplicateSemanticSections, so mounting alone was never a
// complete answer: the compiled hero has to step aside for the chrome that replaces it.
test('the public shell yields the hero slot to the chrome', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));

  assert.match(shell, /app\.sections\.filter\(section => !\(heroSectionType\(section\.type\) && pageFamilyForView\(section\.viewId\)\)\)/u);
  // Everything that is not a hero still comes from the contract.
  assert.match(shell, /\.map\(\(section, index\) => \{/u);
});

// The public shell has two variants and the attachment used to key on a variable only
// one of them declares, so a public app with no executable form came out untouched.
test('a public app without an executable form is not skipped', () => {
  const bare = shellFor({ forms: false });

  assert.doesNotMatch(bare, /const landingViewId/u, 'this variant never declared it');
  assert.match(attachPageFamilyPresentationRuntime(bare), /<ActiveFamilyChrome/u);
});

// The attachment matches generated source. A silently missed anchor is what shipped
// dead chrome for months, so it has to stop the build instead.
test('a shell that loses its anchor fails loudly', () => {
  assert.throws(
    () => attachPageFamilyPresentationRuntime('export default function Home() {\n  return <main />;\n}\n'),
    /PAGE_FAMILY_CHROME_UNMOUNTED/u,
  );
});

const chromeFor = publicApp => createPageFamilyPresentationFiles({
  families: [{
    id: 'contract-operations-2',
    renderKey: 'family:contract-operations-2',
    name: '庭院晚餐', pageJob: 'j', topology: 't', responsiveTransformation: 'r', industrySignature: 's',
    implementationPath: 'client/src/views/families/contract-operations-2.ts',
    reusableRegions: ['restaurant-home'],
    semanticVariants: [],
  }],
}, { publicApp })['client/src/views/families/contract-operations-2.chrome.tsx'];

test('an unwritten public chrome degrades to the authored hero, not to nothing', () => {
  const chrome = chromeFor(true);

  assert.match(chrome, /appContract\.app\.sections\.find/u, 'the content comes from the contract');
  assert.match(chrome, /hero\.badge/u);
  assert.match(chrome, /hero\.title/u);
  assert.doesNotMatch(chrome, /^\s*return <div data-page-family-chrome=\{family\?\.id\} hidden \/>;\s*\}$/mu);
});

test('the default composes from the library and navigates rather than commands', () => {
  const chrome = chromeFor(true);

  assert.match(chrome, /import \{ Button \} from '@\/components\/ui\/button'/u, 'no hand-rolled control');
  assert.match(chrome, /data-business-action="navigate"/u);
  assert.doesNotMatch(chrome, /data-business-capability=/u, 'a command needs an observable result the default cannot promise');
  assert.match(chrome, /appearance/u, 'the guidance names the props that carry layout');
});

test('operational families keep the placeholder they had', () => {
  assert.match(chromeFor(false), /return <div data-page-family-chrome=\{family\?\.id\} hidden \/>;/u);
});

// The 10 knobs a business component exposes were all spent by the compiler, so a
// family could pick its own hero and nothing else: 134 hardcoded appearance calls,
// none reachable from the recipe the model writes.
test('every business surface takes its look from the family recipe', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));

  // Nothing about a view's rendering may stay unreachable from the recipe.
  assert.equal((shell.match(/appearance=\{\{/gu) ?? []).length, 0, 'a frozen appearance call is a decision the model cannot make');
  assert.equal((shell.match(/labels=\{\{/gu) ?? []).length, 0, 'a frozen labels call is copy the model cannot write');
  assert.ok((shell.match(/appearance=\{manusFamilyAppearance\(/gu) ?? []).length > 0);
  assert.ok((shell.match(/labels=\{manusFamilyLabels\(/gu) ?? []).length > 0);
  assert.ok((shell.match(/className=\{manusFamilyRegionClassName\(/gu) ?? []).length > 0, 'the band a view renders in belongs to the model too');
  // The compiler's choice stays the default; the family only overrides what it names.
  assert.match(shell, /return \(override \? \{ \.\.\.base, \.\.\.override \} : base\) as T;/u);
  assert.match(shell, /return manusFamilyViewSurface\(viewId\)\?\.region\?\.className \?\? base;/u);
});

test('the recipe the model writes carries a slot per view it owns', () => {
  const recipe = createPageFamilyPresentationFiles({
    families: [{
      id: 'f1', renderKey: 'family:f1', name: 'n', pageJob: 'j', topology: 't',
      responsiveTransformation: 'r', industrySignature: 's',
      implementationPath: 'client/src/views/families/f1.ts',
      reusableRegions: ['v-home', 'v-menu'], semanticVariants: [],
    }],
  }, { publicApp: true })['client/src/views/families/f1.ts'];

  assert.match(recipe, /"surfaces": \{/u);
  assert.match(recipe, /"v-home": \{\}/u);
  assert.match(recipe, /"v-menu": \{\}/u);
});

// A component's variants are a fixed set. A view whose structure none of them can
// express used to have nowhere to go: the shell rendered the component, and the family
// could restyle it but never replace it.
test('a family can render a view the components cannot express', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));

  assert.ok((shell.match(/<ManusFamilySurfaceSlot viewId=/gu) ?? []).length > 0, 'every business surface is replaceable');
  assert.match(shell, /function ManusFamilySurfaceSlot\(\{ viewId, children \}/u);
  // The component stays the default; only a family that exports a renderer replaces it.
  assert.match(shell, /return FamilySurface \? <FamilySurface \/> : <>\{children\}<\/>;/u);
  assert.match(shell, /pageFamilySurfaceForView/u);
});

test('the takeover reads the family chrome module, not just its default export', () => {
  const index = createPageFamilyPresentationFiles({
    families: [{
      id: 'f1', renderKey: 'family:f1', name: 'n', pageJob: 'j', topology: 't',
      responsiveTransformation: 'r', industrySignature: 's',
      implementationPath: 'client/src/views/families/f1.ts',
      reusableRegions: ['v-home'], semanticVariants: [],
    }],
  }, { publicApp: true })['client/src/views/families/index.ts'];

  assert.match(index, /import chrome1, \* as chromeModule1 from/u);
  assert.match(index, /export function pageFamilySurfaceForView/u);
  assert.match(index, /chromeModule\?\.surfaces\?\.\[viewId\] \?\? null/u);
});

// width had no expression anywhere: the band is the page's, and the measure of the
// content inside it was nobody's.
test('width is a knob the recipe can turn', () => {
  const index = createPageFamilyPresentationFiles({
    families: [{
      id: 'f1', renderKey: 'family:f1', name: 'n', pageJob: 'j', topology: 't',
      responsiveTransformation: 'r', industrySignature: 's',
      implementationPath: 'client/src/views/families/f1.ts',
      reusableRegions: ['v-home'], semanticVariants: [],
    }],
  }, { publicApp: true })['client/src/views/families/index.ts'];

  assert.match(index, /width\?: 'full' \| 'wide' \| 'standard' \| 'narrow';/u);
});

// The rewrite matched prop bodies with `[^}]*`, which silently skipped every body
// holding a template literal — two operational label sets stayed frozen and nothing
// said so. The invariant is the check: in either shell, nothing may stay unreachable.
test('neither shell leaves a visual decision frozen', () => {
  for (const audience of ['toc', 'tob']) {
    const shell = attachPageFamilyPresentationRuntime(shellFor({ audience, forms: true }));

    assert.equal((shell.match(/appearance=\{\{/gu) ?? []).length, 0, `${audience}: frozen appearance`);
    assert.equal((shell.match(/labels=\{\{/gu) ?? []).length, 0, `${audience}: frozen labels`);
    assert.ok((shell.match(/<ManusFamilySurfaceSlot/gu) ?? []).length > 0, `${audience}: no takeover slot`);
  }
});

// A body that nests braces is the case that broke it.
test('a prop body holding a template literal is rewritten too', () => {
  const shell = attachPageFamilyPresentationRuntime(
    'export default function Home() {\n'
    + '  const app = appContract.app;\n'
    + '  return (<main><section data-view-id="v-a" className="p-4">'
    + '<EntityList labels={{ title: `新建${entity.label}`, submit: "ok" }} />'
    + '</section>{app.sections.map((section, index) => { return null; })}</main>);\n}\n',
  );

  assert.match(shell, /labels=\{manusFamilyLabels\("v-a", \{ title: `新建\$\{entity\.label\}`, submit: "ok" \}\)\}/u);
});

// A helper injected into generated source shares a scope with whatever that source
// already declares. `surfaceLabels` collided with the entity workbench's own
// `const surfaceLabels = { ...labels, ...fieldLabels }`: the object shadowed the
// function, and every rewritten call typechecked as "this expression is not callable".
test('a shell that already binds the old helper name is unaffected', () => {
  const shell = attachPageFamilyPresentationRuntime(
    'export default function Home() {\n'
    + '  const app = appContract.app;\n'
    + '  const surfaceLabels = { ...labels, ...fieldLabels };\n'
    + '  return (<main><section data-view-id="v-a" className="p-4">'
    + '<EntityList labels={{ title: "x" }} /></section>'
    + '{app.sections.map((section, index) => { return null; })}</main>);\n}\n',
  );

  assert.match(shell, /labels=\{manusFamilyLabels\("v-a", \{ title: "x" \}\)\}/u);
  // The shell's own binding is left exactly where it was.
  assert.match(shell, /const surfaceLabels = \{ \.\.\.labels, \.\.\.fieldLabels \};/u);
});

test('a collision with an injected helper stops the build instead of shadowing it', () => {
  assert.throws(
    () => attachPageFamilyPresentationRuntime(
      'export default function Home() {\n'
      + '  const app = appContract.app;\n'
      + '  const manusFamilyLabels = { title: "x" };\n'
      + '  return (<main><section data-view-id="v-a" className="p-4">'
      + '<EntityList labels={{ title: "x" }} /></section>'
      + '{app.sections.map((section, index) => { return null; })}</main>);\n}\n',
    ),
    /PAGE_FAMILY_HELPER_SHADOWED/u,
  );
});

// The compiled content sections are the one band whose className is computed
// (`hero ? … : …`), so the literal pass skipped them and 27 classes of real typography
// — the section title's `text-5xl font-black leading-[.95]`, the eyebrow's tracking —
// sat inside a region the recipe could not reach.
test('a band whose className is computed is routed too', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));

  assert.match(shell, /className=\{manusFamilyRegionClassName\(section\.viewId, hero \?/u);
  assert.doesNotMatch(shell, /data-view-id=\{section\.viewId\}[^>]*className=\{hero \?/u);
});

// Everything the public shell renders has to sit inside a region the recipe owns,
// or the classes on it are unreachable however the recipe is written.
test('the public shell main is routed without a second view marker', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));
  const main = shell.slice(shell.indexOf('<main'));

  assert.match(main, /<main data-page-family=\{activePageFamily\?\.id\} className=\{manusFamilyRegionClassName\(activeFamilyViewId,/u);
  // data-view-id is how browser QA finds a View; a second one on <main> would make
  // the whole page answer to a View id it does not render.
  assert.doesNotMatch(main.slice(0, main.indexOf('>')), /\sdata-view-id=/u);
});

test('the element that wraps the rendered page is itself routed', () => {
  for (const options of [{ forms: true }, { audience: 'tob', forms: true }]) {
    const shell = attachPageFamilyPresentationRuntime(shellFor(options));
    // Not the first <main in the file: an authority fallback renders its own, and it
    // has no view to key an override on. The page's own main is the routed one, and it
    // being routed is what puts every descendant class within the recipe's reach.
    const mains = [...shell.matchAll(/<main\b[^>]*>/gu)].map(match => match[0]);

    assert.ok(
      mains.some(tag => /manusFamilyRegionClassName\(/u.test(tag)),
      `${JSON.stringify(options)}: no <main> is routed, so every class below one is frozen`,
    );
  }
});

// Style was reachable but structure was not: the compiled section rendered its blocks
// in one fixed order and its business surface rendered the columns the View declared in
// the order the contract listed them. Both are now the family's, without taking the
// View over — and neither can delete what it forgets to name.
test('the compiled section renders its blocks in the order the recipe names', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));

  assert.match(shell, /manusFamilySlots\(section\.viewId, \['eyebrow', 'title', 'summary', 'actions'\]\)/u);
  assert.match(shell, /manusFamilySlots\(section\.viewId, \['stats', 'media', 'items'\]\)/u);
  for (const slot of ['eyebrow', 'title', 'summary', 'actions', 'stats', 'media', 'items']) {
    assert.match(shell, new RegExp(`data-slot="${slot}"`, 'u'), `${slot} has no anchor`);
  }
});

// The helper is the reason a partial order is safe to write.
test('an unnamed slot keeps its place instead of disappearing', () => {
  const shell = attachPageFamilyPresentationRuntime(shellFor({ forms: true }));

  assert.match(shell, /const named = declared\.filter\(slot => base\.includes\(slot\)\);/u);
  assert.match(shell, /return \[\.\.\.named, \.\.\.base\.filter\(slot => !named\.includes\(slot\)\)\];/u);
});

const listShellFor = audience => compileContractApp({
  template: 'web-persistent',
  audience,
  projectTitle: '苔庭',
  components: ['EntityList', 'EntityForm'],
  appDefinition: {
    audience,
    app: {
      id: 'x', name: '苔庭', locale: 'zh-CN',
      roles: [{ id: 'visitor', label: '访客' }, { id: 'admin', label: '管理员' }],
      navigation: [{ label: '我的订座', view: 'v-list', roles: [] }],
      entities: [{
        name: 'Booking', label: '订座', primaryField: 'guest',
        fields: [
          { name: 'guest', label: '称呼', type: 'text', required: true },
          { name: 'phone', label: '手机号', type: 'text', required: true },
          { name: 'status', label: '状态', type: 'select', options: ['待确认', '已确认'] },
        ],
      }],
      views: [{
        id: 'v-list', type: 'EntityList', title: '我的订座', entity: 'Booking',
        columns: ['guest', 'phone', 'status'], actions: ['create', 'update'],
      }],
    },
  },
})['client/src/pages/Home.tsx'];

test('field order is the recipe’s and the declared columns survive it', () => {
  for (const audience of ['toc', 'tob']) {
    const shell = attachPageFamilyPresentationRuntime(listShellFor(audience));

    assert.ok(
      (shell.match(/columns=\{manusFamilyColumns\(/gu) ?? []).length > 0,
      `${audience}: the column projection is still the contract's alone`,
    );
    assert.equal((shell.match(/columns=\{(?!manusFamilyColumns)/gu) ?? []).length, 0, audience);
    // Whatever the recipe leaves out still renders, so a View cannot lose a column here.
    assert.match(shell, /const declared = manusFamilyViewSurface\(viewId\)\?\.fields;/u);
    assert.match(shell, /return \[\.\.\.named, \.\.\.base\.filter\(field => !named\.includes\(field\)\)\];/u);
  }
});

// Indexing a plain object literal with a string is TS7053, which would have failed the
// generated app's typecheck rather than this suite.
test('the slot maps are typed and ReactNode is imported exactly once', () => {
  for (const options of [{ forms: true }, { forms: false }]) {
    const shell = attachPageFamilyPresentationRuntime(shellFor(options));

    assert.equal((shell.match(/import type \{ ReactNode \} from 'react';/gu) ?? []).length, 1);
    assert.match(shell, /const slotNodes: Record<string, ReactNode> = \{/u);
    assert.match(shell, /const bodyNodes: Record<string, ReactNode> = \{/u);
  }
});
