// 一个人应该有名字,一个岗位应该有名称。
//
// 这两类字段此前整列读作「待补充」。词表刻意拒答而不是编造,这是对的;但拒答的前提是它
// 真的无话可说,而「责任人」「申请人」「职位名称」这三类它有——姓名池早就在文件里,只是
// 键太窄;职位则是一个每个组织都写、值域又明确的词。
//
// 实测于一份生成的 HR 控制台:`JobOpening` 声明了 职位编号 和 职位名称,种子只答得上前者,
// 于是每个给职位命名的界面——包括申请表的 职位 列——都退回去印 `JO-0001`。
//
// 语料标定(416 包、2634 个可填文本字段):新命中 114 个字段,**丢失 0,改投 0**。
// 这两个数比新命中数更重要:词表是按数组顺序 `find` 的,一个新键插错位置会把别的池抢走,
// 而那种回归在任何单点断言里都看不见。
import assert from 'node:assert/strict';
import test from 'node:test';
import { allPacks } from './paths.mjs';
import { vocabularyPattern, vocabularyValue } from '../scripts/value-vocabulary.mjs';

const poolOf = (label, name = '', language = 'zh') =>
  vocabularyPattern({ label, name }, language)?.key ?? null;
const valueOf = (label, name = '', language = 'zh') =>
  vocabularyValue({ label, name }, 0, language);

test('说自己是人的字段拿到人名', () => {
  for (const label of ['责任人', '申请人', '提交人', '处理人', '跟进人', '报修人', '申请人名称']) {
    assert.equal(valueOf(label), '陈伟', `${label} 该拿到人名`);
  }
  // 客户刻意不在名单里:B2B 里的客户是公司,把人名印进账户列是在用产品自己的口吻说错话。
  assert.equal(poolOf('客户', 'customer'), null, '「客户」仍然落空,这是有意的');
});

test('说自己是岗位的字段拿到岗位名', () => {
  for (const label of ['职位', '岗位', '职务', '职位名称']) {
    assert.equal(valueOf(label), '运营专员', `${label} 该拿到岗位名`);
  }
  assert.equal(valueOf('Job title', 'jobTitle', 'en'), 'Operations Specialist');
});

test('同一个中心词被限定成编号时,不按中心词回答', () => {
  // 子串匹配分不开 职位名称 和 职位编号——两者都含「职位」——而能正确回答后者的 `编号`
  // 那条在中立表里,是**后**搜的。没有 `unless`,给任何一个会被编号的中心词加键,
  // 都会把它自己的编号列填成散文。
  assert.equal(valueOf('职位编号', 'positionNo'), 'GBJD-021', '走编号池');
  assert.equal(valueOf('责任人工号', 'ownerNo'), 'GBJD-021');
  assert.notEqual(valueOf('职位编号', 'positionNo'), '运营专员');
});

test('裸 position 不当岗位用 —— 语料里它是牙位', () => {
  // 唯一一个被量到的误伤:牙科病历的 `toothPosition`,标签「牙位」。填成「运营专员」
  // 会把一列牙齿编号变成职务名。
  assert.equal(poolOf('牙位', 'toothPosition'), null);
  assert.equal(poolOf('坐标', 'position'), null);
});

test('电话仍然先于人名 —— 顺序是判据,不是运气', () => {
  // `责任人电话` 同时含「责任人」和「电话」。`find` 取第一个匹配,而电话那条声明在人名
  // 之前,所以扩人名键不会把联系方式列变成人名列。
  const phone = valueOf('责任人电话', 'ownerPhone');
  assert.match(String(phone), /^\d{11}$/u, `拿到的是号码而不是 ${phone}`);
  assert.match(String(valueOf('联系人手机', 'contactMobile')), /^\d{11}$/u);
});

test('语料标定:只增不减,一个池都没被抢走', async () => {
  const packs = await allPacks();
  assert.ok(packs.length >= 400, `语料读不出来就不算标定过(${packs.length})`);
  const TEXTUAL = /^(?:text|string|shorttext|longtext|richtext)$/iu;

  let people = 0;
  let jobs = 0;
  const wrong = [];
  for (const pack of packs) {
    for (const entity of pack.entities ?? []) {
      for (const field of entity.fields ?? []) {
        if (!TEXTUAL.test(String(field.type ?? 'text')) || Array.isArray(field.options)) continue;
        const key = poolOf(field.label ?? '', field.name ?? '');
        if (key === null) continue;
        const said = `${field.label ?? ''} ${field.name ?? ''}`;
        if (key.startsWith('姓名|')) {
          people += 1;
          // 人名池只该接住说自己是人的字段。这条断言是覆盖率的另一半:上面的定点断言证明
          // 这些键管用,这条证明它们没有多管。
          if (/编号|编码|代码|工号/u.test(said)) wrong.push([said, '人名池接了一个编号字段']);
        }
        if (key.startsWith('职位|')) {
          jobs += 1;
          if (!/职位|岗位|职务|job title|jobtitle|job role/iu.test(said)) {
            wrong.push([said, '岗位池接了一个没说自己是岗位的字段']);
          }
        }
      }
    }
  }
  assert.deepEqual(wrong, [], '误伤');
  assert.ok(people > 200, `人名池在语料上只接住 ${people} 个字段,扩键没生效`);
  assert.ok(jobs >= 5, `岗位池在语料上只接住 ${jobs} 个字段`);
});

// —— 供应商不该是别的行业的供应商 ————————————————————————————————
//
// 一份交付的医疗实验室控制台，供应商列里坐着 `Quarry Lane Metals`（采石场金属）和
// `Stonebridge Textiles`（纺织）。验收把它们列进「降低产品可信度」的那一段。
//
// 和上面那张 `company` 池不是同一件事：`company` 答的是「客户公司」，客户来自各行各业才对；
// 供应商是**这家**生意买东西的对象，行业必须对得上。语料标定：416 个包里 20 个有供应商字段，
// 跨 17 个不同行业——一份宣称行业的池，对任何一个产品都是十一个错答案。
test('a supplier name claims no trade, because it cannot know which one is right', async () => {
  const { identityValue, identityCapacity } = await import('../scripts/value-vocabulary.mjs');
  const pool = [...Array(12)].map((_, i) => identityValue('supplier', i, 'en'));
  assert.equal(new Set(pool).size, 12, '十二条记录要十二个不重名的供应商');
  // 宣称行业的词一个都不许留：产品是哪一行，这张池子无从得知。
  const TRADE = /metals?|textiles?|paper|packaging|freight|logistics|provisions|diagnostics|instruments|foods?|energy|media|pharma/i;
  const claiming = pool.filter(name => TRADE.test(name));
  assert.deepEqual(claiming, [], `供应商名不能宣称行业，实得 ${claiming.join('、')}`);
  // 但仍要读得出是一家做供货的公司，而不是一个人。
  assert.ok(pool.every(name => /supply|trading|&|co\.|group|partners/i.test(name)),
    `每个名字都要读得出是一家公司，实得 ${pool.join('、')}`);
});

// —— `<head> name` 的头词自己就说了答案 ————————————————————————————
//
// 角色那条模式的键里有一个 `name`，而它是**子串**匹配，于是 `Supplier name`、`Test name`、
// `Template name` 全被它认领，整列印着 `Amelia Ross`。头词就在标签里，而且早就有自己的池。
//
// 中文那半 (`<noun>名称`) 一直是这么做的，这里补的是英文那半。语料标定：416 个包里只有 11 种
// 英文 `<head> name` 标签，其中 10 种的头词解析不出来、行为一字不变。
test('an English `<head> name` field asks its head noun first', async () => {
  const { vocabularyValue } = await import('../scripts/value-vocabulary.mjs');
  const at = label => vocabularyValue({ name: 'x', label, type: 'text' }, 0, 'en');

  // 头词答得上：拿它的答案，而不是通用人名。
  assert.match(String(at('Supplier name')), /supply|trading|&/iu);
  assert.notEqual(at('Test name'), at('Supplier name'));
  assert.notEqual(at('Patient name'), 'Amelia Ross', '患者要拿患者名，不是通用人名池');

  // 头词答不上：一字不变，还是它原来的人名。这一半保证这条改动只能把通用换成具体。
  for (const label of ['Printer name', 'Contact name', 'Full name', 'First name', 'Name']) {
    assert.equal(at(label), 'Amelia Ross', `${label} 的行为不该被改动`);
  }
});

// 头词只压得过**通用**那条模式，压不过为整条标签写的键。
// 第一版没有这道限制，`单位名称` 被它的头词 `单位` 抢走，record-word-sense 那条立刻变红。
test('a label with its own pattern key outranks its head noun', async () => {
  const { vocabularyValue } = await import('../scripts/value-vocabulary.mjs');
  const at = (label, lang) => vocabularyValue({ name: 'x', label, type: 'text' }, 0, lang);
  assert.equal(at('单位名称', 'zh'), at('客户单位', 'zh'),
    '`单位名称` 有自己的键，答案要和同族的 `客户单位` 一致');
  // 钉的是「委派到了菜品那一族」,不是族里的哪一个。头词委派的起点已经改成按**族**取种子
  // (见 `identityValue` 的 `seedSource`),钉死某一个字符串会把那次修复读成回归 —— 而它修的
  // 正是两个头词不同、同族的字段各自带一个种子,偏移互相抵消后两列同值。
  const { identityValue, identityCapacity } = await import('../scripts/value-vocabulary.mjs');
  // 走满一整圈:任意种子都只是这一圈的旋转,所以整圈就是这一族的全部取值。
  const dishes = new Set(Array.from({ length: identityCapacity('菜品', 'zh') },
    (_unused, index) => identityValue('菜品', index, 'zh')));
  assert.ok(dishes.has(at('菜品名称', 'zh')),
    `中文头词委派不能因此回归:${at('菜品名称', 'zh')} 不在菜品族里`);
});
