// SKILL.md 的 frontmatter 必须真的能被解析。
//
// 实际发生过：一次为「精简触发描述」做的改写把 `…bespoke page design — an internal ToB
// admin tool…` 的破折号换成了冒号。YAML 里一个不带引号的标量含 `: ` 就变成映射语法，整段
// frontmatter 当场解析失败，装载器报的却是 **`missing 'name' in frontmatter`** —— `name:`
// 明明在第 2 行。包照常打出来、732 条测试全绿、doctor 10/10、装的时候直接被拒。
//
// 这里不引 YAML 库：装好的技能里没有 node_modules，测试得在两种形状下都能跑。盯的是真正
// 出事的那一类——不带引号的值里出现 `: `——外加三个必需键确实在。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

async function frontmatter() {
  const text = await readFile(path.join(ROOT, 'SKILL.md'), 'utf8');
  assert.ok(text.startsWith('---\n'), 'SKILL.md 必须以 frontmatter 开头');
  const end = text.indexOf('\n---', 4);
  assert.notEqual(end, -1, 'frontmatter 没有闭合');
  return text.slice(4, end);
}

// 一个键的值从哪儿开始到哪儿结束。YAML 的续行是缩进行，所以键行之外的缩进行属于上一个键。
function entries(block) {
  const found = [];
  for (const line of block.split('\n')) {
    const match = /^([A-Za-z0-9_-]+):(.*)$/u.exec(line);
    if (match && !line.startsWith(' ')) found.push({ key: match[1], value: match[2].trim(), line });
    else if (found.length > 0) found[found.length - 1].value += ` ${line.trim()}`;
  }
  return found;
}

test('必需键在、没有重复，也不使用规范之外的键', async () => {
  const found = entries(await frontmatter());
  const keys = found.map(entry => entry.key);
  for (const required of ['name', 'description']) {
    assert.ok(keys.includes(required), `frontmatter 缺 ${required}——装载器会报 missing '${required}'`);
  }
  assert.equal(keys.length, new Set(keys).size, `键重复：${keys.join(', ')}`);
  const allowed = new Set(['name', 'description', 'license', 'allowed-tools', 'metadata']);
  assert.deepEqual(keys.filter(key => !allowed.has(key)), [], `规范之外的键：${keys.join(', ')}`);
});

test('不带引号的值里不许有 ": "——那是把标量变成映射的写法', async () => {
  const found = entries(await frontmatter());
  const offenders = found.filter(entry => {
    const quoted = /^["'].*["']$/su.test(entry.value);
    return !quoted && entry.value.includes(': ');
  });
  assert.deepEqual(
    offenders.map(entry => entry.key), [],
    `这些值会让整段 frontmatter 解析失败，而装载器只会说 missing 'name'：`
      + offenders.map(entry => `${entry.key} → …${entry.value.slice(Math.max(0, entry.value.indexOf(': ') - 40), entry.value.indexOf(': ') + 20)}…`).join(' | '),
  );
});

test('name 就是这个技能的目录名，description 保持精简', async () => {
  const found = entries(await frontmatter());
  const value = key => found.find(entry => entry.key === key)?.value;
  assert.equal(value('name'), 'dajgo-nocode');
  // 触发描述：太长会影响触发稳定性，一份外部评审量到 880 字符并把它列为问题。
  assert.ok(value('description').length < 700, `description ${value('description').length} 字符，过长`);
});
