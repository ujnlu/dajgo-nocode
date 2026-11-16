// 声明了却没人读的约束 —— 「在浏览器与服务端同时强制金额为有限正数并限制合理上限,
// 拒绝非法值且保持数据不变」,一份交付验收的原话。
//
// 缺口有两处,而且是同一处的两面:`min`/`max` 由载荷声明、投进 `contract.ts`、挂在
// `<input type="number">` 上,却从来没进过服务端读的 `domain-plan.json`(`compileField`
// 是白名单);而 `normalizeData` 除了必填之外一个类型都不看。于是唯一的强制发生在一个
// 绕得过去的地方。
//
// 两半都要执行:声明能不能到服务端(编译器),和到了之后拦不拦(适配器)。
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const ADAPTER = path.join(ROOT, 'packages/shared/ProviderAdapters/local-sqlite/server/manus-domain');

function ledger() {
  return {
    audience: 'tob',
    app: {
      id: 'ledger',
      entities: [{
        name: 'Expense',
        label: '支出',
        primaryField: 'title',
        fields: [
          { name: 'title', label: '摘要', type: 'text', required: true },
          { name: 'amount', label: '金额', type: 'currency', min: 0, max: 1000000 },
          { name: 'quantity', label: '数量', type: 'integer' },
          { name: 'spentOn', label: '发生日期', type: 'date' },
          { name: 'note', label: '备注', type: 'text' },
        ],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
    },
  };
}

test('声明的上下界进得了服务端读的那份 plan', () => {
  const plan = compileDomainPlan(ledger());
  const amount = plan.entities[0].fields.find(field => field.name === 'amount');
  assert.equal(amount.min, 0, 'min 从前停在浏览器,服务端看不见');
  assert.equal(amount.max, 1000000);
});

test('min: 0 是一个界,不是一个假值', () => {
  // 真值判定会把它丢掉,而 0 正是「金额不能为负」最常见的写法。
  const plan = compileDomainPlan(ledger());
  assert.ok('min' in plan.entities[0].fields.find(f => f.name === 'amount'));
});

let fieldValueProblem;
test.before(async () => {
  register('./adapter-resolver.mjs', import.meta.url);
  ({ fieldValueProblem } = await import(path.join(ADAPTER, 'field-values.ts')));
});

const AMOUNT = { name: 'amount', label: '金额', logicalType: 'currency', sourceType: 'currency', nullable: true, min: 0, max: 1000000 };
const QUANTITY = { name: 'quantity', label: '数量', logicalType: 'integer', sourceType: 'integer', nullable: true };
const BALANCE = { name: 'balance', label: '余额', logicalType: 'currency', sourceType: 'currency', nullable: true };
const WHEN = { name: 'spentOn', label: '发生日期', logicalType: 'date', sourceType: 'date', nullable: true };

test('不是数的值进不了数值列', () => {
  for (const bad of ['abc', 'Infinity', Infinity, -Infinity, NaN, true, '¥¥']) {
    assert.ok(fieldValueProblem(AMOUNT, bad), `${String(bad)} 应当被拒`);
  }
});

test('大到不再是它自己的数被拒', () => {
  assert.ok(fieldValueProblem(AMOUNT, 1e309), '1e309 是 Infinity');
  assert.ok(fieldValueProblem(BALANCE, Number.MAX_SAFE_INTEGER + 100),
    '超过安全整数范围的数在 JSON 和 SQLite 之间走一趟就变了');
  assert.equal(fieldValueProblem(BALANCE, 9007199254740991), null, '边界本身仍然是合法的');
});

test('声明出来的界在服务端也算数,两种拼法都读', () => {
  assert.ok(fieldValueProblem(AMOUNT, -1), '低于字段上声明的 min');
  assert.ok(fieldValueProblem(AMOUNT, 2000000), '高于字段上声明的 max');
  assert.equal(fieldValueProblem(AMOUNT, 45.5), null);
  // `validation` 里的同名键是 payload-help 记的那种写法。读一种等于让另一种静默失效。
  const nested = { name: 'fee', label: '手续费', logicalType: 'currency', sourceType: 'currency', nullable: true, validation: { min: 1, max: 99 } };
  assert.ok(fieldValueProblem(nested, 0));
  assert.ok(fieldValueProblem(nested, 100));
  assert.equal(fieldValueProblem(nested, 50), null);
});

test('字符串上能从这一个值本身判定的三条', () => {
  const code = { name: 'code', label: '编号', logicalType: 'string', sourceType: 'text', nullable: true, validation: { minLength: 3, maxLength: 6, pattern: '[A-Z]+' } };
  assert.ok(fieldValueProblem(code, 'AB'), '短于 minLength');
  assert.ok(fieldValueProblem(code, 'ABCDEFG'), '长于 maxLength');
  assert.ok(fieldValueProblem(code, 'abcd'), '不匹配 pattern');
  assert.equal(fieldValueProblem(code, 'ABCD'), null);
  // 写坏的正则当作没写,而不是让一次写入抛 SyntaxError。
  const broken = { name: 'x', label: 'X', logicalType: 'string', sourceType: 'text', nullable: true, validation: { pattern: '([' } };
  assert.equal(fieldValueProblem(broken, 'anything'), null);
});

test('钱可以为负 —— 在没有人声明界的地方', () => {
  // 上面那条金额有 `min: 0`,所以负数被拒的是**声明**而不是类型。没有声明的钱列仍然可以为负:
  // 退款、红冲、盈亏、差额都是真的负数。
  assert.equal(fieldValueProblem(BALANCE, -320), null);
});

test('钱可以为负,数得清的东西不行', () => {
  // 这一条不是保守起见的默认值:退款、红冲、盈亏、差额都是真的负数,给金额加一条非负
  // 会把一整类真实业务判成非法。判据用的是 numeric-anomaly 在 416 个包上标定过的词表。
  assert.equal(fieldValueProblem(BALANCE, -320), null, '余额为负是有人欠钱,不是非法值');
  assert.ok(fieldValueProblem(QUANTITY, -3), '数量为负在任何行业都不成立');
  assert.equal(fieldValueProblem(QUANTITY, 0), null);
});

test('整数列不收小数', () => {
  assert.ok(fieldValueProblem(QUANTITY, 2.5));
  assert.equal(fieldValueProblem(QUANTITY, 2), null);
});

test('读不出日期的字符串进不了日期列', () => {
  assert.ok(fieldValueProblem(WHEN, '下周三'));
  assert.equal(fieldValueProblem(WHEN, '2026-09-02'), null);
  assert.equal(fieldValueProblem(WHEN, ''), null, '空不是错 —— 必填由另一段回答');
});

test('拒绝这件事记得是哪一格,否则做不出字段级反馈', async () => {
  const { assertFieldValues } = await import(path.join(ADAPTER, 'field-values.ts'));
  const entity = { name: 'Expense', label: '支出', primaryField: 'title', fields: [AMOUNT, QUANTITY] };
  assert.throws(
    () => assertFieldValues(entity, { amount: 'abc' }),
    error => error.code === 'BAD_REQUEST' && error.field === 'amount',
  );
  assert.doesNotThrow(() => assertFieldValues(entity, { amount: 12, quantity: 3 }));
});

test('服务端和客户端读的是同一张计数词表', async () => {
  // 两份而不是一个 import:词表住在 `components/structures/`,那是客户端的目录。
  // 分开是对的,分岔不是 —— 和 locale-tables-agree 对同一种重复的处理是同一条。
  const server = await readFile(path.join(ADAPTER, 'field-values.ts'), 'utf8');
  const client = await readFile(path.join(
    ROOT, 'packages/nocode/template-fragment/structures/numeric-anomaly.ts',
  ), 'utf8');
  const pattern = /const A_COUNT = (\/.+\/[a-z]*);/u;
  const onServer = server.match(pattern)?.[1];
  const onClient = client.match(pattern)?.[1];
  assert.ok(onServer && onClient, '两边都要有一张具名的词表');
  assert.equal(onServer, onClient, '词表分岔了 —— 页面标红的和服务端拒绝的会是两套值');
});

test('派生列不校验：它的值是读的时候算出来的，表单里没有它的输入框', () => {
  // 一份库存台：「高于最低库存」= 库存数量 − 最低库存，一行 3 − 4 = −1 是真实的欠库存。
  // 编辑这一行的库存数量时编辑表单把整条记录送回，计数词表把这一列判成「不能小于 0」，
  // 于是改不了库存数量——请求写明的能力被一个没人能填的格子挡住。
  const formula = { name: 'saldoSobreMinimo', label: '高于最低库存', logicalType: 'number', sourceType: 'number', nullable: true, derived: true, formula: 'quantidade - minimo' };
  assert.equal(fieldValueProblem(formula, -1), null, '算出来的欠库存不是输入，不拒');
  const rollup = { name: 'ordensAbertas', label: '待处理工单数量', logicalType: 'number', sourceType: 'number', nullable: true, rollup: { entity: 'OrdemTrabalho', via: 'item', aggregate: 'count' } };
  assert.equal(fieldValueProblem(rollup, -2), null);
  const derivedOnly = { name: 'headcount', label: '在职人数', logicalType: 'number', sourceType: 'number', nullable: true, derived: true };
  assert.equal(fieldValueProblem(derivedOnly, -2), null);
  // 同样的词表对**输入**列照旧算数。
  assert.ok(fieldValueProblem({ ...formula, derived: undefined, formula: undefined }, -1), '不是派生列时计数不能为负');
});

// 声明成邮箱/网址/电话的列,服务端一直不问格式 —— 只有浏览器那层 `<input type="email">` 在看,
// 直接打 tRPC 就绕过去了。评测记下的就是这一幕:「明显无效的邮箱格式仍通过保存并污染持久化
// 数据」(D5.2),以及「缺少一条独立注入载荷的端到端服务端 readback」(D5.4)。
// 417 个出厂包里 338 个(81%)带着这三类列。
function contacts() {
  return {
    audience: 'tob',
    app: {
      id: 'contacts',
      entities: [{
        name: 'Contact', label: '联系人', primaryField: 'name',
        fields: [
          { name: 'name', label: '姓名', type: 'text', required: true },
          { name: 'email', label: '邮箱', type: 'email' },
          { name: 'site', label: '网站', type: 'url' },
          { name: 'phone', label: '电话', type: 'phone' },
        ],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
    },
  };
}

const contactField = name => compileDomainPlan(contacts())
  .entities[0].fields.find(field => field.name === name);

test('格式判据看的是 sourceType —— 这三类列编译之后 logicalType 是 string', () => {
  for (const name of ['email', 'site', 'phone']) {
    const field = contactField(name);
    assert.ok(field, `${name} 没进 plan`);
    assert.ok(['string', 'text'].includes(String(field.logicalType ?? '')),
      '实测编译成 `string` —— 按 logicalType 判永远等不到 `email`,那一整段就是墙纸');
    assert.ok(['email', 'url', 'phone'].includes(String(field.sourceType ?? '')),
      'sourceType 是守卫唯一认得出格式的地方');
  }
});

test('说不出是什么的邮箱被服务端拒掉,真实写法照旧过', () => {
  const email = contactField('email');
  for (const bad of ['not-an-email', 'n/a', 'a@b', 'two words@x.com', '"><script>@x.com', 'a<b>@x.com']) {
    assert.ok(fieldValueProblem(email, bad), `${bad} 应当被拒`);
  }
  for (const good of ['ayse.yilmaz@klinik.com.tr', 'user+tag@sub.example.co.uk', "o'brien@x.ie", '김민준@example.kr']) {
    assert.equal(fieldValueProblem(email, good), null, `${good} 是真实写法,拒它就是一次假拒绝`);
  }
  // 空不是错:必填由别处回答,一个可空列的空值是它正常的状态。
  assert.equal(fieldValueProblem(email, ''), null);
});

test('`javascript:` 进不了一个 url 列 —— 存下来就是一个可点的注入面', () => {
  const site = contactField('site');
  for (const bad of ['javascript:alert(1)', 'data:text/html,<script>', 'not a url', 'TBD']) {
    assert.ok(fieldValueProblem(site, bad), `${bad} 应当被拒`);
  }
  for (const good of ['https://klinik.com.tr/randevu', 'example.com', 'www.site.co.kr/a/b', 'mailto:a@b.com']) {
    assert.equal(fieldValueProblem(site, good), null, `${good} 应当放过`);
  }
});

test('一句话不是电话号码,而分机号是', () => {
  const phone = contactField('phone');
  for (const bad of ['n/a', 'TBD', 'call the office', '12345']) {
    assert.ok(fieldValueProblem(phone, bad), `${bad} 应当被拒`);
  }
  for (const good of ['+90 (532) 111 22 33', '010-1234-5678', '+1 202-555-0143 ext 12', '021 内线 8899']) {
    assert.equal(fieldValueProblem(phone, good), null, `${good} 是真实写法`);
  }
});

test('拒绝的话是翻译过的,不是一句英文兜底', async () => {
  const catalog = await readFile(path.join(ADAPTER, 'upload-values.ts'), 'utf8');
  for (const key of ['field.notAnEmail', 'field.notAUrl', 'field.notAPhone']) {
    const at = catalog.indexOf(`'${key}'`);
    assert.notEqual(at, -1, `${key} 没进文案表`);
    const block = catalog.slice(at, catalog.indexOf('},', at));
    for (const locale of ['zh', 'en', 'tr', 'ko', 'ja', 'ar', 'es', 'fr', 'de', 'pt', 'ru']) {
      assert.match(block, new RegExp(`\\b${locale}:`, 'u'), `${key} 缺 ${locale}`);
    }
  }
});
