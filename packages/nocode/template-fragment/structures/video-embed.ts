// Which stored value may become an embedded player, and what its `src` is.
//
// Reported from a delivered memorial portal: 「纪念视频（YouTube 链接）」 rendered as a bare
// anchor reading `https://www.youtube.com/watch?v=…` on the page whose whole purpose is
// showing that video. Nothing was broken — the field is `url`, and `url` is a link, which
// is the type's own documented meaning ("`url` is for a link somebody visits"). There was
// simply no type in the system that meant *video*: not in `forge derive --help`'s list, not
// in `field-render.tsx`'s sets. A renderer cannot draw a player for a fact nobody stated.
//
// So `video` is a type now, and this is the half of it that decides anything. An
// allow-list, for the same reason `safe-href.ts` next door is one: the value is somebody's
// input and it is about to become an `<iframe src>`, which is a strictly worse place to put
// an unvalidated URL than an `<a href>` — an anchor needs a click, a frame loads on render.
// Blocking the schemes anyone thinks of first is how that bug survives its own fix, so
// nothing reaches an iframe unless this file recognised the host *and* rebuilt the URL from
// the id it parsed out. A value it does not recognise is not embedded; the caller falls
// back to the link, which is what the field used to be and is never wrong.
//
// The hosts are the three a Chinese-market or international product actually pastes. Adding
// one is adding a pattern here and nothing else, which is the point of the shape.
//
// Its own file, no React import, so `node --test` can load it and assert the parse rather
// than grep a component for a call — same rule, same reason, as `safe-href.ts`.

const YOUTUBE_ID = /^[\w-]{11}$/u;
const BILIBILI_ID = /^(?:BV[\w]{10}|av\d+)$/u;
const VIMEO_ID = /^\d{6,12}$/u;

function youtubeEmbed(id: string, locale?: string): string {
  const src = `https://www.youtube-nocookie.com/embed/${id}`;
  const language = locale?.trim().replace(/_/gu, '-');
  // The product's language should also apply to the provider's player controls.
  return language && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/iu.test(language)
    ? `${src}?hl=${encodeURIComponent(language)}`
    : src;
}

/**
 * The `src` an embedded player should load for this stored value, or `null`.
 *
 * `null` is the ordinary answer for anything that is not a recognised video URL, including
 * an empty cell — the caller draws the link it drew before rather than an empty frame.
 */
export function videoEmbedSrc(value: unknown, { locale }: { locale?: string } = {}): string | null {
  const raw = String(value ?? '').trim();
  if (raw === '') return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    // Not an absolute URL. A relative path cannot name a video host, so there is nothing
    // here to recognise — and guessing is what this file exists not to do.
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\.|^m\./u, '').toLowerCase();
  const path = url.pathname.replace(/^\/+|\/+$/gu, '');

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    // `/watch?v=`, `/embed/<id>`, `/shorts/<id>` and `/live/<id>` are the four spellings
    // one product's records can hold at once; each carries the same eleven-character id.
    const id = url.searchParams.get('v')
      ?? (/^(?:embed|shorts|live|v)\/([\w-]+)/u.exec(path)?.[1] ?? null);
    return id && YOUTUBE_ID.test(id) ? youtubeEmbed(id, locale) : null;
  }
  if (host === 'youtu.be') {
    const id = path.split('/')[0];
    return YOUTUBE_ID.test(id) ? youtubeEmbed(id, locale) : null;
  }
  if (host === 'bilibili.com') {
    const id = /^video\/([\w]+)/u.exec(path)?.[1] ?? null;
    return id && BILIBILI_ID.test(id)
      ? `https://player.bilibili.com/player.html?bvid=${id}&autoplay=0`
      : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = /(?:^|\/)(\d{6,12})(?:$|\/)/u.exec(path)?.[1] ?? null;
    return id && VIMEO_ID.test(id) ? `https://player.vimeo.com/video/${id}` : null;
  }
  return null;
}
