// 「归类口径」与「认定口径」是两份，于是能力子句判据两头不一致，判出一条谁也过不去的死行。
//
// 上一轮（`capability-criteria-shared.test.mjs`）统一的是 `capability-plan.mjs` ↔
// `requirement-trace.mjs`。**剩下的那份不一致在 `semantic-proof.mjs`**：它自己还留着一张
// 私有词表 `requestedCapabilities`（`图片.{0,12}(?:识别|解析)`、`文件.{0,12}(?:上传|校验)`、
// `会话.{0,12}(?:失效|撤销)` 那一批按字符距离写的窗口），和共享的 `CAPABILITY_CLAUSES`
// 不是同一份，连**能力名的命名空间都不一样**：私有表产出 `ocr`/`xlsx`/`upload`/`session`，
// 共享判据产出 `import.ocr`/`import.xlsx`/`identity.idleExpiry`。
//
// 最要命的是私有表凭空多出两条共享判据里**根本不存在**的能力：`upload` 和 `session`。
// 它们没有任何编译产物能对应上（`PACKAGE_BY_CAPABILITY` 里没有，`capabilityPlan` 也从不产出），
// 于是一条被判成要 `upload` 的需求，交付方**无论怎么写都过不去**——
// 要它证明的那条能力名不在任何契约的词汇表里。实测就是这个：一项能力被归为 blocked，
// 交付方拿不到 `action:` 键，试了三种写法都无法通过。
//
// 还有一个方向的漂开：`requested.size === 0` 被直接当成 `blocked`
// （文案 `unresolved capability`）。归类端把一句话送进 capability 支，认定端一条能力都认不出来，
// 这不是「交付方少编译了一个模块」，而是**两端口径不一致**——却按前者扣分。
//
// 修法方向是把认定口径收到共享判据那一份上，而不是把阀门调松：下面同时钉住
// 「点名了而没装 → 仍 blocked」和「装了而没收据 → 仍 needs-ai」两条，
// 保证真的未实现继续被拦住。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildSemanticProofLedger, semanticEvidenceIdentity,
} from '../scripts/lib/semantic-proof.mjs';
import { CAPABILITY_CLAUSES, requestedCapabilities } from '../scripts/lib/capability-plan.mjs';

function definition({ capabilities = [], fileField = true } = {}) {
  return {
    app: {
      locale: 'zh-CN',
      capabilities,
      entities: [{
        name: 'Doc',
        fields: [
          { name: 'id', type: 'string' },
          ...(fileField ? [{ name: 'scan', type: 'file' }] : []),
          { name: 'title', type: 'string' },
        ],
      }],
      views: [{ id: 'DocList', kind: 'List', entity: 'Doc', actions: ['create'] }],
      roles: { admin: { access: '*' } },
    },
    __capabilityPlan: { capabilities },
  };
}

// 一条需求 + 一份**已绑定**的收据（digest 对得上，所以收据是真的被采信的）。
function rowFor(text, def, runtime = []) {
  const requirements = [{
    id: 'r1', source: 'user', text,
    contractKeys: ['entity:Doc', 'view:DocList'],
  }];
  const evidence = {
    schemaVersion: 2,
    ...semanticEvidenceIdentity(requirements, def),
    runtime: runtime.length > 0 ? { r1: runtime } : {},
  };
  return buildSemanticProofLedger(requirements, def, evidence).requirements[0];
}

test('认定口径不许要求一条共享判据里不存在的能力', () => {
  // 这句话按共享判据看，一条运行期能力都没点名：它说的是「上传附件并校验格式」，
  // 那是 `file` 字段 + 表单控件的事，不是 OCR / PDF / SMTP 那一类要装管线的能力。
  const text = '文件在提交环节由经办人上传，格式与大小的校验由系统完成';
  assert.deepEqual(requestedCapabilities(text), [],
    `前提：共享判据不认为这句点名了运行期能力，拿到 [${requestedCapabilities(text)}]`);

  // 契约把该有的都有了：file 字段在，列表页在，交付方还写了运行证据。
  const row = rowFor(text, definition(), ['success-persisted']);

  // 旧代码：私有词表命中 `文件.{0,12}(?:上传|校验)` → requested={'upload'}，
  // 而 `upload` 不是任何契约声明得出来的能力名，于是这一行永远停在
  // `requested runtime capability is not compiled: upload`。
  assert.notEqual(row.state, 'blocked',
    `共享判据不认为这句要装什么管线，却判「能力没编译」：${row.reason}`);
  assert.doesNotMatch(row.reason, /\bupload\b|\bsession\b/u,
    `认定口径引用了共享判据里不存在的能力名，交付方无从满足：${row.reason}`);
});

test('认定端认不出能力时不许扣「能力没编译」', () => {
  // 「保留 / 追溯」这类动词：PRD 的常规写法，而能力动词表里没有它，也不该有——
  // 留痕是 completeness/workflow 的事。归类端若把它送进 capability 支，
  // 认定端也不该反过来说「你要的能力没编译」。
  const text = '会话失效后要撤销令牌，并保留操作痕迹以便追溯';
  const row = rowFor(text, definition(), ['success-persisted']);
  assert.doesNotMatch(row.reason, /unresolved capability/u,
    `「一条都认不出来」被当成「没编译」，这是两端口径不一致而不是交付方漏了东西：${row.reason}`);
  assert.doesNotMatch(row.reason, /\bsession\b/u,
    `认定口径引用了共享判据里不存在的能力名 session：${row.reason}`);
});

test('阀门不许调松：点名了能力而契约没装，仍然 blocked', () => {
  // 这句按共享判据确实点名了 OCR，而契约里没装。这是真的未实现，必须继续拦住。
  const text = '票据拍照后由系统识别并录入金额';
  assert.ok(requestedCapabilities(text).includes('import.ocr'),
    `前提：共享判据认出这句要 OCR，拿到 [${requestedCapabilities(text)}]`);

  const row = rowFor(text, definition({ capabilities: [] }), ['success-persisted']);
  assert.equal(row.state, 'blocked',
    `点名了 OCR 而契约没编译它，必须 blocked，拿到 ${row.state}：${row.reason}`);
  assert.match(row.reason, /ocr/iu, `要说清缺的是哪条能力：${row.reason}`);
});

test('阀门不许调松：能力装了但没有运行收据，仍然 needs-ai', () => {
  const text = '票据拍照后由系统识别并录入金额';
  const row = rowFor(text, definition({ capabilities: ['import.ocr'] }));
  assert.equal(row.state, 'needs-ai',
    `装了管线却一条收据都没有，应该 needs-ai，拿到 ${row.state}：${row.reason}`);
});

test('装了、也有收据，就必须能 proved —— 交付方写对了要能过', () => {
  const text = '票据拍照后由系统识别并录入金额';
  const row = rowFor(text, definition({ capabilities: ['import.ocr'] }), ['success-persisted']);
  assert.equal(row.state, 'proved',
    `能力编译了、收据也在，应该 proved，拿到 ${row.state}：${row.reason}`);
});

test('判据只有一份：semantic-proof 不许自带能力词表', async () => {
  const source = await import('node:fs/promises').then(fs =>
    fs.readFile(new URL('../scripts/lib/semantic-proof.mjs', import.meta.url), 'utf8'));
  const code = source.split('\n')
    .filter(line => !/^\s*(?:\/\/|\*|\/\*)/u.test(line))
    .join('\n');

  // 私有的「名词 × 动词 隔 N 个字符」窗口不许再出现在能力判定上。
  assert.doesNotMatch(code, /图片\.\{0,\d+\}/u,
    'semantic-proof 又长出了自己那张按字符距离写的能力词表');
  assert.doesNotMatch(code, /文件\.\{0,\d+\}\(\?:上传/u,
    'semantic-proof 又长出了自己那张按字符距离写的能力词表');
  // 能力名必须来自共享判据。
  assert.match(source, /from '\.\/capability-plan\.mjs'/u,
    '能力判据必须从 capability-plan.mjs import，不是本地再抄一份');

  // `upload`/`session` 不是共享判据里的能力名 —— 认定端引用它们就是凭空造要求。
  const declared = new Set(Object.keys(CAPABILITY_CLAUSES));
  for (const invented of ['upload', 'session']) {
    assert.ok(!declared.has(invented), `前提：${invented} 不是共享判据里的能力名`);
  }
});
