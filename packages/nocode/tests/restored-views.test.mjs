import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import {
  rememberRestored, replayRestored, restoredEntities,
} from '../scripts/restored-views.mjs';

// 裁剪在每次 scaffold 都会跑,包括 `redomain` 里那次 `--restart`。于是一次 `nocode restore`
// 找回来的视图会被第二次原样拿走,而 payload、契约、pack 里都没有任何东西记得有人要过它们。
// 实测(59 模块的酒店控制台):restore 拿回 15 个视图、渲染 62 个;redomain 之后渲染 46 个,
// 那一轮靠人把同样十三个实体名再打一遍。忘了打,就是少十五个页面而所有门全绿 ——
// 下游每道门读的都是裁剪后的契约,谁都看不见一个不在契约里的页面。
async function rootWith({ entities = null, declared = ['Alpha', 'Beta'] } = {}) {
  const root = await scratchDir('restored-');
  if (entities) {
    await mkdir(path.join(root, 'forge'), { recursive: true });
    await writeFile(path.join(root, 'forge', 'restored-views.json'), JSON.stringify({ entities }));
  }
  const appRoot = path.join(root, 'generated-app');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'industry', 'final-app-definition.json'),
    JSON.stringify({ app: { entities: declared.map(name => ({ name })) } }),
  );
  return { root, appRoot };
}

const forgeOk = restored => ({
  runForge: async args => ({ code: 0, stdout: JSON.stringify({ status: 'ok', restored }), stderr: '', args }),
  parseForgeJson: text => JSON.parse(text),
});

test('账本是并集，重复要一次不会翻倍', async () => {
  const { root } = await rootWith();
  assert.deepEqual(await restoredEntities(root), []);
  await rememberRestored(root, ['Alpha', 'Beta']);
  await rememberRestored(root, ['Beta', 'Gamma']);
  assert.deepEqual(await restoredEntities(root), ['Alpha', 'Beta', 'Gamma']);
  // 写在运行根下,不在 app 下:`--restart` 会把整个 app 挪进归档,
  // 一份跟着被挪走的记忆不叫记忆。
  await readFile(path.join(root, 'forge', 'restored-views.json'), 'utf8');
});

test('读不动的账本等于空账本，不是一次拒绝', async () => {
  const { root } = await rootWith();
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge', 'restored-views.json'), '{ 半个 JSON');
  assert.deepEqual(await restoredEntities(root), []);
});

test('重启时按账本自己要回来，且只要新契约还认的那些', async () => {
  const { root, appRoot } = await rootWith({ entities: ['Alpha', 'Gone'], declared: ['Alpha', 'Beta'] });
  const calls = [];
  const forge = forgeOk([{ view: 'alpha-board', for: 'Alpha' }]);
  const replay = await replayRestored(root, appRoot, {
    ...forge,
    runForge: async args => { calls.push(args); return forge.runForge(args); },
  });
  assert.equal(replay.status, 'ok');
  assert.deepEqual(replay.replayed, ['Alpha']);
  // 域里已经没有的实体先剔掉:`forge restore` 对一个不认识的名字是整批 blocked,
  // 一个改过名的实体会把其余还在的一起拖下水。
  assert.deepEqual(replay.dropped, ['Gone']);
  assert.deepEqual(calls[0], ['restore', root, 'Alpha']);
});

test('账本为空时一句话都不说', async () => {
  const { root, appRoot } = await rootWith();
  assert.equal(await replayRestored(root, appRoot, forgeOk([])), null);
});

test('要不回来也不会把这次脚手架判死', async () => {
  const { root, appRoot } = await rootWith({ entities: ['Alpha'] });
  const replay = await replayRestored(root, appRoot, {
    runForge: async () => ({ code: 1, stdout: JSON.stringify({ status: 'blocked', problems: ['nope'] }), stderr: '' }),
    parseForgeJson: text => JSON.parse(text),
  });
  // 刚建好的这个 app 不会因为一个省事的动作没重放成功而变错。报出来,不抛。
  assert.equal(replay.status, 'blocked');
  assert.deepEqual(replay.replayed, ['Alpha']);
  assert.match(replay.note, /nocode restore <root> Alpha/u);
});

test('域整个换掉、账本里一个都不剩时，说的是没得重放', async () => {
  const { root, appRoot } = await rootWith({ entities: ['Gone'], declared: ['Alpha'] });
  const replay = await replayRestored(root, appRoot, forgeOk([]));
  assert.equal(replay.status, 'nothing-to-replay');
  assert.deepEqual(replay.dropped, ['Gone']);
});

test('重放排在 renderApp 之前，否则要回来的视图这一轮画不到', async () => {
  const source = await readFile(new URL('../scripts/scaffold.mjs', import.meta.url), 'utf8');
  const replayAt = source.indexOf('await replayRestored(');
  const renderAt = source.indexOf('await renderApp(appRoot');
  assert.ok(replayAt > -1 && renderAt > -1);
  assert.ok(replayAt < renderAt, '重放要在渲染之前,不然还得再渲染一次');
  // 而且结果要报出来,和造成它的那次裁剪挨着读。
  assert.match(source, /\.\.\.\(restoredViews \? \{ restoredViews \} : \{\}\),/u);
});

test('restore 命令自己记账，否则下一次重启还是要人重打一遍', async () => {
  const source = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  const block = source.slice(source.indexOf("if (command === 'restore')"));
  assert.match(block.slice(0, 3000), /await rememberRestored\(root, entities\);/u);
});
