/** XML 1.0 character production; the Unicode flag preserves valid surrogate pairs. */
export function normalizeXmlText(value: unknown): string {
  return String(value ?? '').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '');
}

/** Escape text/quoted attributes, preserving whitespace through XML parser normalization. */
export function escapeXmlText(value: unknown): string {
  return normalizeXmlText(value).replace(/[&<>"'\t\n\r]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
    '\t': '&#9;', '\n': '&#10;', '\r': '&#13;',
  }[char]!));
}
