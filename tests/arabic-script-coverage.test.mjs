// 一个 ar 产品的字体栈里必须有一族画得出阿拉伯字形的。
//
// 「优先修复 RTL/Arabic shaping」—— 一份 ar 交付的验收结论。方向本身是对的(`main.tsx` 按
// 语言写 `documentElement.dir`),错的是字形:那份产品的三个字体角色全是拉丁族,而拉丁族没有
// 阿拉伯字形,于是每一个字都掉到访问者操作系统碰巧装着的那个字体上 —— 连写成形好不好看,由
// 别人的机器决定。这个编译器为中文做了整套保障,为阿拉伯语一个字都没有。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backedTypography, compileFontLinks, usesArabicScript, withArabicCoverage,
} from '../packages/shared/scripts/compile-theme.mjs';

const LATIN_ONLY = [
  { role: 'body', family: 'Inter, sans-serif' },
  { role: 'display', family: '"DM Sans", sans-serif' },
];

test('阿拉伯语产品补上覆盖,别的语言一个字不动', () => {
  const ar = backedTypography(LATIN_ONLY, { locale: 'ar-SA' });
  for (const [role, stack] of Object.entries(ar)) {
    assert.match(stack, /Noto Sans Arabic/u, `${role} 没有阿拉伯字形的来源`);
  }
  // 判据是语言,不是「作者写没写」—— 与 CJK 的 `withBackedCjk` 有意不同,理由写在那两个
  // 函数各自的注释里:一个拉丁产品里出现中文是偶然,而一个 ar 产品里阿拉伯文是全部内容。
  for (const locale of ['zh-CN', 'en-US', 'ja-JP', 'he-IL', null, undefined]) {
    assert.deepEqual(
      backedTypography(LATIN_ONLY, { locale }),
      backedTypography(LATIN_ONLY),
      `${locale} 不该被改动`,
    );
  }
});

test('补在通用族之前 —— 拉丁字符仍归作者选的那一族画', () => {
  // 浏览器逐字符回退:拉丁族有拉丁字形,就轮不到补进来的这一个。补在 `sans-serif` 之后
  // 等于永远轮不到它,那和没补一样。
  const stack = withArabicCoverage('Inter, sans-serif', 'ar');
  assert.equal(stack, 'Inter, "Noto Sans Arabic", sans-serif');
  const entries = stack.split(',').map(part => part.trim());
  assert.ok(entries.indexOf('"Noto Sans Arabic"') < entries.indexOf('sans-serif'));
  assert.ok(entries.indexOf('Inter') < entries.indexOf('"Noto Sans Arabic"'));
});

test('作者自己写了阿拉伯族就不再补', () => {
  assert.equal(withArabicCoverage('Cairo, sans-serif', 'ar'), 'Cairo, sans-serif');
  assert.equal(
    withArabicCoverage('Inter, "Noto Kufi Arabic", sans-serif', 'fa'),
    'Inter, "Noto Kufi Arabic", sans-serif',
  );
});

test('用阿拉伯字母写的语言都算,希伯来语不算', () => {
  for (const locale of ['ar', 'ar-EG', 'fa-IR', 'ur', 'ps', 'ckb', 'ug']) {
    assert.equal(usesArabicScript(locale), true, locale);
  }
  // 方向和字形是两件事:希伯来语是 RTL,但补阿拉伯字体对它没有用。
  for (const locale of ['he', 'he-IL', 'en', 'zh', '']) {
    assert.equal(usesArabicScript(locale), false, locale);
  }
});

test('补进栈里的那一族,链接也要真的去取', () => {
  // 「栈里写了名字、浏览器拿不到」正是这个编译器整套字体回填存在的理由 —— 这一步不能
  // 再制造一个。补进去而不加载,等于什么都没做,而且看起来像做了。
  const recommendation = { visualSystem: { typography: LATIN_ONLY, colorTokens: [] } };
  const ar = compileFontLinks(recommendation, { locale: 'ar-SA' }).join(' ');
  assert.match(ar, /family=Noto\+Sans\+Arabic/u);
  const en = compileFontLinks(recommendation, { locale: 'en-US' }).join(' ');
  assert.doesNotMatch(en, /Noto\+Sans\+Arabic/u, '别的语言不该多下一个字体');
});
