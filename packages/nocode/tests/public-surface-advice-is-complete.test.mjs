// 公开面的处置建议要**做得完**，不是只做得对。
//
// 一份理发店预约系统照 `decidePublicSurface` 加了 `visitor` 角色、给每张公开 View 标了
// `roles: ["visitor"]`，然后匿名读任何实体仍然是 `UNAUTHORIZED`。建议没错，缺两条：
//
//   1. `hasPublicReader`（`domain-plan.mjs`）第一行就是 `if (audience !== 'toc') return false`。
//      门挡多宽由契约形状推导，前提是这一位——`tob` 受众加 visitor 角色仍然编译成
//      `evalAccess.scope: "all"`，公开半边整个消失。
//   2. 模板里写的是 `create: false`，那只适合纯浏览的公开面。预约、报名、联系表单要
//      `create: true` 且**不要** `read`——给了 read 就等于把每个提交者的姓名电话公开。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoFile } from './paths.mjs';
const load = async () => import(
  await repoFile('new-sKills/scripts/public-surface.mjs')
);

const PROMPT = '公开页面无需登录，客户自助预约；店主通过密码访问管理面板。';

test('缺口成立时，两条补充条件都在', async () => {
  const { publicSurfaceGap } = await load();
  const gap = publicSurfaceGap({
    prompt: PROMPT,
    roles: [{ id: 'admin', label: '管理员' }],
    views: [{ id: 'dashboard' }],
  });
  assert.ok(gap, '这份请求应当命中公开面缺口');
  assert.ok(Array.isArray(gap.alsoRequired) && gap.alsoRequired.length === 2,
    '两条补充条件都要在');
  const text = gap.alsoRequired.join('\n');
  assert.match(text, /audience: "toc"/u, '没说 audience 必须是 toc');
  assert.match(text, /hasPublicReader/u, '没指出判定在哪，读者无从核实');
  assert.match(text, /create: true/u, '没说可提交的公开面要 create');
  assert.match(text, /leave `read` off|not need a read grant/u,
    '没说不要给 read —— 给了就是把提交者的信息公开');
});

test('没有公开面信号时仍然是 null，不多嘴', async () => {
  const { publicSurfaceGap } = await load();
  assert.equal(publicSurfaceGap({
    prompt: '内部管理后台，所有页面需登录。',
    roles: [{ id: 'admin' }], views: [{ id: 'dashboard' }],
  }), null);
});

test('契约已经有公开角色时不报缺口 —— 补充条件也就无从谈起', async () => {
  const { publicSurfaceGap } = await load();
  assert.equal(publicSurfaceGap({
    prompt: PROMPT,
    roles: [{ id: 'visitor', label: '访客' }, { id: 'admin' }],
    views: [{ id: 'book', roles: ['visitor'] }],
  }), null);
});

test('brief 把补充条件交出去了 —— 只写在库里没人看得见', async () => {
  const source = await readFile(await repoFile('new-sKills/forge.mjs'), 'utf8');
  assert.match(source, /publicSurfaceAlsoRequired: brief\.domain\.publicSurfaceGap\.alsoRequired/u,
    'brief 的输出里没有这两条，等于没补');
});
