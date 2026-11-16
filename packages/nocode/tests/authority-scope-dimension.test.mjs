// 作用域维度不叫 `tenant` 时,盖章端也要认得它。
//
// 实测来源:一份土耳其经销商销售管理的 nocode 产物。契约把分支这一维写成一个叫 `branch` 的
// 关系,全契约唯一的行限定表达式是 `record.branch == user.tenantId`:
//
//   Yönetici.Sale        : { read: "record.branch == user.tenantId", ... }
//   Yönetici.Customer    : { read: "record.branch == user.tenantId", ... }
//   Personel.SalesTarget : { read: "record.branch == user.tenantId" }
//
// 而盖章端只认字面写作 `tenant`/`tenantId` 的列。于是 `branch` 一行都没被盖上,
// `personaTenantPlan` 返回空表,`actor.tenantId` 恒为 null,每一条
// `record.branch == user.tenantId` 对每一行都是假:
//
//   RULE3_yonetici_actor     : { role:"Yönetici", tenantId:null }
//   RULE3_yonetici_rowcounts : { Sale:0, Customer:0, Personnel:0, SalesTarget:0 }
//
// 双向都坏:经销商经理连自己 branch 的记录都读不到(全 0 行),而跳 branch 的
// Payment/SaleItem 反而人人可读(营收泄露)。
//
// 同一仓库里两处对「作用域维度字段」的词汇不一致,这才是根因 ——
// `row-visibility.mjs` 的 `SCOPE_DIMENSION` **已经认识 `branch`**,盖章端的正则不认。
// 所以修法是让盖章端复用那份已有的维度识别,不是再加一个字段名白名单:
// 白名单只会在下一个把这一维叫 `outlet`/`网点` 的契约上重新坏一次。
import assert from 'node:assert/strict';
import test from 'node:test';

// 契约声明的那一维叫什么,由契约说,不由这个文件说 —— 所以下面每个用例换一个词,
// 断言的是「都被盖上」,而不是「叫这个名字的被盖上」。
test('契约声明的作用域维度列,不论叫什么名字都要被盖章', async () => {
  const { tenantStampFor } = await import('../scripts/fixtures.mjs');

  // 出事的那一份:关系名 `branch`,派生列(产品在 create 时自己盖),表单不问,值循环不写。
  const fields = new Map([['Sale', [
    { name: 'code', label: '销售单号', type: 'text' },
    { name: 'branch', label: '所属门店', type: 'text', derived: true },
  ]]]);
  const entry = {
    entity: 'Sale',
    mode: 'initial-data',
    records: [{ code: 'SAL-0001' }, { code: 'SAL-0002' }, { code: 'SAL-0003' }, { code: 'SAL-0004' }],
  };
  const stamp = tenantStampFor(entry, fields);
  assert.ok(stamp, '`branch` 是被声明的作用域维度,它的空行要被盖上');
  assert.equal(stamp.field, 'branch');
  assert.equal(stamp.blanks, 4);
  const stamped = stamp.records.map(record => record.branch);
  assert.ok(stamped.every(value => typeof value === 'string' && value.trim() !== ''),
    `每一行都要有作用域值,拿到的是 ${JSON.stringify(stamped)}`);
  // 两个以上的值才看得见隔离:全是同一个值等于没有作用域,跳作用域的行也就读得到了。
  assert.ok(new Set(stamped).size >= 2,
    `两个以上作用域值才看得见隔离,拿到的是 ${JSON.stringify(stamped)}`);

  // 同一维度换别的词表达,同样要被盖上 —— 这是「通用」的全部意思。
  for (const name of ['outlet', 'department', 'region', 'storeId', 'siteId', 'location']) {
    const one = tenantStampFor(
      { entity: 'Row', mode: 'initial-data', records: [{ code: 'A' }, { code: 'B' }] },
      new Map([['Row', [{ name: 'code', type: 'text' }, { name, type: 'text', derived: true }]]]),
    );
    assert.ok(one, `\`${name}\` 也是同一个作用域维度,要被盖上`);
    assert.equal(one.field, name);
    assert.ok(one.records.every(record => String(record[name] ?? '').trim() !== ''),
      `\`${name}\` 的每一行都要有值`);
  }

  // 中文写法同样是同一维 —— 词表是维度的词表,不是英文字段名的词表。
  const zh = tenantStampFor(
    { entity: 'Row', mode: 'initial-data', records: [{ code: 'A' }, { code: 'B' }] },
    new Map([['Row', [{ name: 'code', type: 'text' }, { name: 'suoshu', label: '所属门店', type: 'text' }]]]),
  );
  assert.ok(zh, '标签写「所属门店」的列也是作用域维度');
  assert.equal(zh.field, 'suoshu');

  // 原来就认的那两个不能因为改了识别方式而丢掉。
  for (const name of ['tenant', 'tenantId']) {
    const kept = tenantStampFor(
      { entity: 'Row', mode: 'initial-data', records: [{ code: 'A' }, { code: 'B' }] },
      new Map([['Row', [{ name: 'code', type: 'text' }, { name, type: 'text' }]]]),
    );
    assert.ok(kept, `\`${name}\` 原来就被盖章,不能丢`);
    assert.equal(kept.field, name);
  }
});

// 盖章不是「见列就填」:填得太宽会把普通业务列当成授权列,把内容变成噪音。
test('不是作用域维度的列不盖章,已有值的行不覆盖', async () => {
  const { tenantStampFor } = await import('../scripts/fixtures.mjs');

  // 一个作用域维度都没声明的实体不该被凭空盖上一列。
  assert.equal(
    tenantStampFor(
      { entity: 'Row', mode: 'initial-data', records: [{ code: 'A' }] },
      new Map([['Row', [{ name: 'code', type: 'text' }, { name: 'note', label: '备注', type: 'text' }]]]),
    ),
    undefined,
    '`note` 不是作用域维度',
  );

  // 已经有值的行不动 —— 补的是空缺,不是覆盖。
  assert.equal(
    tenantStampFor(
      { entity: 'Sale', mode: 'initial-data', records: [{ code: 'A', branch: 'Ankara' }] },
      new Map([['Sale', [{ name: 'code', type: 'text' }, { name: 'branch', type: 'text' }]]]),
    ),
    undefined,
    'forge 写过的作用域值是 forge 的答案',
  );

  // 空态实体没有行可盖。
  assert.equal(
    tenantStampFor(
      { entity: 'Sale', mode: 'empty-state', records: [] },
      new Map([['Sale', [{ name: 'branch', type: 'text' }]]]),
    ),
    undefined,
  );
});

// 盖章端和门用的必须是**同一份**维度识别,而不是两份恰好今天一致的拷贝。
// 这条测试要抓的正是两份判据漂移的产物:F1 的根因就是它们漂移了。
test('盖章端与 row-visibility 的门共用同一份作用域维度识别', async () => {
  const { scopeDimensionField } = await import('../scripts/row-visibility.mjs');
  const { tenantStampFor } = await import('../scripts/fixtures.mjs');

  assert.equal(typeof scopeDimensionField, 'function',
    'row-visibility 要把它已有的维度识别导出来给盖章端复用');

  // 门认得的,盖章端就必须盖得上;门不认的,盖章端就不该盖。两边同进同出。
  const cases = ['branch', 'store', 'outlet', 'department', 'region', 'tenant', 'site',
    'location', 'note', 'code', 'amount', 'status'];
  for (const name of cases) {
    const field = { name, type: 'text' };
    const gateKnows = scopeDimensionField([field]) !== undefined;
    const stamped = tenantStampFor(
      { entity: 'Row', mode: 'initial-data', records: [{ code: 'A' }, { code: 'B' }] },
      new Map([['Row', [field]]]),
    ) !== undefined;
    assert.equal(stamped, gateKnows,
      `\`${name}\`: 门说 ${gateKnows},盖章端说 ${stamped} —— 两边必须一致`);
  }
});

// 跳作用域的行读不到,靠的是同一维上**至少两个**值。
//
// 这是验收的第二个方向,而它和第一个方向是同一件事的两面:如果整列被盖成同一个值,
// 每个角色的 `record.<维度> == user.tenantId` 对每一行都为真 —— 页面不空了,
// 但作用域也没了,跳作用域的 Payment / SaleItem 变成人人可读(实测的营收泄露就是这个形状)。
// 所以盖章必须**分**作用域盖,不只是「把这一列填上」。
test('同一作用域维度上要盖出多个作用域,跳作用域的行才读不到', async () => {
  const { tenantStampFor } = await import('../scripts/fixtures.mjs');

  const stamp = tenantStampFor(
    {
      entity: 'Payment',
      mode: 'initial-data',
      records: Array.from({ length: 14 }, (_, index) => ({ code: `PAY-${index}` })),
    },
    new Map([['Payment', [
      { name: 'code', type: 'text' },
      { name: 'branch', label: '所属门店', type: 'text', derived: true },
    ]]]),
  );
  assert.ok(stamp, '按行限定的子实体也要被盖上作用域');

  const scopes = stamp.records.map(record => record.branch);
  const distinct = [...new Set(scopes)];
  assert.ok(distinct.length >= 2,
    `一列一个值等于没有作用域,跳作用域的行会人人可读;拿到的是 ${JSON.stringify(distinct)}`);

  // 站在其中一个作用域里的角色:读得到自己的,读不到别人的 —— 两个方向都要非空,
  // 否则「读得到」和「读不到」里总有一个是因为没有行可读而恰好成立。
  const actorScope = distinct[0];
  const mine = scopes.filter(value => value === actorScope);
  const others = scopes.filter(value => value !== actorScope);
  assert.ok(mine.length > 0, '本作用域内必须有行可读,否则角色的页面还是空的');
  assert.ok(others.length > 0, '必须有别的作用域的行,隔离才看得见');
  assert.ok(mine.length < scopes.length, '不能所有行都属于同一个作用域');
});
