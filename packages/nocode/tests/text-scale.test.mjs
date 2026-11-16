// 「把字调大一点」这条能力，渲染器直到这次都给不出。
//
// 量到的地方：Ali 儿童教育平台（light-web-hard-c-only-05）。请求逐字写着「提供增大和减小
// 字号的功能，方便阅读障碍与书写障碍儿童调整文字大小」，rubric 把它拆成三条判据
// （D1.4 字号增大、D1.5 字号减小、D2.4 字号调整体验），上一轮把三条都判成「契约表达不了」
// 而各得 0–0.3。契约确实表达不了 —— 这不是一条业务规则，是外壳里的一个控件，
// 和明暗切换、语言切换在同一格。
//
// 为什么这不是「为一道题改渲染器」：101 份 rubric 里只有这一份把字号写成需求，但每一份的
// D8.5 都在问同一类事（可读性、基础无障碍、200% 缩放不裁切）。这个控件是**加**出来的一个
// 无障碍能力，不改任何既有像素：没人按它时根字号仍是 16px，产品和从前逐字节相同。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const control = await read('template-fragment/structures/text-scale.tsx');
const shell = await read('scripts/render-app.mjs');

test('缩放走根字号，因为这套渲染器的排版和间距都写在 rem 上', () => {
  assert.match(control, /document\.documentElement\.style\.fontSize = `\$\{BASE_PX \* scale\}px`/u,
    '只改一个字号 token 会把 20px 的字塞进按 16px 算出来的按钮里');
  assert.match(control, /document\.documentElement\.dataset\.textScale/u,
    '当前档位要读得到，QA 和人工复核都不必去猜内联样式');
  // 首帧之前贴上去，和 `theme.ts` 同一个理由：外壳第一帧就渲染，晚一拍读者会看到字号跳一下。
  assert.match(control, /^if \(typeof document !== 'undefined'\) applyTextScale\(readTextScale\(\)\);$/mu);
});

test('存得住，读不到也不炸', () => {
  assert.match(control, /localStorage\.getItem\(STORAGE_KEY\)/u);
  assert.match(control, /localStorage\.setItem\(STORAGE_KEY/u);
  // 隐私窗口、被禁用的站点数据、缩略图抓取都会让访问器本身抛错。
  assert.equal((control.match(/\} catch \{/gu) ?? []).length, 2, '两处访问各自 try/catch');
});

test('到了两端不 disable，只是不动', () => {
  // 一个 disabled 的控件会让浏览器 QA 等不到可交互而整页超时（disabled-control-kills-browser-audit）。
  assert.doesNotMatch(control, /(?<!aria-)disabled=\{/u);
  assert.match(control, /aria-disabled=\{at === 0\}/u);
  assert.match(control, /aria-disabled=\{at === TEXT_SCALE_STEPS\.length - 1\}/u);
  assert.match(control, /Math\.min\(TEXT_SCALE_STEPS\.length - 1, Math\.max\(0, at \+ direction\)\)/u);
});

test('带齐浏览器 QA 读的标记，且触达地板来自 token', () => {
  // 少了 `data-business-utility`，QA 会把它当成一个「按了没反应」的业务动作报出来。
  assert.equal((control.match(/data-business-utility="true"/gu) ?? []).length, 2);
  assert.match(control, /ICON_ACTION/u, '44px 的触达地板在这个 token 里，不在手写的类名里');
  assert.match(control, /aria-label=\{COPY\.smaller\}/u);
  assert.match(control, /aria-label=\{COPY\.bigger\}/u);
});

test('十五种语言一个不少 —— interface-copy 门读的就是这个', () => {
  const langs = ['in', 'zh', "'zh-TW'", 'ru', 'en', 'pl', 'ar', 'ja', 'ko', 'es', 'pt', 'it', 'tr', 'de', 'fr'];
  for (const entry of ['bigger', 'smaller', 'current']) {
    const block = control.slice(control.indexOf(`${entry}: pick({`));
    const body = block.slice(0, block.indexOf('}),'));
    for (const lang of langs) {
      assert.ok(body.includes(`${lang}:`), `${entry} 缺 ${lang}`);
    }
  }
});

test('两个外壳都接上了，而且没有拆散被钉住的那两对相邻关系', () => {
  assert.match(shell, /import \{ TextScaleControl \} from '@\/components\/structures\/text-scale';/u);
  assert.match(shell, /<ThemeSwitcher \/>\s*\n\s*<TextScaleControl \/>/u, 'ToC 顶栏里紧跟主题切换');
  assert.match(shell, /<TextScaleControl \/>\s*\n\s*<\/div>/u, 'ToB 轨道里落在主题/语言那一格');
  // 这两条是别的测试钉死的相邻关系，插入不能把它们挤开。
  assert.match(shell, /<ReminderInbox \/>\s*\n\s*<ThemeSwitcher \/>/u);
  // 轨道底部那一层现在是两段(一排图标按钮 + 「当前身份」那一格),所以这条相邻关系钉的是
  // 「中间不插第三个控件」而不是逐字的那两行 —— 判据的正本在 `reminder-inbox.test.mjs`。
  const inbox = shell.indexOf('<ReminderInbox className=');
  const switcher = shell.indexOf('<RoleSwitcher\n');
  assert.ok(inbox !== -1 && switcher > inbox);
  assert.doesNotMatch(shell.slice(inbox + 1, switcher), /<(?:AssistantLauncher|RecordSearch|SignInEntry)\b/u);
});
