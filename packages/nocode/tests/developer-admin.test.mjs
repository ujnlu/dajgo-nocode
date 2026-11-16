// 开发者接口那一节的客户端形状:签发/停用/删除 API 密钥、Webhook 订阅与投递日志、REST 用法。
//
// 服务端那一半在 `new-sKills/tests/adapter-developer.test.mjs` 里**执行**过。这里钉的是三样
// 静态判据不会自己回归的东西:
//   1. 过程名与服务端逐条对齐 —— 客户端拼错一个名字,浏览器里是运行时 404,而 tsc 全绿
//      (`*-router.ts` 交给 router.ts 的是宽类型),所以只有读源码比对能发现。
//   2. 明文只出现在签发那一次的答复里 —— 从列表里读 `secret` 是这一族最容易犯的错,
//      因为 `saveWebhook` 的返回值和 `listWebhooks` 的行长得像。
//   3. 导出/翻页/重放这些控件不是灰的、不是没有 handler 的。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 开标签要按花括号深度扫到真正的 `>`。非贪婪的 `<button[\s\S]*?>` 会在属性表达式里的
// `count > 0` 上提前收口 —— `inert-controls.mjs` 早就为这一条改过一次,这里不再重犯:
// 截断之后读到的是半个标签,而焦点环通常写在后半截。
function openingTags(code, tag) {
  const tags = [];
  for (const open of code.matchAll(new RegExp(`<${tag}(?=[\\s/>])`, 'gu'))) {
    let index = open.index + open[0].length; let depth = 0; let quote = null; let end = -1;
    while (index < code.length) {
      const character = code[index];
      if (quote) { if (character === '\\') index += 1; else if (character === quote) quote = null; }
      else if (character === '"' || character === "'") quote = character;
      else if (character === '{') depth += 1;
      else if (character === '}') depth = Math.max(0, depth - 1);
      else if (character === '>' && depth === 0) { end = index; break; }
      index += 1;
    }
    if (end !== -1) tags.push(code.slice(open.index, end + 1));
  }
  return tags;
}

const read = file => readFile(path.join(ROOT, file), 'utf8');
const panel = await read('template-fragment/structures/developer-admin.tsx');
const adapter = await sharedFile('ProviderAdapters', 'local-sqlite', 'server', 'manus-domain');
const router = await readFile(path.join(adapter, 'developer-router.ts'), 'utf8');

test('固定签名,非管理员什么都不画 —— 不是画成灰的', () => {
  assert.match(panel, /export function DeveloperAdminSection\(\): JSX\.Element \| null \{/u);
  assert.match(panel, /import \{ useState, type FormEvent, type JSX \} from 'react';/u,
    'React 19 的类型里没有全局 JSX 命名空间,签名要自己把它导进来');
  assert.match(panel, /const administrator = status\.data\?\.admin === true;/u);
  assert.match(panel, /if \(!administrator\) return null;/u);
  // 服务端同一条判据:只有 developerStatus 对任何登录者答话,其余全过 requireAdministrator。
  assert.match(router, /developerStatus: businessProcedure\.query/u);
  for (const procedure of ['apiKeysList', 'apiKeysCreate', 'apiKeysUpdate', 'apiKeysDelete', 'webhooksList', 'webhooksSave', 'webhooksDelete', 'webhooksTest', 'webhooksDeliveries', 'webhooksReplay']) {
    const at = router.indexOf(`    ${procedure}:`);
    assert.notEqual(at, -1, `服务端没有 ${procedure}`);
    assert.match(router.slice(at, at + 1400), /requireAdministrator\(ctx/u, `${procedure} 必须过 requireAdministrator`);
  }
});

test('客户端叫的每一个过程名,服务端逐条都在 —— 拼错在浏览器里是 404,不是编译错误', () => {
  const called = [...panel.matchAll(/trpc\.manusDomain\.([A-Za-z]+)\.use(?:Query|Mutation)/gu)].map(match => match[1]);
  assert.ok(called.length >= 9, `只找到 ${called.length} 处调用`);
  const exposed = new Set([...router.matchAll(/\n    ([A-Za-z]+): businessProcedure/gu)].map(match => match[1]));
  assert.ok(exposed.size >= 12, `服务端只读出 ${exposed.size} 条过程`);
  for (const name of new Set(called)) {
    assert.ok(exposed.has(name), `developer-router.ts 里没有 ${name}`);
  }
  // 数据只走 tRPC:没有裸 fetch 去打自己家的过程。
  assert.doesNotMatch(panel, /fetch\(\s*['"`]\/api\/trpc/u);
});

test('明文只在签发那一次:密钥与 Webhook 的 secret 都从 mutation 的答复里取,不从列表里读', () => {
  assert.match(panel, /data-one-time-secret/u);
  assert.match(panel, /setKeySecret\(\{ name: result\.key\.name as string, secret: result\.secret as string \}\)/u);
  assert.match(panel, /if \(result\.secret\) setHookReveal\(/u,
    '更新已有订阅时服务端不回 secret,这里不能把 undefined 当明文画出来');
  // 列表行的类型里没有 secret —— 有它就说明有人打算从列表里读明文。
  const rowTypes = panel.slice(panel.indexOf('type ApiKeyRow'), panel.indexOf('type RoleOption'));
  assert.doesNotMatch(rowTypes, /secret/u, '列表行不该有 secret 字段');
  // 服务端也只在这两处回明文。
  assert.match(router, /return refusing\(\(\) => createApiKey\(\{ \.\.\.input, createdBy: actor\.id \}\)\);/u);
});

test('写完都失效对应的读:密钥表、订阅表、投递日志', () => {
  assert.match(panel, /const refreshKeys = \(\) => utils\.manusDomain\.apiKeysList\.invalidate\(\);/u);
  assert.match(panel, /utils\.manusDomain\.webhooksList\.invalidate\(\), utils\.manusDomain\.webhooksDeliveries\.invalidate\(\),/u);
  for (const mutation of ['apiKeysCreate', 'apiKeysUpdate', 'apiKeysDelete']) {
    assert.match(panel, new RegExp(`${mutation}\\.useMutation\\(\\{ onSuccess: \\(\\) => \\{ void refreshKeys\\(\\); \\} \\}\\)`, 'u'),
      `${mutation} 写完必须让密钥表重读`);
  }
  for (const mutation of ['webhooksSave', 'webhooksDelete', 'webhooksTest', 'webhooksReplay', 'webhooksSweep']) {
    assert.match(panel, new RegExp(`${mutation}\\.useMutation\\(\\{ onSuccess: \\(\\) => \\{ void refreshHooks\\(\\); \\} \\}\\)`, 'u'),
      `${mutation} 写完必须让订阅表与投递日志重读`);
  }
});

test('投递日志按游标翻页,两个方向都有出口,重放是每行自己的控件', () => {
  assert.match(panel, /webhooksDeliveries\.useQuery\(\s*\{ limit: 20, \.\.\.\(cursor \? \{ cursor \} : \{\}\) \}/u);
  assert.match(panel, /data-business-utility="deliveries-older"/u);
  assert.match(panel, /data-business-utility="deliveries-newer"/u);
  // 「更新」这一步靠自己记住来路:服务端只给 nextCursor,没有 previousCursor。
  assert.match(panel, /setTrail\(current => \[\.\.\.current, cursor \?\? ''\]\); setCursor\(nextCursor\);/u);
  assert.match(panel, /const next = \[\.\.\.trail\]; const back = next\.pop\(\) \?\? null;/u);
  assert.match(panel, /data-business-utility="replay-delivery"/u);
  assert.match(panel, /replay\.mutate\(\{ deliveryId: delivery\.id \}/u);
  assert.match(router, /listWebhookDeliveries\(input \?\? \{\}\)/u);
});

test('REST 用法里的基址来自服务端,实体来自契约里第一个这个人读得到的 —— 不是写死的示例', () => {
  assert.match(panel, /const restBase = \(status\.data\?\.restBase as string \| undefined\) \?\? '\/api\/v1';/u);
  assert.match(panel, /CONTRACT\.entities\.find\(entity => permissions\[entity\.name\]\?\.canRead\)/u);
  assert.match(panel, /data-rest-example/u);
  assert.match(panel, /Authorization: Bearer/u);
  // 服务端答的就是这个基址,两边不能各写各的。
  assert.match(router, /restBase: REST_BASE_PATH/u);
});

test('删除要问一句,而且走产品自己的确认框', () => {
  assert.match(panel, /await requestConfirm\(COPY\.confirmRemoveKey, 'delete'\)/u);
  assert.equal((panel.match(/await requestConfirm\(/gu) ?? []).length, 2, '密钥与订阅两处删除都要问');
  assert.doesNotMatch(panel, /window\.confirm\(/u);
});

test('控件的地板:每个 button 带焦点环,没有一个是灰的', () => {
  assert.doesNotMatch(panel, /disabled=\{/u, 'disabled 控件会让 Playwright 等到超时;该缺席就缺席');
  assert.doesNotMatch(panel, /className="[^"]*\brounded\b(?!-)/u, '裸 rounded 不在词表里');
  const code = panel.replace(/^\s*\/\/.*$/gmu, '');
  const buttons = openingTags(code, 'button');
  assert.ok(buttons.length >= 8, `只找到 ${buttons.length} 个按钮`);
  for (const tag of buttons) {
    assert.match(tag, /PRIMARY_ACTION|SECONDARY_ACTION|QUIET_ACTION|QUIET_DESTRUCTIVE|FOCUS_RING/u,
      `这个按钮没有焦点环:\n${tag.slice(0, 160)}`);
  }
});

test('每一句界面文案十五门齐全,和其它结构件同一张表', () => {
  const tables = [...panel.matchAll(/pick\(\{([\s\S]*?)\}\)/gu)];
  assert.ok(tables.length >= 30, `文案表太少: ${tables.length}`);
  for (const [, body] of tables) {
    for (const locale of ['zh', 'en', "'zh-TW'", 'ja', 'ko', 'ar', 'tr', 'de', 'fr', 'es', 'pt', 'it', 'ru', 'pl', 'in']) {
      assert.match(body, new RegExp(`(^|[{,\\s])${locale}\\s*:`, 'u'), `缺 ${locale}: ${body.slice(0, 60)}`);
    }
  }
});
