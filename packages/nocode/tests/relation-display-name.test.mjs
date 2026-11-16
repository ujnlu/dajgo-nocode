// 「候选人」这一列不该印候选人编号。
//
// 交付的 HR 控制台上量到的:申请表的 候选人 列整列读作 `CAN-0009`、`CAN-0010`,职位 列读作
// `JO-0009` —— 一张整页都在讲「谁在应聘哪个岗位」的表,没有一个字是人名或职位名。数据本身
// 没错,`CAN-0009` 就是真实的候选人编号,种子也写对了;错的是拿它回答了另一个问题。契约里
// `Candidate` 一直声明着 姓名,`JobOpening` 一直声明着 职位名称。
//
// 成因是渲染器只有一个「记录叫什么」的答案:`primaryField`。那是**标识**——分享链接带的是
// 它,`useRecord` 解析的是它,关系字段存的是它,而且它必须唯一,所以两个都叫王芳的候选人只能
// 靠编号区分。名字不唯一,于是实体两个字段都声明,而每一个想要标签的界面都只能拿到标识。
//
// 这批断言钉三件事:规则本身(在 416 个包的语料上标定)、两份实现不许漂移、以及关系值在读端
// 按两种引用都解析得开。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { allPacks, templateFile } from './paths.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const fragment = (...parts) => path.join(ROOT, '..', 'template-fragment', ...parts);

const { displayFieldIn, namesARecord } = await import('../template-fragment/structures/record-naming.ts');

// 语料里的实体是 `{ primaryField, fields }`,规则要的就是这两样。
const displayFor = entity => displayFieldIn(
  entity.fields ?? [],
  entity.primaryField ?? (entity.fields ?? [])[0]?.name,
);
const identityOf = entity => entity.primaryField ?? (entity.fields ?? [])[0]?.name;
const fieldNamed = (entity, name) => (entity.fields ?? []).find(field => field.name === name);

test('截图里那张表:关系指向的实体报出姓名和职位名,不是编号', () => {
  const candidate = {
    name: 'Candidate',
    primaryField: 'candidateNo',
    fields: [
      { name: 'candidateNo', label: '候选人编号', type: 'text', required: true },
      { name: 'name', label: '姓名', type: 'text', required: true },
      { name: 'phone', label: '手机号', type: 'phone' },
    ],
  };
  const jobOpening = {
    name: 'JobOpening',
    primaryField: 'jobNo',
    fields: [
      { name: 'jobNo', label: '职位编号', type: 'text', required: true },
      { name: 'title', label: '职位名称', type: 'text', required: true },
    ],
  };
  assert.equal(displayFor(candidate), 'name');
  assert.equal(displayFor(jobOpening), 'title');

  // 而标识没有被动过:URL、去重、关系存的还是编号。规则只回答「印什么」。
  assert.equal(identityOf(candidate), 'candidateNo');
  assert.equal(identityOf(jobOpening), 'jobNo');
});

test('说自己是编号的字段不当名字用,哪怕名字里带 name', () => {
  // 语料里两种拼法都有:字段名像编号而标签像名字,以及反过来。两半判据都必须生效。
  assert.equal(namesARecord({ name: 'orderNo', label: '订单号' }), false);
  assert.equal(namesARecord({ name: 'customerName', label: '客户编号' }), false,
    '标签说它是编号,就是编号,不管字段名怎么写');
  assert.equal(namesARecord({ name: 'customerName', label: '客户名称' }), true);
  assert.equal(namesARecord({ name: 'title', label: '项目名称' }), true);
});

test('没有名字可用时,标识原样留下', () => {
  const reading = {
    primaryField: 'readingNo',
    fields: [
      { name: 'readingNo', label: '读数编号', type: 'text' },
      { name: 'value', label: '数值', type: 'number' },
      { name: 'takenAt', label: '采集时间', type: 'datetime' },
    ],
  };
  assert.equal(displayFor(reading), 'readingNo', '规则从不凭空造一个字段出来');

  // 名字型的词出现在一个不是散文的字段上,也不算:分类是分类,关系是这条规则要解析的东西。
  const order = {
    primaryField: 'orderNo',
    fields: [
      { name: 'orderNo', label: '订单号', type: 'text' },
      { name: 'customerName', label: '客户名称', type: 'relation', relationEntity: 'Customer' },
      { name: 'channel', label: '渠道名称', type: 'select', options: ['线上', '门店'] },
    ],
  };
  assert.equal(displayFor(order), 'orderNo');
});

test('规则在 416 个包的语料上标定过,规模和方向都钉住', async () => {
  const packs = await allPacks();
  assert.ok(packs.length >= 400, `语料读不出来就不算标定过(拿到 ${packs.length} 个包)`);

  const entities = packs.flatMap(pack => pack.entities ?? []);
  assert.ok(entities.length > 1000, `实体太少,这一趟没有真的扫到语料(${entities.length})`);

  const moved = entities.filter(entity => displayFor(entity) !== identityOf(entity));
  // 规模是这条断言的重点:放宽任何一个模式都会把这个数顶上去,而每多改一个实体,就是多一个
  // 产品的标题换了字段。标定时是 48/1453。
  assert.ok(moved.length / entities.length < 0.06,
    `规则改掉了 ${moved.length}/${entities.length} 个实体的显示字段,远超标定时的 3.3%`);
  assert.ok(moved.length > 20, `一个都不怎么改的规则救不了那张 HR 表(只改了 ${moved.length} 个)`);

  // 方向:凡是被改的,新字段必须是名字型,旧字段必须不是。两边都验,因为「换了个字段」本身
  // 不说明换对了。
  for (const entity of moved) {
    const to = fieldNamed(entity, displayFor(entity));
    const from = fieldNamed(entity, identityOf(entity));
    assert.ok(to && namesARecord(to), `${entity.name}: 换上去的 ${to?.name} 不是名字型字段`);
    assert.ok(!from || !namesARecord(from), `${entity.name}: 原本的 ${from?.name} 已经是名字了,不该换`);
  }

  // 反向:没被改的实体里,不许还剩「标识是编号、身上却有一个文本名字字段」的漏网。这条是
  // 覆盖率,前一条是准确率,少任何一条这套断言都还是绿的而产品还是印编号。
  const CODE = /(?:^|[^a-z])(?:no|num|number|code|sn|serial|sku|ref|id)(?:$|[^a-z])|编号|单号|工号|代码|编码|流水号|订单号|条码|序列号/iu;
  const missed = entities.filter(entity => {
    if (displayFor(entity) !== identityOf(entity)) return false;
    const identity = fieldNamed(entity, identityOf(entity));
    if (!identity || !CODE.test(`${identity.name} ${identity.label ?? ''}`)) return false;
    return (entity.fields ?? []).some(
      field => /^(?:text|string|shorttext|longtext|richtext)$/iu.test(String(field.type ?? 'text'))
        && namesARecord(field),
    );
  });
  assert.deepEqual(missed.map(entity => entity.name), [],
    '这些实体的标识是编号、身上有名字字段,却仍然按编号显示');
});

test('读端和写端的两份规则逐字相同', async () => {
  // 刻意不跨包 import —— fragment 要能装进任何一个版本的模板里(`fileNameOf` 在
  // field-render.tsx 里给出过同一个理由)。代价是两份会漂,所以这里钉住。
  const rule = await readFile(fragment('structures', 'record-naming.ts'), 'utf8');
  const records = await readFile(await templateFile('client', 'src', 'business', 'records.ts'), 'utf8');

  const patterns = ['CODE_FIELD', 'NAME_FIELD', 'TEXTUAL_FIELD'];
  for (const name of patterns) {
    const here = new RegExp(`const ${name} = (/.+/[a-z]*);`, 'u').exec(rule)?.[1];
    const there = new RegExp(`const ${name} = (/.+/[a-z]*);`, 'u').exec(records)?.[1];
    assert.ok(here, `record-naming.ts 里找不到 ${name}`);
    assert.equal(there, here, `records.ts 的 ${name} 与 record-naming.ts 的不一致`);
  }

  // 两半判据也要一起搬过去:只抄了模式而漏掉 `&& !CODE_FIELD.test(...)`,语料上仍然大部分
  // 对,而 `客户编号` 那一类会静默走错。
  assert.match(records, /NAME_FIELD\.test\(said\) && !CODE_FIELD\.test\(said\)/u);
  assert.match(rule, /NAME_FIELD\.test\(said\) && !CODE_FIELD\.test\(said\)/u);

  // 写端读的是同一个答案,而不是又回到 primaryField。
  assert.match(records, /const label = displayFieldNameOf\(entity\);/u);
  assert.doesNotMatch(records, /label: String\(\(primary \? row\[primary\] : null\)/u);
});

test('关系值按两种引用都解析得开,并且用的是显示字段', async () => {
  // 两个写入者都是真的:`fixtures --apply` 写目标的标识(`CAN-0009`),表单的 select 写目标的
  // 行 id。只认一种,就有一半历史的记录仍然印代号,而是哪一半取决于这条记录是种出来的还是
  // 填出来的。
  const source = await readFile(fragment('structures', 'field-render.tsx'), 'utf8');
  assert.match(source, /for \(const reference of \[record\.id, record\[identity\]\]\)/u,
    '索引必须同时收下行 id 和标识值这两种引用');
  assert.match(source, /const display = displayFieldNameOf\(target\);/u,
    '索引的标签取显示字段,不取标识字段');

  // 消费端:`FieldValue` 查的是目标实体这一格的值,而查不到时原样落下去。
  assert.match(source, /relationLabels\[relationTarget\]\?\.\[String\(value\)\]/u);
  // 查不到时原样落下去 —— **但要等答复到了**。
  //
  // 这一行以前是 `named ?? value`,而 `value` 是内部标识。索引查不到有四种成因,其中一种是
  // 「还在路上」,而那一种里名字马上就到。一份交付的列表被验收读到的正是那一瞬:
  // 「新建供应商付款在列表中显示 initial-supplier-1 而非 Baghdad Central Lab 标签」。
  assert.match(source, /named \?\? \(awaitingName \? '' : value\)/u,
    '答复没到就先不落回引用');
  // `=== false`,不是 `!== true`。`undefined` 表示这个目标**没被问过**(页面外层没有
  // `RelationLabels`,或者这个字段的目标不在它的名单里)——那时名字不会自己到,把值抹成空白
  // 就是永久空白,比印一个引用更糟。只有「问过、还没答」才让位。
  assert.match(source, /relationAnswered\[relationTarget\] === false/u,
    '「到了没有」要由取数那一层说,而且只有明确问过才算');
  // 索引按 `relationEntity` 收,不按类型收:一个声明了目标的 `user` 字段也要能读成名字。
  // 交付那份的事件详情印着 `initial-user-1` / `initial-location-3`,就是这条漏的。
  assert.match(source, /if \(field\.relationEntity\) targets\.add/u,
    '声明了 relationEntity 的字段都要进索引,不只是 type === relation 的');
  assert.doesNotMatch(source, /: named \?\? value;/u, '旧写法把内部标识印在页面上');

  // 供给端:整棵 View 只包一次,所以新加的结构自动带上,而不是每个结构各挂一份。
  const renderer = await readFile(fragment('view-renderer', 'ViewRenderer.tsx'), 'utf8');
  assert.match(renderer, /<RelationLabels entities=\{view\.entities\}>/u,
    'provider 读的是 View 的实体数组,不是它的第一个实体');
});

test('两个详情面把值交给 FieldValue，而不是交给只认类型的格式化器', async () => {
  // 一份家庭记账交付被判在内容可信度上：
  //
  //   Opening an expense detail displayed initial-vendor-1, initial-category-1, and
  //   initial-member-1 instead of the resolved names shown in the table.
  //
  // 表格解析得开是因为 `record-table.tsx` 的单元格走 `FieldValue`；两个详情面走的是
  // `formatFieldValue(value, { type: field.type })` —— 它只拿到类型，拿不到 `field`，
  // 所以既查不了 `RelationLabels` 的索引，也认不出闭合选项和密钥字段。同一条记录在列表
  // 里是「张伟／餐饮」，点开是 `initial-member-1／initial-category-1`。
  //
  // 钉的是「值走哪条路」，不是「屏幕上是什么字」：`FieldValue` 里关系、选项文案、密钥遮罩
  // 各有自己的测试，这里要保证详情面确实站在那条路上。
  for (const file of [
    ['structures', 'record-detail-dialog.tsx'],
    ['structures', 'entity-detail-view.tsx'],
  ]) {
    const source = await readFile(fragment(...file), 'utf8');
    const at = source.indexOf('renderValue={(field, value)');
    assert.ok(at !== -1, `${file[1]} 里找不到 renderValue`);
    // `renderValue={...}` 这一个 prop，数括号数到它自己收尾为止。
    //
    // 不能拿 `indexOf('/>')` 当边界：要断言的那一行本身就是 `<FieldValue ... />`，
    // 用它切会把答案切在窗口外面，于是两条断言都对着一段空文本成立 —— 一个恒绿的门。
    const open = source.indexOf('{', at + 'renderValue'.length);
    let depth = 0;
    let end = open;
    for (; end < source.length; end += 1) {
      if (source[end] === '{') depth += 1;
      else if (source[end] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    assert.ok(depth === 0 && end > open, `${file[1]} 的 renderValue 括号没有配平`);
    const body = source.slice(open, end + 1);
    assert.ok(body.includes('field'), `${file[1]} 切出来的 renderValue 是空的`);
    assert.match(body, /<FieldValue field=\{field\} value=\{value\} \/>/u,
      `${file[1]} 的 renderValue 必须把值交给 FieldValue`);
    assert.doesNotMatch(body, /formatFieldValue/u,
      `${file[1]} 的 renderValue 回退到 formatFieldValue，关系值会印成行 id`);
  }
});

// 驼峰的「名字」列此前一个都认不出来。
//
// `/i` 让 `[^a-z]` 同时排除 A-Z，于是 `(?:$|[^a-z])` 这个词尾在驼峰面前永远为假：`nameAr`、
// `nameEn`、`fullNameAr` 全部落空，显示列回落到 `primaryField`，每一处关系都印标识符。实测一份
// 阿拉伯语事件管理台：详情页把 نوع البلاغ 印成 `IT-0001`、مقدّم البلاغ 印成 `EMP-0001`，
// 而 `nameAr` / `fullNameAr` 一直在契约里。双语产品正是这样给「名字」列起名的。
test('a camelCase name column is a name, and a related-party name still is not', () => {
  for (const name of ['nameAr', 'nameEn', 'fullNameAr', 'fullNameEn', 'titleEn', 'displayNameAr']) {
    assert.equal(namesARecord({ name, label: '' }), true, `${name} 应当被认成名字列`);
  }
  // 语料标定过并否决过的那个方向，原样保留：`<关联方>Name` 是别人的名字，不是这条记录的。
  for (const name of ['productName', 'customerName', 'supplierName']) {
    assert.equal(namesARecord({ name, label: '' }), false, `${name} 是关联方的名字，不该顶掉记录自己的`);
  }
  // 词表没有加宽，只动了边界。
  for (const name of ['names', 'nameplate', 'surname', 'rename']) {
    assert.equal(namesARecord({ name, label: '' }), false, `${name} 不是名字列`);
  }
  // 编号仍然压过名字，无论驼峰与否。
  assert.equal(namesARecord({ name: 'nameAr', label: '编号' }), false);
});

// 罗曼语与土耳其语的「名字」。这条模式此前只认英语和中文，于是每一个 pt/es/it/nl/tr 的派生
// 产品都在关系选择器、筛选器和卡片标题上印标识列：一份巴西理发店的服务筛选器逐行读作
// `SRV-CORTE` / `SRV-BARBA`，而记录的 `nome` 写着 Corte、Barba、Corte + Barba。
// 语料上 0/1470 变化 —— 416 个包只有中英文，所以这一条只在 derive 那条真实路径上生效。
test('a Romance or Turkish name column is a name, and a lookalike is not', () => {
  for (const [name, label] of [
    ['nome', 'Nome'], ['nombre', 'Nombre'], ['naam', 'Naam'], ['titulo', 'Título'],
    ['titolo', 'Titolo'], ['isim', 'İsim'], ['nomeCompleto', 'Nome completo'],
  ]) {
    assert.equal(namesARecord({ name, label }), true, `${name} 应当读作名字`);
  }
  // 词界是全部的分寸。`ad` 故意不收：太短，而它的英义是广告。
  for (const [name, label] of [
    ['nominalValue', 'Valor nominal'], ['nomenclature', 'Nomenclature'],
    ['denominacao', 'Denominação'], ['autonomia', 'Autonomia'], ['adCount', 'Ad count'],
  ]) {
    assert.equal(namesARecord({ name, label }), false, `${name} 不是名字`);
  }
});

// 两份副本必须逐字一致 —— 渲染片段一份、模板的 business 层一份。
test('both copies of NAME_FIELD carry the same widening', async () => {
  const [fragment, template] = await Promise.all([
    readFile(new URL('../template-fragment/structures/record-naming.ts', import.meta.url), 'utf8'),
    readFile(await templateFile('client', 'src', 'business', 'records.ts'), 'utf8'),
  ]);
  const pick = source => /const NAME_FIELD = (\/.+\/[a-z]*);/u.exec(source)?.[1];
  assert.ok(pick(fragment), '渲染片段里找不到 NAME_FIELD');
  assert.equal(pick(fragment), pick(template), '两份 NAME_FIELD 已经漂开');
});
