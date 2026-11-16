import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// The runtime half of every generated product, executed.
//
// Every other test in this repo that is about `repository.ts` reads it as text: a regular
// expression over the source, asserting that a line is still there. That is how a check
// stays green while the behaviour under it changes, and this repo has paid for it more
// than once. Node strips types itself and the adapter has no npm dependency of its own
// (`node:crypto`, `node:sqlite`, and its own files), so the only thing that ever stood
// between `node --test` and the real thing was extensionless imports —
// `adapter-resolver.mjs` is that, and nothing else.
//
// Written for a delivered defect this could not otherwise answer: 「餐食和三视角图片选择后
// 可预览，保存成功后 readback 均为"—"」, scored as `uploaded_image_payload_discarded`. Four
// candidate causes were ruled out by reading (the 50mb body limit, `normalizeData`'s field
// filter, `publicRecord`'s redaction, `safeHref`'s scheme allow-list) and none of that is
// evidence. This is: the write path either keeps a `data:` URL or it does not.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(
  HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain',
);

// A real one-pixel PNG carrying the `;name=` parameter `EntityForm`'s picker appends.
const PHOTO_PAYLOAD = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PHOTO_DIGEST = createHash('sha256').update(Buffer.from(PHOTO_PAYLOAD, 'base64')).digest('hex');
const PHOTO = `data:image/png;name=meal.png;sha256=${PHOTO_DIGEST};base64,${PHOTO_PAYLOAD}`;

// The fixture plan's own roles. `member` is scoped to the rows it owns, `operator` holds
// everything, and `submitter` may create and never read.
const member = id => ({ id, role: 'member' });

// Node strips types without a flag from 22.18 / 23.6; `database.ts` already refuses
// anything older than 22.13 for `node:sqlite`, so the window where this skips is narrow
// and real. Skipped rather than failed: a machine that cannot run TypeScript has not found
// a defect in the adapter.
const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let repository = null;
let files = null;

test.before(async () => {
  if (unsupported) return;
  // Set before the import: `database.ts` resolves its directory at module load, and
  // without this the adapter would write `.data/app.sqlite` into whatever directory the
  // suite happens to run from.
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-adapter-'));
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainRepository: repository } = await import(path.join(ADAPTER, 'repository.ts')));
  files = await import(path.join(ADAPTER, 'file-storage.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
});

test('an uploaded file survives the write and comes back on every read', { skip: unsupported }, () => {
  const actor = member('probe-owner');
  const created = repository.create('Task', { title: '训练后晚餐', photo: PHOTO }, actor);
  // 附件的值不再是那串 data URL 本身。`file-storage.ts` 在写入点把字节挪进存储、把列换成
  // `/api/files/<id>` —— 否则整张照片住在 `manus_records.data` 里,每次 `list` 都把它读一遍。
  // 这条测试钉的仍是同一件事「上传没有在写入的路上丢掉」,只是改成按新契约问:三条读路径都要
  // 拿到同一个定位符,而那个定位符背后真的是原来的字节。
  const stored = String(created.photo);
  assert.match(stored, /^\/api\/files\/[a-f0-9]{32}$/u, 'create dropped the upload');
  assert.equal(repository.get('Task', created.id, actor).photo, stored, 'get dropped the upload');
  const listed = repository.list('Task', actor).find(row => row.id === created.id);
  assert.equal(listed?.photo, stored, 'list dropped the upload');
  const file = files.fileById(stored.slice('/api/files/'.length));
  assert.ok(file, '定位符背后要有一行文件记录');
  assert.equal(file.sha256, PHOTO_DIGEST, '存下来的就是上传的那几个字节');
});

test('an owner-scoped role reads its own rows and not another owner\'s', { skip: unsupported }, () => {
  const mine = member('owner-a');
  const theirs = member('owner-b');
  const own = repository.create('Task', { title: '我的任务' }, mine);
  const other = repository.create('Task', { title: '别人的任务' }, theirs);
  const visible = repository.list('Task', mine).map(row => row.id);
  assert.ok(visible.includes(own.id), 'an owner cannot see the row it just created');
  assert.ok(!visible.includes(other.id), 'an owner-scoped role read another owner\'s row');
  // And the refusal is the repository's, not the page's: a direct read by id is refused
  // rather than answered, which is the half a hidden button never proves.
  assert.throws(() => repository.get('Task', other.id, mine), /not allowed to read/iu);
});

test('a role granted create and no read gets rows back from neither verb', { skip: unsupported }, () => {
  const submitter = { id: 'probe-submitter', role: 'submitter' };
  const created = repository.create('Task', { title: '提交的任务' }, submitter);
  assert.ok(created.id, 'a submit-only role could not create');
  // Missing entity-level read access refuses the call; granted scoped reads still
  // filter individual rows, as the owner-scope test above verifies.
  assert.throws(() => repository.list('Task', submitter), error => error.code === 'FORBIDDEN',
    'a role with no read grant was allowed to list records');
  assert.throws(() => repository.get('Task', created.id, submitter), /not allowed to read/iu,
    'the record it created is still not its to read back');
});

test('a lifecycle edge is refused to a role that may not take it, even through plain update',
  { skip: unsupported }, () => {
    // `transition` has always asked two questions — is this edge in the machine, and may
    // *this actor* take it — and `update` asked only the first. A delivered console was
    // scored a release blocker on the gap: 「Personel 可从销售列表编辑必填状态并将自己的待处理
    // 销售保存为已交付」. The state column was `required`, so the ordinary edit form drew it,
    // and writing the target value straight into it walked around the whole state authority.
    const actor = member('probe-lifecycle');
    const created = repository.create('Task', { title: '状态授权' }, actor);
    // The unrestricted edge still works: this is not "nobody may edit a state".
    const done = repository.update('Task', created.id, { status: 'done' }, created.version, actor);
    assert.equal(done.status, 'done');
    // The edge the machine reserves for `operator` is refused to `member` by the same
    // predicate `transition` uses, rather than by a second implementation of it.
    assert.throws(
      () => repository.update('Task', created.id, { status: 'archived' }, done.version, actor),
      /may not move Task.status from done to archived/u,
      'a role took a transition its own machine reserves for another',
    );
    assert.equal(repository.get('Task', created.id, actor).status, 'done',
      'a refused state move still changed the record');
  });

test('the columns that decide who owns a record are the server\'s, on update too',
  { skip: unsupported }, () => {
    // Half of a delivered `major`: 「Developer 可编辑和删除 Kurucu 创建的个人报价，创建者字段
    // 还可由表单改写」. The second clause is why the first one works — row-scoped authorization
    // reads that column, so a form that can write it hands out its own permission.
    const mine = member('owner-authority');
    const created = repository.create('Task', { title: '归属' }, mine);
    assert.equal(created.ownerId, 'owner-authority', 'create did not stamp the owner');
    const updated = repository.update(
      'Task', created.id, { title: '改名', ownerId: 'somebody-else' }, created.version, mine,
    );
    assert.equal(updated.title, '改名', 'the ordinary edit did not go through');
    assert.equal(updated.ownerId, 'owner-authority', 'a form rewrote the owner column');
  });

test('a rollup counts only the rows its own rule admits, so a cancellation lands',
  { skip: unsupported }, async () => {
    // 「取消 TRY 44,990 的 BTA-319 后总营收未减少」 — a delivered `major`, and the second half
    // of its evidence says the same thing from the other side: 「之后新增 TRY 1,000 时总额仅从
    // 337,430 增至 338,430」. The total had never been able to go down, because a `sum` over a
    // child entity had no way to say which rows count.
    const { rollupsOf, rollupValuesFor } = await import(`${ADAPTER}/rollup-fields.ts`);
    const parent = { id: 'dealer-1' };
    const sales = [
      { sale: 'dealer-1', amount: 292440, status: 'delivered' },
      { sale: 'dealer-1', amount: 44990, status: 'cancelled' },
      { sale: 'dealer-1', amount: 1000, status: 'delivered' },
    ];

    const [unfiltered] = rollupsOf({ fields: [{
      name: 'revenue',
      rollup: { entity: 'Sale', via: 'sale', aggregate: 'sum', field: 'amount' },
    }] });
    assert.equal(
      rollupValuesFor(unfiltered.spec, [parent], 'id', sales).get('dealer-1'), 338430,
      'the undeclared case must keep behaving exactly as it did',
    );

    const [filtered] = rollupsOf({ fields: [{
      name: 'revenue',
      rollup: {
        entity: 'Sale', via: 'sale', aggregate: 'sum', field: 'amount',
        where: { field: 'status', notIn: ['cancelled'] },
      },
    }] });
    assert.deepEqual(filtered.spec.where, { field: 'status', notIn: ['cancelled'] },
      'the rule was dropped on the way through the reader');
    assert.equal(
      rollupValuesFor(filtered.spec, [parent], 'id', sales).get('dealer-1'), 293440,
      'a cancelled sale still counted toward revenue',
    );

    // 计数跟着同一条规则走:「有多少笔有效销售」和「有多少笔销售」是两个数。
    const [counted] = rollupsOf({ fields: [{
      name: 'liveSales',
      rollup: {
        entity: 'Sale', via: 'sale', aggregate: 'count',
        where: { field: 'status', notIn: ['cancelled'] },
      },
    }] });
    assert.equal(rollupValuesFor(counted.spec, [parent], 'id', sales).get('dealer-1'), 2);
  });

// `updateFields` 收窄只对**客户端提交的键**生效;`business-rules.ts` 的 `beforeUpdate` 钩子
// 新增的列按服务端代码对待。原先对钩子输出整份检查,于是一个只能改「임시 메모」的保安存一条
// 备注就被拒,拒的三个键全是钩子写的。这里真跑仓储:同一个钩子、同一个角色,客户端只送
// 被授权的列时通过且钩子的列落库;客户端自己送了未授权的列时仍被按名拒绝。
test('a beforeUpdate hook may stamp columns the acting role could not submit itself', { skip: unsupported }, async () => {
  const { businessRules } = await import(path.join(ADAPTER, 'business-rules.ts'));
  const operator = { id: 'probe-operator', role: 'operator' };
  const annotator = { id: 'probe-annotator', role: 'annotator' };
  const created = repository.create('Task', { title: '收窄下的更新', headcount: 1 }, operator);
  const previous = businessRules.beforeUpdate;
  businessRules.beforeUpdate = (input, context) => (context.entity === 'Task' ? { ...input, budget: 4200 } : undefined);
  try {
    const updated = repository.update('Task', created.id, { headcount: 2 }, created.version, annotator);
    assert.equal(updated.headcount, 2, 'the permitted column was not written');
    assert.equal(updated.budget, 4200, 'the column the hook stamped was dropped or refused');
    assert.throws(() => repository.update('Task', created.id, { headcount: 3, title: '改名' }, updated.version, annotator),
      error => error.code === 'FORBIDDEN' && /refused: title$/u.test(error.message),
      'a client-submitted column outside updateFields must still be refused by name');
  } finally {
    businessRules.beforeUpdate = previous;
  }
});
