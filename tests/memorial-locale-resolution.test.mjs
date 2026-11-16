import assert from 'node:assert/strict';
import test from 'node:test';

import { createSelectionDraft } from '../packages/shared/scripts/selection-draft.mjs';

// The real transcript this locks in: a Chinese-language request for a Portuguese-
// speaking memorial site ("Memorial Digital"). `forge derive` authored the pack's
// entities and labels in Portuguese, but its payload never set `locale`, so the
// pack's own `app.locale` (set from the earlier brief step, itself resolved from the
// request's Chinese text) came out `zh-CN` too -- and `bootstrap-selection.mjs`
// re-derived the scaffold's language independently from the same raw prompt text,
// landing on `zh-CN` a second time. Chinese hero copy rendered above a fully-
// Portuguese nav bar. Once an author *does* declare the pack's own language --
// through `derive`'s now-documented `locale` field, or a pack authored some other
// way -- this is the resolver that has to let it win.
function resolution(overrides = {}) {
  return {
    audience: 'tob',
    selectedIndustryPacks: { tob: 'tob/memorial-digital' },
    generationLocale: {
      locale: 'zh-CN',
      market: 'CN',
      currency: 'CNY',
      timeZone: 'Asia/Shanghai',
      direction: 'ltr',
      source: 'prompt',
      ...overrides,
    },
  };
}

test('a local pack\'s own declared locale outranks the prompt-derived one', () => {
  const selection = createSelectionDraft({
    prompt: '帮我做一个纪念馆网站',
    requirementSource: 'requirements/user-prompt.md',
    resolution: resolution(),
    audience: 'tob',
    projectName: 'memorial-digital',
    contract: { app: { locale: 'pt-BR' } },
    localPackLocale: 'pt-BR',
  });
  assert.equal(selection.generationLocale.locale, 'pt-BR');
  assert.equal(selection.localization.locale, 'pt-BR');
  // The market/currency/timeZone follow the *new* locale's own region (Brazil), not
  // the old zh-CN resolution's China fallback -- the prompt names no market of its
  // own, so re-resolving from the same prompt text with pt-BR explicit lands on
  // pt-BR's own defaults rather than carrying China's forward onto a Brazilian
  // product.
  assert.equal(selection.generationLocale.market, 'BR');
  assert.equal(selection.generationLocale.currency, 'BRL');
  assert.equal(selection.generationLocale.timeZone, 'America/Sao_Paulo');
});

test('a market the prompt names explicitly survives the local-pack locale override', () => {
  // If the request itself says where this ships ("目标市场巴西"), that signal comes
  // from the same `prompt` text `resolveGenerationLocale` is re-run against, so it is
  // not lost just because the language is also being corrected.
  const selection = createSelectionDraft({
    prompt: '帮我做一个纪念馆网站，目标市场巴西',
    requirementSource: 'requirements/user-prompt.md',
    resolution: resolution(),
    audience: 'tob',
    projectName: 'memorial-digital',
    contract: { app: { locale: 'pt-BR' } },
    localPackLocale: 'pt-BR',
  });
  assert.equal(selection.generationLocale.locale, 'pt-BR');
  assert.equal(selection.generationLocale.market, 'BR');
});

test('no localPackLocale means the prompt-derived locale is untouched', () => {
  // This is the path every shipped catalogue pack takes: `bootstrap-selection.mjs`
  // only ever passes `localPackLocale` for a pack it resolved from `--local-pack`,
  // never for one it read out of `IndustryPacks/`. 134+ of 416 shipped packs declare
  // their own `app.locale` for the language *they* were authored in, which is not
  // the same question as what language this particular request asked for -- letting
  // it win here would silently defeat the translation pass that exists for exactly
  // that mismatch.
  const selection = createSelectionDraft({
    prompt: '帮我做一个纪念馆网站',
    requirementSource: 'requirements/user-prompt.md',
    resolution: resolution(),
    audience: 'tob',
    projectName: 'memorial-digital',
    contract: { app: { locale: 'pt-BR' } },
  });
  assert.equal(selection.generationLocale.locale, 'zh-CN');
  assert.equal(selection.localization.locale, 'zh-CN');
});

test('a localPackLocale equal to the resolved one changes nothing observable', () => {
  const selection = createSelectionDraft({
    prompt: '帮我做一个纪念馆网站',
    requirementSource: 'requirements/user-prompt.md',
    resolution: resolution(),
    audience: 'tob',
    projectName: 'memorial-digital',
    contract: { app: { locale: 'zh-CN' } },
    localPackLocale: 'zh-CN',
  });
  assert.equal(selection.generationLocale.locale, 'zh-CN');
  assert.equal(selection.generationLocale.currency, 'CNY');
});
