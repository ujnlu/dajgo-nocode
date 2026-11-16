// 授权期把结构上已经确定的声明写出来 —— Lane A 的判据与它的纪律。
//
// R13 的 A/B 双跑给出这条断口的形状:授权产物 105 实体 / 525 字段上,`options` 占 7.4%
// 而 417 个出厂包占 22.0%;`options[].category` 2.3% 对 7.8%;视图 `colorField` 出厂 87 个、
// 授权 **0 个**。最差那道题(frappe-complex-03,0.046)是 9 个实体、40 个字段、全域**1 个**
// 带 options 的字段。枚举少 ⇒ 状态机少 ⇒ 看板/状态视图少 ⇒ D1/D2/D6 一起掉。
//
// 这份测试先红后绿,并且钉住这个模块的全部纪律:判据只读**结构** —— 类型名、键名、计数、
// 边方向、图的出入度。不读业务词、不读中文、不对字段名做正则。最后一条用行为断言钉:把域里
// 所有名字打乱成 `q7x`/`f0b`,产出必须逐位不变。源码断言可以被绕过,行为断言不行。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  authoredDeclarations, closedValueFields, viewColorFields, structuralFormulas,
} from '../scripts/lib/authored-declarations.mjs';

// ---------------------------------------------------------------------------
// 1) 视图 `colorField`:指向该视图**已经在分组的那个字段**。零猜测。
// ---------------------------------------------------------------------------

test('视图已经在分组的字段,就是它的 colorField —— 不是推断,是把已用的字段名写下来', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [
        { name: 'f0', label: 'a', type: 'text' },
        { name: 'st', label: 'b', type: 'status', options: [{ value: 'x' }, { value: 'y' }] },
      ],
    }],
    views: [{ id: 'v1', entity: 'E1', type: 'KanbanBoard', stateField: 'st' }],
  };
  const colors = viewColorFields(domain);
  assert.deepEqual(colors, [{ view: 'v1', entity: 'E1', colorField: 'st' }]);
});

test('视图没有在分组,就没有 colorField 可写 —— 不许挑一个枚举列凑', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{ name: 'st', type: 'status', options: [{ value: 'x' }, { value: 'y' }] }],
    }],
    views: [{ id: 'v1', entity: 'E1', type: 'EntityList' }],
  };
  assert.deepEqual(viewColorFields(domain), []);
});

test('分组列不是闭值列(没有 options),不写 colorField —— 按它取色没有色板可取', () => {
  const domain = {
    entities: [{ name: 'E1', fields: [{ name: 'plain', type: 'text' }] }],
    views: [{ id: 'v1', entity: 'E1', groupBy: 'plain' }],
  };
  assert.deepEqual(viewColorFields(domain), []);
});

test('视图自己已经声明了 colorField,不覆盖作者写的', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{ name: 'st', type: 'status', options: [{ value: 'x' }] }],
    }],
    views: [{ id: 'v1', entity: 'E1', stateField: 'st', colorField: 'other' }],
  };
  assert.deepEqual(viewColorFields(domain), []);
});

// ---------------------------------------------------------------------------
// 2) `formula`:只在**恰好两个** date 列时发。两个以上顺序是猜。
// ---------------------------------------------------------------------------

test('恰好两个 date 列:工期由结构完全确定,发', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [
        { name: 'd0', type: 'date' },
        { name: 'd1', type: 'date' },
      ],
    }],
  };
  const formulas = structuralFormulas(domain);
  assert.equal(formulas.length, 1);
  assert.equal(formulas[0].entity, 'E1');
  // 表达式只由这两列的名字构成 —— 顺序是声明序,因为恰好两列时没有第三种排法。
  assert.match(formulas[0].formula, /d0/u);
  assert.match(formulas[0].formula, /d1/u);
});

test('三个 date 列:顺序是猜,沉默并报 finding', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [
        { name: 'd0', type: 'date' },
        { name: 'd1', type: 'date' },
        { name: 'd2', type: 'date' },
      ],
    }],
  };
  assert.deepEqual(structuralFormulas(domain), []);
  const { findings } = authoredDeclarations(domain);
  assert.ok(
    findings.some(f => f.declaration === 'formula' && f.entity === 'E1'),
    `三个 date 列要报 finding 而不是静默,实际 ${JSON.stringify(findings)}`,
  );
});

test('实体上已有 formula:作者做过派生的判断,这条门没有话可说', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [
        { name: 'd0', type: 'date' },
        { name: 'd1', type: 'date' },
        { name: 'x', type: 'number', formula: 'd1 - d0' },
      ],
    }],
  };
  assert.deepEqual(structuralFormulas(domain), []);
});

// ---------------------------------------------------------------------------
// 3) `options[].category`:极性**不推**。作者写了就一路活到契约,没写就报 finding。
//
// 这是 R15-PLAN 「关于极性的两条路」里的路 2,而选它是量出来的:在 417 个出厂包的
// 866 个同时带 `category` 与 `transitions` 的字段(3561 条标注)上,只读结构的推导
// 逐标注准确率 90.7%,而**逐字段全对率只有 89.6%** —— 十个状态机里有一个至少错一格。
// 加上「终态自带 `terminalType`」的门槛后逐字段 95.7%,但覆盖掉到 24.4%,而授权路径
// 产出的 `transitions` 里 `terminalType` **恒为 0 个**,所以路 1 在自己的输出上覆盖 0%。
// 实测反例 `待处理→已交付→已取消` 正是它会答错的形状:终态 `已取消` 入度 1,
// 「终态即 done」把取消染成绿色。
// ---------------------------------------------------------------------------

test('作者写了 category:原样活下来,一个字不改', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        options: [
          { value: 'a', category: 'open' },
          { value: 'b', category: 'done' },
        ],
        transitions: [{ from: 'a', to: 'b' }],
      }],
    }],
  };
  const { entities } = authoredDeclarations(domain);
  const field = entities[0].fields[0];
  assert.equal(field.options[0].category, 'open');
  assert.equal(field.options[1].category, 'done');
});

test('声明了 transitions 而没有 category:报 finding,**不猜**极性', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }],
        transitions: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
      }],
    }],
  };
  const { entities, findings } = authoredDeclarations(domain);
  const field = entities[0].fields[0];
  // 一个 category 都不许出现 —— 半张着色的看板比不着色更糟。
  for (const option of field.options) {
    assert.equal(option.category, undefined, `不许猜极性,实际 ${JSON.stringify(option)}`);
  }
  assert.ok(
    findings.some(f => f.declaration === 'category' && f.field === 'st'),
    `缺 category 要报出来,实际 ${JSON.stringify(findings)}`,
  );
});

test('实测反例 待处理→已交付→已取消:终态是取消,不许答 done', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        options: [{ value: 's0' }, { value: 's1' }, { value: 's2' }],
        transitions: [{ from: 's0', to: 's1' }, { from: 's1', to: 's2' }],
      }],
    }],
  };
  const field = authoredDeclarations(domain).entities[0].fields[0];
  assert.equal(field.options[2].category, undefined, '终态即 done 会把取消染成绿色');
});

// ---------------------------------------------------------------------------
// 3b) `transitions`:同一条断口的另一头。授权产物 3.6% 对出厂 7.8% —— 缺的那一半没有
// 任何门在报,`declarationGaps()` 的四条(rollup/formula/category/colorField)里没有它。
//
// 门槛是**作者自己写下的 `category`**:`done` / `cancelled` 是「这一列有终态」的断言,
// 也就是作者已经说过这一列有生命周期,却没说哪些边合法。语料标定与 `category` 那条严格对称:
//   883 个字段带 `category`,其中 866 个(98.1%)同时声明了 `transitions`,不声明的只有
//   17 个 / 17 包(1.9%) —— 而反过来 882 个声明 transitions 的字段里缺 category 的是
//   16 个 / 5 包(1%)。两个 1% 量级的异常,同一条断口的两头。
//
// 反向门槛同样是量出来的:**只有 `options` 不算生命周期断言**。1604 个字段带 options 而无
// transitions,占带 options 字段的 64.5%、覆盖 386 个包,样本是 priority / source /
// industry / os / location / role —— 它们没有极性也没有终态,给它们报缺转移图就是把 386 个
// 包全部染成红的。
// ---------------------------------------------------------------------------

test('作者写了 category 却没有 transitions:报 finding,**不猜**边', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        options: [
          { value: 'a', category: 'open' },
          { value: 'b', category: 'done' },
        ],
      }],
    }],
  };
  const { entities, findings } = authoredDeclarations(domain);
  // 一条边都不许造出来 —— 从取值集猜边的方向和 `待处理→已交付→已取消` 同一种错法。
  assert.equal(entities[0].fields[0].transitions, undefined, '不许替作者造转移图');
  assert.ok(
    findings.some(f => f.declaration === 'transitions' && f.entity === 'E1' && f.field === 'st'),
    `断言了终态而没有边,要报出来,实际 ${JSON.stringify(findings)}`,
  );
});

test('只有 options 没有 category:这是 64.5% 的常态,不报 transitions', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'p',
        type: 'select',
        options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }],
      }],
    }],
  };
  const { findings } = authoredDeclarations(domain);
  assert.deepEqual(
    findings.filter(f => f.declaration === 'transitions'),
    [],
    '一个没有极性的下拉框不是状态机,报它等于把 386 个包染红',
  );
});

test('已经声明了 transitions:这条门没有话可说', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        options: [{ value: 'a', category: 'open' }, { value: 'b', category: 'done' }],
        transitions: [{ from: 'a', to: 'b' }],
      }],
    }],
  };
  const { findings } = authoredDeclarations(domain);
  assert.deepEqual(findings.filter(f => f.declaration === 'transitions'), []);
});

// ---------------------------------------------------------------------------
// 4) 枚举密度:结构上已经确定是闭值的列,要带上 options。
// ---------------------------------------------------------------------------

test('一个 status 型字段带了 transitions,它的取值集就是转移图的顶点', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        transitions: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
      }],
    }],
  };
  const closed = closedValueFields(domain);
  const found = closed.find(item => item.field === 'st');
  assert.ok(found, `transitions 的顶点就是 options,实际 ${JSON.stringify(closed)}`);
  assert.deepEqual(found.values, ['a', 'b', 'c']);
});

test('转移图提到 options 里没有的状态:补齐,否则 forge 的 extend 会拒', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{
        name: 'st',
        type: 'status',
        options: [{ value: 'a' }],
        transitions: [{ from: 'a', to: 'b' }],
      }],
    }],
  };
  const field = authoredDeclarations(domain).entities[0].fields[0];
  assert.deepEqual(field.options.map(o => o.value), ['a', 'b']);
});

test('options 上补 label:值即标签,不翻译、不改写', () => {
  const domain = {
    entities: [{
      name: 'E1',
      fields: [{ name: 'st', type: 'status', options: [{ value: 'a' }, { value: 'b' }] }],
    }],
  };
  const field = authoredDeclarations(domain).entities[0].fields[0];
  assert.equal(field.options[0].label, 'a');
  assert.equal(field.options[1].label, 'b');
});

// ---------------------------------------------------------------------------
// 5) 纪律:只读结构。行为断言 —— 把名字全部打乱,产出逐位不变。
// ---------------------------------------------------------------------------

const scramble = (() => {
  let n = 0;
  const map = new Map();
  return name => {
    const key = String(name ?? '');
    if (key === '') return key;
    if (!map.has(key)) {
      map.set(key, `q7x${(n += 1).toString(36)}f0b`);
    }
    return map.get(key);
  };
})();

test('把域里所有名字打乱成 q7x/f0b,findings 的形状逐位不变', () => {
  const domain = {
    entities: [
      {
        name: '销售订单',
        label: '销售订单',
        fields: [
          { name: '状态', label: '订单状态', type: 'status', options: [{ value: '待处理' }, { value: '已交付' }], transitions: [{ from: '待处理', to: '已交付' }] },
          // 另一头:作者写了极性却没写边。`category` 是封闭词表,不参与打乱 —— 它是结构,
          // 不是名字。
          { name: '审批结果', label: '审批结果', type: 'select', options: [{ value: '通过', category: 'done' }, { value: '驳回', category: 'cancelled' }] },
          { name: '下单日期', label: '下单日期', type: 'date' },
          { name: '交付日期', label: '交付日期', type: 'date' },
        ],
      },
    ],
    views: [{ id: '订单看板', entity: '销售订单', stateField: '状态' }],
  };
  const scrambled = {
    entities: domain.entities.map(entity => ({
      name: scramble(entity.name),
      label: scramble(entity.label),
      fields: entity.fields.map(field => ({
        ...field,
        name: scramble(field.name),
        label: scramble(field.label),
        ...(field.options ? { options: field.options.map(o => ({ ...o, value: scramble(o.value) })) } : {}),
        ...(field.transitions
          ? { transitions: field.transitions.map(t => ({ from: scramble(t.from), to: scramble(t.to) })) }
          : {}),
      })),
    })),
    views: domain.views.map(view => ({
      ...view,
      id: scramble(view.id),
      entity: scramble(view.entity),
      stateField: scramble(view.stateField),
    })),
  };

  const shapeOf = result => ({
    findings: result.findings.map(f => f.declaration).sort(),
    colorFields: result.colorFields.length,
    formulas: result.formulas.length,
    // 每个字段的 options 个数与是否带 category —— 计数,不含名字。
    options: result.entities.flatMap(e => e.fields.map(f => (f.options ?? []).length)),
    categories: result.entities.flatMap(e => e.fields.map(
      f => (f.options ?? []).filter(o => o.category !== undefined).length,
    )),
  });

  assert.deepEqual(
    shapeOf(authoredDeclarations(scrambled)),
    shapeOf(authoredDeclarations(domain)),
    '名字换掉之后结果变了,说明判据在读名字',
  );
});

test('源文里不许出现中文,也不许对字段名做业务词正则', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(
    new URL('../scripts/lib/authored-declarations.mjs', import.meta.url),
    'utf8',
  );
  // 注释里的中文是说明,代码里的中文是判据。只查代码行。
  const code = source
    .split('\n')
    .filter(line => !/^\s*(\/\/|\*|\/\*)/u.test(line))
    .join('\n');
  const chinese = code.match(/[\u4e00-\u9fff]+/gu) ?? [];
  assert.deepEqual(chinese, [], `判据里出现中文字面量: ${chinese.join(' ')}`);
});
