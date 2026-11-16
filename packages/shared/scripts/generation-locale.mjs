const LOCALE_PROFILES = {
  'ar-SA': { market: 'SA', currency: 'SAR', timeZone: 'Asia/Riyadh', direction: 'rtl' },
  'de-DE': { market: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', direction: 'ltr' },
  'en-GB': { market: 'GB', currency: 'GBP', timeZone: 'Europe/London', direction: 'ltr' },
  'en-US': { market: 'US', currency: 'USD', timeZone: 'America/New_York', direction: 'ltr' },
  'es-ES': { market: 'ES', currency: 'EUR', timeZone: 'Europe/Madrid', direction: 'ltr' },
  'fr-FR': { market: 'FR', currency: 'EUR', timeZone: 'Europe/Paris', direction: 'ltr' },
  'it-IT': { market: 'IT', currency: 'EUR', timeZone: 'Europe/Rome', direction: 'ltr' },
  'ja-JP': { market: 'JP', currency: 'JPY', timeZone: 'Asia/Tokyo', direction: 'ltr' },
  'ko-KR': { market: 'KR', currency: 'KRW', timeZone: 'Asia/Seoul', direction: 'ltr' },
  'pt-BR': { market: 'BR', currency: 'BRL', timeZone: 'America/Sao_Paulo', direction: 'ltr' },
  'tr-TR': { market: 'TR', currency: 'TRY', timeZone: 'Europe/Istanbul', direction: 'ltr' },
  'zh-CN': { market: 'CN', currency: 'CNY', timeZone: 'Asia/Shanghai', direction: 'ltr' },
};

// Naming a language is a request. Writing in one is not.
//
// These two used to be the same list, matched in one pass, with `[\p{Script=Han}]`
// sitting in front of every other signal -- so the script the brief happened to be
// typed in outranked everything known about who the product serves. A recorded release
// took a Chinese brief for the municipal cemetery of Corumbiará, Rondônia and resolved
// it to zh-CN with market CN: from there inferContractLocale agreed, localization
// coverage found nothing to translate, and the Han sweep skips zh -- so a Portuguese
// product framed in Chinese passed every gate that exists to catch exactly that.
//
// A named language is an explicit choice and still wins. A market the brief names is
// evidence about the reader, and outranks the script the writer used. The script is the
// last resort it always should have been.
const NAMED_LANGUAGE_ALIASES = [
  ['ja-JP', /\bjapanese\b|日本語|日语/iu],
  ['ko-KR', /\bkorean\b|한국어|韩语/iu],
  ['ar-SA', /\barabic\b|العربية|阿拉伯语/iu],
  ['zh-CN', /\bchinese\b|中文|汉语/iu],
  ['de-DE', /\b(?:german|deutsch)\b|德语/iu],
  ['fr-FR', /\b(?:french|français)\b|法语/iu],
  ['es-ES', /\b(?:spanish|español)\b|西班牙语/iu],
  ['it-IT', /\b(?:italian|italiano)\b|意大利语/iu],
  ['pt-BR', /\b(?:portuguese|português)\b|葡萄牙语|葡语/iu],
  ['tr-TR', /\b(?:turkish|türkçe)\b|土耳其语/iu],
  ['en-GB', /\bbritish english\b|英式英语/iu],
  ['en-US', /\b(?:english|american english)\b|英语|英文/iu],
];

// A named language in a *prohibition* is not a choice of language.
//
// `英文` matches the en-US alias, and a recorded Chinese prompt used it exactly twice:
// `不得展示英文系统字段` and `不展示 UUID、英文系统操作`. Both are the writer saying the
// product must NOT speak English, and both made `languageFor` return en-US with
// `source: named` -- outranking the Han script the other 800 characters were written in.
// The scaffold then refused the pack's own Chinese labels
// (`LOCALIZATION_COVERAGE_MISSING: 17:30 | 满 | TAI TING | 一方菜庭…`), and the run
// recovered by rewriting the prompt and starting the app over in a new directory.
//
// Only the negation is stripped, never the script: a Chinese prompt that genuinely asks
// for an English product (`界面用英文`) still resolves en-US, which is the whole reason
// the named tier outranks the script tier.
const LANGUAGE_PROHIBITION = /不得|不要|不能|不可|不准|不展示|不出现|不使用|禁止|避免|杜绝|勿|无需|不需要|非|\b(?:no|not|non|never|avoid|without|except|instead of)\b/iu;
const CLAUSE_END = /[。；;.!?\n]/u;

// Every language the brief names, not just the winner.
//
// `languageFor` needs one locale and takes the first, which is correct for choosing what
// the product speaks. But a bilingual request names two -- `系统需支持阿拉伯语和英语双语界面` names
// Arabic and English -- and a caller asking *whether a declared locale contradicts the
// request* has to compare against the whole set. Against the winner alone, a payload
// that correctly declared `en-US` for that request would read as contradicting it,
// because `ar-SA` sorts first in the alias table and nothing about that order is a
// judgement. Order is preserved so `namedLanguage` below is still exactly its first
// element.
// A language named as the *interface's* language, rather than as something the business
// is about. `阿拉伯语` in `系统需支持阿拉伯语和英语双语界面` is a statement about what the
// product speaks; `意大利语` in an Italian restaurant's pack, `英语、日语` in a language
// school's course list and `English` in a grading workspace's curriculum are statements
// about its subject matter. Both read identically to `namedLanguages`.
//
// Measured over all 416 shipped packs, using each pack's own prose as a stand-in for a
// request: 8 name a language at all, and a bare-mention rule disagrees with the pack's
// own declared `locale` on 4 of those 8 -- two Italian restaurants, a language school and
// a curriculum grader, every one of them a false positive. Requiring an interface word in
// the same clause takes that to 0 of 416 while still reading the bilingual clause above.
// `语种` and a bare `language` were in this list and are the reason the language school
// survived two of those rounds (`小语种` is a course catalogue, not a UI setting), so the
// list holds only words that describe a surface a person reads.
const INTERFACE_LANGUAGE = /界面|双语|多语言|本地化|文案|显示语言|语言切换|\bUI\b|\binterface\b|\bbilingual\b|\bmultilingual\b|\blocali[sz]/iu;

// Every language the brief names, not just the winner.
//
// `languageFor` needs one locale and takes the first, which is correct for choosing what
// the product speaks. But a bilingual request names two -- `系统需支持阿拉伯语和英语双语界面`
// names Arabic and English -- and a caller asking *whether a declared locale contradicts
// the request* has to compare against the whole set. Against the winner alone, a payload
// that correctly declared `en-US` for that request would read as contradicting it, because
// `ar-SA` sorts first in the alias table and nothing about that order is a judgement.
// Order is preserved, so `namedLanguage` below is still exactly its first element.
//
// `interfaceOnly` narrows the same scan to `INTERFACE_LANGUAGE` above. One scanner for
// both so the prohibition handling and the clause boundaries cannot drift apart.
export function namedLanguages(briefText, { interfaceOnly = false } = {}) {
  const text = String(briefText ?? '');
  const found = [];
  for (const [locale, pattern] of NAMED_LANGUAGE_ALIASES) {
    const scan = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    for (const match of text.matchAll(scan)) {
      // The clause the mention sits in, not a fixed window: a prohibition and the
      // language it forbids are one sentence apart at most, but the list between them is
      // any length -- `不得展示 UUID、实体内部名称或英文系统操作` has twenty characters
      // between the two.
      const before = text.slice(0, match.index).split(CLAUSE_END).pop() ?? '';
      if (LANGUAGE_PROHIBITION.test(before)) continue;
      // The whole clause for the interface test, not just what precedes the mention:
      // `阿拉伯语和英语双语界面` puts the interface word *after* both languages.
      if (interfaceOnly && !INTERFACE_LANGUAGE.test(before + (text.slice(match.index).split(CLAUSE_END)[0] ?? ''))) continue;
      found.push(locale);
      break;
    }
  }
  return found;
}

// Which of several named interface languages the product is written in.
//
// One product, one `locale`, and that key decides the writing direction, the month names,
// the numbering system and the currency format -- `main.tsx` sets `documentElement.dir`
// from it. So a request saying `支持阿拉伯语和英语双语界面` has to resolve to one of the two,
// and the tie-break used to be the *index* of `NAMED_LANGUAGE_ALIASES`: ar-SA sits on the
// third row and en-US on the last, which is neither the order the request names them in
// nor anything about the reader. Two runs of one Iraqi laboratory PRD came out either way
// -- one LTR console, one RTL one, same document, same stage.
//
// The rule: English never outranks another named interface language. This family of
// requests names English as the second way to write the same screen (`阿拉伯语和英语`),
// and the other one is the language the product is actually read in -- the
// direction-bearing half, which is the one a delivered console cannot add later. The one
// scored 「阿拉伯语缺少 RTL、lang 和真正的语言切换」 lost nothing by speaking English well.
export function preferredInterfaceLanguage(languages = []) {
  const named = (languages ?? []).filter(Boolean);
  if (named.length === 0) return undefined;
  return named.find(tag => !/^en(?:[-_]|$)/iu.test(String(tag))) ?? named[0];
}

function namedLanguage(briefText) {
  return namedLanguages(briefText)[0];
}

// Japanese first: Japanese prose carries Han, so testing Han first would call every
// Japanese brief Chinese.
const BRIEF_SCRIPT_ALIASES = [
  ['ja-JP', /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ['ko-KR', /\p{Script=Hangul}/u],
  ['ar-SA', /\p{Script=Arabic}/u],
  ['zh-CN', /\p{Script=Han}/u],
];

// The language a market reads, used only when the brief names a market and no language.
// A market always fixes a currency. It does not always fix a language, and the two lists
// below are separate for that reason rather than by oversight: Switzerland, Canada, India,
// Singapore, Belgium, the UAE and South Africa each read in several, and picking one of
// them off a country name would be a guess about the reader dressed up as evidence. Those
// markets appear in `MARKET_PROFILES` only, so the brief's own language still decides the
// chrome while the money follows the market.
const MARKET_LANGUAGES = {
  BR: 'pt-BR',
  CN: 'zh-CN',
  DE: 'de-DE',
  ES: 'es-ES',
  FR: 'fr-FR',
  GB: 'en-GB',
  IT: 'it-IT',
  JP: 'ja-JP',
  KR: 'ko-KR',
  SA: 'ar-SA',
  TR: 'tr-TR',
  US: 'en-US',
  // Markets whose language is not in question, added with the profiles below. Every
  // value's language half already has a `LOCALE_PROFILES` entry to inherit script and
  // direction from -- `ar-IQ` reads Arabic and renders RTL because `ar-SA` says so.
  AE: 'ar-AE',
  AR: 'es-AR',
  AT: 'de-AT',
  AU: 'en-AU',
  CL: 'es-CL',
  CO: 'es-CO',
  EG: 'ar-EG',
  HK: 'zh-HK',
  IE: 'en-IE',
  IQ: 'ar-IQ',
  MO: 'zh-MO',
  MX: 'es-MX',
  NZ: 'en-NZ',
  PT: 'pt-PT',
  TW: 'zh-TW',
};

// What a market's money is, and what time it is there.
//
// The twelve this began with were the twelve languages the chrome is translated into,
// which is a different question and answers this one wrongly wherever a language is spoken
// in more than one country. Arabic is the case that shipped: `ar-SA` is the *language's*
// representative tag, `inferredMarket` reads the region half off it when the brief named no
// market, and so every Arabic product on earth was a Saudi one. An acceptance review read
// the result off a delivered Baghdad laboratory console and scored it under content
// credibility -- 「金额能标注 USD/IQD，却普遍显示沙特里亚尔符号」: the data knew it was
// dinars and dollars, and the formatter printed ر.س on every row of both.
//
// So the floor is the set the *client* already knows how to format. `record-fields.tsx`
// carries a `REGION_CURRENCY` map of 48 regions and falls back to it whenever the domain
// declares no currency of its own -- meaning the two ends have always disagreed about how
// many markets exist, in the direction where the generator invents a currency the renderer
// would have got right. Every region below is one that map can already name; adding one
// here without adding it there would put the disagreement back.
const MARKET_PROFILES = {
  AE: { currency: 'AED', timeZone: 'Asia/Dubai' },
  AR: { currency: 'ARS', timeZone: 'America/Argentina/Buenos_Aires' },
  AT: { currency: 'EUR', timeZone: 'Europe/Vienna' },
  AU: { currency: 'AUD', timeZone: 'Australia/Sydney' },
  BE: { currency: 'EUR', timeZone: 'Europe/Brussels' },
  BR: { currency: 'BRL', timeZone: 'America/Sao_Paulo' },
  CA: { currency: 'CAD', timeZone: 'America/Toronto' },
  CH: { currency: 'CHF', timeZone: 'Europe/Zurich' },
  CL: { currency: 'CLP', timeZone: 'America/Santiago' },
  CN: { currency: 'CNY', timeZone: 'Asia/Shanghai' },
  CO: { currency: 'COP', timeZone: 'America/Bogota' },
  CZ: { currency: 'CZK', timeZone: 'Europe/Prague' },
  DE: { currency: 'EUR', timeZone: 'Europe/Berlin' },
  DK: { currency: 'DKK', timeZone: 'Europe/Copenhagen' },
  EG: { currency: 'EGP', timeZone: 'Africa/Cairo' },
  ES: { currency: 'EUR', timeZone: 'Europe/Madrid' },
  FI: { currency: 'EUR', timeZone: 'Europe/Helsinki' },
  FR: { currency: 'EUR', timeZone: 'Europe/Paris' },
  GB: { currency: 'GBP', timeZone: 'Europe/London' },
  GR: { currency: 'EUR', timeZone: 'Europe/Athens' },
  HK: { currency: 'HKD', timeZone: 'Asia/Hong_Kong' },
  ID: { currency: 'IDR', timeZone: 'Asia/Jakarta' },
  IE: { currency: 'EUR', timeZone: 'Europe/Dublin' },
  IL: { currency: 'ILS', timeZone: 'Asia/Jerusalem' },
  IN: { currency: 'INR', timeZone: 'Asia/Kolkata' },
  IQ: { currency: 'IQD', timeZone: 'Asia/Baghdad' },
  IT: { currency: 'EUR', timeZone: 'Europe/Rome' },
  JP: { currency: 'JPY', timeZone: 'Asia/Tokyo' },
  KE: { currency: 'KES', timeZone: 'Africa/Nairobi' },
  KR: { currency: 'KRW', timeZone: 'Asia/Seoul' },
  MO: { currency: 'MOP', timeZone: 'Asia/Macau' },
  MX: { currency: 'MXN', timeZone: 'America/Mexico_City' },
  MY: { currency: 'MYR', timeZone: 'Asia/Kuala_Lumpur' },
  NG: { currency: 'NGN', timeZone: 'Africa/Lagos' },
  NL: { currency: 'EUR', timeZone: 'Europe/Amsterdam' },
  NO: { currency: 'NOK', timeZone: 'Europe/Oslo' },
  NZ: { currency: 'NZD', timeZone: 'Pacific/Auckland' },
  PH: { currency: 'PHP', timeZone: 'Asia/Manila' },
  PL: { currency: 'PLN', timeZone: 'Europe/Warsaw' },
  PT: { currency: 'EUR', timeZone: 'Europe/Lisbon' },
  RU: { currency: 'RUB', timeZone: 'Europe/Moscow' },
  SA: { currency: 'SAR', timeZone: 'Asia/Riyadh' },
  SE: { currency: 'SEK', timeZone: 'Europe/Stockholm' },
  SG: { currency: 'SGD', timeZone: 'Asia/Singapore' },
  TH: { currency: 'THB', timeZone: 'Asia/Bangkok' },
  TR: { currency: 'TRY', timeZone: 'Europe/Istanbul' },
  TW: { currency: 'TWD', timeZone: 'Asia/Taipei' },
  UA: { currency: 'UAH', timeZone: 'Europe/Kyiv' },
  US: { currency: 'USD', timeZone: 'America/New_York' },
  VN: { currency: 'VND', timeZone: 'Asia/Ho_Chi_Minh' },
  ZA: { currency: 'ZAR', timeZone: 'Africa/Johannesburg' },
};

const MARKET_ALIASES = [
  ['JP', /\b(?:japan|japanese market)\b|日本(?:の|向け|市場|ユーザー|利用者)/iu],
  ['US', /\b(?:united states|usa|u\.s\.|american market)\b|美国/iu],
  ['GB', /\b(?:united kingdom|uk|britain|british market)\b/iu],
  ['CN', /\bchina\b|中国(?:市场|用户|大陆)/iu],
  ['KR', /\b(?:south korea|korean market)\b|한국(?:시장|사용자)/iu],
  // MARKET_PROFILES has carried these seven all along with nothing able to name them,
  // so a brief about Corumbiará could produce no market signal at all and fall back to
  // the market of the language it was typed in.
  ['BR', /\bbrazil(?:ian)?\b|\bbrasil(?:eiro|eira)?\b|巴西/iu],
  ['DE', /\bgermany\b|\bdeutschland\b|德国/iu],
  ['ES', /\bspain\b|\bespaña\b|西班牙(?!语)/iu],
  ['FR', /\bfrance\b|法国/iu],
  ['IT', /\bitaly\b|\bitalia\b|意大利(?!语)/iu],
  ['SA', /\bsaudi arabia\b|السعودية|沙特/iu],
  ['TR', /\b(?:turkey|türkiye)\b|土耳其(?!语)/iu],
  // The rest of the profiles above, so that having a currency for a market is the same
  // thing as being able to hear the market named. `MARKET_PROFILES` grew to 51 entries
  // for the Baghdad console; without these lines it would have grown for nothing, because
  // the only way into `marketSignal` is an explicit `market` option or this list, and a
  // brief that says بغداد does not pass an option.
  //
  // Appended rather than merged in alphabetically: `find` is first-match-wins, so putting
  // a new pattern in front of an old one would silently re-decide briefs that name two
  // markets. Everything above keeps the precedence it was measured with.
  //
  // The negative lookaheads are the same guard `西班牙(?!语)` already carries -- 葡萄牙语 is
  // the Portuguese *language*, not Portugal -- and 印度(?!尼) is the sharper edge of it:
  // 印度尼西亚 is Indonesia, and a prefix match would have read every Indonesian brief as
  // Indian. `(?<!new )mexico` and `(?<!northern )ireland` are the same mistake in English.
  ['AE', /\b(?:united arab emirates|uae|dubai|abu dhabi)\b|الإمارات|阿联酋|迪拜/iu],
  ['AR', /\bargentina\b|阿根廷/iu],
  ['AT', /\b(?:austria|österreich)\b|奥地利/iu],
  ['AU', /\baustralia\b|澳大利亚|澳洲/iu],
  ['BE', /\b(?:belgium|belgique|belgië)\b|比利时/iu],
  ['CA', /\bcanada\b|加拿大/iu],
  ['CH', /\b(?:switzerland|suisse|schweiz)\b|瑞士/iu],
  ['CL', /\bchile\b|智利/iu],
  ['CO', /\bcolombia\b|哥伦比亚/iu],
  ['CZ', /\b(?:czechia|czech republic)\b|捷克(?!语)/iu],
  ['DK', /\b(?:denmark|danmark)\b|丹麦(?!语)/iu],
  ['EG', /\begypt\b|القاهرة|埃及/iu],
  ['FI', /\b(?:finland|suomi)\b|芬兰(?!语)/iu],
  ['GR', /\b(?:greece|ελλάδα)\b|希腊(?!语)/iu],
  ['HK', /\bhong kong\b|香港/iu],
  ['ID', /\bindonesia\b|印度尼西亚|印尼(?!语)/iu],
  ['IE', /(?<!northern )\bireland\b|爱尔兰/iu],
  ['IL', /\bisrael\b|以色列/iu],
  ['IN', /\bindia\b|印度(?!尼)/iu],
  // بغداد, and not only العراق: the console this list was extended for called itself
  // Baghdad Central Lab, and a capital is as plain a statement of market as a country
  // name. العراقي (Iraqi) contains العراق, so the substring match is the right one here --
  // there is no other word it can be a piece of.
  ['IQ', /\b(?:iraq|baghdad)\b|العراق|بغداد|伊拉克|巴格达/iu],
  ['KE', /\bkenya\b|肯尼亚/iu],
  ['MO', /\b(?:macau|macao)\b|澳门/iu],
  ['MX', /(?<!new )\bmexico\b|\bméxico\b|墨西哥/iu],
  ['MY', /\bmalaysia\b|马来西亚/iu],
  ['NG', /\bnigeria\b|尼日利亚/iu],
  ['NL', /\b(?:netherlands|nederland|holland)\b|荷兰(?!语)/iu],
  ['NO', /\b(?:norway|norge)\b|挪威(?!语)/iu],
  ['NZ', /\bnew zealand\b|新西兰/iu],
  ['PH', /\bphilippines\b|菲律宾/iu],
  ['PL', /\b(?:poland|polska)\b|波兰(?!语)/iu],
  ['PT', /\bportugal\b|葡萄牙(?!语)/iu],
  ['RU', /\b(?:russia|россия)\b|俄罗斯/iu],
  ['SE', /\b(?:sweden|sverige)\b|瑞典(?!语)/iu],
  ['SG', /\bsingapore\b|新加坡/iu],
  ['TH', /\bthailand\b|泰国/iu],
  ['TW', /\btaiwan\b|台湾|臺灣/iu],
  ['UA', /\bukraine\b|乌克兰(?!语)/iu],
  ['VN', /\b(?:vietnam|viet nam)\b|越南(?!语)/iu],
  ['ZA', /\bsouth africa\b|南非/iu],
];

const NOT_FOUND_COPY = {
  ar: ['الصفحة غير موجودة', 'عذرًا، الصفحة التي تبحث عنها غير موجودة.', 'ربما نُقلت أو حُذفت.', 'العودة إلى الرئيسية'],
  de: ['Seite nicht gefunden', 'Die gesuchte Seite ist leider nicht vorhanden.', 'Sie wurde möglicherweise verschoben oder gelöscht.', 'Zur Startseite'],
  es: ['Página no encontrada', 'La página que buscas no existe.', 'Puede que se haya movido o eliminado.', 'Volver al inicio'],
  fr: ['Page introuvable', "La page recherchée n'existe pas.", 'Elle a peut-être été déplacée ou supprimée.', "Retour à l'accueil"],
  it: ['Pagina non trovata', 'La pagina richiesta non esiste.', 'Potrebbe essere stata spostata o eliminata.', 'Torna alla home'],
  ja: ['ページが見つかりません', 'お探しのページは存在しません。', '移動または削除された可能性があります。', 'ホームへ戻る'],
  ko: ['페이지를 찾을 수 없습니다', '요청한 페이지가 존재하지 않습니다.', '이동되었거나 삭제되었을 수 있습니다.', '홈으로 돌아가기'],
  pt: ['Página não encontrada', 'A página que você procura não existe.', 'Ela pode ter sido movida ou excluída.', 'Voltar ao início'],
  tr: ['Sayfa bulunamadı', 'Aradığınız sayfa mevcut değil.', 'Taşınmış veya silinmiş olabilir.', 'Ana sayfaya dön'],
  zh: ['页面未找到', '抱歉，您访问的页面不存在。', '该页面可能已移动或删除。', '返回首页'],
};

export function localizeNotFoundSource(source, locale) {
  const copy = NOT_FOUND_COPY[String(locale ?? '').split('-')[0]];
  if (!copy) return source;
  return source
    .replaceAll('Page Not Found', copy[0])
    .replaceAll("Sorry, the page you are looking for doesn't exist.", copy[1])
    .replaceAll('It may have been moved or deleted.', copy[2])
    .replaceAll('Go Home', copy[3]);
}

// The generated shell writes its own chrome -- the navigation search, the coverage
// count, the group headings, the persona switcher -- and none of that copy is in the
// contract, so neither applyContractLocalization nor GENERATION_LOCALE_MIXED can reach
// it. It was written in Chinese with one English alternative, which made every product
// outside those two languages bilingual: a recorded Brazilian municipal portal shipped
// Portuguese content framed by 搜索业务模块 / 全部功能 / 业务导航, and no gate could see
// it because the manifest still said zh-CN. Resolving that locale correctly does not
// fix it either -- it hands the run a GENERATION_LOCALE_LEAK on shell source no batch
// wrote and none can repair. The chrome ships in the product's own language.
const SHELL_CHROME_COPY = {
  ar: {
    navigationLabel: 'التنقل الرئيسي',
    searchLabel: 'البحث في وحدات العمل',
    countTemplate: 'عرض {visible} من {total} وظيفة',
    showAll: 'كل الوظائف',
    showFewer: 'عرض أقل',
    personaLabel: 'هوية العرض',
    personaSwitchLabel: 'تبديل هوية العرض',
    groups: {
      overview: 'نظرة عامة',
      workflow: 'سير العمل',
      schedule: 'الجدولة',
      analytics: 'تحليل البيانات',
      records: 'السجلات',
      modules: 'الوحدات',
    },
  },
  de: {
    navigationLabel: 'Hauptnavigation',
    searchLabel: 'Geschäftsmodule suchen',
    countTemplate: '{visible} von {total} Funktionen',
    showAll: 'Alle Funktionen',
    showFewer: 'Weniger anzeigen',
    personaLabel: 'Demo-Rolle',
    personaSwitchLabel: 'Demo-Rolle wechseln',
    groups: {
      overview: 'Überblick',
      workflow: 'Arbeitsabläufe',
      schedule: 'Terminplanung',
      analytics: 'Datenanalyse',
      records: 'Datensätze',
      modules: 'Module',
    },
  },
  en: {
    navigationLabel: 'Main navigation',
    searchLabel: 'Search business modules',
    countTemplate: 'Showing {visible} of {total} features',
    showAll: 'All features',
    showFewer: 'Show fewer',
    personaLabel: 'Demo persona',
    personaSwitchLabel: 'Switch demo persona',
    groups: {
      overview: 'Operations overview',
      workflow: 'Workflow coordination',
      schedule: 'Schedule planning',
      analytics: 'Data analysis',
      records: 'Business records',
      modules: 'Business modules',
    },
  },
  es: {
    navigationLabel: 'Navegación principal',
    searchLabel: 'Buscar módulos',
    countTemplate: 'Mostrando {visible} de {total} funciones',
    showAll: 'Todas las funciones',
    showFewer: 'Mostrar menos',
    personaLabel: 'Perfil de demostración',
    personaSwitchLabel: 'Cambiar perfil de demostración',
    groups: {
      overview: 'Visión general',
      workflow: 'Flujos de trabajo',
      schedule: 'Agenda y planificación',
      analytics: 'Análisis de datos',
      records: 'Registros',
      modules: 'Módulos',
    },
  },
  fr: {
    navigationLabel: 'Navigation principale',
    searchLabel: 'Rechercher des modules',
    countTemplate: 'Affichage de {visible} sur {total} fonctions',
    showAll: 'Toutes les fonctions',
    showFewer: 'Afficher moins',
    personaLabel: 'Profil de démonstration',
    personaSwitchLabel: 'Changer de profil de démonstration',
    groups: {
      overview: "Vue d'ensemble",
      workflow: 'Flux de travail',
      schedule: 'Planification',
      analytics: 'Analyse des données',
      records: 'Registres',
      modules: 'Modules',
    },
  },
  it: {
    navigationLabel: 'Navigazione principale',
    searchLabel: 'Cerca moduli',
    countTemplate: 'Visualizzate {visible} di {total} funzioni',
    showAll: 'Tutte le funzioni',
    showFewer: 'Mostra meno',
    personaLabel: 'Profilo dimostrativo',
    personaSwitchLabel: 'Cambia profilo dimostrativo',
    groups: {
      overview: 'Panoramica',
      workflow: 'Flussi di lavoro',
      schedule: 'Pianificazione',
      analytics: 'Analisi dei dati',
      records: 'Registri',
      modules: 'Moduli',
    },
  },
  ja: {
    navigationLabel: 'メインナビゲーション',
    searchLabel: '業務モジュールを検索',
    countTemplate: '{total} 件中 {visible} 件を表示',
    showAll: 'すべての機能',
    showFewer: '折りたたむ',
    personaLabel: 'デモ用ペルソナ',
    personaSwitchLabel: 'デモ用ペルソナを切り替える',
    groups: {
      overview: '全体概要',
      workflow: 'ワークフロー',
      schedule: 'スケジュール',
      analytics: 'データ分析',
      records: '業務記録',
      modules: 'モジュール',
    },
  },
  ko: {
    navigationLabel: '주 내비게이션',
    searchLabel: '업무 모듈 검색',
    countTemplate: '전체 {total}개 중 {visible}개 표시',
    showAll: '전체 기능',
    showFewer: '접기',
    personaLabel: '데모 페르소나',
    personaSwitchLabel: '데모 페르소나 전환',
    groups: {
      overview: '전체 개요',
      workflow: '워크플로',
      schedule: '일정 계획',
      analytics: '데이터 분석',
      records: '업무 기록',
      modules: '모듈',
    },
  },
  pt: {
    navigationLabel: 'Navegação principal',
    searchLabel: 'Buscar módulos',
    countTemplate: 'Exibindo {visible} de {total} funções',
    showAll: 'Todas as funções',
    showFewer: 'Mostrar menos',
    personaLabel: 'Perfil de demonstração',
    personaSwitchLabel: 'Alternar perfil de demonstração',
    groups: {
      overview: 'Visão geral',
      workflow: 'Fluxos de trabalho',
      schedule: 'Agenda e planejamento',
      analytics: 'Análise de dados',
      records: 'Registros',
      modules: 'Módulos',
    },
  },
  tr: {
    navigationLabel: 'Ana gezinme',
    searchLabel: 'İş modüllerinde ara',
    countTemplate: '{total} işlevden {visible} tanesi gösteriliyor',
    showAll: 'Tüm işlevler',
    showFewer: 'Daha az göster',
    personaLabel: 'Demo kimliği',
    personaSwitchLabel: 'Demo kimliğini değiştir',
    groups: {
      overview: 'Genel bakış',
      workflow: 'İş akışları',
      schedule: 'Planlama',
      analytics: 'Veri analizi',
      records: 'Kayıtlar',
      modules: 'Modüller',
    },
  },
  zh: {
    navigationLabel: '业务导航',
    searchLabel: '搜索业务模块',
    countTemplate: '已显示 {visible} · 共 {total} 个功能',
    showAll: '全部功能',
    showFewer: '收起全部',
    personaLabel: '演示身份',
    personaSwitchLabel: '切换演示身份',
    groups: {
      overview: '经营总览',
      workflow: '流程协同',
      schedule: '排期计划',
      analytics: '数据分析',
      records: '业务台账',
      modules: '业务模块',
    },
  },
};

// An undeclared locale keeps the source language, which is what every caller did before
// this table existed. A declared locale with no entry falls back to English rather than
// to the source: it is still a leak, but a Latin-script one the Han sweep can see.
export function shellChromeCopy(locale) {
  const language = String(locale ?? '').split('-')[0].toLowerCase();
  if (!language) return SHELL_CHROME_COPY.zh;
  return SHELL_CHROME_COPY[language] ?? SHELL_CHROME_COPY.en;
}

// The compiled operational shell writes far more of its own copy than the authored one
// -- record chrome, state chrome, empty and error copy, ~150 strings in all -- and it
// was written in Chinese with this one alternative. localizeOperationalShellSource
// applied it only when the locale started with `en` and returned the source untouched
// otherwise, so every Portuguese, Spanish, French, German, Italian, Turkish, Korean and
// Arabic product shipped a Chinese shell. It lives here, beside the locale it answers
// to, so the coverage check can require translations for exactly these keys.
export const ENGLISH_OPERATIONAL_SHELL_SEGMENTS = new Map([
  ['经营总览', 'Operations overview'],
  ['流程协同', 'Workflow coordination'],
  ['排期计划', 'Schedule planning'],
  ['数据分析', 'Data analysis'],
  ['业务台账', 'Business records'],
  ['业务模块', 'Business module'],
  ['运营工作台', 'Operational workspace'],
  ['业务菜单', 'Business menu'],
  ['业务视图', 'Business views'],
  ['业务路径', 'Business path'],
  ['继续处理业务', 'Continue work'],
  ['搜索业务模块', 'Search business modules'],
  ['显示', 'Showing'],
  ['共', 'of'],
  ['个功能', 'features'],
  ['访问权限', 'Access permissions'],
  ['没有可访问的业务模块', 'No accessible business modules'],
  ['当前角色没有读取此运营工作台的权限', 'The current role cannot read this operational workspace'],
  ['数据未加载', 'Data was not loaded'],
  ['业务结构和状态操作也不会展示', 'Business structure and state actions remain hidden'],
  ['切换演示身份', 'Switch demo persona'],
  ['演示身份', 'Demo persona'],
  ['当前角色', 'Current role'],
  ['网络连接失败', 'Network connection failed'],
  ['请检查服务后重试', 'Check the service and try again'],
  ['必填字段缺失', 'Required fields are missing'],
  ['请补充后重试', 'Complete them and try again'],
  ['当前角色无权执行此操作', 'The current role cannot perform this action'],
  ['记录不存在或已被移除', 'The record does not exist or was removed'],
  ['数据发生冲突', 'A data conflict occurred'],
  ['请刷新后重试', 'Refresh and try again'],
  ['操作未完成', 'The action was not completed'],
  ['请重试', 'Try again'],
  ['未分类', 'Uncategorised'],
  ['当前行业合同没有可管理的实体', 'The current industry contract has no manageable entity'],
  ['正在读取服务端数据', 'Loading server data'],
  ['数据暂时不可用', 'Data is temporarily unavailable'],
  ['还没有记录', 'No records yet'],
  ['使用右上角新建入口开始第一条真实业务记录', 'Use Create record to add the first authoritative business record'],
  ['当前模块', 'Current module'],
  ['暂无授权范围内的真实记录', ' has no authoritative records in the authorised scope'],
  ['请从对应业务入口创建或等待上游提交', 'Create one from the authorised entry point or wait for an upstream submission'],
  ['条服务端记录', 'server records'],
  ['新建记录', 'Create record'],
  ['关闭表单', 'Close form'],
  ['新建', 'Create'],
  ['查看', 'View'],
  ['操作', 'Actions'],
  ['保存修改', 'Save changes'],
  ['正在保存', 'Saving'],
  ['保存', 'Save'],
  ['值', 'Value'],
  ['卡片重点', 'Card focus'],
  ['记录维护', 'Record maintenance'],
  ['编辑现有记录', 'Edit existing records'],
  ['选择要编辑的记录', 'Choose a record to edit'],
  ['选择记录', 'Choose record'],
  ['编辑记录', 'Edit record'],
  ['编辑', 'Edit'],
  ['修改后保存到服务端权威记录', 'Save changes to the authoritative server record'],
  ['状态工作区', 'State workspace'],
  ['状态流程', 'State flow'],
  ['状态流转定义', 'State transition definition'],
  ['真实记录进入后', 'After an authoritative record enters'],
  ['只允许执行合同声明的迁移', 'only contract-declared transitions are allowed'],
  ['有后续流转', 'Has a next transition'],
  ['终态或等待合同更新', 'Terminal state or awaiting a contract update'],
  ['状态', 'Status'],
  ['服务端授权范围', 'Authorised server scope'],
  ['基于当前服务端授权范围汇总', 'Summary of the current authorised server scope'],
  ['内容预览', 'Content preview'],
  ['正文', 'Content'],
  ['正在读取公开内容', 'Loading public content'],
  ['暂无公开内容', 'No public content'],
  ['当前角色没有可公开读取的内容', 'The current role cannot read public content'],
  ['未生成虚构项目', 'No synthetic projects are generated'],
  ['内容暂时不可用', 'Content is temporarily unavailable'],
  ['作品正在整理', 'Projects are being prepared'],
  ['公开项目上线后会显示在这里', 'Published projects will appear here'],
  ['助手服务尚未接入', 'Assistant service is not connected'],
  ['当前合同没有声明权威消息源或工具动作', 'The current contract declares no authoritative message source or tool action'],
  ['因此不展示虚构助手记录', 'so no synthetic assistant records are shown'],
  ['重试', 'Retry'],
  ['取消', 'Cancel'],
  ['高', 'High'],
  ['中', 'Medium'],
  ['低', 'Low'],
  ['待处理', 'Pending'],
  ['进行中', 'In progress'],
  ['待复核', 'In review'],
  ['已完成', 'Completed'],
  ['公开开发者', 'Public developer'],
  ['合作伙伴', 'Partner'],
  ['内部团队', 'Internal team'],
  ['企业客户', 'Enterprise customer'],
  ['工作区区域', 'Workspace regions'],
  ['当前服务端授权范围内的资源数量', 'Resource count in the authorised server scope'],
  ['按合同声明维度汇总当前可见资源', 'Summarised by contract-declared dimensions'],
  ['资源数', 'Resources'],
  ['当前服务端授权范围内的业务摘要', 'Business summary in the authorised server scope'],
  ['当前服务端授权范围内的案件详情', 'Case details in the authorised server scope'],
  ['详情字段', 'Detail fields'],
  ['文件', 'File'],
  ['类型', 'Type'],
  ['大小', 'Size'],
  ['更新时间', 'Updated'],
  ['按服务端记录时间呈现', 'Presented in server-recorded time order'],
  ['不生成虚构事件', 'No synthetic events are generated'],
  ['按服务端合同日期呈现', 'Presented from authoritative contract dates'],
  ['不在客户端推断续费结果', 'Renewal outcomes are not inferred in the client'],
  ['当前服务端授权范围内的服务事项', 'Service cases in the authorised server scope'],
  ['仅呈现服务端记录', 'Only authoritative server records are presented'],
  ['没有权威关系时不推断连线', 'No relationship is inferred without authoritative records'],
  ['业务对象', 'Business objects'],
  ['已声明关系', 'Declared relationships'],
]);

const PRESENTATION_KEYS = new Set([
  'accessibilityLabel',
  'alt',
  'badge',
  'businessQuestion',
  'caption',
  'ctaLabel',
  'description',
  'emptyDescription',
  'emptyTitle',
  'errorDescription',
  'errorTitle',
  'helpText',
  'headline',
  'label',
  'loadingLabel',
  'placeholder',
  'price',
  'primaryResult',
  'subtitle',
  'summary',
  'title',
]);
const OPTIONAL_PRESENTATION_KEYS = new Set(['icon']);
const PRESENTATION_ARRAY_KEYS = new Set(['features']);

function canonicalLocale(locale) {
  if (typeof locale !== 'string' || locale.trim() === '') return null;
  try {
    return Intl.getCanonicalLocales(locale.trim())[0] ?? null;
  } catch {
    return null;
  }
}

function profileFor(locale) {
  const canonical = canonicalLocale(locale) ?? 'en-US';
  const exact = LOCALE_PROFILES[canonical];
  if (exact) return { locale: canonical, ...exact };
  const language = canonical.split('-')[0];
  const fallbackLocale = Object.keys(LOCALE_PROFILES).find(candidate => candidate.startsWith(`${language}-`));
  return {
    locale: canonical,
    ...(fallbackLocale ? LOCALE_PROFILES[fallbackLocale] : LOCALE_PROFILES['en-US']),
  };
}

// Explicit choice, then a named language, then the market's language, then the script
// the brief was typed in. The last one is a guess about the writer; the two before it
// are evidence about the reader. `source` is returned so a run can say why it chose.
function languageFor(explicitLocale, briefText, marketSignal) {
  if (explicitLocale) return { locale: explicitLocale, source: 'explicit' };
  const named = namedLanguage(briefText);
  if (named) return { locale: named, source: 'named' };
  // 正文自己的文字排在市场前面。
  //
  // `MARKET_LANGUAGES` 上面那段注释已经把规则写清楚了：「the brief's own language still
  // decides the chrome while the money follows the market」，而 brief 打印的
  // `localeRule` 也是同一句：「The product speaks the language of the user prompt」。
  // 可顺序是 market 在前，于是一份**中文写的**、讲巴西 POS 的需求解析成 `pt-BR` ——
  // 市场决定了 chrome，正是那段注释说不能发生的事。
  //
  // 代价不是一处文案不对，是**直接阻断 scaffold**：`localization` 阶段报
  // 「The pack is written in zh-CN and this product speaks zh-BR … 67 have no
  // translation」，要作者把 67 条可见字符串翻译成一个不存在的语言。
  //
  // 语料标定（temp/justice 的 101 份请求题面，用本函数实测）：`named` 23、`script` 66、
  // `market` 12 —— 而这 **12 份全部**是中文正文被判成 it-IT / de-DE / pt-BR / tr-TR /
  // pt-PT 的（Crockpay、XITT、HydroTomate、MFM、RDW、KantarERP、Sistema de Vendas、
  // Homérico Frotas、Cihan Dijital、Il Navigliaccio、Laser4y、BankerAi）。
  //
  // 换序对拉丁文正文零影响：`BRIEF_SCRIPT_ALIASES` 里只有假名、谚文、阿拉伯文、汉字四条，
  // 每一条都无歧义地指向一种语言；一份英文或葡文正文匹配不到任何一条，照旧落到市场那一档，
  // 而那正是市场信号唯一比正文更可信的场合（拉丁文字判不出语言）。
  const script = BRIEF_SCRIPT_ALIASES.find(([, pattern]) => pattern.test(briefText))?.[0];
  if (script) return { locale: script, source: 'script' };
  const byMarket = marketSignal ? MARKET_LANGUAGES[marketSignal] : undefined;
  if (byMarket) return { locale: byMarket, source: 'market' };
  return { locale: 'en-US', source: 'default' };
}

export function resolveGenerationLocale({
  prompt = '',
  locale,
  market,
  currency,
  timeZone,
  direction,
} = {}) {
  const explicitLocale = canonicalLocale(locale);
  const briefText = String(prompt);
  const marketSignal = market
    ? String(market).toUpperCase()
    : MARKET_ALIASES.find(([, pattern]) => pattern.test(briefText))?.[0];
  const { locale: languageLocale, source: languageSource } = languageFor(
    explicitLocale,
    briefText,
    marketSignal,
  );
  const language = languageLocale.split('-')[0];
  const inferredMarket = marketSignal ?? languageLocale.split('-')[1] ?? 'US';
  // An explicit locale keeps its own region. The market still decides the money and the
  // clock below -- that is what a market signal is for -- but it does not rewrite the tag
  // the author declared: a payload saying `zh-CN` for a product whose request mentions
  // 巴西 used to compile as `zh-BR`, a tag no vocabulary, formatter or translation table
  // has a row for, so the seed-language check, `Intl` and the localization gate all read
  // a language they could not name. Only a region-less explicit tag (`zh`) is completed
  // from the market, because that is the one case where the author left the region open.
  const inferredLocale = explicitLocale && explicitLocale.includes('-')
    ? explicitLocale
    : canonicalLocale(`${language}-${inferredMarket}`) ?? languageLocale;
  const profile = profileFor(inferredLocale);
  const marketProfile = MARKET_PROFILES[inferredMarket] ?? {};
  return {
    ...profile,
    // Why this language was chosen, so a run that disagrees can see which signal won
    // rather than guessing at the resolution.
    languageSource,
    market: inferredMarket,
    currency: currency ? String(currency).toUpperCase() : marketProfile.currency ?? profile.currency,
    timeZone: timeZone ? String(timeZone) : marketProfile.timeZone ?? profile.timeZone,
    direction:
      direction === 'rtl' || direction === 'ltr'
        ? direction
        : ['ar', 'fa', 'he', 'ur'].includes(language)
          ? 'rtl'
          : 'ltr',
    source: explicitLocale ? 'explicit' : 'prompt',
  };
}

function isPresentationPath(path) {
  const key = path.at(-1);
  return PRESENTATION_KEYS.has(key)
    || PRESENTATION_ARRAY_KEYS.has(path.at(-2))
    || (path.includes('roles') && path.at(-2) === 'transitions')
    || (path.length === 2 && path[0] === 'app' && key === 'name');
}

export function collectLocalizableContractStrings(contract) {
  const strings = new Set();
  const visit = (value, path = []) => {
    if (typeof value === 'string') {
      if (isPresentationPath(path) && value.trim()) strings.add(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, [...path, String(index)]));
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) visit(child, [...path, key]);
  };
  visit(contract);
  return [...strings].sort((left, right) => left.localeCompare(right));
}

// Asking "does this contract contain Han?" cannot tell a Chinese product from a
// half-Chinese one. A recorded release shipped a Brazilian municipal cemetery portal
// whose hero, search and section copy were Portuguese while its navigation, persona
// switcher and section chrome were Chinese: the brief was written in Chinese, so the
// locale resolved to zh-CN, inferContractLocale found Han and agreed with it,
// coverage returned { required: 0 }, and the Han-leak sweep in verify-generated-app
// is skipped for zh/ja. Every gate passed a page no single reader can read. Measure
// the split rather than the presence.
const SCRIPT_CLASSIFIERS = [
  ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ['ko', /\p{Script=Hangul}/u],
  ['ar', /\p{Script=Arabic}/u],
  ['zh', /\p{Script=Han}/u],
  ['latn', /\p{Script=Latin}/u],
];
const MIXED_MINORITY_MIN_STRINGS = 3;
const MIXED_MINORITY_MIN_SHARE = 0.2;

// A brand, a place or a product word sits inside any language's copy -- "Memorial
// Digital", "CORUMBIARA · RONDÔNIA" -- and must not count as evidence of a second
// language. Only prose does: three words in a spaced script, four characters in one
// that does not space its words, or anything closing on terminal punctuation.
function isProseString(value, script) {
  const text = value.trim();
  if (/[.!?。！？]$/u.test(text)) return true;
  if (script === 'latn') return text.split(/\s+/u).filter(Boolean).length >= 3;
  return [...text].length >= 4;
}

function classifyScript(value) {
  return SCRIPT_CLASSIFIERS.find(([, pattern]) => pattern.test(value))?.[0] ?? null;
}

// The script a locale's own readers read as native, in the same five buckets
// `classifyScript` sorts contract strings into. Absent here (en, pt, de, fr, es, tr,
// ...) is `latn`, which is also the bucket everything not ja/ko/ar/zh falls into above.
function scriptForLocale(locale) {
  const language = String(locale ?? '').split(/[-_]/u)[0].toLowerCase();
  if (language === 'ja') return 'ja';
  if (language === 'ko') return 'ko';
  if (['ar', 'fa', 'ur'].includes(language)) return 'ar';
  if (language === 'zh') return 'zh';
  return 'latn';
}

// A translation map entry equal to its own key -- `messages[text] === text` -- is right
// exactly as often as it is the coverage check reading non-empty and stopping there. The
// two read identically to a check that only asks "is there a value"; they do not read
// identically to a reader. `支付管理` held as its own Arabic translation is the pack's
// Chinese leaking through a "translated" file, the same defect `localizationCopiedThrough`
// was written to name -- reported, not blocked, which is why an ar-SA build shipped it.
//
// `isProseString` is what separates the two without a translation service: a currency
// code, a brand name, a two-character field id survive as themselves in any language and
// are not evidence of anything; four-plus characters in an unspaced script or three-plus
// words in a spaced one is prose, and prose that reads as the pack's own script rather
// than the product's is a translation that did not happen.
export function copiedThroughOffLocale(required, messages, targetLocale) {
  const targetScript = scriptForLocale(targetLocale);
  return required.filter(text => {
    if (messages[text] !== text) return false;
    const script = classifyScript(text);
    if (!script || script === targetScript) return false;
    return isProseString(text, script);
  });
}

export function contractLanguageMix(contract) {
  return languageMix(collectLocalizableContractStrings(contract));
}

// The same measurement over copy pulled from anywhere -- product source included, where
// the shell writes strings the contract never held.
export function languageMix(strings) {
  const groups = new Map();
  for (const value of strings) {
    const script = classifyScript(value);
    if (!script || !isProseString(value, script)) continue;
    const group = groups.get(script) ?? { script, count: 0, samples: [] };
    group.count += 1;
    if (group.samples.length < 3) group.samples.push(value);
    groups.set(script, group);
  }
  const ranked = [...groups.values()].sort((left, right) => right.count - left.count);
  const total = ranked.reduce((sum, group) => sum + group.count, 0);
  const [dominant, ...rest] = ranked;
  return {
    total,
    dominant: dominant ?? null,
    minority: rest.filter(
      group =>
        group.count >= MIXED_MINORITY_MIN_STRINGS
        && group.count / total >= MIXED_MINORITY_MIN_SHARE,
    ),
  };
}

// Runs for every locale, zh and ja included -- those are exactly the two the leak
// sweep skips, and the recorded failure was one of them.
export function assertSingleLanguageContract(contract, locale) {
  const mix = contractLanguageMix(contract);
  if (mix.minority.length === 0) return { language: mix.dominant?.script ?? null, mixed: false };
  const quote = group => `${group.script} (${group.count}): ${group.samples.map(sample => JSON.stringify(sample)).join(', ')}`;
  throw new Error(
    `GENERATION_LOCALE_MIXED: the contract ships user-visible copy in more than one language, so no reader can read the whole page. Declared locale ${locale}. ${quote(mix.dominant)} beside ${mix.minority.map(quote).join(' and ')}. The language of the brief is not the language of the product: rewrite every title, label, navigation entry, persona name, placeholder and empty state into the declared locale.`,
  );
}

// Script classification cannot tell English from Portuguese: both are Latin, so a
// language-mix sweep is blind to the compiler's English fallback sitting inside a
// Portuguese product. The shell's default segments are a closed, known set, so the
// check is an exact one instead. Only multi-word values are searched for -- "Save",
// "Type" and "File" appear in any TypeScript source as identifiers and attribute names,
// and a gate that fires on those would be worked around rather than obeyed.
const GATED_SHELL_CHROME = [...ENGLISH_OPERATIONAL_SHELL_SEGMENTS.values()]
  .map(value => value.trim())
  .filter(value => value.split(/\s+/u).length >= 2)
  .sort((left, right) => right.length - left.length);

// Visible copy, not source text. A generated shell is mostly identifiers, imports,
// Tailwind utilities and English comments the scaffold wrote; counting those would make
// every product overwhelmingly Latin whatever language it ships in, and the gate would
// fire on correct Chinese apps. Only what a reader sees is measured: text between tags,
// and the attributes that become an accessible name.
//
// Comments are stripped first, and stripped with the quoting rules rather than a regex,
// because the scaffold's own guidance blocks are long English prose sitting directly
// above the Chinese chrome they describe.
function withoutComments(source) {
  let out = '';
  let index = 0;
  let quote = null;
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (quote) {
      out += char;
      if (char === '\\') {
        out += next ?? '';
        index += 2;
        continue;
      }
      if (char === quote) quote = null;
      index += 1;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      out += char;
      index += 1;
      continue;
    }
    if (char === '/' && next === '/') {
      const stop = source.indexOf('\n', index);
      index = stop < 0 ? source.length : stop;
      continue;
    }
    if (char === '/' && next === '*') {
      const stop = source.indexOf('*/', index + 2);
      index = stop < 0 ? source.length : stop + 2;
      out += ' ';
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

const JSX_TEXT = />([^<>{}]+)</gu;
const CODE_BETWEEN_COMPARISONS = /&&|\|\||=>|[=;]/u;
const ACCESSIBLE_NAME_ATTRIBUTE =
  /\b(?:aria-label|aria-description|placeholder|title|alt)\s*=\s*\{?\s*(["'])((?:(?!\1)[^\\])*)\1/gu;

export function visibleCopyStrings(source) {
  const text = withoutComments(String(source ?? ''));
  const strings = [];
  for (const match of text.matchAll(JSX_TEXT)) {
    const value = match[1].trim();
    // `a > b && c < d` reads as JSX text to a regex, and " b && c " counts as three
    // Latin words. Code between comparisons is not copy.
    if (value && !CODE_BETWEEN_COMPARISONS.test(value)) strings.push(value);
  }
  for (const match of text.matchAll(ACCESSIBLE_NAME_ATTRIBUTE)) {
    const value = match[2].trim();
    if (value) strings.push(value);
  }
  return strings;
}

export function untranslatedShellChrome(sources, locale) {
  const language = String(locale ?? '').split('-')[0].toLowerCase();
  if (language === 'en' || language === 'zh' || language === '') return [];
  const found = [];
  for (const { relativePath, source } of sources ?? []) {
    if (typeof source !== 'string') continue;
    for (const value of GATED_SHELL_CHROME) {
      if (source.includes(value)) found.push({ relativePath, value });
    }
  }
  return found;
}

// "Use the locale manifest for date/number/currency formatting" has been in the
// localization guidance from the start, and nothing in the pipeline applied it: the
// compiler rendered every value as String(value), so a Brazilian memorial listed
// "Nascimento 1938-09-12" -- the storage format, not a date anyone in Brazil writes.
//
// A form is exempt. `<input type="date">` holds the ISO value on purpose, and demanding
// a formatter there would ask a batch to break its own form.
const LOCALE_FORMATTED_FIELD_TYPE = /^(?:date|datetime|date-time|timestamp|currency|money)$/iu;
const LOCALE_VALUE_FORMATTER =
  /\bformatBusinessValue\b|\btoLocale(?:Date|Time)?String\s*\(|\bIntl\.(?:DateTimeFormat|NumberFormat)\b|\bformatDate\b|\bdateFormatter\b/u;
const FORMATTER_DEFINITION = /\bexport\s+function\s+formatBusinessValue\b/u;
const DISPLAY_FIELD_KEYS = ['columns', 'fields', 'cardFields', 'detailFields', 'summaryFields'];
const RENDERS_RECORD_VALUES = /\.values\s*[\[.]|\bBusinessRecord\b|\btoBusinessRecords\b/u;

export function unformattedLocaleFields(app, sources) {
  const entities = app?.entities ?? [];
  const text = (sources ?? []).map(entry => String(entry?.source ?? '')).join('\n');
  // A static marketing page compiles its sections and never reads a record, yet the
  // contract it embeds still lists every entity field by name -- so "the name appears in
  // the source" is not evidence that anything renders it. Asking whether the product
  // reads record values at all is.
  if (!RENDERS_RECORD_VALUES.test(text)) return [];
  const displayed = new Set();
  for (const view of app?.views ?? []) {
    if (/Form$/iu.test(String(view?.type ?? ''))) continue;
    const entity = entities.find(candidate => candidate?.name === view?.entity);
    if (!entity) continue;
    for (const key of DISPLAY_FIELD_KEYS) {
      for (const name of view?.[key] ?? []) {
        const field = (entity.fields ?? []).find(candidate => candidate?.name === name);
        if (!field || !LOCALE_FORMATTED_FIELD_TYPE.test(String(field.type ?? ''))) continue;
        // A contract may declare a field no surface renders -- a static marketing page
        // compiles its sections and never touches the entity's columns. Nothing shown
        // is nothing to format.
        if (!text.includes(String(field.name))) continue;
        displayed.add(`${entity.name}.${field.name} (${field.type})`);
      }
    }
  }
  if (displayed.size === 0) return [];
  // Asking whether *any* source matches a formatter made this gate vacuous: the compiled
  // runtime module defines and exports `formatBusinessValue` in every app, so the answer
  // was yes catalogue-wide and a memorial portal shipped `2026-08-20T06:35:00-04:00` on a
  // card without the check ever firing. The library that defines the helper is not a
  // surface -- ask the files that actually render record values whether they format them.
  const formats = (sources ?? []).some(entry => {
    const source = String(entry?.source ?? '');
    if (FORMATTER_DEFINITION.test(source)) return false;
    if (!RENDERS_RECORD_VALUES.test(source)) return false;
    return LOCALE_VALUE_FORMATTER.test(source);
  });
  return formats ? [] : [...displayed].sort();
}

export function inferContractLocale(contract) {
  const declared = canonicalLocale(contract?.app?.locale);
  if (declared) return declared;
  const text = collectLocalizableContractStrings(contract).join(' ');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja-JP';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko-KR';
  if (/\p{Script=Arabic}/u.test(text)) return 'ar-SA';
  if (/\p{Script=Han}/u.test(text)) return 'zh-CN';
  return 'en-US';
}

export function assertLocalizationCoverage(contract, localization) {
  const targetLocale = canonicalLocale(localization?.locale);
  if (!targetLocale) throw new Error('GENERATION_LOCALE_INVALID: localization.locale must be a valid BCP 47 locale');
  // 比语言，不比地区 —— 与 `stages.mjs` 里那道门同一条规则，这是它的第二个执行点。
  //
  // 这道门要的是「页面别半中半外」，说的是**语言**；地区只决定钱、日期和时区。
  // 全标签比较会把 `zh-CN` 与 `zh-BR`（同一种中文，只是巴西市场）判成要翻译，
  // 抛出 `LOCALIZATION_COVERAGE_MISSING … 67 have none`，让作者把中文翻译成中文。
  // `pt-BR`/`pt-PT`、`en-US`/`en-GB` 是同一个形状。跨语言照拦不误。
  const sameLanguage = (a, b) => {
    const language = tag => String(tag ?? '').split('-')[0].toLowerCase();
    return Boolean(a) && Boolean(b) && language(a) === language(b);
  };
  if (sameLanguage(inferContractLocale(contract), targetLocale)) return { required: 0, translated: 0 };
  const messages = localization?.messages ?? {};
  const required = collectLocalizableContractStrings(contract);
  const missing = required.filter(source => typeof messages[source] !== 'string' || messages[source].trim() === '');
  if (missing.length > 0) {
    // The two locales, first. Without them this reads as "translate your own product":
    // the shortcut above is skipped whenever the contract does not *read* as the target
    // language, and `inferContractLocale` decides that by first-match-wins script sniff
    // over every string -- so one kana dish name on a Chinese menu makes the contract
    // ja-JP, and every Chinese label is then reported as an untranslated source string.
    // A recorded run met exactly that and had no way to see why from the list alone.
    const inferred = inferContractLocale(contract);
    throw new Error(
      `LOCALIZATION_COVERAGE_MISSING: the contract reads as ${inferred} and the target is `
      + `${targetLocale}, so every string needs a translation and ${missing.length} have none. `
      + `If ${inferred} is wrong, declare the real one as \`app.locale\` on the pack -- that is `
      + 'read before any string is examined. Missing: '
      + `${missing.slice(0, 12).join(' | ')}${missing.length > 12 ? ` (+${missing.length - 12})` : ''}`,
    );
  }
  // Every key has a non-empty value -- the check the shortcut above only ever made. Some
  // of those values are the key, unchanged, and unchanged is only ever right for a token
  // that survives translation as itself. `支付管理` mapped to `支付管理` is not that: it
  // is the pack's own language, present in a product whose declared language is a
  // different script entirely, passed through a check that reads non-empty and never
  // asked "in what language".
  const copiedThroughOff = copiedThroughOffLocale(required, messages, targetLocale);
  if (copiedThroughOff.length > 0) {
    throw new Error(
      `LOCALIZATION_COVERAGE_COPIED_THROUGH: ${copiedThroughOff.length} string(s) in `
      + `forge/localization.json map to themselves rather than to a ${targetLocale} `
      + 'translation, and read as prose in a different script -- a label, not a proper '
      + `noun or a unit. Translate them for real: ${copiedThroughOff.slice(0, 12).join(' | ')}`
      + `${copiedThroughOff.length > 12 ? ` (+${copiedThroughOff.length - 12})` : ''}`,
    );
  }
  return { required: required.length, translated: required.length };
}

export function applyContractLocalization(contract, localization) {
  assertLocalizationCoverage(contract, localization);
  const messages = localization.messages ?? {};
  const visit = (value, path = []) => {
    if (typeof value === 'string') {
      if (path.at(-2) === 'options' && typeof messages[value] === 'string') {
        return { value, label: messages[value] };
      }
      if (OPTIONAL_PRESENTATION_KEYS.has(path.at(-1)) && typeof messages[value] === 'string') {
        return messages[value];
      }
      if (path.at(-1) === 'role' && path.includes('items') && typeof messages[value] === 'string') {
        return messages[value];
      }
      return isPresentationPath(path) && typeof messages[value] === 'string' ? messages[value] : value;
    }
    if (Array.isArray(value)) return value.map((item, index) => visit(item, [...path, String(index)]));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child, [...path, key])]));
  };
  const localized = visit(contract);
  localized.app = { ...localized.app, locale: canonicalLocale(localization.locale) };
  for (const [viewIndex, view] of (contract.app?.views ?? []).entries()) {
    if (view?.type !== 'EntityForm' || !view.initialValues || typeof view.initialValues !== 'object') continue;
    const entity = (contract.app?.entities ?? []).find(candidate => candidate.name === view.entity);
    for (const [fieldName, value] of Object.entries(view.initialValues)) {
      const field = entity?.fields?.find(candidate => candidate.name === fieldName);
      if (!['text', 'textarea', 'longText', 'richText'].includes(field?.type) || typeof messages[value] !== 'string') continue;
      localized.app.views[viewIndex].initialValues[fieldName] = messages[value];
    }
  }
  for (const entity of localized.app?.entities ?? []) {
    for (const field of entity.fields ?? []) {
      if (!['enum', 'select', 'status'].includes(field.type) || !Array.isArray(field.options)) continue;
      const labelValues = new Map();
      for (const option of field.options) {
        const normalized = typeof option === 'string' ? { value: option, label: option } : option;
        const label = String(normalized?.label ?? normalized?.value ?? '').trim();
        const value = String(normalized?.value ?? '').trim();
        if (!label || !value) continue;
        const priorValue = labelValues.get(label);
        if (priorValue && priorValue !== value) {
          throw new Error(
            `LOCALIZATION_OPTION_LABEL_COLLISION: ${entity.name}.${field.name} maps ${priorValue} and ${value} to ${label}`,
          );
        }
        labelValues.set(label, value);
      }
    }
  }
  return localized;
}

export function localizeHtmlDocument(source, generationLocale) {
  const profile = resolveGenerationLocale(generationLocale);
  return source.replace(
    /<html\s+lang="[^"]+"(?:\s+dir="[^"]+")?\s*>/u,
    `<html lang="${profile.locale}" dir="${profile.direction}">`,
  );
}
