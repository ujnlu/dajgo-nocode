import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveGenerationLocale } from '../packages/shared/scripts/generation-locale.mjs';

const resolve = prompt => resolveGenerationLocale({ prompt });

// The first domino of a recorded release. The brief was Chinese; the product was the
// municipal cemetery of Corumbiará, Rondônia. Language was matched against
// `[\p{Script=Han}]` before anything else was consulted, so the script the brief was
// typed in decided the product language, and the market fell out of it: zh-CN, market
// CN, CNY, Asia/Shanghai. Every later gate then agreed -- inferContractLocale found
// Han, localization coverage found nothing to translate, and the Han sweep skips zh --
// so Portuguese content under Chinese chrome shipped with everything green.
//
// The market half of that domino stays fixed: the brief names 巴西, so the money and the
// clock are Brazilian. The language half was re-decided in 455905a1 against the 101-brief
// corpus: every one of the 12 briefs the market tier used to decide was a Chinese-written
// request judged into it/de/pt/tr, and each of those blocked scaffold at the localization
// gate ("the pack is written in zh-CN and this product speaks pt-BR"). A brief's own script
// now outranks the market it serves; the market tier only decides for a Latin-script brief,
// where the script cannot name a language. `zh-BR` is the same shape the named-language
// case below already pins.
test('a Chinese brief about a Brazilian municipality speaks Chinese and trades in reais', () => {
  const profile = resolve('帮我做一个巴西 Corumbiará 市政公墓的数字纪念馆门户');

  assert.equal(profile.locale, 'zh-BR');
  assert.equal(profile.market, 'BR');
  assert.equal(profile.currency, 'BRL');
  assert.equal(profile.timeZone, 'America/Sao_Paulo');
  assert.equal(profile.languageSource, 'script', 'the writer decided the language; the market decided the money');
});

test('a Chinese brief with no market signal is still a Chinese product', () => {
  const profile = resolve('帮我做一个纪念馆门户');

  assert.equal(profile.locale, 'zh-CN');
  assert.equal(profile.languageSource, 'script', 'the script is the last resort, not the first');
});

// "Use explicit user choices over inference": naming a language is a request, and it
// outranks the market. Language and market stay separate, the way en-JP does.
test('a named language wins over the market it serves', () => {
  const profile = resolve('做一个巴西公墓门户，界面用中文');

  assert.equal(profile.locale, 'zh-BR');
  assert.equal(profile.market, 'BR');
  assert.equal(profile.currency, 'BRL');
  assert.equal(profile.languageSource, 'named');
});

// An explicit locale fixes the language; the explicit `market` option fixes the market.
// They are separate on purpose -- create-vite-app passes the industry pack's own locale
// in as the explicit one, so letting its region outrank a market the brief names would
// hand the pack authority over who the product is for.
//
// ddedd3ec: an explicit tag that carries a region keeps it. `en-GB` + 巴西 used to compile
// as `en-BR`, and `zh-CN` + 巴西 as `zh-BR` -- tags no vocabulary, formatter or translation
// table has a row for, so the seed-language check, `Intl` and the localization gate all
// read a language they could not name. The market still owns the money and the clock
// (packages/forge/tests/generation-locale-explicit-region.test.mjs pins the same rule, and a
// region-less `pt` is still completed to `pt-BR` there).
test('an explicit locale keeps its own region, and the brief still names the market', () => {
  const profile = resolveGenerationLocale({
    prompt: '帮我做一个巴西市政公墓门户',
    locale: 'en-GB',
  });

  assert.equal(profile.locale, 'en-GB', 'the declared tag is not rewritten by the market');
  assert.equal(profile.market, 'BR');
  assert.equal(profile.currency, 'BRL');
  assert.equal(profile.timeZone, 'America/Sao_Paulo');
  assert.equal(profile.languageSource, 'explicit');
});

test('an explicit market is not overridden by the brief either', () => {
  const profile = resolveGenerationLocale({
    prompt: '帮我做一个巴西市政公墓门户',
    locale: 'en-GB',
    market: 'GB',
  });

  assert.equal(profile.locale, 'en-GB');
  assert.equal(profile.currency, 'GBP');
});

// MARKET_PROFILES has carried these seven since it was written with nothing able to
// name them, so every one of them used to fall back to the market of whichever language
// the brief was typed in.
test('the markets the profiles already priced can now be named', () => {
  const expected = [
    ['a portal for a town hall in Brazil', 'pt-BR', 'BRL'],
    ['eine Terminverwaltung für Deutschland', 'de-DE', 'EUR'],
    ['una tienda para España', 'es-ES', 'EUR'],
    ['un portail pour la France', 'fr-FR', 'EUR'],
    ['un gestionale per Italia', 'it-IT', 'EUR'],
    ['a booking portal for Saudi Arabia', 'ar-SA', 'SAR'],
    ['bir randevu uygulaması, Türkiye için', 'tr-TR', 'TRY'],
  ];

  for (const [prompt, locale, currency] of expected) {
    const profile = resolve(prompt);
    assert.equal(profile.locale, locale, prompt);
    assert.equal(profile.currency, currency, prompt);
  }
});

test('Arabic still resolves right to left', () => {
  assert.equal(resolve('a booking portal for Saudi Arabia').direction, 'rtl');
});

// Japanese prose carries Han. Testing Han before the kana would call every Japanese
// brief Chinese, which is why the script list is ordered rather than a plain map.
test('a Japanese brief is not a Chinese one', () => {
  const profile = resolve('レストラン予約アプリを作ってください');

  assert.equal(profile.locale, 'ja-JP');
  assert.equal(profile.languageSource, 'script');
});

test('naming a language and naming a market are not the same signal', () => {
  assert.equal(resolve('西班牙语的餐厅预约').locale, 'es-ES', 'a language name is not a place');
  assert.equal(resolve('面向西班牙的餐厅预约').market, 'ES', 'a place name is not a language');
});

test('a brief that names nothing is English, as it always was', () => {
  const profile = resolve('a landing page for a bakery');

  assert.equal(profile.locale, 'en-US');
  assert.equal(profile.languageSource, 'default');
});

// The recorded failure this guard exists for: a Chinese prompt whose only mention of
// English is a prohibition -- `不得展示 UUID、实体内部名称或英文系统操作` -- resolved
// `en-US` with `languageSource: named`, and `scaffold` then refused the pack's own
// Chinese labels with `LOCALIZATION_COVERAGE_MISSING: 17:30 | 满 | TAI TING | …`. The
// run recovered by rewriting the prompt and rebuilding the app in a new directory.
test('a language named only to forbid it is not the product language', () => {
  const forbidden = resolve(
    '创建一个面向消费者的餐厅订座应用，上海庭院式晚餐。使用本地化业务措辞，'
    + '不得展示 UUID、实体内部名称或英文系统操作。',
  );
  assert.equal(forbidden.locale, 'zh-CN');
  assert.equal(forbidden.languageSource, 'script');

  // The list between the prohibition and the language word is any length, so the guard
  // reads the clause rather than a fixed window.
  assert.equal(resolve('生成餐厅预约后台，不展示英文系统字段、UUID 和内部字段名。').locale, 'zh-CN');

  // And the affirmative case is untouched: a Chinese brief that asks for an English
  // product still gets one, which is why the named tier outranks the script at all.
  assert.equal(resolve('创建一个餐厅订座应用，界面用英文书写。').locale, 'en-US');
  assert.equal(resolve('创建一个餐厅订座应用，界面用英文书写。').languageSource, 'named');
});

// The other half of the same table, and the review that asked for it. `MARKET_PROFILES`
// held twelve regions -- the twelve the chrome is translated into -- and `inferredMarket`
// reads the region off the *language's* representative tag when the brief named no market.
// Arabic's representative is `ar-SA`, so every Arabic product on earth was priced in Saudi
// riyals. An acceptance review of a delivered Baghdad laboratory console scored it under
// content credibility for exactly that: 「金额能标注 USD/IQD，却普遍显示沙特里亚尔符号」.
test('an Arabic brief that names Iraq is priced in dinars, not riyals', () => {
  const profile = resolve('نظام إدارة مختبر بغداد المركزي للمرضى والفواتير');

  assert.equal(profile.market, 'IQ', 'بغداد names the market as plainly as العراق does');
  assert.equal(profile.currency, 'IQD');
  assert.equal(profile.timeZone, 'Asia/Baghdad');
  assert.equal(profile.locale, 'ar-IQ', 'Arabic, and Iraqi Arabic rather than the language stand-in');
  assert.equal(profile.direction, 'rtl', 'inherited from ar-SA, which is what that profile is for');
});

test('an Arabic brief that names no market is still the language stand-in', () => {
  const profile = resolve('نظام إدارة عيادة صغيرة');

  assert.equal(profile.market, 'SA', 'unchanged: with nothing named, the old answer is the only answer');
  assert.equal(profile.currency, 'SAR');
});

// The same shape one language over. `es-ES` is Spanish's stand-in, so a Mexican product
// was a Spanish one with euros -- and the brief here does not even have to be in Spanish,
// which is the point of reading the market rather than the script.
test('a market names its own currency even when the language would not', () => {
  assert.equal(resolve('Sistema para laboratorio en México').currency, 'MXN');
  assert.equal(resolve('clinic scheduling for a hospital in Egypt').currency, 'EGP');
  assert.equal(resolve('工厂排产系统，越南工厂用').currency, 'VND');
  assert.equal(resolve('retail POS for Singapore').currency, 'SGD');
});

// Prefix collisions, which is the way a country-name list goes wrong. 印度尼西亚 begins
// with 印度, and 葡萄牙语 is a language rather than Portugal -- the negative lookaheads in
// `MARKET_ALIASES` are load-bearing and this is what they are for.
test('a country name that contains another country name is still itself', () => {
  assert.equal(resolve('印度尼西亚的诊所系统').market, 'ID');
  assert.equal(resolve('印度的诊所系统').market, 'IN');
  assert.equal(resolve('一个葡萄牙语的纪念门户').market, 'BR', 'the language, so the language decides');
  assert.equal(resolve('Portugal municipal records portal').market, 'PT');
  assert.equal(resolve('New Mexico county records portal').market, 'US', 'New Mexico is not Mexico');
});

// A market fixes a currency; it does not always fix a language. Switzerland reads in
// several, so it stays out of `MARKET_LANGUAGES` and the brief's own script still decides
// the chrome -- while the money follows the market either way.
test('a multilingual market prices the product without choosing its language', () => {
  const profile = resolve('工时管理系统，瑞士的诊所用');

  assert.equal(profile.market, 'CH');
  assert.equal(profile.currency, 'CHF');
  assert.equal(profile.locale, 'zh-CH', 'the brief is Chinese and nothing said otherwise');
});
