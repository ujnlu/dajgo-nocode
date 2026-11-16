// 三道前置门有没有说清「下一步该做什么」。
//
// PROTOCOL.md 记着 `delivery <root>` 必须在 derive/scaffold **之前**跑，否则 `render` 以
// `DELIVERY_REQUEST_UNREADABLE` 拒绝。而那道门原来回的是一条裸 `ENOENT` 加一个绝对路径：
//
//   ENOENT: no such file or directory, open '/tmp/.../forge/user-prompt.md'
//
// 读到它的人只知道少了个文件，不知道少的是一个**步骤**——那句话里一个字都没提该跑哪条命令。
// 同理 `DELIVERY_DECISION_REQUIRED` 点了文件名却没点命令，而 purpose 那道门说「a supported
// purpose」却从不说支持哪几个。R17-PLAN 第 5 条要求拒绝必须给出可执行的出路。
//
// 钉的是「出路在不在」，不是逐字复述文案：断言落在命令名与那五个取值上，改措辞不会假红。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { readDelivery, validateDeliveryDecision } from '../scripts/delivery-decision.mjs';
import { scratchDir } from './paths.mjs';

test('DELIVERY_REQUEST_UNREADABLE 要点名该跑哪条命令，以及它必须在 derive/scaffold 之前', async () => {
  const root = await scratchDir('r17c-delivery-');
  const result = await readDelivery(root);
  assert.equal(result.code, 'DELIVERY_REQUEST_UNREADABLE');
  assert.match(result.detail, /forge\/user-prompt\.md/u, '要说清缺的是哪个文件');
  assert.match(result.detail, /nocode delivery <root>/u, '要点名下一步那条命令');
  assert.match(result.detail, /before/iu);
  assert.match(result.detail, /derive/u);
  assert.match(result.detail, /scaffold/u);
  // 原始 errno 不能丢：它是「路径是否如你所想」的唯一证据。
  assert.match(result.detail, /ENOENT/u);
});

test('DELIVERY_DECISION_REQUIRED 要给出从草稿到冻结的两步', async () => {
  const root = await scratchDir('r17c-delivery-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), 'Build a thing.\n');
  const result = await readDelivery(root);
  assert.equal(result.code, 'DELIVERY_DECISION_REQUIRED');
  assert.match(result.detail, /nocode delivery <root>/u, '第一步：取草稿');
  assert.match(result.detail, /--file/u, '第二步：冻结');
});

test('purpose 那道门要把它接受的五个取值列出来', () => {
  const request = 'Build a thing.\n';
  const result = validateDeliveryDecision(request, {
    schemaVersion: 1,
    mode: 'server',
    requestHash: createHash('sha256').update(request, 'utf8').digest('hex'),
    evidence: [{ start: 0, end: 14, text: 'Build a thing.', scope: 'current', purpose: 'storage', mode: 'server' }],
  });
  assert.equal(result.code, 'DELIVERY_EVIDENCE_INVALID');
  for (const purpose of ['delivery', 'business-authority', 'cache', 'preferences', 'other']) {
    assert.ok(result.detail.includes(purpose), `拒绝信息里要点名 \`${purpose}\`：${result.detail}`);
  }
});

test('合法的 purpose 照旧收——补文案没有把门改宽', () => {
  const request = 'Build a thing.\n';
  const result = validateDeliveryDecision(request, {
    schemaVersion: 1,
    mode: 'server',
    requestHash: createHash('sha256').update(request, 'utf8').digest('hex'),
    evidence: [{ start: 0, end: 14, text: 'Build a thing.', scope: 'current', purpose: 'delivery', mode: 'server' }],
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.delivery, 'server');
});
