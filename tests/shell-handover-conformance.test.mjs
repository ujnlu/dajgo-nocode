import assert from 'node:assert/strict';
import test from 'node:test';

import { compileContractApp } from '../packages/shared/scripts/compile-contract-app.mjs';
import {
  appChromeSource,
  appShellSource,
  extractAppChrome,
  extractShellTopology,
} from '../packages/shared/scripts/create-vite-app.mjs';

// Three shells, and every defect this file exists for was the same shape: one of them
// exposed something to the batch and its siblings did not.
//
//   the header left the frozen file for the public shell, never for the operational one
//   -- which has an <aside> rail, not a <header> -- and never for the static one, which
//   was not wired into the handover at all;
//   the topology left none of them, so every compiled ToB app shipped the same 17rem rail;
//   the header handover then turned out to be gated on whether the app declared a form,
//   so 61 of 198 ToC packs silently kept a frozen header.
//
// They share almost no code -- 0 lines common to all three, 1 and 3 pairwise -- so
// merging them would invent an abstraction over a marketing page, a public app and an
// operator workbench rather than remove a duplicate. What has to stay identical is not
// their implementation but the surface they hand the batch, and that is what this
// asserts: whatever a shell renders, a batch can recompose its chrome and its topology,
// and the markers browser QA reads survive the move.
const SHELLS = [
  { label: 'operational', template: 'web-db-user', audience: 'tob', component: 'EntityList' },
  { label: 'public', template: 'web-db-user', audience: 'toc', component: 'EntityList' },
  { label: 'static', template: 'web-static', audience: 'toc', component: 'PageSection' },
];

function shellSource({ template, audience, component }, { withForm = true, roles = 2 } = {}) {
  const appDefinition = {
    audience,
    app: {
      name: 'Memorial',
      locale: 'pt-BR',
      entities: [{ name: 'Record', label: 'Registro', fields: [{ name: 'title', label: 'Título', type: 'text' }] }],
      views: [
        { id: 'directory', type: 'EntityList', entity: 'Record', title: 'Diretório', columns: ['title'] },
        ...(withForm ? [{ id: 'submit', type: 'EntityForm', entity: 'Record', title: 'Enviar', fields: ['title'] }] : []),
      ],
      navigation: [
        { view: 'directory', label: 'Diretório' },
        ...(withForm ? [{ view: 'submit', label: 'Enviar' }] : []),
      ],
      roles: Array.from({ length: roles }, (unused, index) => ({ id: `r${index}`, label: `Perfil ${index}` })),
      sections: [{ viewId: 'directory', type: 'hero', title: 'Herói' }],
    },
  };
  return compileContractApp({
    template,
    appDefinition,
    components: withForm ? [component, 'EntityForm'] : [component],
    projectTitle: 'Memorial',
    audience,
    generationLocale: { locale: 'pt-BR', direction: 'ltr', timeZone: 'America/Sao_Paulo', currency: 'BRL' },
    localizationMessages: {},
  })['client/src/pages/Home.tsx'];
}

test('every shell hands its topology to the batch', () => {
  for (const shell of SHELLS) {
    const lifted = extractShellTopology(extractAppChrome(shellSource(shell)).source);
    assert.ok(lifted.shell, `${shell.label} keeps its topology frozen`);
    assert.match(lifted.source, /<AppShell nav=\{/u, shell.label);
    assert.match(lifted.source, /main=\{<main/u, shell.label);
    assert.match(appShellSource(lifted.shell), /nav: ReactNode; main: ReactNode/u, shell.label);
  }
});

test('every shell hands its chrome over, by whichever route it has one', () => {
  for (const shell of SHELLS) {
    for (const withForm of [true, false]) {
      const source = shellSource(shell, { withForm });
      const chrome = extractAppChrome(source);
      const topology = extractShellTopology(chrome.source);
      assert.ok(
        chrome.header || topology.shell,
        `${shell.label} (withForm=${withForm}) hands the batch neither a header nor a topology`,
      );
      if (!chrome.header) continue;
      assert.ok(chrome.props.length > 0, `${shell.label} handed over a header with no bindings`);
      const file = appChromeSource(chrome.header, chrome.props, chrome.runtimeNames);
      for (const prop of chrome.props) {
        assert.ok(file.includes(`${prop}:`), `${shell.label} passes ${prop} without typing it`);
      }
    }
  }
});

// The operational shell renders a `<header>` too -- a section heading inside its content,
// not the application header, which is an `<aside>` rail it hands over as topology. The
// handover is keyed on the manifest the shell writes beside its own header, so the first
// `<header>` in the file is never what gets lifted. Keyed on the tag instead, this shell
// would hand a batch its content heading and leave the rail frozen.
test('the app header is found by its manifest, never by being the first header', () => {
  const operational = shellSource(SHELLS[0]);

  assert.ok(operational.includes('<header'), 'this shell does contain a header element');
  assert.equal(
    extractAppChrome(operational).header,
    null,
    'and it is not an application header, so nothing may lift it',
  );
  assert.doesNotMatch(
    operational.slice(0, operational.indexOf('<header')),
    /app-chrome props=/u,
    'no manifest stands before it, which is the whole reason it is safe',
  );
});

// A handover that drops what browser QA reads trades a frozen shell for a failing one.
test('the markers survive every handover', () => {
  for (const shell of SHELLS) {
    const source = shellSource(shell);
    const lifted = extractShellTopology(extractAppChrome(source).source);
    for (const marker of ['data-view-id', 'data-view-target']) {
      if (!source.includes(marker)) continue;
      assert.ok(lifted.source.includes(marker), `${shell.label} lost ${marker} in the handover`);
    }
  }
});

// The failure that made this file necessary was silent: no app-chrome.tsx, nothing in the
// lease, no diagnostic -- the batch simply never learned the file could have existed.
test('a shell that cannot hand over says so by leaving its source untouched', () => {
  const unrecognised = 'export default function Home() {\n  return (\n    <div><p>no regions</p></div>\n  );\n}';

  assert.deepEqual(extractAppChrome(unrecognised), { source: unrecognised, header: null });
  assert.deepEqual(extractShellTopology(unrecognised), { source: unrecognised, shell: null });
});
