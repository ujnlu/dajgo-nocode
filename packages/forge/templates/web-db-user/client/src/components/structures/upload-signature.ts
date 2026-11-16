// What an upload actually is, as against what it says it is.
//
// The check in `entity-form.tsx` was `file.size` and nothing else. `accept="image/jpeg,…"`
// is a filter on the picker, not a constraint on the value — the dialog offers "all files"
// in every browser that ships one, and a drag-drop or a scripted change never consults it.
// So a `.exe` renamed `photo.png`, announcing `image/png` because the operating system
// reads extensions too, was stored as a data URL on the record and served back to every
// reader of that page. An acceptance review asked for the three together in as many words:
// 「对上传内容同时验证 MIME、文件签名和扩展名，并保持现有大小拒绝反馈」.
//
// Three claims, and only one of them is evidence. The MIME type is what the browser was
// told, the extension is what the file was named, and both are written by whoever supplies
// the file. The first bytes *are* the file. So the signature decides, and the other two are
// checked for agreeing with it — a mismatch is a file pretending, and pretending is the
// case worth stopping.
//
// Not an allowlist of everything: a signature this table cannot name is not a refusal. CSV,
// plain text and JSON have no magic number to read, and inventing one would refuse the
// ordinary attachment a `file` column exists for. Unknown means the size cap and nothing
// else, which is what this had before — for an image field, where the table is complete for
// the three formats the control accepts, unknown *is* a refusal.
//
// React-free and in its own file for the reason `record-naming.ts` gives: the rule can then
// be asserted over real bytes by `node --test`, rather than by a regex over a component's
// source text. The copy stays in the component, so this returns a verdict and never a
// sentence.

export type UploadSignature = {
  readonly label: string;
  /** Empty when the family carries no single MIME worth checking — a .docx is a zip. */
  readonly mimes: readonly string[];
  readonly extensions: readonly string[];
  readonly match: (bytes: Uint8Array) => boolean;
};

export type UploadVerdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'not-an-image' }
  | { readonly ok: false; readonly reason: 'disagrees'; readonly actual: string; readonly claimed: string };

function leadsWith(bytes: Uint8Array, prefix: readonly number[], at = 0): boolean {
  return prefix.every((byte, index) => bytes[at + index] === byte);
}

export const UPLOAD_SIGNATURES: readonly UploadSignature[] = [
  {
    label: 'JPEG',
    mimes: ['image/jpeg'],
    extensions: ['jpg', 'jpeg', 'jpe'],
    match: bytes => leadsWith(bytes, [0xff, 0xd8, 0xff]),
  },
  {
    label: 'PNG',
    mimes: ['image/png'],
    extensions: ['png'],
    match: bytes => leadsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  {
    // `RIFF....WEBP`: the four bytes between the two markers are the length, so the second
    // marker is checked at its own offset rather than by scanning.
    label: 'WebP',
    mimes: ['image/webp'],
    extensions: ['webp'],
    match: bytes => leadsWith(bytes, [0x52, 0x49, 0x46, 0x46])
      && leadsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8),
  },
  {
    label: 'GIF',
    mimes: ['image/gif'],
    extensions: ['gif'],
    match: bytes => leadsWith(bytes, [0x47, 0x49, 0x46, 0x38]),
  },
  {
    label: 'PDF',
    mimes: ['application/pdf'],
    extensions: ['pdf'],
    match: bytes => leadsWith(bytes, [0x25, 0x50, 0x44, 0x46]),
  },
  {
    label: 'MP4',
    mimes: ['video/mp4', 'video/x-m4v'],
    extensions: ['mp4', 'm4v'],
    match: bytes => bytes.length >= 16
      && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0) >= 16
      && String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp'
      && ['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ']
        .includes(String.fromCharCode(...bytes.slice(8, 12))),
  },
  {
    // Audio, and the whole table had none of it. A voice note, a call recording, a song —
    // every one of them was refused by the picker with "a file signature that is not
    // allowed", on every product this renderer builds. Five image formats, one video, three
    // document families, zero audio: not a decision, a missing row.
    // `RIFF....WAVE`, checked at its own offset the way WebP above is.
    label: 'WAV',
    mimes: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
    extensions: ['wav', 'wave'],
    match: bytes => leadsWith(bytes, [0x52, 0x49, 0x46, 0x46])
      && leadsWith(bytes, [0x57, 0x41, 0x56, 0x45], 8),
  },
  {
    // Both spellings: a tagged file starts `ID3`, a bare frame starts 0xFF plus one of the
    // sync bytes. Checking only the first refuses every untagged export.
    label: 'MP3',
    mimes: ['audio/mpeg', 'audio/mp3'],
    extensions: ['mp3'],
    match: bytes => leadsWith(bytes, [0x49, 0x44, 0x33])
      || (bytes[0] === 0xff && [0xfb, 0xf3, 0xf2, 0xfa, 0xe3, 0xe2].includes(bytes[1] ?? -1)),
  },
  {
    // Every Office document and every archive share this one. `mimes` is empty on purpose:
    // a browser reports `application/vnd.openxmlformats-officedocument.…` for a .docx and
    // `application/zip` for a .zip, and both are the same four bytes — so the extension is
    // the only thing here worth agreeing with.
    label: 'ZIP',
    mimes: [],
    extensions: ['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'jar'],
    match: bytes => leadsWith(bytes, [0x50, 0x4b])
      && [0x03, 0x05, 0x07].includes(bytes[2] ?? -1),
  },
];


export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/**
 * The verdict on a candidate upload, from its first bytes and its two claims.
 *
 * `bytes` is the head of the file — sixteen is enough for every signature in the table, and
 * the point of refusing early is not to have read four megabytes to do it. `imageMimes` is
 * the control's own accept list, passed rather than imported so this file states no policy
 * about which image formats a product takes.
 */
export function classifyUpload(
  bytes: Uint8Array,
  name: string,
  type: string,
  { isImage, imageMimes }: { isImage: boolean; imageMimes: readonly string[] },
): UploadVerdict {
  const signature = UPLOAD_SIGNATURES.find(entry => entry.match(bytes)) ?? null;
  const extension = extensionOf(name);
  const mime = type.split(';')[0].trim().toLowerCase();

  if (isImage) {
    const accepted = new Set(imageMimes);
    if (!signature || !signature.mimes.some(candidate => accepted.has(candidate))) {
      return { ok: false, reason: 'not-an-image' };
    }
  }
  if (!signature) return { ok: true };
  if (extension !== '' && !signature.extensions.includes(extension)) {
    return { ok: false, reason: 'disagrees', actual: signature.label, claimed: `.${extension}` };
  }
  if (mime !== '' && signature.mimes.length > 0 && !signature.mimes.includes(mime)) {
    return { ok: false, reason: 'disagrees', actual: signature.label, claimed: mime };
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ provenance */

/**
 * The stored file's own fingerprint, carried on the value that holds it.
 *
 * An upload here is an inline `data:` URL, so the bytes and the record travel together
 * and there is no object store to ask "is this still the file that was uploaded". The
 * MIME check above answers *what kind* of file arrived; it cannot answer whether the one
 * being read back is the one that was written. A delivered contract console was scored on
 * exactly that gap — 「保存可校验 MIME/哈希的原始合同文件」 — with the MIME half already
 * present and the hash half absent.
 *
 * `;sha256=` is an ordinary data-URL parameter, the same mechanism `;name=` already uses:
 * browsers ignore parameters they do not know, so the URL still opens and still downloads.
 * That makes the value self-verifying — recompute SHA-256 over the base64 payload and
 * compare — without a second column, a migration, or a server round trip.
 *
 * Written only when the browser will compute one. `crypto.subtle` exists solely in a
 * secure context, so a product served over plain HTTP gets a file with no digest rather
 * than a crash or, worse, a digest of nothing. Absent is honest; fabricated is not.
 */
export function withFileDigest(dataUrl: string, digest: string): string {
  const marker = ';base64,';
  const cut = dataUrl.indexOf(marker);
  if (cut < 0 || !/^[0-9a-f]{64}$/u.test(digest)) return dataUrl;
  return `${dataUrl.slice(0, cut)};sha256=${digest}${dataUrl.slice(cut)}`;
}

/**
 * The same URL, carrying the file's own name.
 *
 * 服务端对每一个写进 `image` / `file` 列的 data URL 有两条硬要求:带一个**有扩展名**的文件名,
 * 带一个 SHA-256。两条都在 `upload-values.ts` 里,答案是 400 加一句中文,而 typecheck、build
 * 和全部静态门一个都看不见它 —— 唯一知道要加这两段的地方是 `entity-form.tsx` 自己私有的两个
 * 函数。于是任何**不经过那个表单**往图片列写值的写入者(手写页里的画布导出、以后某个批量
 * 工具)都会撞上这堵墙,而它撞上的时候错误里没有一个字提到这两个参数是谁加的。
 *
 * 所以这两件事挪到这里,和 `withFileDigest` 并排:它们是「一个可存的 data URL 长什么样」的
 * 三分之二,不是那个表单的实现细节。
 */
export function withFileName(dataUrl: string, name: string): string {
  const marker = ';base64,';
  const cut = dataUrl.indexOf(marker);
  if (cut < 0 || name === '') return dataUrl;
  return `${dataUrl.slice(0, cut)};name=${encodeURIComponent(name)}${dataUrl.slice(cut)}`;
}

/**
 * SHA-256 over the bytes a `data:` URL carries, hex, or `null` when this context cannot
 * compute one (`crypto.subtle` exists only in a secure context — HTTPS or localhost).
 *
 * 画布导出的是一个 data URL,不是一个 `File`,所以按 `File` 算指纹的那条路对它不成立。
 */
export async function sha256OfDataUrl(dataUrl: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  const marker = ';base64,';
  const cut = dataUrl.indexOf(marker);
  if (!subtle || cut < 0) return null;
  try {
    const binary = atob(dataUrl.slice(cut + marker.length));
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/** The digest a stored file carries, or `null` when it carries none. */
export function fileDigestOf(value: string): string | null {
  if (!value.startsWith('data:')) return null;
  const found = /;sha256=([0-9a-f]{64})/u.exec(value)?.[1];
  return found ?? null;
}

/** The base64 payload a `data:` URL holds, or `null` when the value is not one. */
export function filePayloadOf(value: string): string | null {
  if (!value.startsWith('data:')) return null;
  const cut = value.indexOf(';base64,');
  return cut < 0 ? null : value.slice(cut + ';base64,'.length);
}
