// 「取消原因可以传任意字符串,12 个预定义选项的枚举约束形同虚设」——
// frappe-complex-03 的 F4 子规则 2。
//
// 报告把根因定位在 `repository.ts:236-248`(`evaluateTransitionConstraints` 只查 presence,
// 没路由进 `assertFieldValues`)。实测下来这个定位差一层:transition 载荷**已经**过
// `assertFieldValues` 了 —— `repository.ts` 的 transition 路径在算 `requiredFieldValues` 时
// 调 `normalizeData(entity, ..., true)`,而 `normalizeData` 内部就调 `assertFieldValues`。
// 真正的空洞在更里面一层:
//
//   fieldValueProblem({ logicalType:'enum', options:[{value:'其他'},...] }, '我编的原因')
//     -> null
//
// `field-values.ts` 校验数字的界、字符串的长度与 `pattern`、日期与时刻的形状 —— 唯独
// **没有一条问过 `options`**。所以枚举成员性在整个写入栈里一个读者都没有:不只是 transition
// 载荷,create/update 走同一条路,一个 `status`/`enum` 列同样收得下任意字符串。
//
// 报告观察到的「同一个运行时正确拒掉越界的 `status`,却收下越界的 `cancelReason`」也印证这一点:
// 拒掉 `status` 的是状态机按边查(`unreachableStateEdit`),不是字段域校验 —— 那条路只认
// 状态列,而 `cancelReason` 是载荷字段,身上一道域校验都没有。
//
// 所以这个文件断言的是**字段域校验认得 `options`**,并且是在字段自己的判据上断言,
// 不在某一条 verb 上 —— 一条只在 transition 上补的规则,下一次 create 就绕过去了。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');

// `field-values.ts` 引 `./error` / 上传那一路的邻居不带扩展名,import 不进 `node --test`。
// 取源文本去型后跑,跑的仍是会出货的那一份。外部依赖补等价的壳:被断言的是 `problem`
// 字符串本身,而上传那一路在这个文件里无关(它对非上传列一律返回 null)。
//
// `refuse` 是拒绝文案按产品语言取值的那个出口(住在 `upload-values.ts`,见
// `validator-refusal-locale.test.mjs`:26 句拒绝原本写死中文,泄进非中文产品)。这里注进去的
// 是**真的那一份**而不是又一个壳 —— 这个文件断言的是具体的中文句子,而那些句子现在由那张表
// 提供,拿假壳替掉等于不再断言出货的文案。不喂语言,于是取到 `zh` 那一列,也就是这些断言
// 原本写的那一份。
const FIELD_VALUES = await readFile(path.join(DOMAIN, 'field-values.ts'), 'utf8');
const UPLOAD_VALUES = await readFile(path.join(DOMAIN, 'upload-values.ts'), 'utf8');
const strip = source => stripTypeScriptTypes(
  source.replace(/^import[^;]*;$/gmu, '').replace(/^export /gmu, ''),
);
const uploadValues = runInNewContext(
  `${strip(UPLOAD_VALUES)}\n({ refuse, useRefusalLocale })`,
  { Buffer, TextDecoder, URL, createHash: () => {}, inflateRawSync: () => {} },
  { filename: path.join(DOMAIN, 'upload-values.ts') },
);
const fieldValues = runInNewContext(
  `${strip(FIELD_VALUES)}
   ({ fieldValueProblem, assertFieldValues })`,
  {
    DomainRepositoryError: class extends Error {
      constructor(code, message) { super(message); this.code = code; }
    },
    refuse: uploadValues.refuse,
    useRefusalLocale: uploadValues.useRefusalLocale,
    uploadValueProblem: () => null,
  },
  { filename: path.join(DOMAIN, 'field-values.ts') },
);

// 一个「声明了选项的列」。`options` 的两种拼法都要认:416 个包里既有 `[{value}]`
// 也有裸字符串数组,只读一种等于让另一种静默失效。
const enumField = (options, extra = {}) => ({
  name: 'reason',
  label: '原因',
  logicalType: 'enum',
  sourceType: 'status',
  nullable: true,
  options,
  ...extra,
});

const OPTIONS = [
  { value: '客户放弃购买' }, { value: '重复录入' }, { value: '价格未获批准' }, { value: '其他' },
];

// 下面这几条原本标着 `todo`:它们是复现,而修法要落在 `field-values.ts:fieldValueProblem`
// 里,那个文件当时不在提出它的那条 lane 的可改清单上。现在 `closedOptionValues` 补上了,
// todo 原地摘掉即为回归 —— 判据钉在字段自己身上,不钉在某一条 verb 上,一条只在 transition
// 上补的规则下一次 create 就绕过去了。
test('声明了选项的列,越界的值要被拒 —— 不论它从哪个 verb 进来', () => {
  const problem = fieldValues.fieldValueProblem(enumField(OPTIONS), '我完全自由编的一个原因');
  assert.ok(
    problem,
    '一个声明了 4 个选项的列收下了不在选项里的任意文本 —— '
      + '这个列上的枚举约束一个读者都没有,写进去 200',
  );
  // 拒绝里要带上这一列是哪一列,表单才指得到那一格。
  assert.match(String(problem), /原因/u, String(problem));
});

test('选项里的值一个都不许被拒', () => {
  for (const option of OPTIONS) {
    assert.equal(
      fieldValues.fieldValueProblem(enumField(OPTIONS), option.value),
      null,
      `\`${option.value}\` 是声明过的选项,不许被拒`,
    );
  }
  // 裸字符串数组是同一句声明的另一种拼法。
  for (const value of ['甲', '乙']) {
    assert.equal(fieldValues.fieldValueProblem(enumField(['甲', '乙']), value), null, value);
    }
  assert.ok(fieldValues.fieldValueProblem(enumField(['甲', '乙']), '丙'));
  // `{ label, value }` 比的是 `value`,不是给人看的那半边。
  const labelled = [{ label: '已取消', value: 'CANCELLED' }];
  assert.equal(fieldValues.fieldValueProblem(enumField(labelled), 'CANCELLED'), null);
  assert.ok(fieldValues.fieldValueProblem(enumField(labelled), '已取消'));
});

test('没声明选项的列,一个字都不许多管', () => {
  // 空的 / 缺席的 / 不是数组的 `options` 都是「这一列没有枚举约束」,不是「什么都不许填」。
  for (const options of [undefined, null, [], {}, 'status']) {
    assert.equal(
      fieldValues.fieldValueProblem(enumField(options), '任意文本'),
      null,
      `options 为 ${JSON.stringify(options)} 时不该有约束`,
    );
  }
  // 空值由必填那一段回答,不由这里 —— 一个可空列的空值是它正常的状态。
  for (const empty of [null, undefined, '']) {
    assert.equal(fieldValues.fieldValueProblem(enumField(OPTIONS), empty), null, JSON.stringify(empty));
  }
  // 关系列的 `options` 是候选目标,不是这一列的值域:一条 `Sale.branch` 指向哪个门店由
  // `relationWriteProblem` 判,在这里按枚举比会把每一次合法的关系写入都拒掉。
  assert.equal(
    fieldValues.fieldValueProblem(
      { name: 'branch', label: '门店', logicalType: 'relation', sourceType: 'relation',
        options: [{ value: 'B-1' }] },
      'B-2',
    ),
    null,
    '关系列不按枚举比',
  );
  // 数字列声明的 `options` 同样是选项,而它的值域检查是既有的那一套界 —— 不许因为
  // 多了一条枚举规则而改口径。
  assert.equal(
    fieldValues.fieldValueProblem(
      { name: 'n', label: '数量', logicalType: 'integer', sourceType: 'integer' }, '3',
    ),
    null,
  );
  // 自由文本列不因为这条新规则改口径:它身上没有闭合值域,长度与 `pattern` 仍是它的全部。
  assert.equal(
    fieldValues.fieldValueProblem(
      { name: 'note', label: '备注', logicalType: 'text', sourceType: 'longText', nullable: true },
      '任意一段自由文本',
    ),
    null,
    '自由文本列不许被枚举规则误伤',
  );
  // 声明成 enum 但同时带 `relation` 的列:目标由 `relationWriteProblem` 认,不由选项表认。
  assert.equal(
    fieldValues.fieldValueProblem(
      { name: 'owner', label: '负责人', logicalType: 'enum', sourceType: 'select',
        relation: 'Staff', options: [{ value: 'S-1' }] },
      'S-2',
    ),
    null,
    '带 relation 的列不按枚举比',
  );
});

// 多选存的是一个**数组**(`demo-fixtures.ts` 对 `sourceType === 'multiSelect'` 存 `[value]`),
// 而 `multiSelect` 的 `logicalType` 也是 `enum` —— 拿整个数组去和选项表比,每一次合法的多选
// 写入都会被判成越界。成员性要逐项问。
test('多选列逐项比,不拿整个数组去比', () => {
  const multi = options => ({
    name: 'tags', label: '标签', logicalType: 'enum', sourceType: 'multiSelect',
    nullable: true, options,
  });
  assert.equal(fieldValues.fieldValueProblem(multi(['甲', '乙', '丙']), ['甲', '丙']), null);
  assert.equal(fieldValues.fieldValueProblem(multi(['甲', '乙']), ['甲']), null);
  // 一个都没选:空数组由必填那一段回答,不由这里。
  assert.equal(fieldValues.fieldValueProblem(multi(['甲', '乙']), []), null);
  // 数组里混进一个越界项,整条就该被拒 —— 否则「只许这几个」在多选列上仍然没有读者。
  assert.ok(fieldValues.fieldValueProblem(multi(['甲', '乙']), ['甲', '丁']), '越界的多选项要被拒');
});

// `optionValue` 的第二种拼法:只给 `label` 的选项。`domain-plan.mjs` 与 `demo-fixtures.ts`
// 都按 `value ?? label` 读,所以这里也必须认 `label`,否则一张只写了 `label` 的选项表会把
// 它自己的每一个合法值判成越界。
test('只写了 label 的选项表,按 label 认', () => {
  const labelOnly = [{ label: '待处理' }, { label: '已完成' }];
  assert.equal(fieldValues.fieldValueProblem(enumField(labelOnly), '待处理'), null);
  assert.ok(fieldValues.fieldValueProblem(enumField(labelOnly), '不存在的状态'));
  // `value: null` 不是一个可选项,它不该让整张表变成「什么都不许填」。
  assert.equal(
    fieldValues.fieldValueProblem(enumField([{ value: null }, { value: '甲' }]), '甲'),
    null,
  );
});

test('整条记录那一遍也拒得掉,并且指得出是哪一格', () => {
  const entity = { name: 'Sale', label: '销售', fields: [enumField(OPTIONS)] };
  assert.throws(
    () => fieldValues.assertFieldValues(entity, { reason: '越界的原因' }),
    error => {
      assert.equal(error.code, 'BAD_REQUEST', `拒绝要是 400 而不是 500:${error.code}`);
      assert.equal(error.field, 'reason', `错误要记得字段名:${error.field}`);
      return true;
    },
  );
  // 这一列没被提到就不问它 —— 一次部分更新不会因为「另一半没送来」被拦下。
  fieldValues.assertFieldValues(entity, { other: 'x' });
  fieldValues.assertFieldValues(entity, { reason: '其他' });
});

// ---------------------------------------------------------------------------------------
// 接线:transition 载荷确实流经上面那道域校验。
//
// 这一条钉的是路由而不是判据 —— 判据在上面已经钉过了。报告说这条路由不存在;实测它存在
// (`normalizeData` 里那一句),所以这里把它钉住,防止下一次重构把它抽走而单测毫无反应。
test('transition 载荷流经字段域校验', async () => {
  const source = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');

  // `normalizeData` 是那道校验的入口:它自己调 `assertFieldValues`。
  const normalize = source.match(/function normalizeData\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.match(
    normalize,
    /assertFieldValues\(entity, data\)/u,
    '`normalizeData` 不再调 `assertFieldValues` —— 每一条写入路径上的域校验一起失效了',
  );

  // 而 transition 的必填载荷在被 `evaluateTransitionConstraints` 看到之前就过了它。
  assert.match(
    source,
    /const requiredFieldValues = normalizeData\(\s*entity,\s*stripActorSubjectRelations\(/u,
    'transition 的必填载荷没过 `normalizeData` —— 枚举/格式/不变量在这条路上全部失效',
  );
});
