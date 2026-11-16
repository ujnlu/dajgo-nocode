// 日历的 `amountField` 按那一列自己声明的类型印,不是无条件按货币印。
//
// 实测一份温室产品:`schedule.amountField` 指向「Quantidade (caixas)」(`number`),每一格印
// 出来的是「R$ 18,00」—— 18 箱番茄变成了 18 雷亚尔。列声明了类型,静态门一个都看不见,因为
// 格式化那一行只认 `currency`。结构文件是 TSX,node --test 跑不了它;这里钉的是「读了哪个声明」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'template-fragment/structures/temporal-calendar-view.tsx'), 'utf8');

test('金额格式先问 amountField 的声明类型,货币之外的列走 formatFieldValue(declaration)', () => {
  assert.match(source, /const amountDeclaration=amountName\?fieldContract\(entity,amountName\):null/u,
    'the declaration of the amount column is read from the contract');
  assert.match(source, /const amountIsMoney=!hasMoney\|\|!amountDeclaration\|\|\['currency','money'\]\.includes\(amountType\)/u,
    'only a currency/money column (or an undeclared one) is printed as money');
  assert.match(source, /const money=\(amount:unknown\)=>amountIsMoney\?formatFieldValue\(Number\(amount\?\?0\),\{type:'currency',currency:CONTRACT\.currency\}\):formatFieldValue\(Number\(amount\?\?0\),amountDeclaration as never\)/u,
    'the non-money branch formats with the column\'s own declaration');
  // 无条件按货币印的旧写法不能回来。
  assert.equal((source.match(/formatFieldValue\(Number\(amount\?\?0\),\{type:'currency'/gu) ?? []).length, 1,
    'exactly one currency-format call, behind the amountIsMoney guard');
});

// 今日格的日期数字曾用 `var(--primary)` 上色:在四个视口上量到 4.48:1,差 0.02 不到 AA(4.5)。
// 今日已经有 2px 的内描边说话;数字回到前景色(上游同期改成前景色 + 主色下划线),对比度由前景/背景决定,不再取决于主色。
test('今日格的日期数字用前景色加粗,不用主色(主色在浅底上是 4.48:1,过不了 AA)', () => {
  const css = readFileSync(path.join(root, 'template-fragment/structures/temporal-calendar.css'), 'utf8');
  assert.match(css, /\.temporal-day\[data-today=true\] \.temporal-day-number\{color:var\(--foreground\);/u);
  assert.doesNotMatch(css, /\.temporal-day-number\{color:var\(--primary\)\}/u);
});

// 「这一天的量」必须真的数得出来。一份 NightPOS 排班表把 `amountField` 指到 `startAt`
// (`datetime`)上:`Number(ISO 串)` 是 NaN,`formatFieldValue(NaN,{type:'datetime'})` 解析
// 不出日期就原样印,于是桌面视口 12 条记录印了 12 个字面的 `NaN`,`judge --url` 判 blocker;
// typecheck / build / 契约门 / smoke 全绿。数不出来的列不进「量」这一档。
test('amountField 只在那一列数得出来时才成立 —— datetime 印出 NaN 的那一条', () => {
  assert.match(source, /const QUANTITY_TYPES=\['currency','money','price','amount','number','integer','decimal','rating','duration','percent'\]/u,
    'the quantity vocabulary is the one record-fields.tsx formats as a number');
  assert.match(source, /const hasMoney=Boolean\(amountName\)&&\(!amountDeclaration\|\|QUANTITY_TYPES\.includes\(amountType\)\)/u,
    'the amount slot is honoured only for a declared quantity column');
  // 旧写法:声明了就当量,不问类型。回来就是 NaN 回来。
  assert.doesNotMatch(source, /const hasMoney=typeof spec\.amountField==='string'&&spec\.amountField\.length>0;/u,
    'a bare "declared" test would let a datetime column back into the amount slot');
  // 合计与分类对比只在真的是量时才算 —— 否则求和的是 NaN。
  assert.match(source, /if\(hasMoney\)selectedEvents\.forEach\(row=>addCategory/u,
    'the category sum is behind the same gate');
});

// `money()` 有两个调用方:事件金额和交易金额。事件那一列不是量时,它的声明不能漏到交易金额上,
// 否则 NaN 只是从格子挪到了合计行。
test('事件金额不是量时,交易金额仍按货币印', () => {
  assert.match(source, /const amountIsMoney=!hasMoney\|\|/u,
    'a non-quantity event column drops out of money() entirely');
});
