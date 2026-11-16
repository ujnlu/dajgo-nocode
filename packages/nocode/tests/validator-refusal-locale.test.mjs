// 服务端字段校验的**拒绝文案**跟不跟产品语言走。
//
// 一份交付的 ar-SA 医检控制台:界面文案 335/335 是阿拉伯语,而一个阿拉伯语操作员每碰一次
// 校验就收到一句中文 —— `معرّف المريض 的格式不正确`、`المبلغ المدفوع 不能小于 0`。
// 13 条探过的拒绝路径里 12 条泄,横跨四个校验器家族(枚举成员、格式/正则、数值区间、上传),
// 也就是这个栈里**每一个**服务端字段校验器。
//
// 泄的不是漏译:产品自己的 `pick`/`localeCopy` 那条路是通的,`business-rules.ts` 手写的业务
// 拒绝是流利的阿拉伯语。泄的是 `field-values.ts` 与 `upload-values.ts` 里 26 个写死的中文
// 字面量 —— 它们从来没有过一个语言的读者。
//
// 语言从哪儿读:`domainPlan.locale`。这是仓库里**已经存在**的那一份服务端语言声明 ——
// `domain-plan.mjs:1155` 写它、`contract-runtime.ts:130` 已经按它排序("The product's own
// locale, not this file's")。不新造第二套推断:同一语义两份实现是这个仓库翻过车的那件事。
//
// 这条测试问三件事,顺序就是它们的重要性:
//   1. 非中文产品收到的拒绝里不许有中文码位;
//   2. 翻译不许把可操作的信息弄丢 —— 哪个字段、越了什么界,必须还在句子里;
//   3. 中文产品收到的还是原来那句中文(现有体验不许退化)。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');

// 任何 CJK 码位。判据是「有没有中文」而不是「等于哪一句」:后者会把这条测试钉在今天的措辞上,
// 而措辞是允许改的,泄漏不是。
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

const UPLOAD_SOURCE = await readFile(path.join(DOMAIN, 'upload-values.ts'), 'utf8');
const FIELD_SOURCE = await readFile(path.join(DOMAIN, 'field-values.ts'), 'utf8');

// 去型后在一个新 context 里跑源文本 —— `transition-payload-field-domain.test.mjs` 顶上那段
// 注释讲的同一条:这些模块之间是无扩展名的相对 import,`node --test` 里 import 不进来,
// 而跑的仍是会出货的那一份源码。
function load(source, expose, sandbox) {
  return runInNewContext(
    `${stripTypeScriptTypes(source.replace(/^import[^;]*;$/gmu, '').replace(/^export /gmu, ''))}\n(${expose})`,
    { Buffer, TextDecoder, URL, ...sandbox },
    { filename: 'validator.ts' },
  );
}

// 一个产品语言下的两个校验器。产品语言只有一个来源:`domainPlan.locale` —— 契约自己声明的
// 那一个键(`domain-plan.mjs:1155` 写它,`contract-runtime.ts:130` 已经按它排序)。
function validatorsFor(locale) {
  const domainPlan = { locale };
  const uploads = load(UPLOAD_SOURCE, '{ uploadValueProblem, refuse, useRefusalLocale }', {
    createHash, inflateRawSync: () => Buffer.alloc(0),
  });
  const fields = load(FIELD_SOURCE, '{ fieldValueProblem, assertFieldValues }', {
    DomainRepositoryError: class extends Error {
      constructor(code, message) { super(message); this.code = code; }
    },
    // 两个校验器共用同一个出口 —— `field-values.ts` 从 `upload-values.ts` 里 import 它们,
    // 所以这里注进去的必须是**同一份**,不是第二份。产品语言由 `field-values.ts` 自己按
    // `domainPlan.locale` 喂进去,和运行时的那一次调用是同一句。
    uploadValueProblem: uploads.uploadValueProblem,
    refuse: uploads.refuse,
    useRefusalLocale: uploads.useRefusalLocale,
    domainPlan,
  });
  return { fields, uploads };
}

const field = extra => ({ nullable: true, ...extra });
const upload = (bytes, name, mime, digest) => `data:${mime};name=${encodeURIComponent(name)}`
  + `;sha256=${digest ?? createHash('sha256').update(bytes).digest('hex')}`
  + `;base64,${bytes.toString('base64')}`;
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('the rest of a tiny png'),
]);
const EXE = Buffer.from('MZ this is an executable');

// 报告里那四个家族,逐个给一条真的拒绝路径。`label` 用阿拉伯语,因为泄漏正是在这种产品里
// 被看见的:字段名是阿拉伯语,后半句是中文。
const AMOUNT = field({ name: 'paidAmount', label: 'المبلغ المدفوع', sourceType: 'number', logicalType: 'number', min: 0, max: 100000 });
// `quantity` 裸写而不是 `itemQuantity`:`A_COUNT` 用的是 `\b` 词界,而 camelCase 里没有词界。
// 这一条要走到「数得清的东西不能为负」那个分支,所以名字必须是那张词表真认得的。
const COUNT = field({ name: 'quantity', label: 'الكمية', sourceType: 'integer', logicalType: 'integer' });
const CODE = field({ name: 'patientCode', label: 'معرّف المريض', sourceType: 'text', logicalType: 'string', minLength: 4, maxLength: 12, validation: { pattern: '^PMP-[0-9]{4}$' } });
const RELATION = field({ name: 'relation', label: 'صلة القرابة', sourceType: 'select', logicalType: 'enum', options: ['أب', 'أم'] });
const WHEN = field({ name: 'visitDate', label: 'تاريخ الزيارة', sourceType: 'date', logicalType: 'date' });
const SERIAL = field({ name: 'orderNo', label: 'رقم الطلب', sourceType: 'autonumber', logicalType: 'integer' });
const TEMPLATE = field({ name: 'templateFile', label: 'ملف القالب', sourceType: 'file', logicalType: 'file' });
const PHOTO = field({ name: 'mainPhoto', label: 'الصورة', sourceType: 'image', logicalType: 'image' });

// 每一条都是一次真的拒绝。`refusals` 只收 `!== null` 的,所以任何一条不再拒绝都会被
// 下面的计数断言抓住 —— 翻译不许顺手把一条校验弄没了。
function refusals({ fields, uploads }) {
  const problems = [
    ['numeric/not-a-number', fields.fieldValueProblem(AMOUNT, 'abc')],
    ['numeric/below-min', fields.fieldValueProblem(AMOUNT, -5)],
    ['numeric/above-max', fields.fieldValueProblem(AMOUNT, 100001)],
    ['numeric/unsafe-magnitude', fields.fieldValueProblem(AMOUNT, 1e17)],
    ['numeric/not-integer', fields.fieldValueProblem(COUNT, 2.5)],
    ['numeric/negative-count', fields.fieldValueProblem(COUNT, -3)],
    ['string/too-short', fields.fieldValueProblem(CODE, 'AB')],
    ['string/too-long', fields.fieldValueProblem(CODE, 'X'.repeat(20))],
    ['string/pattern', fields.fieldValueProblem(CODE, 'XX-99/nope')],
    ['enum/not-a-member', fields.fieldValueProblem(RELATION, 'عم')],
    ['date/not-a-date', fields.fieldValueProblem(WHEN, 'الأسبوع القادم')],
    ['autonumber/shape', fields.fieldValueProblem(SERIAL, 'no-digits-here')],
    ['upload/not-a-string', uploads.uploadValueProblem(TEMPLATE, 12345)],
    ['upload/bad-data-url', uploads.uploadValueProblem(TEMPLATE, 'data:text/plain;base64,!!!')],
    ['upload/dangerous-bytes', uploads.uploadValueProblem(PHOTO, upload(EXE, 'photo.png', 'image/png'))],
    ['upload/extension-mismatch', uploads.uploadValueProblem(PHOTO, upload(PNG, 'photo.jpg', 'image/png'))],
    ['upload/digest-mismatch', uploads.uploadValueProblem(TEMPLATE, upload(Buffer.from('%PDF-1.4 x'), 'c.pdf', 'application/pdf', '0'.repeat(64)))],
    ['upload/unrecognized-text', uploads.uploadValueProblem(TEMPLATE, upload(Buffer.from('plain'), 'p.bin', 'application/octet-stream'))],
    ['upload/not-an-image', uploads.uploadValueProblem(PHOTO, upload(Buffer.from('%PDF-1.4 x'), 'p.pdf', 'application/pdf'))],
    ['upload/remote-address', uploads.uploadValueProblem(PHOTO, 'http://images.example.test/a.png')],
  ];
  const refused = problems.filter(([, problem]) => typeof problem === 'string' && problem !== '');
  // 这些输入全都该被拒。少一条就说明校验本身被动了,而不是文案被翻译了。
  assert.equal(refused.length, problems.length,
    `不再拒绝:${problems.filter(([, p]) => !p).map(([name]) => name).join(', ')}`);
  return refused;
}

test('非中文产品的字段校验拒绝里不含中文', () => {
  for (const locale of ['ar-SA', 'en-US', 'tr-TR', 'ko-KR']) {
    const leaked = refusals(validatorsFor(locale))
      .filter(([, problem]) => CJK.test(problem));
    assert.deepEqual(leaked, [],
      `${locale} 产品收到中文拒绝:\n${leaked.map(([name, p]) => `  ${name}: ${p}`).join('\n')}`);
  }
});

test('翻译之后消息还是可操作的 —— 字段名与越界的那个数都还在句子里', () => {
  const { fields, uploads } = validatorsFor('ar-SA');
  // 哪个字段:标签必须原样出现。翻译文案不等于翻译产品自己的词。
  for (const [label, problem] of [
    [AMOUNT.label, fields.fieldValueProblem(AMOUNT, -5)],
    [CODE.label, fields.fieldValueProblem(CODE, 'XX-99/nope')],
    [RELATION.label, fields.fieldValueProblem(RELATION, 'عم')],
    [TEMPLATE.label, uploads.uploadValueProblem(TEMPLATE, 12345)],
  ]) assert.ok(problem.includes(label), `丢了字段名 ${label}:${problem}`);

  // 越了什么界:声明的那个数必须出现,否则 `不能小于 0` 变成了 `invalid value`。
  assert.match(fields.fieldValueProblem(AMOUNT, -5), /\b0\b/u);
  assert.match(fields.fieldValueProblem(AMOUNT, 100001), /100000/u);
  assert.match(fields.fieldValueProblem(CODE, 'AB'), /\b4\b/u);
  assert.match(fields.fieldValueProblem(CODE, 'X'.repeat(20)), /\b12\b/u);
  assert.match(fields.fieldValueProblem(COUNT, -3), /\b0\b/u);

  // 该怎么改:几条各自把自己的形状说出来,不能都退化成一句同样的话。
  const distinct = new Set(refusals({ fields, uploads }).map(([, problem]) => problem));
  assert.ok(distinct.size >= 12, `20 条拒绝只说出 ${distinct.size} 种话,信息被翻译弄丢了`);
});

test('中文产品的现有文案不退化', () => {
  const { fields, uploads } = validatorsFor('zh-CN');
  assert.equal(fields.fieldValueProblem(AMOUNT, 'abc'), 'المبلغ المدفوع 需要一个数字');
  assert.equal(fields.fieldValueProblem(AMOUNT, -5), 'المبلغ المدفوع 不能小于 0');
  assert.equal(fields.fieldValueProblem(RELATION, 'عم'), 'صلة القرابة 不是可选项之一');
  assert.equal(fields.fieldValueProblem(CODE, 'XX-99/nope'), 'معرّف المريض 的格式不正确');
  assert.equal(uploads.uploadValueProblem(TEMPLATE, 12345), 'ملف القالب 需要 data URL');
  // 未声明语言的契约(`locale: null`)也走中文那条路 —— 这是今天的行为,不许改。
  const silent = validatorsFor(null);
  assert.equal(silent.fields.fieldValueProblem(AMOUNT, 'abc'), 'المبلغ المدفوع 需要一个数字');
});

// `pattern` 这个拼写的第二处不一致,和上面同一个家族:声明写得出、却静默不生效。
//
// 416 个包在**字段顶层**写 `pattern` 361 次、`minLength` 281 次、`maxLength` 381 次,
// `validation` 里一次都不写(实测计数)。而 `fieldValueProblem` 读 `pattern` 只读
// `field.validation?.pattern` 一处 —— `boundOf` 为 min/max/minLength/maxLength 两种拼写都读,
// 唯独 `pattern` 没有。于是一个包声明的身份证/单号正则在服务端一条都不生效。
test('字段顶层声明的 pattern 也要生效 —— 两种拼写同真同假', () => {
  const { fields } = validatorsFor('zh-CN');
  const declared = field({
    name: 'requestNo', label: '单号', sourceType: 'text', logicalType: 'string',
    pattern: '^[A-Za-z0-9][A-Za-z0-9._/-]{5,39}$',
  });
  assert.ok(fields.fieldValueProblem(declared, '带空格 的单号'), '顶层 pattern 没有被强制');
  assert.equal(fields.fieldValueProblem(declared, 'WO-000123'), null, '合法值不许被拒');
  // `validation` 里那一处的既有行为不变。
  const nested = field({
    name: 'requestNo', label: '单号', sourceType: 'text', logicalType: 'string',
    validation: { pattern: '^PMP-[0-9]{4}$' },
  });
  assert.ok(fields.fieldValueProblem(nested, 'nope'));
  assert.equal(fields.fieldValueProblem(nested, 'PMP-0001'), null);
  // 写坏的正则照旧当作没写,而不是抛 SyntaxError。
  for (const broken of [{ pattern: '([unclosed' }, { validation: { pattern: '([unclosed' } }]) {
    assert.equal(fields.fieldValueProblem(field({ name: 'x', label: 'X', sourceType: 'text', logicalType: 'string', ...broken }), 'anything'), null);
  }
});
