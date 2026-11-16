// `resolveGenerationLocale` (packages/shared/scripts/generation-locale.mjs) reads
// the request's own prose, never the domain it describes -- by design, see that file's
// own comment on `NAMED_LANGUAGE_ALIASES` and `MARKET_ALIASES`. A request written in
// Chinese about a Brazilian municipal cemetery, whose own `derive --stdin` payload the
// author wrote in Portuguese labels, resolved `zh-CN` from the prompt's own script
// alone (`languageSource: 'script'`, its weakest tier) because the prompt named neither
// a language nor a market in words the alias lists recognise. Nothing downstream ever
// compared the resolved locale against the labels actually written, so the mismatch
// shipped silently: `app.locale: 'zh-CN'` over an entirely Portuguese-labeled contract.
//
// This does not second-guess the resolver or try to infer the "right" locale from the
// labels -- that is the same per-string guessing `inferContractLocale` moved away from
// (see `declaredLocale`'s own comment: one Japanese dish name on a Chinese menu read
// the whole contract as Japanese). It only says the two disagree, while the payload
// authoring it is still the thing in front of whoever is looking.
//
// It used to say so as `WARNING_LOCALE_MISMATCH`, and a report is a thing a run can be
// written past. The same portal shipped anyway and came back from acceptance as a content
// credibility finding -- 「面向巴西公墓的公共产品完全使用中文」 -- with the warning sitting
// in the run's own report, correct, all along. So it refuses now. Calibrated over the 417
// published packs with the same two thresholds the detector uses: 298 have labels that
// read as Han, 30 as Latin, and 89 have no dominant script at all -- the last group is the
// gate's noise floor, where it returns null and says nothing. The escape hatch is one key
// (`payload.locale`), and declaring it makes `localeSource` explicit, which returns on the
// detector's first line.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-derive-locale-'));

async function withBrief(appRoot, generationLocale) {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale } }),
  );
}

const memorialPayload = {
  name: 'Memorial Digital',
  entities: [
    {
      name: 'MemorialDeceased',
      label: 'Falecido',
      fields: [
        { name: 'fullName', label: 'Nome completo', type: 'text' },
        { name: 'graveNumber', label: 'Número do jazigo', type: 'text' },
        {
          name: 'status', label: 'Status', type: 'status',
          options: [{ value: 'Rascunho' }, { value: 'Publicado' }, { value: 'Arquivado' }],
        },
      ],
    },
  ],
};

test('a Chinese-scripted request resolving over Portuguese-authored labels is refused', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'script' });

  await assert.rejects(
    deriveDomain(appRoot, memorialPayload, { prompt: '为巴西一座市政公墓做一个纪念网站' }),
    error => {
      assert.match(error.message, /^DERIVE_INVALID/u);
      assert.match(error.message, /zh-CN/u, 'says which locale it resolved');
      assert.match(error.message, /Latin/u, 'and which script the labels read as');
      assert.match(error.message, /Nome completo|Falecido/u, 'quoting the labels themselves');
      assert.match(error.message, /"locale"/u, 'and naming the one key that answers it');
      return true;
    },
  );
});

// The refusal has to be answerable, and this is the answer it names: one key, and the
// detector returns on its first line because `localeSource` is then `explicit`. A gate
// whose only remedy is "author a different product" is a dead end, not a gate.
test('declaring the locale the labels are written in is the way through', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'script' });

  const result = await deriveDomain(
    appRoot,
    { ...memorialPayload, locale: 'pt-BR' },
    { prompt: '为巴西一座市政公墓做一个纪念网站' },
  );

  assert.equal(result.locale, 'pt-BR', 'and the product speaks the language its labels are in');
});

// The noise floor, measured rather than asserted: 89 of the 417 published packs have no
// dominant label script, and the detector says nothing about any of them. A payload with
// too few scripted characters to judge is one of those.
test('a payload too small to have a dominant script is not refused', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'script' });

  const result = await deriveDomain(
    appRoot,
    { name: 'X', entities: [{ name: 'Item', label: 'Ab', fields: [{ name: 'n', label: 'Cd', type: 'text' }] }] },
    { prompt: 'Ab Cd' },
  );

  assert.equal(result.locale, 'zh-CN', 'unjudgeable is not the same as wrong');
});

test('a locale the request actually named is not relitigated, even if it disagrees', async () => {
  const appRoot = await root();
  // `languageSource: 'named'` — the request said "葡萄牙语" or similar in so many words,
  // a declared choice rather than the prose's own script winning by default.
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'named' });

  const result = await deriveDomain(appRoot, memorialPayload, { prompt: '给巴西公墓做网站，界面用中文' });
  assert.equal(result.WARNING_LOCALE_MISMATCH, undefined);
});

test('a payload that declares its own locale explicitly is not relitigated either', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'script' });

  const result = await deriveDomain(appRoot, { ...memorialPayload, locale: 'pt-BR' }, { prompt: '为巴西公墓做网站' });
  assert.equal(result.locale, 'pt-BR');
  assert.equal(result.WARNING_LOCALE_MISMATCH, undefined);
});

test('matching script never fires, whichever tier resolved it', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'script' });

  const result = await deriveDomain(appRoot, {
    name: '合同管理',
    entities: [{
      name: 'Contract',
      label: '合同',
      fields: [
        { name: 'title', label: '标题', type: 'text' },
        { name: 'amount', label: '金额', type: 'number' },
        { name: 'status', label: '状态', type: 'status', options: [{ value: '草稿' }, { value: '已签署' }] },
      ],
    }],
  }, { prompt: '合同管理系统' });
  assert.equal(result.WARNING_LOCALE_MISMATCH, undefined);
});

test('too few labelled characters to judge stays silent, the same guard as the sniffer it replaces', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'script' });

  // One short Portuguese label is exactly the "one borrowed word" shape that made
  // per-string sniffing unreliable — too small a sample to convict the whole payload.
  const result = await deriveDomain(appRoot, {
    name: '小型工具',
    entities: [{
      name: 'Item',
      label: 'Item',
      fields: [{ name: 'name', label: '名称', type: 'text' }],
    }],
  }, { prompt: '一个小工具' });
  assert.equal(result.WARNING_LOCALE_MISMATCH, undefined);
});

test('no brief on disk (derive run standalone) never throws, and warns nothing', async () => {
  const appRoot = await root();
  const result = await deriveDomain(appRoot, memorialPayload, { prompt: 'anything' });
  assert.equal(result.WARNING_LOCALE_MISMATCH, undefined);
});

// The default `visualSystem` a derived pack gets when its own payload names none (see
// `derive-domain.mjs`'s own comment beside it) named `"Noto Sans SC"` on both `display`
// and `body`, and `"Noto Sans Mono"` on `utility`, unconditionally — a claim of Chinese
// glyph support the "neutral, carries no industry claim" comment right above it did not
// intend. The real `toc/memorial-digital` pack on disk (no `locale` resolved at all —
// the "Corumbiará" gazetteer gap this session's other memory already tracks) carried
// it into a Portuguese cemetery site's stylesheet, and a page-authoring run reading
// that stack back wrote nav chrome in Chinese over Portuguese content.
test('the fallback visualSystem does not claim CJK glyph support for a non-Chinese-resolved pack', async () => {
  const appRoot = await root();
  // No brief.json at all — the same "locale never resolved" shape the real memorial
  // pack was found in, not merely a non-zh-CN locale.
  const result = await deriveDomain(appRoot, memorialPayload, { prompt: 'a Brazilian cemetery memorial site' });
  const visual = JSON.parse(
    await (await import('node:fs/promises')).readFile(
      path.join(result.packDir, 'visual-recommendation.json'), 'utf8',
    ),
  );
  const families = Object.fromEntries(
    visual.visualSystem.typography.map(item => [item.role, item.family]),
  );
  assert.doesNotMatch(families.display, /Noto Sans SC/u);
  assert.doesNotMatch(families.body, /Noto Sans SC/u);
  assert.doesNotMatch(families.utility, /Noto Sans Mono/u);
});

test('the fallback visualSystem still pairs a CJK companion when the pack genuinely resolved to zh-CN', async () => {
  const appRoot = await root();
  await withBrief(appRoot, { locale: 'zh-CN', currency: 'CNY', languageSource: 'named' });
  const result = await deriveDomain(appRoot, {
    name: '合同管理',
    entities: [{
      name: 'Contract',
      label: '合同',
      fields: [{ name: 'title', label: '标题', type: 'text' }],
    }],
  }, { prompt: '合同管理系统，界面用中文' });
  const visual = JSON.parse(
    await (await import('node:fs/promises')).readFile(
      path.join(result.packDir, 'visual-recommendation.json'), 'utf8',
    ),
  );
  const families = Object.fromEntries(
    visual.visualSystem.typography.map(item => [item.role, item.family]),
  );
  // Every role carries a CJK companion, and the companion matches the role's own
  // voice: a serif display pairs with Noto Serif SC, not Noto Sans SC. Asserting
  // the literal `Noto Sans SC` here would have demanded exactly the lopsided
  // pairing `warnOnLopsidedCjkPairing` exists to reject, and would fail whenever
  // the resolver draws one of its serif display faces.
  assert.match(families.display, /"Noto (?:Sans|Serif) SC"/u);
  assert.match(families.body, /"Noto Sans SC"/u);
  assert.match(families.utility, /"Noto Sans Mono"/u);
  const serifDisplay = /Georgia/u.test(families.display);
  assert.match(families.display, serifDisplay ? /"Noto Serif SC"/u : /"Noto Sans SC"/u);
});
