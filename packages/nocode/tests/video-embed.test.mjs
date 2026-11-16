// Which stored value may become an `<iframe src>`, run rather than read.
//
// The field this exists for is a memorial portal's 「纪念视频（YouTube 链接）」, which shipped
// as a bare anchor on the page whose purpose is playing it — correctly, because `url` was
// the only type the system had and `url` means a link somebody visits. `video` is a type
// now; this is the half that decides anything, and it decides where a frame may point.
//
// An allow-list, like `safe-href.ts` next door and for a sharper version of the same
// reason: an anchor needs a click, a frame loads on render. Nothing reaches an iframe
// unless the host was recognised **and** the URL was rebuilt from the id parsed out of it,
// so a query string cannot smuggle anything into the `src`.

import assert from 'node:assert/strict';
import test from 'node:test';
import { videoEmbedSrc } from '../template-fragment/structures/video-embed.ts';

test('the four spellings of one YouTube id all reach one player', () => {
  const embed = 'https://www.youtube-nocookie.com/embed/ysz5S6PUM-U';
  for (const url of [
    'https://www.youtube.com/watch?v=ysz5S6PUM-U',
    'https://youtube.com/watch?v=ysz5S6PUM-U',
    'https://m.youtube.com/watch?v=ysz5S6PUM-U',
    'https://youtu.be/ysz5S6PUM-U',
    'https://www.youtube.com/embed/ysz5S6PUM-U',
    'https://www.youtube.com/shorts/ysz5S6PUM-U',
    'https://www.youtube.com/live/ysz5S6PUM-U',
  ]) assert.equal(videoEmbedSrc(url), embed, url);
  // `-nocookie`, deliberately: the field is one line of a memorial page and embedding the
  // tracking host is a decision nobody made on purpose.
  assert.match(videoEmbedSrc('https://www.youtube.com/watch?v=ysz5S6PUM-U'), /youtube-nocookie/u);
});

test('the other two hosts a product actually pastes', () => {
  assert.equal(
    videoEmbedSrc('https://www.bilibili.com/video/BV1xx411c7mD'),
    'https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&autoplay=0',
  );
  assert.equal(videoEmbedSrc('https://vimeo.com/123456789'), 'https://player.vimeo.com/video/123456789');
});

test('anything the list does not name is not embedded', () => {
  // Each of these falls back to the anchor the field had when it was a `url`, which is
  // never wrong — an unrecognised host loses nothing.
  for (const value of [
    'javascript:alert(document.cookie)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example.com/watch?v=ysz5S6PUM-U',
    'https://youtube.com.evil.example/watch?v=ysz5S6PUM-U',
    'https://vimeo.com/notanid',
    'https://www.bilibili.com/video/notabv',
    'not a url at all',
    '/relative/path',
    '',
    null,
    undefined,
  ]) assert.equal(videoEmbedSrc(value), null, JSON.stringify(value));
});

test('the src is rebuilt from the id, never taken from the input', () => {
  // The property that makes an allow-list worth having: whatever else the input carried —
  // extra parameters, a fragment, a second host in the query — none of it survives into
  // the `src`, because the only thing read out of the URL is the id.
  const src = videoEmbedSrc('https://www.youtube.com/watch?v=ysz5S6PUM-U&list=PL&t=90&x=%22onload%3D');
  assert.equal(src, 'https://www.youtube-nocookie.com/embed/ysz5S6PUM-U');
  assert.ok(!src.includes('&'), 'nothing from the query string reaches the frame');
  // An id is exactly eleven characters of the YouTube alphabet; one that is not is not an id.
  assert.equal(videoEmbedSrc('https://www.youtube.com/watch?v=../../etc/passwd'), null);
  assert.equal(videoEmbedSrc('https://www.youtube.com/watch?v=ysz5S6PUM-Uextra'), null);
});
