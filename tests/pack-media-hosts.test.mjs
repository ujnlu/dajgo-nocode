import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

// A recorded release failed browser QA with five `net::ERR_NAME_NOT_RESOLVED`
// console errors per viewport, on both desktop and mobile, before the model wrote a
// line: toc-restaurant shipped its hero and gallery art on `taiting.dajgo.app`, a host
// that does not exist. The compiler's `safeImageSource` passes any `http(s)://` value
// straight through -- it only synthesizes a placeholder for a relative path -- so a
// pack's media host is the only thing standing between the catalog and a failed run.

const PACKS_ROOT = new URL('../packages/shared/IndustryPacks/', import.meta.url);

// Hosts the catalog already serves art from. Adding one means committing to a host
// that resolves for every generated app, everywhere it is generated.
const SERVED_HOSTS = new Set(['images.unsplash.com', 'images.pexels.com']);

// A CDN URL carries no file extension (`.../photo-1517248135467-4c7edcad34c4?w=1600`),
// so art is found by the key that declares it, not by the shape of the value.
const MEDIA_KEYS = /^(?:image|imageUrl|logo|media|thumbnail|cover|background|photo)$/iu;

const mediaValues = value => {
  const found = [];
  const walk = (node, key = '') => {
    if (typeof node === 'string') {
      if (node.length > 0 && MEDIA_KEYS.test(key)) found.push(node);
      return;
    }
    if (Array.isArray(node)) return void node.forEach(item => walk(item, key));
    if (node && typeof node === 'object') {
      for (const [childKey, child] of Object.entries(node)) walk(child, childKey);
    }
  };
  walk(value);
  return found;
};

const mediaUrls = value => mediaValues(value).filter(art => /^https?:\/\//u.test(art));

// Art the catalog *serves*, which is not the same as every string under a media key.
//
// The filter lives here rather than at each call site because forgetting it is not a
// smaller check, it is a thrown `TypeError: Invalid URL` reported against a pack that is
// correct. One value in the corpus is neither a URL nor a path — `hr-core-operations`
// writes `"photo": "$record.photo"`, the substitution a workflow step fills in — and the
// second test below called `new URL()` on it and died there. A media *binding* has no
// host, and neither does a relative path (`safeImageSource` turns those into a
// placeholder); the incident this file exists for is a host that does not resolve.
const packMedia = async () => {
  const entries = await readdir(PACKS_ROOT, { recursive: true, withFileTypes: true });
  const files = entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => path.join(entry.parentPath ?? entry.path, entry.name));
  const found = [];
  for (const file of files) {
    const relative = path.relative(new URL(PACKS_ROOT).pathname, file);
    for (const art of mediaUrls(JSON.parse(await readFile(file, 'utf8')))) found.push({ relative, art });
  }
  return found;
};

test('every pack serves its art from a host the catalog resolves', async () => {
  const media = await packMedia();

  assert.ok(media.length > 100, 'the catalog ships art; an empty scan means the walk broke');
  for (const { relative, art } of media) {
    const { host } = new URL(art);
    assert.ok(SERVED_HOSTS.has(host), `${relative} serves art from ${host}, which no other pack uses`);
  }
});

// Three packs declared `/industry/<name>.svg` art and no such file ships anywhere in
// the template. `safeImageSource` passes a root-relative path through exactly as it
// passes a remote URL through, so those resolved against the app's own origin and
// answered 404 -- the same defect as the dead host, landing in serverErrors instead of
// consoleErrors. Nothing materializes pack assets into the app, so until something
// does, art has to come from a host that serves it.
test('no pack points at a local file the template does not ship', async () => {
  for (const { relative, art } of await packMedia()) {
    assert.doesNotMatch(
      art,
      /^\//u,
      `${relative} declares ${art}, which resolves against the app origin where nothing serves it`,
    );
  }
});

// The allowlist is the guard, so it may not quietly grow a host nothing serves from.
test('every allowed host is one the catalog actually uses', async () => {
  const used = new Set((await packMedia()).map(({ art }) => new URL(art).host));

  for (const host of SERVED_HOSTS) assert.ok(used.has(host), `${host} is allowed but unused`);
});

// The incident itself: this pack's five entries are what the run reported, one per
// console error, and each must now name a dish rather than a dead host.
test('the restaurant pack ships five distinct served images', async () => {
  const definition = new URL('toc/toc-restaurant/app-definition.json', PACKS_ROOT);
  const urls = mediaUrls(JSON.parse(await readFile(definition, 'utf8')));

  assert.equal(urls.length, 5);
  assert.equal(new Set(urls).size, 5, 'one photo reused across dishes is not dish art');
  for (const url of urls) assert.doesNotMatch(url, /dajgo\.app/u, 'the dead host is back');
});
