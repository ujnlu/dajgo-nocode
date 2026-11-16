import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detailRegionRendered,
  verifyPreBrowserInteractionContract,
} from '../packages/shared/scripts/mutation-wiring.mjs';

// The gate asked for "a detail region or a dynamic route" but only accepted a
// <button> whose text said 查看/详情/view/details. A portal that opens a record by
// clicking its card and tracks the selection in state satisfied the sentence and
// failed anyway — twice, identically, because no edit could converge.

const APP = {
  views: [
    { id: 'portal-home', type: 'EntityList', entity: 'Memorial' },
    { id: 'portal-memorial', type: 'EntityDetail', entity: 'Memorial' },
  ],
};

test('a rendered EntityDetail region satisfies the detail requirement', () => {
  const sources = [
    {
      relativePath: 'families/memorial.tsx',
      source: '<section data-view-id="portal-memorial"><h1>{person.name}</h1></section>',
    },
  ];

  assert.equal(detailRegionRendered(APP, sources), true);
});

test('a runtime-bound region counts, as it does for every other contract audit', () => {
  const sources = [
    {
      relativePath: 'Home.tsx',
      source: 'const active = "portal-memorial"; return <div data-view-id={active} />;',
    },
  ];

  assert.equal(detailRegionRendered(APP, sources), true);
});

test('rendering only the list View does not satisfy detail', () => {
  const sources = [
    { relativePath: 'families/home.tsx', source: '<section data-view-id="portal-home" />' },
  ];

  assert.equal(detailRegionRendered(APP, sources), false);
});

test('a card-click portal with no labelled button now passes the gate', () => {
  const interaction = {
    mutationWiring: { create: true, update: true, transition: true, detail: false },
    mutationWiringByEntity: { Memorial: { create: true, update: true, transition: true } },
  };
  // detail:false from the old button/route heuristics; the region carries it now.
  const withRegion = {
    ...interaction,
    mutationWiring: {
      ...interaction.mutationWiring,
      detail: detailRegionRendered(APP, [
        { relativePath: 'x.tsx', source: '<article data-view-id="portal-memorial" />' },
      ]),
    },
  };

  assert.doesNotThrow(() =>
    verifyPreBrowserInteractionContract({ ...APP, actions: [] }, withRegion),
  );
});

test('a contract with no EntityDetail View is unaffected', () => {
  assert.equal(detailRegionRendered({ views: [{ id: 'a', type: 'EntityList' }] }, []), false);
});
