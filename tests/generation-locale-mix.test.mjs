import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  assertLocalizationCoverage,
  assertSingleLanguageContract,
  contractLanguageMix,
  copiedThroughOffLocale,
} from '../packages/shared/scripts/generation-locale.mjs';
import { validateAppPageIntegrity } from '../packages/shared/scripts/validate-app-contract.mjs';

const captureThrow = run => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return assert.fail('the call was expected to throw');
};

// Reconstructed from a recorded release: a Brazilian municipal cemetery portal whose
// hero, search and section copy were Portuguese and whose navigation and persona
// switcher were Chinese. The brief was Chinese, so the locale resolved to zh-CN,
// inferContractLocale found Han and agreed, coverage reported nothing to translate,
// and the Han-leak sweep is skipped for zh -- a page no single reader can read, with
// every gate green.
const MIXED_CONTRACT = {
  app: {
    name: 'Memorial Digital',
    locale: 'zh-CN',
    navigation: [
      { label: '纪念馆检索', view: 'memorial-search' },
      { label: '个人纪念馆', view: 'memorial-detail' },
      { label: '纪念照片画廊', view: 'memorial-gallery' },
      { label: '悼念留言墙', view: 'memorial-tributes' },
    ],
    views: [
      {
        id: 'memorial-home',
        title: 'Preservando histórias. Eternizando memórias.',
        subtitle:
          'Encontre um memorial pelo nome ou número do jazigo e celebre uma vida que continua presente nas lembranças.',
        placeholder: 'Busque por nome ou jazigo abaixo',
      },
      { id: 'memorial-list', title: 'Histórias que permanecem' },
    ],
  },
};

test('a contract split across two languages is a release blocker', () => {
  const failure = captureThrow(() => assertSingleLanguageContract(MIXED_CONTRACT, 'zh-CN'));

  assert.match(failure.message, /^GENERATION_LOCALE_MIXED/u);
  assert.match(failure.message, /zh \(4\)/u, 'the dominant side is counted');
  assert.match(failure.message, /latn \(4\)/u, 'the minority side is counted');
  assert.match(failure.message, /个人纪念馆/u, 'both sides are quoted so the fix is visible');
  assert.match(failure.message, /Busque por nome ou jazigo/u);
  assert.match(
    failure.message,
    /language of the brief is not the language of the product/u,
    'the message must name the cause, not just the split',
  );
});

test('the gate covers zh and ja, the two locales the Han sweep skips', async () => {
  const verifier = await readFile(
    new URL('../packages/shared/scripts/verify-generated-app.mjs', import.meta.url),
    'utf8',
  );
  const localeGate = /export async function verifyGenerationLocale\(root\) \{([\s\S]*?)\n\}/u.exec(verifier)?.[1] ?? '';
  const mixCall = localeGate.indexOf('assertSingleLanguageContract');
  const hanBranch = localeGate.indexOf('const disallowHan');

  assert.ok(mixCall > 0, 'the release gate must run the mix check');
  assert.ok(
    mixCall < hanBranch,
    'running it inside the disallowHan branch would skip the locale that failed',
  );
});

// A brand, a place and a proper noun live in every language's copy. If they counted as
// a second language the gate would fire on every correct app, and a gate that fires on
// everything gets worked around rather than obeyed.
test('a brand and a place name are not a second language', () => {
  const chineseApp = {
    app: {
      name: 'Memorial Digital',
      navigation: [
        { label: '纪念馆检索', view: 'a' },
        { label: '个人纪念馆', view: 'b' },
      ],
      views: [
        { title: '保存故事，让记忆长存。', subtitle: 'CORUMBIARA · RONDÔNIA' },
        { title: '留在人们心里的故事', placeholder: '按姓名或墓位编号搜索' },
      ],
    },
  };

  assert.deepEqual(assertSingleLanguageContract(chineseApp, 'zh-CN'), {
    language: 'zh',
    mixed: false,
  });
});

test('a couple of stray strings stay below the threshold', () => {
  const mostlyChinese = {
    app: {
      navigation: Array.from({ length: 12 }, (unused, index) => ({
        label: `第${index + 1}个业务视图`,
        view: `view-${index}`,
      })),
      views: [{ title: 'Preservando histórias e memórias.' }],
    },
  };

  const mix = contractLanguageMix(mostlyChinese);
  assert.equal(mix.dominant.script, 'zh');
  assert.deepEqual(mix.minority, [], 'one Latin sentence in twelve is not a second language');
});

// The recorded top bar carried the same words twice against two different Views.
test('two navigation entries cannot share one label', () => {
  const failure = captureThrow(() =>
    validateAppPageIntegrity({
      views: [{ id: 'candles', type: 'EntityList' }, { id: 'flowers', type: 'EntityList' }],
      navigation: [
        { label: '蜡烛与鲜花', view: 'candles' },
        { label: '蜡烛与鲜花', view: 'flowers' },
      ],
    }),
  );

  assert.match(failure.message, /Navigation label 蜡烛与鲜花 is declared for both candles and flowers/u);
});

test('one destination declared for several roles is not a collision', () => {
  const result = validateAppPageIntegrity({
    views: [{ id: 'candles', type: 'EntityList' }],
    navigation: [
      { label: '蜡烛与鲜花', view: 'candles', roles: ['visitor'] },
      { label: '蜡烛与鲜花', view: 'candles', roles: ['registrar'] },
    ],
  });

  assert.equal(result.navigation, 2);
});

// `localizationCopiedThrough` named this shape without stopping it: `messages[text] ===
// text` reads as "translated" to a check that only asks "is there a value", and an
// ar-SA build shipped 支付管理 in its navigation because of exactly that -- the pack's
// own Chinese, held as its own Arabic translation. This is the mechanism that tells a
// real skip (支付管理 in a zh-CN product, where it already IS the home script) from the
// one that reached production.
test('a copied-through label in a different script is not a translation', () => {
  const required = ['支付管理', 'Pioneer', 'USD'];
  const messages = { 支付管理: '支付管理', Pioneer: 'Pioneer', USD: 'USD' };

  assert.deepEqual(
    copiedThroughOffLocale(required, messages, 'ar-SA'),
    ['支付管理'],
    'the label reads as Chinese prose in an Arabic product; the brand name and the '
      + 'currency code are the same word in both and are not evidence of anything',
  );
  assert.deepEqual(
    copiedThroughOffLocale(required, messages, 'zh-CN'),
    [],
    'the same label copied through in a zh-CN product is already home',
  );
});

test('assertLocalizationCoverage rejects a translation file that only reads as filled', () => {
  const contract = {
    app: {
      locale: 'zh-CN',
      navigation: [{ label: '支付管理', view: 'payments' }],
    },
  };
  const failure = captureThrow(() =>
    assertLocalizationCoverage(contract, {
      locale: 'ar-SA',
      // Every key has a non-empty value -- the check `missing` alone would pass this.
      messages: { 支付管理: '支付管理' },
    }));

  assert.match(failure.message, /^LOCALIZATION_COVERAGE_COPIED_THROUGH/u);
  assert.match(failure.message, /支付管理/u);
  assert.match(failure.message, /ar-SA/u);
});

test('a proper noun or a unit surviving translation as itself is not rejected', () => {
  const contract = {
    app: {
      locale: 'zh-CN',
      navigation: [{ label: 'Pioneer', view: 'dashboard' }],
    },
  };

  assert.deepEqual(
    assertLocalizationCoverage(contract, { locale: 'ar-SA', messages: { Pioneer: 'Pioneer' } }),
    { required: 1, translated: 1 },
  );
});

test('the localization guidance states which language a product ships in', async () => {
  const guidance = await readFile(
    new URL('../references/generation-localization.md', import.meta.url),
    'utf8',
  );

  assert.match(guidance, /The language of the brief is not the language of the product/u);
  assert.match(guidance, /GENERATION_LOCALE_MIXED/u);
  assert.match(guidance, /Brand names, place names and proper nouns stay in their own script/u);
});
