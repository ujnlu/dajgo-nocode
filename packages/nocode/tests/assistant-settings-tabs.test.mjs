// 助手设置弹窗的三个页签。
//
// 用户的原话:「mcp plugin 等等配置呢」。三样东西都在,而模型那一节自己就有六个字段两个按钮,
// 于是在一台笔记本的高度上,技能与 MCP 服务器整个落在折下 —— 功能在,找不到就等于没有。
//
// 分页而不是折叠:`admin-settings.tsx` 上同一个问题已经是这么答的,两处该是同一个答案。
// 这份测试钉的是「三样都在第一屏上说得出名字」,不是当时那一串类名。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const PANEL = path.join(import.meta.dirname, '..', 'template-fragment/structures/assistant-panel.tsx');
const panel = await readFile(PANEL, 'utf8');

test('三个页签都在,每一个都带自己的面板', () => {
  for (const id of ['model', 'skills', 'servers']) {
    assert.ok(panel.includes(`data-assistant-settings-tab={item.id}`), '页签要带可被 QA 读到的标记');
    assert.match(panel, new RegExp(`id="assistant-panel-${id}"`, 'u'), `${id} 缺自己的面板`);
    assert.match(panel, new RegExp(`hidden=\\{tab !== '${id}'\\}`, 'u'), `${id} 的显隐要由 tab 决定`);
  }
  // 三节各自还在,分页只是把它们分开摆,不是删掉两节。
  assert.match(panel, /data-assistant-profiles="true"/u);
  assert.match(panel, /<SkillsSettings /u);
  assert.match(panel, /<McpSettings /u);
});

test('显隐走 hidden 属性,不走 display —— 外壳的 reset 里 [hidden] 是 !important', () => {
  assert.doesNotMatch(panel, /assistant-panel-(?:model|skills|servers)"[^>]*style=\{\{[^}]*display/u);
});

test('页签是可达的:tablist/tab/tabpanel 三者成对,44px,焦点环写在开标签里', () => {
  assert.match(panel, /role="tablist"/u);
  assert.match(panel, /role="tab"\n/u);
  assert.match(panel, /role="tabpanel"/u);
  assert.match(panel, /aria-selected=\{item\.id === tab\}/u, '选中态要说出来,不能只靠底色');
  assert.match(panel, /aria-controls=\{`assistant-panel-\$\{item\.id\}`\}/u);
  assert.match(panel, /aria-labelledby="assistant-tab-model"/u);
  // 门读 `<button>` 开标签里的字面量,看不进本地常量 —— 所以 FOCUS_RING 必须直接出现。
  const button = panel.slice(panel.indexOf('data-assistant-settings-tab={item.id}') - 500,
    panel.indexOf('data-assistant-settings-tab={item.id}') + 500);
  assert.match(button, /cn\(SETTINGS_TAB, FOCUS_RING/u);
  assert.match(panel, /const SETTINGS_TAB = 'inline-flex min-h-11/u, '44px 的触控地板');
});

test('弹窗不再叫「模型设置」—— 门后面有三样东西', () => {
  const line = /^ {2}settings: pick\(\{(.*)$/mu.exec(panel)?.[1] ?? '';
  assert.doesNotMatch(line, /模型设置|Model settings/u, '标题说只有模型,是在门上写错了里面有什么');
  assert.match(line, /助手设置/u);
  assert.match(line, /Assistant settings/u);
  // 齿轮的名字、弹窗标题、没配密钥那句话里的按钮,四处读同一个键 —— 改一处四处一致。
  assert.ok(panel.split('COPY.settings').length - 1 >= 4, 'COPY.settings 的引用点少了');
});
