// 声明了能力包却没落到 node_modules —— typecheck 报的是「模板坏了」，而答案是再装一次。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCAFFOLD = path.join(here, '..', 'scripts', 'scaffold.mjs');

test('scaffold 读盘核对每个声明的能力包，而不是相信那句 ok', async () => {
  const source = await readFile(SCAFFOLD, 'utf8');
  assert.match(source, /node_modules', \.\.\.name\.split\('\/'\)\)/u,
    '要按包名逐个解析到 node_modules 下，作用域包也要拆开');
  assert.match(source, /capabilityPackagesRepaired/u, '补装过要报出来，不能静默');
  assert.match(source, /'install', appRoot, '--package'/u, '补装走的是同一条 forge 命令');
});

test('缺包的判据读的是磁盘，不是 capability-plan 自己的回执', async () => {
  const source = await readFile(SCAFFOLD, 'utf8');
  const block = source.slice(source.indexOf('capability packages declared but not on disk') - 1500,
    source.indexOf('capabilityPackagesRepaired'));
  assert.match(block, /stat\(/u, '判据是 stat 一次真实路径');
  assert.doesNotMatch(block, /capabilities\?\.\w*[Ss]tatus/u,
    '不要拿 applyCapabilityPlan 的 status 当证据 —— 它答 ok 的那两次正是缺包的那两次');
});
