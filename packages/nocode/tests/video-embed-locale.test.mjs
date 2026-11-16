import assert from 'node:assert/strict';
import test from 'node:test';
import { videoEmbedSrc } from '../template-fragment/structures/video-embed.ts';

test('YouTube controls use the product locale across supported URL forms', () => {
  for (const input of [
    'https://www.youtube.com/watch?v=YQ7J2x1beK8&hl=zh',
    'https://youtu.be/YQ7J2x1beK8',
    'https://www.youtube-nocookie.com/embed/YQ7J2x1beK8',
  ]) {
    const src = new URL(videoEmbedSrc(input, { locale: 'pt-BR' }));
    assert.equal(src.origin, 'https://www.youtube-nocookie.com');
    assert.equal(src.pathname, '/embed/YQ7J2x1beK8');
    assert.equal(src.searchParams.get('hl'), 'pt-BR');
    assert.deepEqual([...src.searchParams.keys()], ['hl']);
  }
});

test('locale normalization does not let a value inject player options', () => {
  const input = 'https://youtu.be/YQ7J2x1beK8';
  assert.equal(new URL(videoEmbedSrc(input, { locale: 'zh_TW' })).searchParams.get('hl'), 'zh-TW');
  for (const locale of ['', 'pt&autoplay=1', 'en?origin=https://example.com', '../../pt']) {
    assert.equal(videoEmbedSrc(input, { locale }), videoEmbedSrc(input));
  }
  assert.equal(videoEmbedSrc('https://evil.example/video', { locale: 'pt-BR' }), null);
  assert.equal(videoEmbedSrc('https://vimeo.com/123456789', { locale: 'pt-BR' }), 'https://player.vimeo.com/video/123456789');
});
