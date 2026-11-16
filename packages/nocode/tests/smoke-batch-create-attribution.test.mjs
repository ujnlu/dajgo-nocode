import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { templateFile } from './paths.mjs';

// `useCreateRecord` 在实体声明了 `batchUpload` 图片列时改发 `manusDomain.createImageBatch`，
// 而这正是本 pass 自己会造出来的形状：`fillForm` 的 attach 分支对那个 picker 调
// `setInputFiles`，控件把数组交回表单，hook 于是换了 procedure。`\bcreate\b` 在
// `createImageBatch` 上不成立（`create` 后面跟着 `I`，不是词边界），于是一次真的写入对判据
// 不可见，产品被判 `create-not-submitted` —— 那条 finding 说的是「按钮是死的」。
const smoke = readFileSync(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');

test('the create verb attributes every procedure its own hook may send', () => {
  const match = /create: \{ procedures: \[([^\]]+)\]/u.exec(smoke);
  assert.ok(match, 'the create commit plan no longer names its procedures');
  const named = match[1].split(',').map(part => part.trim().replace(/'/gu, ''));
  assert.ok(named.includes('create'), named.join(','));
  assert.ok(named.includes('createImageBatch'), 'a batch image create is still a create');
});

// 客户端确实会走这条路 —— 判据钉在真实的模板源码上，而不是钉在这份测试自己的记忆上。
test('the client really does switch procedure on a batchUpload field', async () => {
  // 走 `paths.mjs`，不拼开发检出的相对路径 —— 装好的技能里模板在 `vendor/dajgo-forge/` 下面。
  const records = await readFile(
    await templateFile('client', 'src', 'business', 'records.ts'), 'utf8',
  );
  assert.match(records, /createImageBatch/u);
  assert.match(records, /batchUpload/u);
});
