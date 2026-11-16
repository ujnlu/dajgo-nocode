// 「一个产品两个受众面」不是「两个产品」——这条测试钉住的是**不该报**。
//
// 诊断报告 light-web-b-plus-c-03 的 F7 说：那道 B+C 双受众题（公开纪念馆 + 管理后台）
// 从头到尾没报出 `TWO_PRODUCTS` / `AUDIENCE_CONFLICT`，怀疑是判定漏报。
//
// 实测结论相反：**漏报是对的，那道题不该拆**。
//   1. `two-product-split.mjs` 自己不做任何判定——它只读 brief 里 forge 打的两个键
//      （MARKER_KEYS）。判定在 forge 侧，而且两个信号都是**声明门控**的：
//      `two-products.mjs` 要求 `toC：`/`toB：` 这类**标签**（"Labels, not topics"），
//      `AUDIENCE_CONFLICT` 要求字面 `toB`/`toC`/`B端`/`C端`（explicitAudienceProfile）。
//   2. 那份 PRD 里这类字面标签**一个都没有**（实测 0 命中），所以两个信号都不可能触发。
//   3. 而且它**不该**触发：同一个应用里公开页 + 登录后管理面是合法形态，该题
//      D1.11 = 1.0、Final .300 是五题最高。把判定放宽到「出现公开+后台陈述就报两个产品」
//      会把本来单根就能做好的题拆成两个根，那是回归——`public-surface.mjs` 与
//      `resolve-industry-prompt.mjs` 都把这条写成了不变量：
//      "Inferred cues never authorize a second application."
//
// 真正兜住「双受众但落到纯后台包」这个风险的是**另一条已存在且已接线**的分支
// `PUBLIC_SURFACE_GAP`（forge.mjs:298），不是拆分分支。所以这里不改判定，只钉住行为。
import assert from 'node:assert/strict';
import test from 'node:test';

import { declaresTwoProducts, splitNote } from '../scripts/two-product-split.mjs';

// 一个产品两个受众面：公开区域 + 需登录的管理后台。这是 light-web-b-plus-c-03 的形态，
// 用结构而非业务词表达——没有任何行业名、实体名或题号进入断言。
const ONE_PRODUCT_TWO_FACES = {
  status: 'ok',
  packs: ['toc/portal-with-back-office'],
  audience: 'toc',
};

// 请求真的自己把两个产品标出来了（forge 打了键）才是两个产品。
const DECLARED_TWO_PRODUCTS = {
  status: 'ok',
  packs: ['tob/operations', 'toc/storefront'],
  audience: 'hybrid',
  TWO_PRODUCTS: 'the request labels two products and describes each separately.',
  AUDIENCE_CONFLICT: 'the request declares both toB and toC explicitly',
};

test('单一 audience + 单 pack 的双受众面产品不得被判成两个产品', () => {
  // 这是 B+C 题在 brief 里的真实形状：公开面与管理面同属一个 pack、一个 audience。
  assert.equal(declaresTwoProducts(ONE_PRODUCT_TWO_FACES), false);
  assert.equal(splitNote(ONE_PRODUCT_TWO_FACES), null);
});

test('拆分判定只认 forge 打的标记，不从 pack/audience 形状上自己推断', () => {
  // 即便 brief 解析出了两个不同受众的 pack，只要 forge 没打标记就不许报——
  // 「两个 pack」是解析结果，不是请求的声明。放宽这一点就是把单根题拆成两根。
  const twoPacksNoMarker = { status: 'ok', packs: ['tob/operations', 'toc/storefront'], audience: 'hybrid' };
  assert.equal(declaresTwoProducts(twoPacksNoMarker), false);
  assert.equal(splitNote(twoPacksNoMarker), null);

  // audience 自称 hybrid 也不够——`hybrid` 可以来自推断，而推断不授权第二个应用。
  assert.equal(declaresTwoProducts({ audience: 'hybrid' }), false);
  assert.equal(splitNote({ audience: 'hybrid' }), null);
});

test('请求自己声明了两个产品时才说话,且两根各自带上共享后端的写法', () => {
  const note = splitNote(DECLARED_TWO_PRODUCTS);
  assert.ok(note, '声明了标记就必须报出来');
  assert.deepEqual(note.roots.map(root => root.audience), ['tob', 'toc']);
  // 两个根一份数据：漏掉这两个标志，消费端下的单就不是运营端确认的那一单。
  assert.match(note.sharedBackend, /--data-dir/u);
  assert.match(note.sharedBackend, /--no-seed/u);
});

test('权限陈述本身不是拆分信号:公开+后台同时出现仍是一个产品', () => {
  // 「公共区域完全开放，无需登录 / 管理后台所有页面均需登录」——这两句同时出现是
  // 双受众**面**的证据，不是双产品的证据。判定不读 prompt 文本，只读标记；这条断言
  // 钉住的就是「不要为了让它报出来而把 prompt 文本接进这里」。
  const bothPermissionStatements = {
    status: 'ok',
    packs: ['toc/portal-with-back-office'],
    audience: 'toc',
    // 覆盖率与未映射词再高也不构成拆分授权。
    coverage: { ratio: 0.41 },
    REQUEST_GAP: '178 term(s) … 公开区域、员使用、权限 …',
  };
  assert.equal(declaresTwoProducts(bothPermissionStatements), false);
  assert.equal(splitNote(bothPermissionStatements), null);
});
