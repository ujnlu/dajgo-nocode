# Generation-time localization

Generate one coherent target-language product. This contract does not require an in-app language switch.

## Locale ownership

- The original user request owns product language and market. An English `searchHint` only helps retrieve bundled industry facts.
- Keep language and market separate. For example, an English-language product for Japan may use `locale: en-JP`, `market: JP`, `currency: JPY`, and `timeZone: Asia/Tokyo`.
- Use explicit user choices over inference. Otherwise infer language from the original prompt and market only from a reliable location signal.

## Selection contract

```json
{
  "generationLocale": {
    "locale": "ja-JP",
    "market": "JP",
    "currency": "JPY",
    "timeZone": "Asia/Tokyo",
    "direction": "ltr"
  },
  "localization": {
    "locale": "ja-JP",
    "messages": {
      "餐厅预约": "レストラン予約",
      "待确认": "確認待ち"
    }
  }
}
```

`localization.messages` must cover every user-facing contract string when source and target locales differ. Translate application names, entity/field labels, option labels, transition labels, navigation, View titles, descriptions, placeholders, empty/loading/error copy, actions, fixtures, metadata, and accessibility labels.

A value equal to its own key is only a translation where the two languages genuinely agree on it — a brand name, a currency code, a unit. Mapping a label back to itself to get past the coverage check (`{ "支付管理": "支付管理" }` in an `ar-SA` product) is not that: `LOCALIZATION_COVERAGE_COPIED_THROUGH` rejects any copied-through entry that reads as prose in a script that is not the target locale's own, both when `forge scaffold` checks the file and again when the contract is compiled from it.

The language of the brief is not the language of the product. A brief written in one language about a business that serves another names an audience, not an output: a Chinese-language request for a Brazilian municipal portal ships Portuguese in every navigation entry, persona name, section title, placeholder, button and empty state, not Portuguese prose framed by Chinese chrome. `GENERATION_LOCALE_MIXED` blocks the release when the contract's user-visible copy splits across two languages, and it runs for `zh` and `ja` too, which the Han-leak sweep does not. Brand names, place names and proper nouns stay in their own script and are not a second language.

Never translate identifiers or authority facts: entity names, field names, relationship keys, role IDs, status values, Action/workflow/query IDs, route IDs, permission rules, owner scope, validation, or state transitions. An option such as `{ "value": "pending", "label": "待确认" }` becomes `{ "value": "pending", "label": "Pending" }`.

## Product implementation

- Use the locale manifest for `html lang`, `dir`, date/number/currency formatting, time zone, address and name order, font coverage, and SEO metadata.
- Format displayed values, do not print them. A declared `date`, `datetime` or `currency` field rendered as `String(value)` shows the storage format: `1938-09-12` is not a date in Brazil, and `1234.5` is not a price anywhere. Render through `Intl.DateTimeFormat`/`Intl.NumberFormat` or `toLocaleDateString` with the generation locale and time zone; format a date-only value in UTC, because parsing `1938-09-12` yields UTC midnight and a westward time zone moves it to the day before. The ISO value stays only inside the `<input type="date">` that edits it.
- Server errors expose stable error codes; product UI renders target-language messages.
- Do not mix untranslated pack copy, compiler defaults, or internal English identifiers into visible UI.
- The scaffolded application shell is product copy, not plumbing. Its navigation accessible name, module search label, coverage count, group headings and persona switcher are emitted in the product locale; a restyle keeps them in that language instead of reverting to the language of the brief or of the scaffold.
- Fixtures must fit the target market without inventing private, transactional, medical, payment, or personal records.

## Verification

Before release, exercise desktop and mobile navigation, forms, loading, empty, error, permission-denied, and state-transition surfaces. Confirm the target language in visible text and accessible names, locale-correct formats, `html lang/dir`, appropriate glyph coverage, and no source-language leakage.
