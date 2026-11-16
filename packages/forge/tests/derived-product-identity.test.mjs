import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ── 1. The product's own name reaches package.json on the derive path ──────────────
//
// `bootstrap-selection` writes `projectName` from the pack `brief` resolved, and `derive`
// then replaces that pack with one it authors from the request — updating `industryPack`
// and `industryPackRoot`, and not `projectName`. Nothing downstream reconciled them, so
// `package.json` shipped the *guessed* pack's slug. Measured on a delivered personal-brand
// site whose request says the project is named `asus-empire`: `package.json` read
// `app-promo-operations`, the pack `brief` landed on, and the frozen rubric scored its own
// criterion (「验证项目名称为 asus-empire，在代码或配置中体现」) at zero.
//
// Every derived product carries this, because every derived product reached `derive` by
// the resolved pack being wrong for it.
test('a derived run names the package after the pack derive authored, not the one brief guessed', async () => {
  const source = await readFile(path.join(ROOT, 'scripts/stages.mjs'), 'utf8');
  const at = source.indexOf('function derivedProjectName(selection) {');
  assert.ok(at > 0, 'stages.mjs no longer decides the derived project name');
  const body = source.slice(at, source.indexOf('\n}', at));

  // Evaluated rather than pattern-matched: the shape of the answer is the whole point.
  const derivedProjectName = new Function(`${source.slice(at, source.indexOf('\n}', at))}\n}\nreturn derivedProjectName;`)();

  assert.equal(
    derivedProjectName({ industryPackRoot: '/run/app/local-packs', industryPack: 'toc/asus-empire', projectName: 'app-promo-operations' }),
    'asus-empire',
    'the local pack derive authored does not win over the stale projectName');

  // The shipped-corpus path is untouched: no `industryPackRoot`, so the caller's `??`
  // chain is exactly what it always was.
  assert.equal(
    derivedProjectName({ industryPack: 'tob/agriculture-inspection', projectName: 'agriculture-inspection' }),
    null,
    'a pack-path run is being renamed, which this is not allowed to do');

  // Anything npm would refuse as a package name falls back rather than being written.
  for (const industryPack of ['toc/Asus Empire', 'toc/-leading', 'toc/', '']) {
    assert.equal(derivedProjectName({ industryPackRoot: '/x', industryPack }), null,
      `${JSON.stringify(industryPack)} was written into a package name`);
  }
  assert.ok(body.includes('industryPackRoot'), 'the local-pack discriminator is gone');
});

// ── 2. `file` inside `profile` is not an upload ───────────────────────────────────
//
// `retypeMediaFields` turns a `url` field into `file`/`image` when the request talks about
// uploads, and its word lists were unbounded substrings. `file` therefore matched the
// `file` inside **`profile`**: the same delivered brand site declared
// `PlatformLink.profileUrl`「个人资料页」 — the Audiomack/Spotify link an acceptance
// criterion says a visitor clicks — and shipped it as a file picker. `filed`, `filename`
// and `profileImage` are the same shape.
//
// Calibrated over the 417 shipped packs' 67 `url` fields: bounding the Latin alternatives
// changes the verdict on none of them, so the false positives come back at no cost to the
// true ones. CJK stays unbounded, because that script writes no word boundaries.
test('a profile link is not retyped as a file, and a real file field still is', async () => {
  const source = await readFile(path.join(ROOT, 'scripts/derive-domain.mjs'), 'utf8');
  const read = name => {
    const line = source.slice(source.indexOf(`const ${name} = /`));
    return new Function(`return ${line.slice(line.indexOf('/'), line.indexOf(';'))}`)();
  };
  const DOC = read('UPLOADED_DOCUMENT');
  const IMG = read('UPLOADED_IMAGE');
  const SITE = read('A_SITE_NOT_A_FILE');
  // The order `retypeMediaFields` applies: image, then the site exemption, then document.
  const verdict = (label, name) => {
    const words = `${label} ${name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2')}`;
    return IMG.test(words) ? 'image' : SITE.test(words) ? null : DOC.test(words) ? 'file' : null;
  };

  assert.equal(verdict('个人资料页', 'profileUrl'), null, 'a profile link is retyped as a file');
  assert.equal(verdict('归档', 'filedUnder'), null, '`filed` is read as `file`');
  // The true positives the rule exists for.
  assert.equal(verdict('模板文件', 'templateFileUrl'), 'file');
  assert.equal(verdict('文件地址', 'fileUrl'), 'file');
  assert.equal(verdict('文档链接', 'documentUrl'), 'file');
  // Image wins over the site exemption, so a cover is a picture whatever sits next to it.
  assert.equal(verdict('头像', 'profileImage'), 'image');
  assert.equal(verdict('主页封面图', 'homepageCover'), 'image');
  // And an actual home page is still neither.
  assert.equal(verdict('官网', 'websiteUrl'), null);
});
