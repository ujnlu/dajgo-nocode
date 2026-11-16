// 归档打出来之后量归档本身。
//
// 2026-09-07 的 36MB 包：dist 上 `find -type d` 数出一份 playwright-core，`treeSize` 报 34MB，
// 每一道量源目录的门都绿；而 `unzip -v` 说 node_modules 占了包的 58%、21 层。`zip -r` 跟着
// 一条软链走进了构建机的环。所以这道门只认 `unzip -Z` 列出来的条目 —— 收件人解开会得到的
// 东西 —— 不问副本是怎么进来的。这里用真的 `zip` 造坏归档，让每一条判据都开一次口。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, symlink, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { auditArchive } from '../scripts/lib/archive-audit.mjs';
import { scratchDir } from './paths.mjs';

const pkg = async (root, rel, version) => {
  await mkdir(path.join(root, rel), { recursive: true });
  await writeFile(path.join(root, rel, 'package.json'), JSON.stringify({ name: 'playwright-core', version }));
};
const zipUp = (root, name, extra = []) => {
  execFileSync('zip', ['-q', '-r', ...extra, name, 'pkg'], { cwd: root });
  return path.join(root, name);
};
const expect = { ceilingBytes: 20_000_000, playwrightVersion: '1.55.0' };
const bytesOf = async archive => (await readFile(archive)).length;

test('一份干净的归档一条问题都没有', async () => {
  const root = await scratchDir('nocode-audit-clean-');
  await pkg(root, 'pkg/vendor/assets/node_modules/playwright-core', '1.55.0');
  const archive = zipUp(root, 'clean.zip');
  assert.deepEqual(auditArchive(archive, { ...expect, archiveBytes: await bytesOf(archive) }), []);
});

test('嵌套的 node_modules、多份 playwright-core：各自点名，带层数和份数', async () => {
  const root = await scratchDir('nocode-audit-nested-');
  await pkg(root, 'pkg/vendor/assets/node_modules/playwright-core', '1.55.0');
  await pkg(root, 'pkg/vendor/assets/node_modules/node_modules/playwright-core', '1.55.0');
  await pkg(root, 'pkg/vendor/assets/node_modules/node_modules/node_modules/playwright-core', '1.55.0');
  const archive = zipUp(root, 'nested.zip');
  const problems = auditArchive(archive, { ...expect, archiveBytes: await bytesOf(archive) });
  assert.ok(problems.some(line => /nested node_modules \(deepest 3 levels\)/u.test(line)), problems.join('\n'));
  assert.ok(problems.some(line => /playwright-core appears 3 time/u.test(line)), problems.join('\n'));
});

test('归档里的符号链接条目被点名 —— 这正是 36MB 那个包的入口', async () => {
  const root = await scratchDir('nocode-audit-link-');
  await pkg(root, 'pkg/vendor/assets/node_modules/playwright-core', '1.55.0');
  await symlink('/elsewhere', path.join(root, 'pkg/vendor/assets/node_modules/node_modules'));
  const archive = zipUp(root, 'link.zip', ['-y']);   // -y 把链接存成链接，而不是跟进去
  const problems = auditArchive(archive, { ...expect, archiveBytes: await bytesOf(archive) });
  assert.ok(problems.some(line => /1 symlink entry/u.test(line)), problems.join('\n'));
});

test('拷进来的 playwright-core 版本要等于声明的版本 —— 副本来自这台机器，声明来自仓库', async () => {
  const root = await scratchDir('nocode-audit-version-');
  await pkg(root, 'pkg/vendor/assets/node_modules/playwright-core', '1.54.2');
  const archive = zipUp(root, 'version.zip');
  const problems = auditArchive(archive, { ...expect, archiveBytes: await bytesOf(archive) });
  assert.ok(problems.some(line => /is 1\.54\.2, .*declares 1\.55\.0/u.test(line)), problems.join('\n'));
});

test('超过字节上限被点名，且带着两个数', async () => {
  const root = await scratchDir('nocode-audit-size-');
  await pkg(root, 'pkg/vendor/assets/node_modules/playwright-core', '1.55.0');
  const archive = zipUp(root, 'size.zip');
  const bytes = await bytesOf(archive);
  const problems = auditArchive(archive, { ...expect, ceilingBytes: bytes - 1, archiveBytes: bytes });
  assert.ok(problems.some(line => new RegExp(`is ${bytes} bytes, over the ${bytes - 1} ceiling`, 'u').test(line)), problems.join('\n'));
});

// 接线：审计在 zip 之后、写 sha256 之前；不过就删掉归档，坏包不留在 dist 里。
test('build 在 zip 之后审计归档，不过就删掉它', async () => {
  const source = await readFile(new URL('../build.mjs', import.meta.url), 'utf8');
  const zip = source.indexOf("execFileSync('zip'");
  const audit = source.indexOf('auditArchive(archive');
  const sha = source.indexOf("`${archive}.sha256`");
  assert.ok(zip > 0 && audit > zip && sha > audit, '审计在 zip 之后、sha256 之前');
  assert.match(source.slice(audit, sha), /rmSync\(archive, \{ force: true \}\)/u, '不过就删掉归档');
  assert.match(source.slice(audit, sha), /NOCODE_BUILD_ARCHIVE_REJECTED/u);
  assert.match(source, /ARCHIVE_BYTES_CEILING = 20_000_000/u, '上限是写死的数，抬它要改这一行');
});

// 门第一次对着它要拦的东西跑就崩了：Node 的 execFileSync 默认 maxBuffer 1MiB，21 层那个坏归档
// 列表 1.04MB，ENOBUFS。这里造一个列表超过 1MiB 的**干净**归档：不崩、且一条问题都没有，
// 两件事都要成立 —— 只测「不崩」的话，把整段 try 掉返回空数组也能过。
test('列表超过 1MiB 的归档不让门崩掉', async () => {
  const root = await scratchDir('nocode-audit-large-');
  await pkg(root, 'pkg/vendor/assets/node_modules/playwright-core', '1.55.0');
  const wide = path.join(root, 'pkg/many');
  await mkdir(wide, { recursive: true });
  // 16000 条 × ~80 字节的 -Z 行 ≈ 1.25MB。第一版写 12000 条量出来是 936KB，差 11% 没越过
  // 1MiB —— 所以下面那条断言先量夹具再量门：夹具不够大时红的是夹具，不是门。
  await Promise.all(Array.from({ length: 16000 }, (_, i) => writeFile(path.join(wide, `entry-${String(i).padStart(5, '0')}.txt`), '')));
  const archive = zipUp(root, 'large.zip');
  const listing = execFileSync('unzip', ['-Z', archive], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.ok(listing.length > 1024 * 1024, `listing is ${listing.length} bytes; the fixture has to exceed Node's 1MiB default`);
  assert.deepEqual(auditArchive(archive, { ...expect, archiveBytes: await bytesOf(archive) }), []);
});
