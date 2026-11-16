// 交付目录里有没有一把真能用的会话密钥。
//
// D5.1 判 0 的那份，理由逐字是「交付目录包含可直接用于本实例会话签名的非占位密钥值，属于实际
// 应用秘密泄露」。根不在谁疏忽 —— `sessionSigningSecret()` 之前直接用 `ENV.cookieSecret`，
// 缺省空串，用空 key 签 HS256 时 `jose` 抛，于是不设 `JWT_SECRET` 就登不上，每一份要演示登录的
// 交付都得有人现编一个值写进 `.env`。模板那一头已经改成「没人填就自己生成一把、落在
// `APP_DATA_DIR` 下」，这道门管的是改完之后照旧写 `.env` 的那些。
//
// 这份测试钉的全是**它必须放过的东西**。一道会对干净交付报红的密钥门，代价是每一轮都要有人
// 去证明那不是密钥；而它要拦的那一件事只有一种形状，一条断言就够。

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';
import { deliverySecretsGate } from '../scripts/verify.mjs';

async function appWith(files) {
  const root = await scratchDir('nocode-delivery-secrets-');
  for (const [relative, body] of Object.entries(files)) {
    const full = path.join(root, relative);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body, 'utf8');
  }
  return root;
}

test('`.env` 里一把真密钥 —— 拦,且说得出是哪个文件哪个键', async () => {
  const root = await appWith({
    '.env': 'JWT_SECRET=9f2c8ab41de74c3b8e5a0d6f71b294ce\nDATABASE_URL=file:.data/app.sqlite\n',
  });
  const report = await deliverySecretsGate(root);
  assert.equal(report.status, 'fail');
  assert.deepEqual(report.leaked, [{ file: '.env', key: 'JWT_SECRET' }]);
});

test('模板自己的 `env.ts` 不算 —— `process.env.X ?? ""` 是读取而不是赋值', async () => {
  // 这一条是这道门能不能留下的关键:`env.ts` 在**每一份**交付里，写法就是 `cookieSecret:
  // process.env.JWT_SECRET ?? ""`。把它读成泄露 = 这道门对所有交付永远红。
  const root = await appWith({
    'server/_core/env.ts': 'export const ENV = {\n  cookieSecret: process.env.JWT_SECRET ?? "",\n};\n',
  });
  assert.equal((await deliverySecretsGate(root)).status, 'pass');
});

test('占位符不算 —— 交付说明里那份 `.env.example` 就是这么写的', async () => {
  // `handover.mjs` 产出的正是这些形状。它们必须过，否则这道门在拦自己的另一支。
  for (const value of [
    '<自己生成一串随机值>', '${JWT_SECRET}', 'your-secret-here', 'change-me',
    'xxxxxxxxxxxx', 'TODO', 'example-secret', '', '""',
  ]) {
    const root = await appWith({ '.env.example': `JWT_SECRET=${value}\n` });
    const report = await deliverySecretsGate(root);
    assert.equal(report.status, 'pass', `占位符 \`${value}\` 被读成了真值`);
  }
});

test('自己生成的那把不算 —— 它住在 `.data/` 下,那是运行数据不是交付源码', async () => {
  // 模板改完之后每一份跑过的交付都会有这个文件。把它算成泄露等于让这道门永远红，而它恰恰是
  // 「不必往 `.env` 里写真值」这件事成立的原因。
  const root = await appWith({
    '.data/session-secret': 'e1b7c40a9d2f38561aec0b94f7d2a63c\n',
    '.env.example': 'JWT_SECRET=<自己生成一串随机值>\n',
  });
  assert.equal((await deliverySecretsGate(root)).status, 'pass');
});

test('`node_modules` 与 `dist` 不看 —— 别人的树,以及自己的产物', async () => {
  const root = await appWith({
    'node_modules/some-pkg/.env': 'JWT_SECRET=aabbccddeeff00112233445566778899\n',
    'dist/assets/bundle.js': 'const JWT_SECRET="aabbccddeeff00112233445566778899";\n',
  });
  assert.equal((await deliverySecretsGate(root)).status, 'pass');
});

test('不是签名密钥的键不看 —— 这道门只管能签会话的那些', async () => {
  const root = await appWith({
    '.env': 'DATABASE_URL=file:.data/app.sqlite\nVITE_APP_ID=demo-app\nPORT=5173\n',
  });
  assert.equal((await deliverySecretsGate(root)).status, 'pass');
});

test('json / ts 里的赋值也认 —— 不只是 `.env`', async () => {
  const root = await appWith({
    'server/config.json': '{\n  "SESSION_SECRET": "b4d17e90ca2f6538ad0c19be74f2a3d6"\n}\n',
  });
  const report = await deliverySecretsGate(root);
  assert.equal(report.status, 'fail');
  assert.equal(report.leaked[0].key, 'SESSION_SECRET');
});

test('`decide` 不叫人换一个值,而是叫人删掉', async () => {
  const root = await appWith({ '.env': 'COOKIE_SECRET=f0e1d2c3b4a596877869504132231405\n' });
  const report = await deliverySecretsGate(root);
  // 「换一个更强的密钥」是这条判词最容易被读成的意思，而那样做交付目录里照旧有一把真值。
  assert.match(report.decide, /删掉/u);
  assert.match(report.decide, /APP_DATA_DIR/u);
});
