// 从 PRD 编译出来的产品叫什么。
//
// 实测:宴策通那份 8781 行的 PRD 编译成 payload 后 `name` 是字面量 `PRD` —— 浏览器标签、
// 外壳标题、交付说明上印的都是这三个字母,而文档第一行就写着「酒店餐饮与宴会一体化运营系统」。
// draft 那一侧用 `prdTitle`,拿到的是带尾巴的「… 产品需求文档」,那五个字同样印在每一页上。
//
// 两头都钉:文档类型的尾巴要剥掉,而**只有**文档类型的标题不许被剥成空串顶上去 —— 那时
// 调用方自己的回落才是对的。
import assert from 'node:assert/strict';
import test from 'node:test';
import { prdProductName, prdTitle } from '../scripts/prd-prose.mjs';
import { prdPayload } from '../scripts/prd-payload.mjs';

test('文档类型的尾巴被剥掉,产品名留下', () => {
  assert.equal(prdProductName('# 酒店餐饮与宴会一体化运营系统 产品需求文档'), '酒店餐饮与宴会一体化运营系统');
  assert.equal(prdProductName('# 宴策通 v2 需求文档 PRD'), '宴策通 v2', '尾巴会叠着写');
  assert.equal(prdProductName('# Banquet Ops Product Requirements Document'), 'Banquet Ops');
  assert.equal(prdProductName('# 门店管理系统 · 设计文档'), '门店管理系统');
  assert.equal(prdProductName('# 门店管理系统'), '门店管理系统', '没有尾巴时原样返回');
});

test('说不出产品名的标题返回 null,而不是空串', () => {
  assert.equal(prdProductName('# 产品需求文档'), null);
  assert.equal(prdProductName('# PRD'), null);
  assert.equal(prdProductName('没有一级标题'), null);
  assert.equal(prdProductName(''), null);
  assert.equal(prdProductName(undefined), null);
});

test('prdTitle 本身不变 —— 它说的是文档的标题,剥尾巴是另一件事', () => {
  assert.equal(prdTitle('# 酒店餐饮与宴会一体化运营系统 产品需求文档'), '酒店餐饮与宴会一体化运营系统 产品需求文档');
});

test('payload 的 name 走文档标题,而不是字面量 PRD', () => {
  // 形状照 `prd-payload.test.mjs` 的夹具:H1 带文档类型的尾巴,§7 一张字段表。
  const text = [
    '# 民宿房态管理系统 产品需求文档',
    '',
    '## 7. 核心实体与字段',
    '',
    '### 房间 · `entity-room`',
    '',
    '| 字段 | 名称 | 类型 | 必填 | 说明 |',
    '| --- | --- | --- | --- | --- |',
    '| roomName | 房间名 | 文本 | 是 | 房间的名字 |',
    '| nightlyRate | 每晚价格 | 金额 | 是 | 挂牌价 |',
    '',
  ].join('\n');
  assert.equal(prdPayload(text).payload.name, '民宿房态管理系统');
  // 显式 `--name` 仍然压过文档。
  assert.equal(prdPayload(text, { name: '别的名字' }).payload.name, '别的名字');
});
