// Which stored files a detail surface can show in place, and what it shows.
//
// A `file` column used to have exactly two readings: a player, for the audio and video
// subtypes `FieldValue` recognises, and a download anchor for everything else. A contract
// PDF, a delivery note in `.txt`, a price list in `.csv` — the documents a business
// product is *about* — all landed on the anchor, and on a detail page that anchor is the
// whole answer: the reader opens a record to read the document and is handed a save
// dialog instead. Graded on a delivered contract console as 「无法在线预览合同」.
//
// Two kinds, and the list is closed on purpose:
//
//   pdf   every browser this renderer ships to draws one inside an `<iframe>` with no
//         library; nothing else in the office family does (a `.docx` in a frame is a
//         download prompt again).
//   text  `.txt` / `.md` / `.csv` are readable as they are. Markdown is shown as its
//         source rather than rendered: a renderer is a dependency and an injection
//         surface, and the source of a README is legible.
//
// Where the file lives decides how much this module can answer on its own. A file the
// form's picker stored is a `data:` URL, so its text is right here and is decoded below.
// An `http(s)` link is only classified; the surface fetches it when the reader asks,
// because a cross-origin fetch can be refused and a refusal is the surface's to explain.
//
// Its own file, with no React import, so `node --test` loads it directly and asserts the
// classification and the decode rather than grepping the renderer for a regex.

export const TEXT_PREVIEW_LIMIT = 4000;

export type TextPreview = { readonly text: string; readonly truncated: boolean };

export type DocumentPreview =
  | { readonly kind: 'pdf' }
  // `inline` is the decoded text for a stored file, `null` for a link the surface has
  // to fetch first.
  | { readonly kind: 'text'; readonly inline: TextPreview | null };

const PDF_DATA = /^data:application\/pdf[;,]/iu;
const TEXT_DATA = /^data:text\/(?:plain|markdown|x-markdown|csv)[;,]/iu;
const PDF_NAME = /\.pdf$/iu;
const TEXT_NAME = /\.(?:txt|md|markdown|csv)$/iu;
const HTTP = /^https?:\/\//iu;

// A text longer than the cap is cut, and the cut is said: a preview that ends
// mid-sentence with no notice reads as the whole document.
export function cappedText(text: string): TextPreview {
  return text.length > TEXT_PREVIEW_LIMIT
    ? { text: text.slice(0, TEXT_PREVIEW_LIMIT), truncated: true }
    : { text, truncated: false };
}

// Enough base64 to fill the cap in the widest UTF-8 the cap can hold: 3 bytes a
// character, 4 base64 characters per 3 bytes, so 4 base64 characters per character —
// already a whole quantum, which is what `atob` insists on. Decoding a 4MB payload to
// keep 4000 characters of it is the alternative.
const BASE64_QUANTUM = TEXT_PREVIEW_LIMIT * 4;

// The text a stored `data:text/*` URL carries, up to the cap. `null` when the URL cannot
// be read as text — a malformed payload becomes the plain anchor it always was, not a
// preview of garbage.
export function decodeDataUrlText(href: string): TextPreview | null {
  const comma = href.indexOf(',');
  if (!href.startsWith('data:') || comma < 0) return null;
  const head = href.slice('data:'.length, comma);
  const body = href.slice(comma + 1);
  try {
    if (!/(?:^|;)base64$/iu.test(head)) return cappedText(decodeURIComponent(body));
    const cut = body.length > BASE64_QUANTUM;
    const binary = atob(cut ? body.slice(0, BASE64_QUANTUM) : body);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    // A cut lands anywhere, including inside a multi-byte sequence; the decoder writes
    // U+FFFD for the torn tail and that one character is dropped along with the rest.
    const decoded = new TextDecoder('utf-8').decode(bytes);
    const whole = cappedText(cut ? decoded.replace(/�$/u, '') : decoded);
    return cut ? { text: whole.text, truncated: true } : whole;
  } catch {
    return null;
  }
}

// `name` is the reading `fileNameOf` gives the same href: for a `data:` URL that is its
// `;name=` parameter, for a link the last path segment. The extension is trusted for a
// link because a link carries no type; a stored file is trusted on its MIME type first
// and its name second, because the picker copies whatever type the browser reported and
// a `.md` arrives as `application/octet-stream` on more than one platform.
export function documentPreviewOf(href: string, name: string): DocumentPreview | null {
  const stored = href.startsWith('data:');
  if (!stored && !HTTP.test(href)) return null;
  if (stored ? PDF_DATA.test(href) : PDF_NAME.test(name)) return { kind: 'pdf' };
  if (!(stored && TEXT_DATA.test(href)) && !TEXT_NAME.test(name)) return null;
  if (!stored) return { kind: 'text', inline: null };
  const inline = decodeDataUrlText(href);
  return inline === null ? null : { kind: 'text', inline };
}
