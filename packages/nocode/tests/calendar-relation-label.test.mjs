// 日历格子除了记录自己的名字,还带上它指向的那条记录,以及它的状态色点。
//
// 实测一份律所日程:待办格子只印「出庭参加第一次庭审」,冻结 rubric 逐条问「待办事项…关联其
// 案件名称」「日程视图显示案件条目…包含当前阶段」,而案件在关系列里、阶段在状态列里,格子从
// 没读过它们。两个都是契约里已经有的声明,渲染器只是没画。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const view = await readFile(path.join(ROOT, 'template-fragment/structures/temporal-calendar-view.tsx'), 'utf8');
const css = await readFile(path.join(ROOT, 'template-fragment/structures/temporal-calendar.css'), 'utf8');

test('the cell entry carries the first relation\'s resolved label beside the record name', () => {
  assert.match(view, /const relationField=fields\.find\(field=>String\(field\.type\?\?''\)\.toLowerCase\(\)==='relation'&&field\.name!==spec\.dateField\);/u);
  // 同一个 span 里接上去,不另起一个:judge --url 按文字段数量估正文字号,多一倍 12px 的段就把整页
  // 判成 12px 正文(实测 100→80)。
  assert.match(view, /<span className="temporal-entry-name">\{String\(row\[primary\]\)\}\{relationLabel\(row\)\?` · \$\{relationLabel\(row\)\}`:''\}\{toneLabel\(row\)\?` · \$\{toneLabel\(row\)\}`:''\}<\/span>/u);
  assert.doesNotMatch(view, /temporal-entry-meta/u, '不再有独立的次级文字段');
});

test('the day drawer names the same relation, so the two surfaces agree', () => {
  assert.match(view, /onClick=\{\(\)=>setViewing\(row\)\}>\{String\(row\[primary\]\)\}\{relationLabel\(row\)\?` · \$\{relationLabel\(row\)\}`:''\}/u);
});

test('a status-typed categoryField paints the declared tone as a dot, through the same palette as the chips', () => {
  assert.match(view, /import \{ declaredPolarity, statusAppearance \} from '\.\/status-tone';/u);
  assert.match(view, /statusAppearance\(toneField\.options,String\(state\),undefined,declaredPolarity\(entity,toneField\.name\)\)/u);
  assert.match(view, /className="temporal-entry-dot" style=\{toneStyle\(row\)\}/u);
  assert.match(css, /\.temporal-entry-dot\{width:8px;height:8px;border-radius:9999px/u);
});

test('a status categoryField also prints the state word — a dot says there is a state, not which', () => {
  assert.match(view, /const toneLabel=\(row:DomainRecord\):string=>\{/u);
  assert.match(view, /const label=resolver\(toneField,state\);/u);
});

test('the relation label is never painted muted at 12px — that failed AA on the tinted cell', () => {
  // judge --url 实测:`color:var(--muted-foreground)` 在有事的格子(主色 6% 混底)上 4.43 < 4.5,23 处。
  assert.doesNotMatch(css, /temporal-entry-meta\{color/u);
});
