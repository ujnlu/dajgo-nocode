import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HUE_RAMPS,
  PAIRINGS,
  contrastRatio,
  mixColors,
  narrowHues,
  paletteDirection,
  resolveVisualSystem,
  solvePalette,
} from '../scripts/lib/visual-system.mjs';

// The pairs below are the ones the nocode renderer and the vendored primitives
// actually compose, traced through `compile-theme.mjs`'s mapping:
//   --primary            = accent            --primary-foreground = surface
//   --muted              = color-mix(border 30%, surface)
//   --muted-foreground   = color-mix(text 66%, surface)
//   --secondary          = color-mix(accent 10%, surface)
//   --accent             = color-mix(accent 10%, surface)   <- same wash
// and TABLE_HEAD_ROW renders muted-foreground on `bg-muted/50`, a second 50% wash.
function renderedPairs(palette) {
  const { canvas, surface, text, accent, border } = palette;
  const muted = mixColors(border, 30, surface);
  const mutedForeground = mixColors(text, 66, surface);
  return {
    'body-text': [contrastRatio(text, canvas), 4.5],
    'card-text': [contrastRatio(text, surface), 4.5],
    'primary-label': [contrastRatio(surface, accent), 4.5],
    'link-text': [contrastRatio(accent, surface), 4.5],
    'muted-on-surface': [contrastRatio(mutedForeground, surface), 4.5],
    'muted-on-canvas': [contrastRatio(mutedForeground, canvas), 4.5],
    'table-head': [contrastRatio(mutedForeground, mixColors(muted, 50, surface)), 4.5],
    // `bg-muted` at FULL strength, not the 50% wash above it: the record count over every
    // list is `bg-muted` + `text-muted-foreground`, and so is a badge and a hovered row.
    // This pair was absent from this table, so the solver never carried it and it failed
    // on 100% of 960 swept palettes at 4.23-4.35:1 -- shipped on every list page of every
    // product, with a browser measuring 4.27:1 on a real page and every gate green.
    'muted-on-muted': [contrastRatio(mutedForeground, muted), 4.5],
    'secondary-label': [contrastRatio(text, mixColors(accent, 10, surface)), 4.5],
    // `text-primary` on `bg-accent` / `bg-secondary`: the accent read against a
    // ground tinted 10% toward itself, which is stricter than the same accent on
    // the untinted surface two lines up. Chips, badges and selected rows compose
    // exactly this, and the solver satisfied only the looser pair until a browser
    // measured a real chip on a real page at 4.03:1 with `link-text` passing.
    'accent-on-wash': [contrastRatio(accent, mixColors(accent, 10, surface)), 4.5],
    'border-vs-surface': [contrastRatio(border, surface), 1.4],
  };
}

test('every palette the ramps can reach passes every rendered contrast pair', () => {
  // Exhaustive, not sampled: the whole reachable colour space is 30 palettes, so
  // there is no reason to draw seeds and hope each branch was hit. The hardcoded
  // default this replaced also passed all of these, and shipping a regression
  // would be worse than shipping sameness.
  const failures = [];
  for (const audience of ['tob', 'toc']) {
    for (const hue of HUE_RAMPS[audience]) {
      for (const [pair, [value, need]] of Object.entries(renderedPairs(solvePalette(audience, hue)))) {
        if (value < need) failures.push(`${audience} h${hue} ${pair} ${value.toFixed(2)} < ${need}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the same contract always resolves to the same theme', () => {
  const contract = {
    name: 'Rolling Mill Maintenance Console',
    audience: 'tob',
    locale: 'en-US',
    entities: [{ name: 'Asset' }, { name: 'WorkOrder' }],
    views: [{ id: 'asset-list' }, { id: 'work-order-board' }],
  };
  const a = resolveVisualSystem(contract);
  const b = resolveVisualSystem(contract);
  assert.deepEqual(a, b);
  // Editing the payload's own lists is not a restyle -- not a reorder, and not an
  // addition either. The seed used to include entity names and view ids (sorted, so a
  // reorder was already safe); measured over the corpus's 416 contracts, adding a
  // single entity then moved the theme of 100% of them and the accent of 93%. A user
  // who added an `Attachment` entity got a different-coloured product back, which is
  // the opposite of what a theme is for.
  for (const [what, edit] of Object.entries({
    reordered: { entities: [{ name: 'WorkOrder' }, { name: 'Asset' }], views: [{ id: 'work-order-board' }, { id: 'asset-list' }] },
    'one more entity': { entities: [...contract.entities, { name: 'Attachment' }] },
    'one fewer entity': { entities: contract.entities.slice(0, -1) },
    'a renamed view': { views: [{ id: 'asset-overview' }, { id: 'work-order-board' }] },
    'no schema at all': { entities: [], views: [] },
  })) {
    assert.deepEqual(resolveVisualSystem({ ...contract, ...edit }), a,
      `${what} must not repaint the app`);
  }
  // ...whereas the product's own identity is exactly what the theme keys on.
  assert.notDeepEqual(resolveVisualSystem({ ...contract, name: 'Rolling Mill Dispatch' }), a);
  assert.notDeepEqual(resolveVisualSystem({ ...contract, audience: 'toc' }), a);
});

test('different contracts do not all resolve to the same theme', () => {
  // The defect this replaced: one fixed palette on every derived pack in every
  // industry. Distinctness is the whole point, so it is asserted, not assumed.
  const themes = new Set();
  const nouns = ['Order', 'Patient', 'Shipment', 'Invoice', 'Booking', 'Course', 'Asset', 'Permit'];
  for (const audience of ['tob', 'toc']) {
    for (let i = 0; i < 60; i += 1) {
      const resolved = resolveVisualSystem({
        name: `${nouns[i % nouns.length]} ${['Console', 'Portal', 'Hub', 'Studio'][i % 4]} ${i}`,
        audience,
        locale: 'en-US',
        entities: [{ name: nouns[i % nouns.length] }],
        views: [{ id: `view-${i % 7}` }],
      });
      themes.add(JSON.stringify([resolved.colorTokens, resolved.typography, resolved.radius]));
    }
  }
  assert.ok(themes.size >= 60, `only ${themes.size} distinct themes across 120 contracts`);
});

test('audience decides the axes the corpus says it decides', () => {
  const of = audience => resolveVisualSystem({
    name: 'Sample', audience, locale: 'en-US', entities: [{ name: 'Thing' }], views: [{ id: 'list' }],
  });
  // tob is 215/218 compact in the corpus; toc splits, and picking one is a design
  // decision, so the resolver states it rather than reaching a classifier default.
  assert.equal(of('tob').density, 'compact');
  assert.equal(of('toc').density, 'spacious');
  // Anything else, including an absent audience, resolves as a tool rather than
  // throwing: `compile-theme.mjs` throws on a missing visualSystem, and dying here
  // would take down the scaffold over a field the payload never has to declare.
  assert.equal(resolveVisualSystem({ name: 'Sample' }).density, 'compact');
  for (const radius of [of('tob').radius]) assert.ok(['small', 'sharp'].includes(radius));
});

test('a CJK locale gets a role-matched companion in all three stacks', () => {
  // Not just "a CJK font somewhere": `warnOnLopsidedCjkPairing` in
  // `compile-theme.mjs` warns when display and body disagree on real CJK
  // coverage, and a serif display beside a sans companion renders half a headline
  // in the wrong voice as soon as a Han character appears.
  for (let i = 0; i < 40; i += 1) {
    for (const audience of ['tob', 'toc']) {
      const resolved = resolveVisualSystem({
        name: `产品 ${i}`, audience, locale: 'zh-CN', entities: [{ name: `E${i}` }], views: [{ id: `v${i}` }],
      });
      const families = Object.fromEntries(resolved.typography.map(item => [item.role, item.family]));
      assert.match(families.body, /"Noto Sans SC"/u);
      assert.match(families.utility, /"Noto Sans Mono"/u);
      assert.match(
        families.display,
        /Georgia/u.test(families.display) ? /"Noto Serif SC"/u : /"Noto Sans SC"/u,
        `display stack ${families.display} pairs the wrong companion for its own voice`,
      );
    }
  }
});

test('a Latin locale never claims Chinese glyph coverage it did not ask for', () => {
  for (const audience of ['tob', 'toc']) {
    for (let i = 0; i < 40; i += 1) {
      const resolved = resolveVisualSystem({
        name: `Product ${i}`, audience, locale: 'pt-BR', entities: [{ name: `E${i}` }], views: [{ id: `v${i}` }],
      });
      for (const item of resolved.typography) assert.doesNotMatch(item.family, /Noto (?:Sans|Serif) SC|Noto Sans Mono/u);
    }
  }
});

test('every font stack ends in a real system fallback', () => {
  // Google Fonts is loaded with `font-display: swap` and may be slow, blocked or
  // unreachable. Without a named tail the page falls back to the browser default
  // serif, which is not a design decision anybody made.
  for (const audience of ['tob', 'toc']) {
    for (const hue of HUE_RAMPS[audience].keys()) {
      const resolved = resolveVisualSystem({
        name: `Sample ${hue}`, audience, locale: 'en-US', entities: [{ name: 'E' }], views: [{ id: 'v' }],
      });
      for (const item of resolved.typography) {
        assert.match(item.family, /(?:sans-serif|serif|monospace)$/u, `${item.role}: ${item.family}`);
      }
    }
  }
});

test('the shape is exactly what compile-theme requires', () => {
  const resolved = resolveVisualSystem({ name: 'Sample', audience: 'toc', locale: 'en-US' });
  assert.deepEqual(resolved.colorTokens.map(item => item.token), ['canvas', 'surface', 'text', 'accent', 'border']);
  for (const item of resolved.colorTokens) assert.match(item.value, /^#[\da-f]{6}$/u);
  assert.deepEqual(resolved.typography.map(item => item.role), ['display', 'body', 'utility']);
  // `classifyDensity` and `classifyRadius` warn and silently default on anything
  // they do not recognise, so the values are named from their own vocabularies.
  assert.ok(['compact', 'spacious', 'airy'].includes(resolved.density));
  assert.ok(['sharp', 'small', 'medium', 'soft'].includes(resolved.radius));
});

test('the hue ramps carry the corpus lean, and neither collapses to one family', () => {
  const cool = hues => hues.filter(hue => hue >= 140 && hue < 280).length;
  // Measured over the 416 packs: tob accents are 59% cool, toc 29%.
  assert.equal(cool(HUE_RAMPS.tob), 9);
  assert.equal(cool(HUE_RAMPS.toc), 4);
  for (const audience of ['tob', 'toc']) {
    // 60-90 degrees is excluded on purpose: yellow cannot reach 4.5:1 on white
    // while still reading as yellow, so the solve would drag it to olive-brown.
    for (const hue of HUE_RAMPS[audience]) assert.ok(hue < 60 || hue >= 90, `hue ${hue} is in the unreachable band`);
    assert.equal(new Set(HUE_RAMPS[audience]).size, HUE_RAMPS[audience].length);
    assert.equal(new Set(PAIRINGS[audience].map(p => p.display)).size, PAIRINGS[audience].length);
  }
});

// A single-entry `PAIRINGS.tob` satisfies the distinctness assertion above vacuously,
// so the rule that replaced the eight pairs is stated on its own rather than left to
// be inferred from an array length.
test('a console speaks in one typeface and a landing page may speak in two', () => {
  const familiesOf = (audience, locale) => {
    const resolved = resolveVisualSystem({ name: 'Sample Console', audience, locale });
    return Object.fromEntries(resolved.typography.map(item => [item.role, item.family]));
  };
  // Not "display and body happen to match on this seed": tob has one pairing, so every
  // tob product in the library resolves to the same two-line answer.
  for (let i = 0; i < 40; i += 1) {
    const tob = Object.fromEntries(
      resolveVisualSystem({ name: `Console ${i}`, audience: 'tob', locale: 'en-US' })
        .typography.map(item => [item.role, item.family]),
    );
    assert.equal(tob.display, tob.body, `tob ${i} draws a page title in a second typeface`);
    assert.match(tob.display, /^"Geist"/u);
    assert.match(tob.utility, /^"Geist Mono"/u);
  }
  // The CJK companion still rides in every role, and it is the sans one in all three
  // because none of the three is a serif any more.
  const cjk = familiesOf('tob', 'zh-CN');
  assert.match(cjk.display, /"Geist", "Noto Sans SC"/u);
  assert.match(cjk.body, /"Geist", "Noto Sans SC"/u);
  assert.match(cjk.utility, /"Geist Mono", "Noto Sans Mono"/u);
  // toc keeps the split: a hero, section openers and pull quotes give a display face
  // enough surface to read as a choice, which one heading per route does not.
  const twoVoiced = new Set(PAIRINGS.toc.filter(pair => pair.display !== pair.body));
  assert.equal(twoVoiced.size, PAIRINGS.toc.length);
});

// ------------------------------------------------------- a stated palette direction

// Reported from a delivered consumer product. Its brief opens 「温暖的大地色系，衬线标题
// + 无衬线正文，大量真实咖啡照片」 and the roastery shipped in blue: hue 226, chrome and
// buttons, over its own brown photographs. Nothing in the pipeline disagreed because
// nothing in the pipeline could read the sentence -- the accent came from a hash of the
// product's name, which is the right answer only while nobody has said otherwise.
const hueOf = resolved => {
  const hex = resolved.colorTokens.find(token => token.token === 'accent').value;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((h * 60) % 360 + 360) % 360;
};
const COFFEE = { name: '青屿咖啡烘焙工坊', audience: 'toc', locale: 'zh-CN' };

test('a brief that names a palette family is obeyed rather than out-voted by the seed', () => {
  const drawn = hueOf(resolveVisualSystem(COFFEE));
  const earth = hueOf(resolveVisualSystem({ ...COFFEE, brief: '视觉要求：温暖的大地色系，卡片留白充足' }));
  assert.ok(earth >= 20 && earth <= 50, `大地色系 resolved to hue ${earth}, which is not a clay`);
  assert.notEqual(Math.round(drawn), Math.round(earth), 'the stated direction must actually move the draw');

  // Each family lands inside the arc a reader means by the word, at both audiences.
  for (const audience of ['tob', 'toc']) {
    const of = brief => hueOf(resolveVisualSystem({ ...COFFEE, audience, brief }));
    const warm = of('配色用暖色调');
    assert.ok((warm >= 0 && warm <= 60) || warm >= 345, `暖色调 resolved to hue ${warm}`);
    const cool = of('整体冷色调，克制');
    assert.ok(cool >= 150 && cool <= 280, `冷色调 resolved to hue ${cool}`);
  }
  // Neutral names a saturation, not a hue: it must desaturate without seizing the draw.
  const grey = resolveVisualSystem({ ...COFFEE, brief: '极简黑白灰' });
  assert.equal(grey.paletteDirection.chroma, 0.12);
  // Within a degree or two, not exactly: at 12% saturation the accent is nearly grey, and
  // recovering a hue from eight bits per channel at that distance from the axis drifts by
  // about one degree. The claim is that neutral did not re-draw, not that the arithmetic
  // is lossless.
  assert.ok(Math.abs(hueOf(grey) - hueOf(resolveVisualSystem(COFFEE))) <= 3,
    'a neutral brief must keep the seeded undertone, only quiet it');
});

test('earth is a band of hues, not merely a warm one', () => {
  // The first cut of this treated 大地色 as `warm` plus a lower chroma, and the ToC ramp's
  // warm arc then began at 336 -- so the coffee brand resolved to #ad4b72, rose, at
  // exactly the saturation clay would have had. Desaturating the wrong hue is not an
  // earth tone, and a brief cannot be said to have been obeyed because one of its two
  // words was. Every term that reaches this family names a clay, a soil or an ochre.
  for (const brief of ['大地色系', '泥土色', '焦糖色的调子', 'earth tones throughout', 'a terracotta palette', 'ochre and sand']) {
    const direction = paletteDirection(brief);
    assert.equal(direction.family, 'earth', `${brief} must resolve to the earth band`);
    assert.equal(direction.chroma, 0.62, `${brief} must also be quiet`);
    for (const audience of ['tob', 'toc']) {
      const hue = hueOf(resolveVisualSystem({ ...COFFEE, audience, brief }));
      assert.ok(hue >= 20 && hue <= 50, `${brief} at ${audience} resolved to hue ${hue}`);
    }
  }
  // ...whereas a brief that asks only for less colour states an amount and no band, and
  // must quiet the seeded hue rather than replace it.
  for (const brief of ['莫兰迪色系', '低饱和度', 'a muted palette']) {
    const direction = paletteDirection(brief);
    assert.equal(direction.chroma, 0.62, `${brief} asks for less colour`);
    assert.equal(direction.family, undefined, `${brief} names an amount, not a band`);
    const hue = hueOf(resolveVisualSystem({ ...COFFEE, brief }));
    assert.ok(Math.abs(hue - hueOf(resolveVisualSystem(COFFEE))) <= 3,
      `${brief} must keep the drawn hue and only quiet it`);
  }
});

test('a brief that states no direction leaves every number exactly as it was', () => {
  // The safety property the whole feature rests on. `resolveVisualSystem` is called for
  // every pack in the corpus, and a direction that fired on prose would repaint products
  // whose authors said nothing about colour. 温暖 on its own is about service far more
  // often than about paint, so a colour anchor is required in the phrase itself.
  const quiet = [
    '', null, undefined,
    '管理门店库存与订单流转',
    'A booking system for a dental clinic',
    '温暖的服务体验，让每位顾客宾至如归',
    'warm welcome for every guest',
    '要求有强烈的杂志感排版，不要做成后台表格',
  ];
  for (const audience of ['tob', 'toc']) {
    for (const name of ['青屿咖啡烘焙工坊', 'Rolling Mill Console', 'Petal & Pine']) {
      const base = resolveVisualSystem({ name, audience, locale: 'zh-CN' });
      assert.equal(base.paletteDirection, undefined, 'no direction, no key');
      for (const brief of quiet) {
        assert.deepEqual(resolveVisualSystem({ name, audience, locale: 'zh-CN', brief }), base,
          `"${brief}" states no palette direction and must not repaint ${name}`);
      }
    }
  }
  // A brief asking for both has not decided, and the seeded draw beats whichever regex
  // happened to run first.
  assert.equal(paletteDirection('先用冷色调，后来又想要暖色调'), null);
});

test('a direction stated by exclusion is read as the direction, not as its opposite', () => {
  // Read as a bag of words, a rejection is indistinguishable from a request: 不要使用暖色调
  // matched WARM_PATTERN and painted the product the one way it had asked not to be
  // painted. 不要大地色，要冷色 failed differently and just as badly -- it matched both
  // families, tripped the "has not decided" guard, and threw away the one direction the
  // sentence did state. So a clause carrying a negation states nothing, and what the brief
  // asks for is what survives that.
  const turns = [
    ['不要使用暖色调，改用克制蓝色', 'cool'],
    ['不要大地色，要冷色', 'cool'],
    ['避免冷色科技风，用温暖的大地色系', 'earth'],
    ['而不是冷调，我们要暖色', 'warm'],
    ['Do not use warm tones, use a restrained blue palette instead', 'cool'],
    ['Avoid cool tones -- earth tones throughout', 'earth'],
    ['Do not use warm tones. Use a cool palette.', 'cool'],
  ];
  for (const [brief, family] of turns) {
    assert.equal(paletteDirection(brief)?.family, family, `"${brief}" asks for ${family}`);
  }

  // The rejected family must not reach the palette by any other route either. Asserting
  // the parse alone would have passed on a build that narrowed the ramp correctly and
  // then let the discarded half back in through the chroma, so this checks the hue the
  // renderer actually receives.
  for (const audience of ['tob', 'toc']) {
    const hue = hueOf(resolveVisualSystem({ ...COFFEE, audience, brief: '不要使用暖色调，改用克制蓝色' }));
    assert.ok(hue >= 150 && hue <= 280, `a rejected warm brief resolved to hue ${hue} at ${audience}`);
  }

  // Ruling something out is not the same as choosing: a brief that only says what it does
  // not want has stated no direction, and the seed still decides. This is the half that
  // makes the rule safe -- without it, every 不要 in a brief would be read as a request
  // for whatever the negation happened to precede.
  for (const brief of ['Do not use neutral', '不要黑白灰', "don't use a muted palette", '避免大地色']) {
    assert.equal(paletteDirection(brief), null, `"${brief}" rules one out and asks for nothing`);
  }
  for (const audience of ['tob', 'toc']) {
    const base = resolveVisualSystem({ ...COFFEE, audience });
    assert.deepEqual(resolveVisualSystem({ ...COFFEE, audience, brief: 'Do not use neutral' }), base,
      'a brief that only rejects must leave the seeded palette exactly as it was');
  }
});

test('the replacement for a rejected colour may be named in one word', () => {
  // English does not repeat the noun. Having said "a warm palette" once, the sentence that
  // replaces it says "blue" -- and requiring `blue palette` a second time read the whole
  // brief as silence and shipped the seed. The negation is the other half: "not an earthy
  // palette" carries no auxiliary, so `do not` never caught it and the sentence resolved to
  // earth, the one family it had just refused.
  for (const [brief, family] of [
    ['Avoid a warm palette; use blue.', 'cool'],
    ['not an earthy palette, go cool', 'cool'],
    ['Avoid a cool palette; use warm.', 'warm'],
    ['Avoid blue tones; use earth.', 'earth'],
    // The refusal names the family in one word too, and the thing between the two halves
    // is whatever the writer reached for. A first fix read only the semicolon form with the
    // noun spelled out, which is the least likely of these to be typed.
    ['Avoid warm; use blue.', 'cool'],
    ['Avoid warm, use blue.', 'cool'],
    ['Avoid warm. Use blue.', 'cool'],
    ['Avoid a warm palette and use blue.', 'cool'],
    ['not earthy go cool', 'cool'],
    ['不要大地色要冷色', 'cool'],
    // ...and the connective that hangs the replacement off the refusal is scaffolding, not
    // part of either claim. Left on the refusal, "and" was one more word in a clause that
    // has to say nothing but the colour to count as a colour refusal, so the whole brief
    // read as silence -- while the same sentence with the noun spelled out worked.
    ['Avoid warm and use blue.', 'cool'],
    ['Avoid warm but use blue.', 'cool'],
    ['Avoid warm, and use blue.', 'cool'],
    ['不要暖色而用冷色', 'cool'],
    // Two families refused together and one chosen. Reading only the first of them left the
    // second behind as though the clause had been about it.
    ['Avoid warm and cool, use neutral.', 'neutral'],
    ['Do not use warm tones. Use a cool palette.', 'cool'],
  ]) {
    assert.equal(paletteDirection(brief)?.family, family, `"${brief}" asks for ${family}`);
  }
  for (const brief of ['not an earthy palette', 'not earthy', 'Avoid warm']) {
    assert.equal(paletteDirection(brief), null, `"${brief}" refuses without choosing`);
  }
  // A conjunction is not a turn. "and" between two families continues the refusal and rules
  // out both -- and a rule that split on it would have handed this brief the second one.
  // Only a verb of instruction after the colour word starts a replacement, which is also
  // why the `use` inside "Do not use warm tones" cannot end the refusal it belongs to.
  for (const brief of ['Avoid warm and earthy tones', 'Do not use warm or earth tones']) {
    assert.equal(paletteDirection(brief), null, `"${brief}" rules out two families and picks none`);
  }
  assert.equal(paletteDirection('Avoid a warm palette; use blue.').evidence, 'blue',
    'the evidence names the word that decided it');

  // A bare colour word is a figure of speech far more often than it is paint, so it counts
  // only in the company of a rejected *colour*. These are the sentences that keep it honest:
  // the first two name no colour to reject, the third rejects a feature, and the last rejects a
  // manner of speaking rather than a palette.
  for (const brief of [
    'a cool app for teens, ship fast',
    'Keep the tone warm and personal',
    'Do not add a login. Keep the tone warm and personal.',
    'Avoid a slow, distant checkout. Keep it warm.',
  ]) {
    assert.equal(paletteDirection(brief), null, `"${brief}" is not a palette`);
  }
  // The known edge of that rule, asserted rather than left to be rediscovered: a comma
  // inside a noun phrase splits the figure of speech, and "Avoid a cool" on its own is
  // indistinguishable from a refusal of the colour. Telling the two apart needs a lexicon
  // of nouns this file does not have and should not grow, and the cost of being wrong here
  // is a warm palette on a product that asked for a warm voice.
  assert.equal(paletteDirection('Avoid a cool, distant voice. Keep it warm.')?.family, 'warm',
    'a comma inside the noun phrase reads as a colour refusal -- the documented limit');
  // \bnot\b is a whole word: neither of these is a negation.
  assert.equal(paletteDirection('We cannot ship notes yet; use a blue palette.')?.family, 'cool',
    '"cannot" and "notes" must not read as a refusal');
});

test('a replacement that is itself refused replaces nothing', () => {
  // The half after the turn is a claim like any other, and reading it as a replacement
  // merely because it came second is how a brief that ruled out two families got handed the
  // second one. Each of these refuses blue in its own way, and every one of them chose blue.
  for (const brief of [
    'Avoid warm and use no blue.',
    'Avoid warm and use anything but blue.',
    'Do not use warm tones and do not use blue tones.',
    '不要暖色而不要用冷色',
    'Avoid warm; use no blue palette.',
  ]) {
    assert.equal(paletteDirection(brief), null,
      `"${brief}" refuses both families and states neither`);
  }

  // Two of those turn on where the cut falls. A cut may not step over a negation -- the
  // second "do not" governs the `use` after it, so leaving it behind reads that refusal as
  // an instruction -- and it may not land inside one: 不要用 shares its 要 with the negation,
  // so cutting at that verb splits 不要 down the middle and both halves lose the refusal.
  assert.deepEqual(
    ['Do not use warm tones and do not use blue tones.', '不要暖色而不要用冷色']
      .map(brief => paletteDirection(brief)),
    [null, null],
    'the cut goes in front of the second negation, not through it or past it');

  // The local rule is local. A bare "no" is not in `NEGATION_PATTERN` on purpose -- a brief
  // for a no-code product would otherwise refuse everything downstream of the word -- so it
  // is read only where it stands immediately in front of the colour it takes back.
  assert.equal(paletteDirection('no-code tool, use a blue palette')?.family, 'cool',
    'a hyphenated no-code is not a refusal of the palette beside it');
  assert.equal(paletteDirection('Avoid warm; use a warm but muted palette.')?.chroma,
    paletteDirection('Avoid warm; use a muted palette.')?.chroma,
    'a contrastive "but" is not an exclusion -- only the "anything but" idiom is');
});

test('the brief is read as the sequence of instructions it is', () => {
  // A local refusal reaches as far as the next instruction and no further -- not a fixed
  // number of words, which is too wide and too narrow at once. Three words separate the
  // "no" from the colour it takes back in the first of these.
  for (const brief of [
    'Use no hint of a blue palette.',
    'Use a palette without any trace of blue tones.',
    'Use a palette free of blue tones.',
  ]) {
    assert.equal(paletteDirection(brief), null, `"${brief}" refuses the only colour it names`);
  }

  // "nothing but blue" is not a refusal of blue at all -- it asks for nothing else. The
  // pair below differs by one word and must be read in opposite directions, which is why
  // the idiom is matched whole rather than by the "but" inside it.
  assert.equal(paletteDirection('Use nothing but a blue palette.')?.family, 'cool',
    '"nothing but" means only, and asks for the colour it stands in front of');
  assert.equal(paletteDirection('Use anything but a blue palette.'), null,
    '"anything but" means everything except, and refuses it');

  // A brief revises itself. Reading the text as one string and answering with the first
  // match could only ever return the instruction that was taken back.
  assert.equal(paletteDirection('Use no blue palette. Then use a blue palette.')?.family, 'cool',
    'the later instruction is the one that stands');

  // Two refusals in front of one instruction, joined without punctuation. The turn is split
  // as many times as the clause turns, so the neutral at the end is reached rather than
  // buried inside the second refusal.
  assert.equal(
    paletteDirection('Do not use warm tones and do not use blue tones but use a neutral palette.')
      ?.family, 'neutral', 'the instruction behind two refusals is still an instruction');
  for (const brief of ['不要用暖色也不要用冷色而要用中性色', '不要暖色也不要冷色，要中性色']) {
    assert.equal(paletteDirection(brief)?.family, 'neutral', `"${brief}" ends on 中性色`);
  }

  // Sequence is not permission to decide a brief that never decided. Both of these still
  // fall back to the seed rather than letting recency break the tie.
  assert.equal(paletteDirection('先用冷色调，后来又想要暖色调'), null,
    'a brief that names both families in sequence has still not chosen');
  // And the local rule stays local: a hyphenated no-code refuses nothing.
  assert.equal(paletteDirection('no-code tool, use a blue palette')?.family, 'cool',
    'no-code is not a refusal of the palette in the next clause');
});

test('a bare family word is a direction only where it is naming paint', () => {
  // Splitting at an instruction verb hands back whatever followed it, and "choose", "pick"
  // and "keep" introduce a clause about the product at least as often as one about colour.
  // A colour word standing in front of a noun is doing that noun's work, not the palette's.
  assert.equal(
    paletteDirection('Do not use warm tones and do not use blue tones in a meal app where diners choose warm meals.'),
    null, 'the warm in "warm meals" is a dish, not a palette');
  for (const brief of [
    'Avoid a cool palette; customers pick neutral answers',
    'Avoid a cool voice; keep the service warm and personal',
    'customers pick neutral answers',
    'keep the service warm and personal',
  ]) {
    assert.equal(paletteDirection(brief)?.family, undefined,
      `"${brief}" names no palette`);
  }

  // The test is what follows the colour, not how long the clause is: more colour talk keeps
  // it a direction, and this must survive the rule above.
  assert.equal(paletteDirection('Avoid warm; use a warm but muted palette.')?.family, 'warm',
    '"warm but muted palette" is still about paint all the way to the end');
  assert.equal(paletteDirection('Avoid a warm palette; use blue.')?.family, 'cool',
    'the short instructions the rule exists to admit still read');

  // Failing that test is silence, never a refusal: a sentence that happens to contain a
  // colour word must not cancel the palette the brief asked for in the sentence before.
  assert.equal(paletteDirection('Use a warm palette. Diners choose warm meals.')?.family, 'warm',
    'a business sentence does not revoke the instruction above it');
});

test('a brief may take back a colour it asked for', () => {
  // A revocation is an event, not a gap. Read as "what did each clause ask for", the second
  // sentence here says nothing about blue and the first one stands; read as a stream, it
  // withdraws it.
  assert.equal(paletteDirection('Use a blue palette. Then use no blue palette.'), null,
    'the brief withdrew the only direction it gave');
  assert.equal(
    paletteDirection('Use blue tones. Then use no blue. Finally use a warm palette.')?.family,
    'warm', 'a withdrawn cool does not contradict the warm that replaced it');

  // A colour is taken back by the words that take it back, and those put something other
  // than a verb in front of it -- which is where the grammar looks for its evidence that a
  // bare word is paint. Reading that grammar first threw these away as failed *requests*
  // and left the palette standing, so the brief got the opposite of what it asked.
  for (const brief of [
    'Use a blue palette. Then use anything but blue.',
    'Use a blue palette. Continue without blue.',
    'Use a blue palette. Use no hint of blue.',
    'Use a warm palette. Avoid any trace of warm.',
  ]) {
    assert.equal(paletteDirection(brief), null, `the brief withdrew its colour: ${brief}`);
  }

  // The tail still has to say the withdrawal was about colour, which is the whole of what
  // keeps prose from revoking a palette the brief really asked for.
  assert.equal(
    paletteDirection('Use a warm palette. Do not keep the service warm and personal.')?.family,
    'warm', 'a refusal of prose is still not a refusal of the palette');

  // Which is a different thing from asking for both and never choosing. That still falls
  // back to the seed, and recency does not get to break the tie.
  assert.equal(paletteDirection('先用冷色调，后来又想要暖色调'), null,
    'two live directions are a brief that has not decided');
});

test('a family word only counts where the brief says it is naming paint', () => {
  // Three ways a brief may name a colour, and the grammar recognises exactly these. Two of
  // them carry their own evidence: a colour noun standing right behind the word, or the job
  // the colour is being given. Neither needs anything else in the brief to prove it.
  assert.equal(paletteDirection('Use blue for primary buttons.')?.family, 'cool',
    'a stated purpose is a colour instruction on its own');
  assert.equal(paletteDirection('Blue accents throughout.')?.family, 'cool',
    'a colour noun behind the word is a colour instruction on its own');
  assert.equal(paletteDirection('Keep blue for links.')?.family, 'cool',
    'verb, family and the job it does');

  // The target may be named the way a product names it, through the surface it sits on.
  for (const brief of [
    'Use blue for the page background.',
    'Use blue for the app background.',
    'Use blue for the screen background.',
    'Use blue for page headings.',
    'Use blue for the Next button.',
  ]) {
    assert.equal(paletteDirection(brief)?.family, 'cool', `a named target: ${brief}`);
  }

  // An exclusive lead is the third self-evidencing ground: it asserts the colour and rules
  // out every other one at once, so it needs no refusal elsewhere to arm it. Without this
  // the one-word form answered differently from the phrase, which no reader would expect.
  assert.equal(paletteDirection('Use nothing but blue.')?.family, 'cool',
    'the same answer as "nothing but a blue palette"');
  assert.equal(paletteDirection('Use only blue.')?.family, 'cool', 'only is exclusive too');
  assert.equal(paletteDirection('Use only warm meals'), null,
    'the same construction over a noun the palette has no say in');
  assert.equal(paletteDirection('Use anything but a blue palette.'), null,
    'and the idiom that looks like it and means the opposite is untouched');

  // But only where the purpose is somewhere paint actually goes. An audience and a reason
  // follow "for" just as readily as a target does, and they follow a figure of speech more
  // readily still -- which is what "cool for teens" is. Admitting any `for` at all made the
  // purpose tail the widest of the three grounds instead of the most explicit.
  for (const brief of [
    'Make app cool for teens',
    'Keep it warm for customers',
    'Keep answers neutral for compliance',
  ]) {
    assert.equal(paletteDirection(brief), null, `a beneficiary is not a target: ${brief}`);
  }

  // The third is the short instruction -- verb, family, nothing else -- and it is the one
  // that cannot tell itself apart from a figure of speech, so it stays gated on the brief
  // having actually refused a colour. These two sentences differ in nothing else.
  assert.equal(paletteDirection('Avoid a cool, distant voice. Keep it warm.')?.family, 'warm',
    'a colour was refused, so the short instruction is read as a colour');
  assert.equal(paletteDirection('Avoid a slow, distant checkout. Keep it warm.'), null,
    'a feature was refused, so the same sentence is still about hospitality');

  // Several of those verbs reach the colour through a particle rather than taking it
  // directly, and the sentence is the same instruction either way.
  for (const [brief, want] of [
    ['Avoid cool; switch to warm', 'warm'],
    ['Avoid warm; opt for blue', 'cool'],
    ['Avoid warm; stick with blue', 'cool'],
    ['Avoid warm; stick to blue', 'cool'],
    ['Avoid warm; go with blue', 'cool'],
    ['Avoid cool next switch to warm', 'warm'],
  ]) {
    assert.equal(paletteDirection(brief)?.family, want, `a verb and its particle: ${brief}`);
  }

  // Each verb brings its own particle. Read as "verb plus any preposition" this would admit
  // "ask for blue", and would make `for` an instruction lead as well as a purpose tail --
  // two doors onto the construction the round above deliberately narrowed to a whitelist.
  assert.equal(paletteDirection('Avoid warm; ask for blue'), null, 'for is not free-standing');
  assert.equal(paletteDirection('Avoid warm; go to blue'), null, 'go takes with, not to');

  // And a particle proves nothing on its own: what follows the family word still has to be
  // the end of the instruction rather than the noun the sentence was actually about.
  assert.equal(paletteDirection('Avoid cool; customers go with warm meals'), null,
    'a preference between meals');
  assert.equal(paletteDirection('Avoid cool; switch to warm greetings'), null,
    'a change of manner');
  assert.equal(paletteDirection('Switch to warm'), null,
    'and with no colour refused anywhere, the short form stays shut');

  // Everything else is prose, and prose must neither state a family nor take one away. The
  // second half of each of these is the exact shape a colour instruction has -- a verb, a
  // family word -- and the noun behind it is the whole of what makes it not one.
  for (const [brief, why] of [
    ['Avoid a blue palette. Do not keep the service warm and personal.', 'a manner of service'],
    ['Avoid a warm palette; we ship cool copy.', 'a register of writing'],
    ['Avoid a warm palette; customers read neutral survey answers.', 'an absence of opinion'],
  ]) {
    assert.equal(paletteDirection(brief), null, `${why} is not a palette: ${brief}`);
  }

  // And the same words must not revoke a family the brief really did ask for. This is the
  // asymmetry the grammar exists to hold: a wrong reading that paints the product and a
  // wrong reading that quietly drops the direction are both wrong, and only gating the
  // positive side left the refusal side reading "warm and personal" as a colour it lost.
  assert.equal(
    paletteDirection('Use a warm palette. Do not keep the service warm and personal.')?.family,
    'warm', 'a refusal of prose is not a refusal of the palette');
  assert.equal(paletteDirection('Use a cool palette. Avoid shipping cool copy.')?.family, 'cool',
    'a refusal of prose is not a refusal of the palette');
  assert.equal(
    paletteDirection('Use a neutral palette. Never read neutral survey answers.')?.family,
    'neutral', 'a refusal of prose is not a refusal of the palette');
});

test('instructions are folded in the order they were written, not in the order they matched', () => {
  // One clause, no punctuation, three instructions. Read as a bag of matches this says
  // "blue" twice and "warm" once and the answer depends on which regex ran first; read in
  // order it is a direction, its withdrawal, and its replacement.
  assert.equal(paletteDirection('Use blue then no blue'), null,
    'the later refusal answers the earlier request in the same clause');
  assert.equal(paletteDirection('Use blue then no blue finally warm')?.family, 'warm',
    'and the instruction after that one answers the refusal');

  // "next" is the one sequencer that is also an ordinary word in front of a noun, so it
  // introduces an instruction only where a directive verb follows it. Both halves matter:
  // splitting on the Next button breaks the purpose tail that names it, and not splitting
  // here leaves "warm" in front of business prose, where the grammar reads nothing at all.
  assert.equal(paletteDirection('Use blue for the Next button.')?.family, 'cool',
    'a button named Next is not a new instruction');
  assert.equal(paletteDirection('Avoid cool use warm next make it accessible')?.family, 'warm',
    'and a directive verb behind it still starts one');

  // The gate on the short-instruction form is unchanged by any of this: a brief that never
  // rejects a colour never gets one out of a bare word, however the clause is sequenced.
  assert.equal(paletteDirection('Use blue then keep blue'), null,
    'nothing was refused, so nothing arms the bare reading');
});

test('a stated direction never costs the palette its legibility', () => {
  // The solve is what guarantees contrast, and narrowing the ramp changes which hues it
  // runs on. Every family, at every audience, on every candidate hue that survives the
  // narrowing -- the same four pairs the renderer really composes.
  for (const audience of ['tob', 'toc']) {
    // `null` twice on purpose: the undirected draw at full chroma, and the amount-only
    // brief, which is the whole ramp at 62%.
    for (const [family, chroma] of [
      ['warm', 1], ['earth', 0.62], ['cool', 1], ['neutral', 0.12], [null, 1], [null, 0.62],
    ]) {
      const candidates = narrowHues(HUE_RAMPS[audience], family);
      assert.ok(candidates.length > 0, `${family} at ${audience} must leave something to draw`);
      for (const hue of candidates) {
        const palette = solvePalette(audience, hue, chroma);
        for (const [fg, bg] of [
          [palette.text, palette.canvas], [palette.text, palette.surface],
          [palette.accent, palette.surface], [palette.surface, palette.accent],
        ]) {
          assert.ok(contrastRatio(fg, bg) >= 4.5,
            `${family}/${audience}/${hue}: ${fg} on ${bg} is ${contrastRatio(fg, bg).toFixed(2)}:1`);
        }
      }
    }
  }
  // An arc that catches no ramp entry falls back to the whole ramp, never to an empty draw.
  assert.deepEqual(narrowHues(HUE_RAMPS.tob, 'nonsense'), HUE_RAMPS.tob);
  assert.deepEqual(narrowHues([200, 210], 'earth'), [200, 210]);
});
