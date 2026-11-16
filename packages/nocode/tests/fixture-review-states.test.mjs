// 一次审校该挨几轮拒绝。
//
// 实测的那次挨了两轮：`reviewProblems` 先报 identity 重复，改完 `--apply --reviewed`
// 又被 forge 的 `validateFixturePlan` 报「missing states」挡回去 —— 两条问题从第一次
// 提交起就同时存在于同一份文件里，只是分别住在两个校验器里，于是一条一个模型回合。
//
// 这里的断言不是「文案里有这几个字」，而是**两个校验器对同一份计划给出同一批实体**：
// 复述的那条规则一旦和 forge 的漂移，这个测试就红。
import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewProblems } from '../scripts/fixtures.mjs';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';
const { validateFixturePlan } = await import(
  pathToFileURL(await sharedFile('scripts/generation-governance.mjs')).href);

const CONTRACT = {
  entities: [{
    name: 'Testimonial',
    label: '客户见证',
    primaryField: 'clientName',
    stateField: 'status',
    fields: [
      { name: 'clientName', label: '客户姓名', type: 'text', required: true },
      { name: 'status', label: '激活状态', type: 'status', options: ['启用', '停用'] },
    ],
  }],
};

const REQUEST = { entities: [{ entity: 'Testimonial', modeRequired: 'initial-data' }] };

const planWith = records => ({
  fixtures: {
    entities: [{
      entity: 'Testimonial',
      identityField: 'clientName',
      stateField: 'status',
      expectedStates: ['启用', '停用'],
      // forge 的校验器要求条目自报 mode；审校那份计划从 fixture-plan.json 带着它过来。
      mode: 'initial-data',
      records,
    }],
  },
});

// 只覆盖了两个状态里的一个 —— 正是那次被 forge 挡回去的形状。
const MISSING_STATE = [
  { clientName: '刘晓萌', status: '启用' },
  { clientName: '陈志远', status: '启用' },
];

test('状态没覆盖全，在审校这一轮就报出来', () => {
  const problems = reviewProblems(planWith(MISSING_STATE), REQUEST, CONTRACT);
  assert.equal(problems.length, 1, problems.join(' | '));
  assert.match(problems[0], /missing states 停用/u);
});

test('复述的规则和 forge 自己那条同意：同一份计划，同一个判决', () => {
  // forge 用抛错报拒绝，问题清单在 message 里。
  let forgeProblems = [];
  try {
    validateFixturePlan(
      { mode: 'ai-authored-data', entities: planWith(MISSING_STATE).fixtures.entities },
      {
        app: {
          name: 'x',
          entities: CONTRACT.entities,
          // 有视图才有 `createFixturePlan` 的期望条目 —— 没有视图的实体本来就不需要种子。
          views: [{ id: 'testimonials', type: 'EntityList', entity: 'Testimonial' }],
          navigation: [],
        },
        audience: 'tob',
      },
    );
  } catch (error) {
    forgeProblems = [String(error?.message ?? error)];
  }
  const mine = reviewProblems(planWith(MISSING_STATE), REQUEST, CONTRACT);
  const named = list => list.filter(problem => /missing states/u.test(problem)).length;
  assert.equal(named(forgeProblems ?? []), 1, `forge 没有报这条：${JSON.stringify(forgeProblems)}`);
  assert.equal(named(mine), 1);
});

test('两条阻塞规则一次全报，而不是一轮一条', () => {
  // identity 重复 + 状态没覆盖全，同时存在。
  const problems = reviewProblems(
    planWith([
      { clientName: '刘晓萌', status: '启用' },
      { clientName: '刘晓萌', status: '启用' },
    ]),
    REQUEST,
    CONTRACT,
  );
  assert.ok(problems.some(problem => /repeats the identity/u.test(problem)), problems.join(' | '));
  assert.ok(problems.some(problem => /missing states/u.test(problem)), problems.join(' | '));
});

test('覆盖齐了就不报', () => {
  assert.deepEqual(
    reviewProblems(
      planWith([
        { clientName: '刘晓萌', status: '启用' },
        { clientName: '陈志远', status: '停用' },
      ]),
      REQUEST,
      CONTRACT,
    ),
    [],
  );
});
