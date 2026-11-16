// 必填在**编辑**上也得成立,而 `false` 与 `0` 是已填 —— D2.3 漏在编辑路径上的那一半。
//
// 已有的 `unchecked-boolean-draft.test.mjs` 钉的是**新建**那一头,而且钉在客户端:
// `form-sections.ts` 的 `uncheckedBooleansIn` 保证一个没碰过的复选框带着 `false` 进草稿,
// 而不是整个键都不在。已有的 `required-boolean-false-is-a-value.test.mjs` 钉的是控件跟哪一半
// 必填,以及服务端**创建**那一路的两条判据分工。两份都没有碰过服务端的编辑路径。
//
// 编辑路径上是两个叠在一起的洞:
//
//   1. 必填在编辑上整段落空。`updateRecord` 走 `normalizeData(entity, …, true)`,而无条件必填
//      与条件必填两段都写在 `if (!partial)` 里面。同一个契约声明,创建时 400、编辑时 200 ——
//      一次普通编辑可以把必填列写成 `null` 或者空串,写入成功。
//   2. 而一旦把必填补到编辑上,判据里那个「空」的定义就立刻要命:`false` 是取消勾选提交上来
//      的值。把它算成缺,一条必填布尔存着 `true` 的记录就锁死了 —— 唯一能过校验的走法是把值
//      写回 `true`,也就是「停用某个开关」这个动作永远做不成。`0` 是同一类错:折扣 0、库存 0、
//      余额 0 是数字必填列上最常要落下的那个数。
//
// 所以这份用例把五种值各钉一条:`false` / `0` 已填,`''` / `null` / `undefined` 是空。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const REPOSITORY = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');

// 取出货源文本去型后在沙箱里跑 —— 跑的是会出货的那一份判据本体,不是测试里的替身。
// 与 `scope-conflict-projected-row.test.mjs` / `authority-callsites.test.mjs` 同一条路:
// `repository.ts` 自己带一大片无扩展名的 TS 相对导入,直接 import 解析不了。
function fnSource(name) {
  const body = REPOSITORY.match(
    new RegExp(`\\n(?:export )?function ${name}\\([\\s\\S]*?\\n\\}`, 'u'),
  )?.[0];
  assert.ok(body, `repository.ts 里找不到 \`${name}\``);
  return stripTypeScriptTypes(body.replace(/^\s*export /u, '\n'));
}

const { clearedRequiredField, unconditionalRequiredValueMissing } = runInNewContext(
  [
    fnSource('unconditionalRequiredValueMissing'),
    fnSource('clearedRequiredField'),
    '({ clearedRequiredField, unconditionalRequiredValueMissing })',
  ].join('\n'),
  { Object },
  { filename: path.join(DOMAIN, 'repository.ts') },
);

// 一份最小契约:一个必填布尔(那个开关)、一个必填数字、一个必填文本、一个可空文本,
// 外加三种派生列 —— 派生列库里没有值,不该被当成「被清空的必填」。
const ENTITY = {
  name: 'Vehicle',
  fields: [
    { name: 'plate', label: '车牌', type: 'text', nullable: false },
    { name: 'isVip', label: 'VIP', type: 'boolean', nullable: false },
    { name: 'discount', label: '折扣', type: 'number', nullable: false },
    { name: 'note', label: '备注', type: 'text', nullable: true },
    { name: 'perHead', label: '人均', type: 'number', nullable: false, formula: 'total / heads' },
    { name: 'total', label: '合计', type: 'number', nullable: false, rollup: { entity: 'Line', op: 'sum' } },
    { name: 'stamped', label: '派生', type: 'text', nullable: false, derived: true },
  ],
};

// 库里存着的那一行:VIP 开着,折扣是个正数。
const STORED = { id: 'v1', plate: '沪A12345', isVip: true, discount: 15, note: '常客' };

// ——— 判据本身:五种值各自的结论 ————————————————————————————————————————

test('false 是已填 —— 取消勾选是一个回答,不是空', () => {
  assert.equal(unconditionalRequiredValueMissing({ nullable: false }, false), false);
});

test('0 是已填 —— 和 false 同一类错,折扣 0 / 库存 0 必须存得进去', () => {
  assert.equal(unconditionalRequiredValueMissing({ nullable: false }, 0), false);
});

test('空串、只含空白的串、null、undefined 是真的空', () => {
  assert.equal(unconditionalRequiredValueMissing({ nullable: false }, ''), true);
  assert.equal(unconditionalRequiredValueMissing({ nullable: false }, '   '), true);
  assert.equal(unconditionalRequiredValueMissing({ nullable: false }, null), true);
  assert.equal(unconditionalRequiredValueMissing({ nullable: false }, undefined), true);
});

test('可空的列什么都不缺 —— 必填这句话没说过它', () => {
  for (const value of ['', null, undefined, false, 0]) {
    assert.equal(unconditionalRequiredValueMissing({ nullable: true }, value), false);
  }
});

// ——— 编辑路径:清空必填要被拒,而关掉开关不能被拒 ——————————————————————————

test('取消勾选一个必填布尔,编辑照样过 —— 停用开关做得成', () => {
  assert.equal(
    clearedRequiredField(ENTITY, STORED, { isVip: false }),
    undefined,
    'false 被当成了缺值 —— 这条记录锁死了,唯一出路是把 VIP 改回 true',
  );
});

test('把必填数字改成 0,编辑照样过', () => {
  assert.equal(clearedRequiredField(ENTITY, STORED, { discount: 0 }), undefined);
});

test('把必填文本清成空串,编辑被拒,并说出是哪一列', () => {
  assert.equal(clearedRequiredField(ENTITY, STORED, { plate: '' }), 'plate');
  assert.equal(clearedRequiredField(ENTITY, STORED, { plate: '   ' }), 'plate');
});

test('把必填列写成 null,编辑被拒 —— 关系选择器解除指向走的是这一条', () => {
  assert.equal(clearedRequiredField(ENTITY, STORED, { plate: null }), 'plate');
  assert.equal(clearedRequiredField(ENTITY, STORED, { isVip: null }), 'isVip');
  assert.equal(clearedRequiredField(ENTITY, STORED, { discount: null }), 'discount');
});

test('只改备注的编辑不被拦 —— 没送来的必填列在库里好好地存着', () => {
  assert.equal(
    clearedRequiredField(ENTITY, STORED, { note: '换了个备注' }),
    undefined,
    '按送来的字段判而不是按合并后的行判,会把每一次局部编辑都变成 400',
  );
});

// 判的是「**这次编辑**清空了它」,不是「这一行现在缺不缺」。两者只在一种行上分岔:库里躺着
// 一条必填列本来就空的旧行 —— 早于这条规则写进去的、导入进来的、或者迁移加列时补的默认空。
// 把它判成缺,这条行的任何一次编辑都会 400,而操作员改的那一列跟它毫无关系:一条改不动的
// 记录,报错指着一个他没碰过的字段。修数据的唯一出路反而被这道校验自己堵死了。
const LEGACY = { id: 'v0', plate: '', isVip: false, discount: 0, note: '导入的旧行' };

test('库里本来就空的必填列,不让一次无关的编辑撞上去', () => {
  assert.equal(
    clearedRequiredField(ENTITY, LEGACY, { note: '只改备注' }),
    undefined,
    '这次编辑没碰 plate —— 判成缺会让这条旧行永远改不动,而报的还是一个没碰过的列',
  );
});

test('同一条旧行,一旦这次编辑真的碰了那一列,照样被拒', () => {
  assert.equal(
    clearedRequiredField(ENTITY, LEGACY, { plate: '' }),
    'plate',
    '「没碰就不判」不能宽到「碰了也不判」',
  );
});

test('旧行上把空的必填列填好,当然过', () => {
  assert.equal(clearedRequiredField(ENTITY, LEGACY, { plate: '沪B99999' }), undefined);
});

test('可空列清空是允许的', () => {
  assert.equal(clearedRequiredField(ENTITY, STORED, { note: '' }), undefined);
  assert.equal(clearedRequiredField(ENTITY, STORED, { note: null }), undefined);
});

test('派生列不被当成被清空的必填 —— 库里从来没有它们的值', () => {
  // 三种派生列都声明了 `nullable: false`,而存着的行一列都没有:读的时候才算。
  assert.equal(
    clearedRequiredField(ENTITY, STORED, { perHead: null, total: null, stamped: '' }),
    undefined,
    '派生列被当成必填,等于要求每次编辑都把算出来的值回传上来',
  );
});

test('多列一起送,先报哪一列都行,但必须报出来', () => {
  assert.equal(clearedRequiredField(ENTITY, STORED, { plate: '', isVip: false }), 'plate');
});

// ——— 接线:编辑路径真的问了这一句 ——————————————————————————————————————

test('updateRecord 在编辑路径上读服务端的行,不读客户端送来的值', () => {
  const call = REPOSITORY.indexOf('clearedRequiredField(entity, current');
  assert.ok(
    call > 0,
    '编辑路径没有调用 `clearedRequiredField`,或者第一个行参不是服务端读出来的 `current` —— '
    + '拿客户端送来的整条草稿当「存着的行」,等于让提交自己证明自己不缺值',
  );
  // 第二个行参是这次**可写**的提交,不是原始 input:敏感列的空提交在 `writableData` 里就被
  // 丢掉了,按原始 input 判会把「没重新输密钥」当成「清空了必填」。
  assert.match(
    REPOSITORY.slice(call, call + 200),
    /writableData\(entity, accepted\)/u,
    '第二个行参不是 `writableData(…)` —— 未重填的敏感列会被误判成清空',
  );
});
