// 一句文案只要绕过 `pick`，`interface-copy` 那道门就看不见它 —— 而它数的是通过机制的那些。
//
// 报表页曾写成 `locale.startsWith('ar') ? 阿拉伯语 : 英语`，一个二元。于是一份西语的 POS
// 在它唯一的分析页上印着 Year / Period / Annual report / Download report PDF / Total，
// 而同一次 verify 把 `es-MX 的界面文案` 报成 345/345 齐全：那五句从来就不在被数的表里。
// 同形的还有回收站(10 句)、模板套用(6 句)、自动翻译(3 句)、创建后表单(2 句)，一共 26 句，
// 对 12 门语言里的 10 门都是英文。
//
// 所以这条测试钉的是机制本身，不是覆盖率的那个数：这两个目录里不许再出现「由 locale 派生的
// 布尔量 ? 字面量 : 字面量」。补一门语言不该是逐个页面想起来的事。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';

// 这两个目录就是 `localeCopyCoverage` 数文案点的那两个 —— 同一片源码，同一条判据。
// `template-fragment/` 和这些测试一起进包，所以相对路径两种形状下都对。
const FRAGMENT_ROOT = new URL('../template-fragment/', import.meta.url);
const FRAGMENT_DIRS = ['structures', 'view-renderer'];

test('no surface picks its copy with a locale ternary instead of `pick`', async () => {
  const offenders = [];
  let scanned = 0;
  for (const dir of FRAGMENT_DIRS) {
    const full = new URL(`${dir}/`, FRAGMENT_ROOT);
    for (const file of await readdir(full)) {
      if (!/\.tsx?$/u.test(file) || file === 'copy.ts') continue;
      const source = await readFile(new URL(file, full), 'utf8');
      scanned += 1;
      // 只认由 `CONTRACT.locale` 派生出来的布尔量，别的三元（className、data 属性）不算。
      const derived = [...source.matchAll(
        /const\s+(\w+)\s*=\s*(?:String\()?CONTRACT\.locale[^\n]*startsWith/gu,
      )].map(match => match[1]);
      // 同一族的第二种写法：条件直接内联，没有具名变量。加宽以前它整族逃掉 —— 分页条的
      // Previous / Next / Result pages 就是这么在十门语言里留着英文的，而具名那一半已经修完。
      for (const hit of source.matchAll(
        /CONTRACT\.locale[^\n?]{0,60}\?\s*(?:'[^']{2,}'|`[^`]{2,}`)\s*:/gu,
      )) {
        offenders.push(`${dir}/${file}: ${hit[0].slice(0, 60)}`);
      }
      if (derived.length === 0) continue;
      const ternary = new RegExp(
        `\\b(?:${derived.join('|')})\\s*\\?\\s*(?:'[^']{2,}'|\`[^\`]{2,}\`)\\s*:`, 'gu',
      );
      for (const hit of source.matchAll(ternary)) {
        offenders.push(`${dir}/${file}: ${hit[0].slice(0, 60)}`);
      }
    }
  }
  assert.ok(scanned > 40, `没扫到几个文件（${scanned}），这条检查没跑起来`);
  assert.deepEqual(offenders, [], '这些文案对 12 门语言里的 10 门都会退回英文，而没有任何一道门看得见');
});
