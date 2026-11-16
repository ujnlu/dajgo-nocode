import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `scaffold` 前面立着一道交付决定的门：没有 `forge/delivery-decision.json` 就
// `DELIVERY_DECISION_REQUIRED`。对着一个人这是对的——存储词选不了交付形态。但 `corpus` 这条
// 路上没有人：它是 417 个包的机器批跑，每个包的「请求」就是包名那一句话。门立起来之后，
// 全语料回归检查整个跑不出结论，而且是静默地报成 `fail (scaffold)`，读到的人会以为那个包坏了
// ——实测两个包（改过的和没碰过的）停在同一行，所以不是某个包的问题。
const source = await readFile(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/corpus-audit.mjs'), 'utf8');

test('corpus 在 scaffold 之前先冻结交付决定', () => {
  const delivery = source.indexOf("'delivery', '.', '--accept-draft'");
  const scaffold = source.indexOf("'scaffold', '.', '--pack-scope'");
  assert.ok(delivery > 0, '没有找到交付决定这一步');
  assert.ok(scaffold > 0);
  assert.ok(delivery < scaffold, '交付决定必须在 scaffold 之前，否则 scaffold 仍然被门挡下');
});

test('它失败时记在自己的 stage 上，不冒充 scaffold 失败', () => {
  const block = source.slice(source.indexOf("'--accept-draft'"), source.indexOf("'--pack-scope'"));
  assert.ok(block.includes("record.stage = 'delivery'"),
    '一道门挡下来时必须说是哪道门挡的：读到 fail (scaffold) 的人会去查那个包');
});

// 走的是 `--accept-draft` 而不是随手写一份决定：它在请求带有明确的服务端排除或浏览器本地
// 数据层时**会拒绝**，把判断交回作者。包名那一句话按构造不带这两种信号，所以这条路上
// 不是绕过判断，是判断本来就为空。
test('用的是 accept-draft 这条会拒绝的路径，不是自己写一份决定', () => {
  // 判据看的是**写**，不是提到：这个文件名在注释里出现是应该的，出现在一次 writeFile 里
  // 才是绕过——那会跳过 `--accept-draft` 在信号存在时的拒绝。
  assert.ok(!/write\w*\([^)]*delivery-decision/u.test(source),
    'corpus 不该自己写决定文件，那会绕开 --accept-draft 的拒绝');
  assert.ok(!source.includes('DELIVERY_DECISION_REQUIRED\''),
    'corpus 不该把这道门的码特判掉');
});
