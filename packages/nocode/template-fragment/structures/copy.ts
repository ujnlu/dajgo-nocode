// Where this product's language is decided, and the one shape every string in the shared
// renderer is written in.
//
// It used to be a boolean, repeated sixteen times:
//
//     //     create: isChinese ? '新建' : 'New',
//
// which answers "is this product Chinese" and nothing else. Every locale that is neither
// `zh` nor `en` fell to the English arm -- silently, because English *is* a real answer and
// nothing about the page says it was a fallback. Reported from a delivered `tr-TR` dealer
// console: entity labels, options, states and every authored value were Turkish, and the
// chrome around them read `New` / `Edit` / `Delete` / `Actions` / `Search pages`. The
// product was bilingual in the one place a reader cannot choose.
//
// `pick` resolves per string, not per language. A table that covers half of this file's
// keys is therefore useful and safe: what it names is used, what it omits falls back to
// English on its own, and no caller has to know which is which.
//
// **Adding a language is one edit per string, in the file that owns that string** -- add
// `tr: '…'` beside the `en:` that is already there. Nothing here needs a registry entry, a
// build step or a new file. `nocode verify` reports the coverage it finds, so a locale with
// no entries is named rather than discovered by a reader.
// `ACTIVE_LOCALE` 而不是 `CONTRACT.locale`：请求点名了两门界面语言时，读者选的那一门才是
// 此刻该说的话。没人选过、或者产品只说一门，它就是契约声明的那一种。
import { ACTIVE_LOCALE } from './language';

/** Every variant map must carry `en`: it is the fallback, so it is the one that cannot be missing. */
export type Copy = Record<string, string> & { en: string };

/**
 * The product's language subtag, lowercased -- `tr-TR` -> `tr`, `zh-CN` -> `zh`.
 *
 * The subtag rather than the full tag on purpose: a product declaring `en-GB`, `en-AU` or
 * `en-CA` (14 of the 416 shipped packs do) wants English chrome, and keying on the full
 * tag would give three of them the fallback for a language they are already written in.
 * A product that genuinely needs regional copy can key on it -- `pick` reads whatever key
 * it is handed -- but nothing is forced to.
 */
export const LANGUAGE = String(ACTIVE_LOCALE ?? '').split(/[-_]/u)[0].toLowerCase() || 'en';

/**
 * The full tag, lowercased with a `-` separator -- `zh_TW` -> `zh-tw`.
 *
 * Read before `LANGUAGE` and falling back to it, because one pair of languages in this
 * product's own list is not separable by subtag: 简体中文 and 繁體中文 are both `zh`, and a
 * product declaring `zh-TW` used to be handed the simplified copy for every string. Every
 * other language is keyed by subtag on purpose (see `LANGUAGE`), so `en-GB` still reads the
 * `en` copy rather than falling through to a variant nobody wrote.
 */
export const LOCALE_TAG = String(ACTIVE_LOCALE ?? '').replace(/_/gu, '-').toLowerCase();

/**
 * The variant written for this exact tag, whatever case its author spelled the region in.
 *
 * `LOCALE_TAG` is lowercased and every one of this renderer's tables writes the region in
 * BCP-47's own casing — `'zh-TW'`, 221 strings across 27 files — so the plain
 * `variants[LOCALE_TAG]` this replaces looked up `zh-tw`, found nothing, and fell through
 * to `variants['zh']`. **Every `zh-TW` product shipped Simplified Chinese chrome**, with
 * the Traditional copy for it sitting right there in the same object literal.
 *
 * What kept it invisible is the pair, not the typo. `localeCopyCoverage` (`render-app.mjs`)
 * matches the same key with an `i` flag — a fix made there, once, for this exact casing —
 * so `verify`'s `interface-copy` gate read 100% coverage for `zh-TW` while the product
 * rendered none of it. A measurement and a runtime that disagree about the same lookup
 * report a green that means nothing; the measurement was right and this was the half that
 * never got the fix.
 *
 * Matched rather than normalised-on-write so that the source keeps reading as BCP-47.
 * The loop runs over one small literal and only when the exact key misses.
 */
function variantFor(variants: Copy, tag: string): string | undefined {
  const exact = variants[tag];
  if (exact !== undefined) return exact;
  for (const key of Object.keys(variants)) {
    if (key.toLowerCase() === tag) return variants[key];
  }
  return undefined;
}

export function pick(variants: Copy): string {
  return variantFor(variants, LOCALE_TAG) ?? variants[LANGUAGE] ?? variants.en;
}

/**
 * 打印这一张单据 —— 详情弹窗和详情页共用的两句。
 *
 * 这个文件此前只放机制(`pick` 和两个 locale 常量),每个表面的文案写在自己的 `COPY` 里,
 * 而这一条是例外,理由是它同时出现在两个表面而且必须一模一样:同一个能力在弹窗上叫「打印」、
 * 在详情页上叫别的,读起来就是两个功能。十二种语言各抄一遍是十二次漂移的机会。
 */
export const PRINT_COPY = {
  print: pick({ in: 'Cetak', zh: '打印', 'zh-TW': '列印', pt: 'Imprimir', ru: 'Печать', en: 'Print', pl: 'Drukuj', fr: 'Imprimer', de: 'Drucken', it: 'Stampa', es: 'Imprimir', ja: '印刷', ar: 'طباعة', ko: '인쇄', tr: 'Yazdır' }),
  printedAt: pick({ in: 'Tercetak', zh: '打印于', 'zh-TW': '列印於', pt: 'Impresso em', ru: 'Отправлено на печать', en: 'Printed', pl: 'Wydrukowano', fr: 'Imprimé le', de: 'Gedruckt am', it: 'Stampato il', es: 'Impreso el', ja: '印刷日', ar: 'تاريخ الطباعة', ko: '인쇄일', tr: 'Yazdırma tarihi' }),
};

/**
 * 页脚那四个事实的标签。和 `PRINT_COPY` 同一个理由放在这里：它们只出现在一个结构里，
 * 但那个结构画在**每一页**的底部，所以它们是这个产品说得最多的四个词。
 */
export const FOOTER_COPY = {
  hours: pick({ in: 'Jam buka', zh: '营业时间', 'zh-TW': '營業時間', pt: 'Horário', ru: 'Часы работы', en: 'Hours', pl: 'Godziny otwarcia', fr: 'Horaires', de: 'Öffnungszeiten', it: 'Orari', es: 'Horario', ja: '営業時間', ar: 'ساعات العمل', ko: '영업시간', tr: 'Çalışma saatleri' }),
  address: pick({ in: 'Alamat', zh: '地址', 'zh-TW': '地址', pt: 'Endereço', ru: 'Адрес', en: 'Address', pl: 'Adres', fr: 'Adresse', de: 'Adresse', it: 'Indirizzo', es: 'Dirección', ja: '所在地', ar: 'العنوان', ko: '주소', tr: 'Adres' }),
  phone: pick({ in: 'Telepon', zh: '电话', 'zh-TW': '電話', pt: 'Telefone', ru: 'Телефон', en: 'Phone', pl: 'Telefon', fr: 'Téléphone', de: 'Telefon', it: 'Telefono', es: 'Teléfono', ja: '電話', ar: 'الهاتف', ko: '전화', tr: 'Telefon' }),
  email: pick({ in: 'Surel', zh: '邮箱', 'zh-TW': '電子郵件', pt: 'E-mail', ru: 'Эл. почта', en: 'Email', pl: 'E-mail', fr: 'E-mail', de: 'E-Mail', it: 'E-mail', es: 'Correo', ja: 'メール', ar: 'البريد الإلكتروني', ko: '이메일', tr: 'E-posta' }),
};
