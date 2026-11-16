// 一张记录页上过去没有主按钮：生命周期的下一步、分享、打印全是描边，权重相同。
// judge 的 `cta` 判据据此在三份交付上各报了一次 major「no control on the page reads as the
// primary action」（round 18 保险对账、round 21 QrCard、round 35 Ideentopf），而每一次页面上
// 都有一个明确的下一步。现在第一个「本角色允许走」的步骤实心化，其余保持描边。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, '../templates/web-db-user/client/src/components/structures/lifecycle-stepper.tsx'), 'utf8');

test('the next allowed step is the surface\'s single filled control', () => {
  assert.match(source, /const primaryStep = available\.find\(step => step\.allowed !== false\)/u,
    'the primary is the first step this role may actually take');
  const button = source.slice(source.indexOf('data-business-action="transition"'));
  assert.match(button, /step\.to === primaryStep\?\.to/u, 'the filled branch keys on that step');
  assert.match(button, /bg-primary[\s\S]{0,80}text-primary-foreground/u, 'filled against the page background');
});

test('a refused step is never the primary, and only one control is filled', () => {
  const button = source.slice(source.indexOf('data-business-action="transition"'));
  const refusedBranch = button.indexOf("step.allowed === false");
  const primaryBranch = button.indexOf('step.to === primaryStep?.to');
  assert.ok(refusedBranch >= 0 && primaryBranch > refusedBranch,
    'the refusal branch is tested first, so a disabled step cannot be promoted to primary');
  assert.equal((button.match(/text-primary-foreground/gu) ?? []).length, 1,
    'exactly one filled control — two would be the competing-primaries branch of the same finding');
});
