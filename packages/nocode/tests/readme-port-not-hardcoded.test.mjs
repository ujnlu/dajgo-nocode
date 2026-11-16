import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { repoFile } from './paths.mjs';

// U26：README 的两条启动命令后面硬编码 `http://localhost:3000`，而服务实际绑的是
// 环境里 `PORT` 指定的那个端口 —— preview 就是这么分配的。照 README 打不开。
//
// 不是「3000 这个数字选错了」，是 README 在替一个它读不到的值作答。
// `server/_core/index.ts` 的规则写得很清楚：`PORT` 是契约（`process.env.PORT`），
// 没有人指名时才落到 3000，而且 `MANUS_PORT_MAY_SHIFT=1` / 无名端口时会往前扫，
// 绑到哪个端口是运行期才知道的。它绑完自己会印一行
// `Server running on http://localhost:<port>/` —— 那一行才是权威。
//
// 所以修法是让 README 指向服务自己宣布的那个端口，而不是换一个硬编码的数字。
const READMES = [
  'new-sKills/templates/web-db-user/README.md',
  'new-sKills/templates/web-db-user/README.slim.md',
];
const SERVER = 'new-sKills/templates/web-db-user/server/_core/index.ts';

const read = async file => readFile(await repoFile(file), 'utf8');

test('服务端仍然按 PORT 绑定并宣布实际端口 —— README 要照着它说', async () => {
  const source = await read(SERVER);
  assert.match(source, /process\.env\.PORT/u,
    'server 不再读 PORT 了？那这条测试的前提要跟着改');
  assert.match(source, /Server running on http:\/\/localhost:\$\{port\}/u,
    'server 不再宣布它绑到的端口了？README 就没有可以指向的权威了');
});

test('README 的启动命令不硬编码 localhost:3000', async () => {
  for (const file of READMES) {
    const source = await read(file);
    const offenders = [...source.matchAll(/.*localhost:3000.*/gu)].map(match => match[0].trim());
    assert.deepEqual(offenders, [],
      `${file} 还在硬编码 localhost:3000（${offenders.length} 处）—— `
      + 'preview 分配的是别的端口，照这行打不开：\n  ' + offenders.join('\n  '));
  }
});

test('README 改为指向服务自己印出来的那一行，而不是换个数字', async () => {
  for (const file of READMES) {
    const source = await read(file);
    // 两条命令（`pnpm dev` 和 `pnpm start`）后面都得有交代。
    // 判据是「提到 PORT 或者提到那行输出」，而不是又出现一个裸的端口号。
    assert.match(source, /PORT|Server running on/u,
      `${file} 删掉了 3000 但没告诉读者去哪儿找端口 —— 那是把问题从「错」变成「没说」`);
    // 也不许换成另一个硬编码端口糊过去。
    const bare = [...source.matchAll(/http:\/\/localhost:(\d+)/gu)].map(match => match[1]);
    assert.deepEqual(bare, [],
      `${file} 把端口换成了另一个硬编码值（${bare.join(', ')}）—— 同一个缺陷换了个数字`);
  }
});
