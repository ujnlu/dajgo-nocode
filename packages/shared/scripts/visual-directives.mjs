import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  classifyDensity,
  classifyRadius,
  compileFontLinks,
  compileThemeCss,
  deriveDarkPalette,
} from './compile-theme.mjs';

// Explicit style directives in the user prompt compile into the theme with
// user provenance (user > industry pack). Extraction is deliberately
// conservative: a color word counts only inside a style phrase ("主色调用深蓝",
// "brand color teal"), never as a bare word, so business names such as
// "蓝天旅行社" cannot restyle the app.

const COLOR_WORDS = Object.freeze({
  深蓝: '#1e3a8a', 藏青: '#1e3a8a', navy: '#1e3a8a',
  蓝: '#2563eb', blue: '#2563eb',
  青: '#0d9488', teal: '#0d9488',
  墨绿: '#065f46', emerald: '#059669',
  绿: '#16a34a', green: '#16a34a',
  酒红: '#9f1239', crimson: '#9f1239',
  红: '#dc2626', red: '#dc2626',
  橙: '#ea580c', orange: '#ea580c',
  琥珀: '#d97706', amber: '#d97706',
  黄: '#ca8a04', yellow: '#ca8a04',
  紫: '#7c3aed', purple: '#7c3aed', violet: '#6d28d9',
  粉: '#db2777', pink: '#db2777',
  金: '#b45309', gold: '#b45309',
  棕: '#92400e', brown: '#92400e',
});
const COLOR_WORD_PATTERN = Object.keys(COLOR_WORDS)
  .sort((left, right) => right.length - left.length)
  .join('|');

const ACCENT_PATTERNS = [
  new RegExp(`(?:主色调?|品牌色|主题色|强调色|配色)[^。\\n]{0,12}?(${COLOR_WORD_PATTERN})`, 'iu'),
  new RegExp(`(${COLOR_WORD_PATTERN})色?[^。\\n]{0,4}?(?:为主色|作为?主色|色调|主题)`, 'iu'),
  new RegExp(`(?:accent|brand|primary|theme)\\s+colou?r[^.\\n]{0,24}?\\b(${COLOR_WORD_PATTERN})\\b`, 'iu'),
  new RegExp(`\\b(${COLOR_WORD_PATTERN})\\b[^.\\n]{0,12}?(?:accent|brand|primary|colou?r scheme|palette)`, 'iu'),
];
const HEX_NEAR_STYLE_PATTERN = /(?:主色调?|品牌色|主题色|强调色|配色|accent|brand|primary|theme|colou?r)[^。.\n]{0,24}?(#[\da-f]{6})\b/iu;
const BARE_HEX_PATTERN = /(#[\da-f]{6})\b/iu;
const DARK_PATTERN = /(?:暗色|深色|黑色)(?:模式|主题|风格|系|调)|夜间模式|dark\s*(?:mode|theme|ui|style)/iu;
const DENSITY_COMPACT_PATTERN = /紧凑|高密度|信息密度高?|data-?dense|compact (?:layout|density|ui)/iu;
const DENSITY_SPACIOUS_PATTERN = /留白|疏朗|宽松(?:排版|布局)|大气排版|spacious|airy layout/iu;
const DENSITY_AIRY_PATTERN = /杂志感|编辑风|奢华感?|luxur|editorial/iu;
const RADIUS_SHARP_PATTERN = /直角|锐利|方正|硬朗|sharp corners|square corners/iu;
const RADIUS_SOFT_PATTERN = /圆润|圆角饱满|亲和风|可爱风|rounded corners|pill-?shaped/iu;
const SERIF_PATTERN = /衬线|宋体|杂志感|编辑风|人文感|(?<!sans[- ])serif/iu;
const SERIF_DISPLAY_STACK = '"Source Serif 4", "Noto Serif SC", Georgia, serif';

function matchEvidence(prompt, pattern) {
  const match = pattern.exec(prompt);
  return match ? match[0].slice(0, 60) : null;
}

// 「支持浅色/深色主题切换」不是「要暗色主题」。原来只要 `DARK_PATTERN` 在全文命中一次就把整套
// 调色板换成暗色派生：一份个人财务台请求写着「并支持浅色/深色主题切换」，作者声明的浅色
// canvas（#f3f8f5）编译出来是 #1a1e1c，产品默认就是黑的，而它自己的切换按钮还在。
// 101 份请求标定：8 份命中，其中 3 份是切换/激活类句子（两份浅色/深色切换、一份夜间模式点击激活），
// 5 份是真的暗色（登录页暗色主题、Dark Mode 视觉方案、深色主题 + CSS 变量、暗色风格、暗色主题）。
// 判据看**同一句**：句里同时出现浅色/亮色/light、或说的是切换/toggle/激活/按钮/可选，就不是指令。
const DARK_PATTERN_ALL = new RegExp(DARK_PATTERN.source, 'giu');
// 「按钮」不在里面：「登录页：暗色主题、…、“Giriş Yap”按钮」是一个暗色页面上恰好有个按钮。
// 「点击/激活」在：「夜间模式：点击时钟按钮激活，屏幕变暗」说的是一个可以开关的功能。
const THEME_SWITCH_CONTEXT = /浅色|亮色|明亮|白天|默认(?:亮|浅)|light\s*(?:mode|theme)?|切换|toggle|switch|点击|激活|可选|选项|偏好/iu;
export function darkDirective(text) {
  for (const match of String(text ?? '').matchAll(DARK_PATTERN_ALL)) {
    const start = Math.max(
      text.lastIndexOf('\n', match.index),
      text.lastIndexOf('。', match.index),
      text.lastIndexOf('；', match.index),
      text.lastIndexOf(';', match.index),
    ) + 1;
    const ends = ['\n', '。', '；', ';'].map(mark => text.indexOf(mark, match.index)).filter(index => index >= 0);
    const end = ends.length > 0 ? Math.min(...ends) : text.length;
    const sentence = text.slice(start, end);
    if (THEME_SWITCH_CONTEXT.test(sentence)) continue;
    return match[0].slice(0, 60);
  }
  return null;
}

export function extractVisualDirectives(prompt) {
  const text = String(prompt ?? '');
  const directives = {};
  const evidence = {};

  const hexNearStyle = HEX_NEAR_STYLE_PATTERN.exec(text);
  if (hexNearStyle) {
    directives.accent = hexNearStyle[1].toLowerCase();
    evidence.accent = hexNearStyle[0].slice(0, 60);
  } else {
    for (const pattern of ACCENT_PATTERNS) {
      const match = pattern.exec(text);
      if (!match) continue;
      directives.accent = COLOR_WORDS[match[1].toLowerCase()] ?? COLOR_WORDS[match[1]];
      evidence.accent = match[0].slice(0, 60);
      break;
    }
    if (!directives.accent) {
      const bareHex = BARE_HEX_PATTERN.exec(text);
      if (bareHex) {
        directives.accent = bareHex[1].toLowerCase();
        evidence.accent = bareHex[0];
      }
    }
  }

  const dark = darkDirective(text);
  if (dark) {
    directives.dark = true;
    evidence.dark = dark;
  }

  if (DENSITY_COMPACT_PATTERN.test(text)) directives.density = 'compact';
  else if (DENSITY_AIRY_PATTERN.test(text)) directives.density = 'airy';
  else if (DENSITY_SPACIOUS_PATTERN.test(text)) directives.density = 'spacious';
  if (directives.density) {
    evidence.density = matchEvidence(
      text,
      { compact: DENSITY_COMPACT_PATTERN, airy: DENSITY_AIRY_PATTERN, spacious: DENSITY_SPACIOUS_PATTERN }[directives.density],
    );
  }

  if (RADIUS_SHARP_PATTERN.test(text)) directives.radius = 'sharp';
  else if (RADIUS_SOFT_PATTERN.test(text)) directives.radius = 'soft';
  if (directives.radius) {
    evidence.radius = matchEvidence(
      text,
      directives.radius === 'sharp' ? RADIUS_SHARP_PATTERN : RADIUS_SOFT_PATTERN,
    );
  }

  if (SERIF_PATTERN.test(text)) {
    directives.displaySerif = true;
    evidence.displaySerif = matchEvidence(text, SERIF_PATTERN);
  }

  return { ...directives, evidence };
}

export function hasVisualDirectives(directives) {
  return Object.keys(directives ?? {}).some(key => key !== 'evidence');
}

// User directives override the pack recommendation field by field; everything
// still flows through compileThemeCss validation, and business-theme.css
// remains the only write path.
export function applyVisualDirectives(recommendation, directives) {
  const visualSystem = recommendation?.visualSystem;
  if (!visualSystem || !hasVisualDirectives(directives)) {
    return { recommendation, applied: [] };
  }
  const applied = [];
  const merged = {
    ...visualSystem,
    colorTokens: (visualSystem.colorTokens ?? []).map(token => ({ ...token })),
    typography: (visualSystem.typography ?? []).map(item => ({ ...item })),
  };

  if (directives.accent) {
    const accent = merged.colorTokens.find(item => item.token === 'accent');
    if (accent) {
      accent.value = directives.accent;
      applied.push('accent');
    }
  }
  if (directives.density) {
    merged.density = directives.density;
    applied.push('density');
  }
  if (directives.radius) {
    merged.radius = directives.radius;
    applied.push('radius');
  }
  if (directives.displaySerif) {
    const display = merged.typography.find(item => item.role === 'display');
    if (display) {
      display.family = SERIF_DISPLAY_STACK;
      applied.push('display-serif');
    }
  }
  if (directives.dark) {
    const byToken = Object.fromEntries(
      merged.colorTokens.map(item => [`--business-color-${item.token}`, item.value]),
    );
    const required = ['canvas', 'surface', 'text', 'accent', 'border'];
    if (required.every(token => byToken[`--business-color-${token}`])) {
      const dark = deriveDarkPalette(byToken);
      for (const item of merged.colorTokens) {
        item.value = dark[`--business-color-${item.token}`] ?? item.value;
      }
      applied.push('dark');
    }
  }

  if (applied.length === 0) return { recommendation, applied };
  return { recommendation: { ...recommendation, visualSystem: merged }, applied };
}

const FONT_MARKER_START = '<!-- data-business-fonts -->';
const FONT_MARKER_END = '<!-- /data-business-fonts -->';

// Older templates shipped the fonts example inside an instructional HTML
// comment. Replacing the css2 link inside it splices comment markers into a
// comment, and parse5 rejects the nested comment at build time — so strip the
// whole legacy block (including any block a previous inject corrupted) first.
const LEGACY_FONT_COMMENT_BLOCK =
  /[ \t]*<!-- THIS IS THE START OF A COMMENT BLOCK[\s\S]*?THIS IS THE END OF A COMMENT BLOCK, BLOCK TO BE DELETED -->\n?/u;

// Swap the template's Inter-only link for the stylesheet set the effective
// recommendation needs. Idempotent: a later call (e.g. after propose-visual)
// replaces the previously injected marker block.
export async function injectThemeFontLinks(outputRoot, recommendation, { locale = null } = {}) {
  // 语言一起送进去,否则栈里补进来的那一族取不到 —— 「栈里写了名字、浏览器拿不到」正是
  // `compile-theme.mjs` 的字体回填整套机制存在的理由,这里不能再制造一个。
  const links = compileFontLinks(recommendation, { locale });
  if (links.length === 0) return;
  const indexHtmlPath = path.join(outputRoot, 'client/index.html');
  const rawIndexHtml = await readFile(indexHtmlPath, 'utf8').catch(error => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (rawIndexHtml === null) return;
  const indexHtml = rawIndexHtml.replace(LEGACY_FONT_COMMENT_BLOCK, '');
  const block = `${FONT_MARKER_START}\n    ${links.join('\n    ')}\n    ${FONT_MARKER_END}`;
  const existingBlock = new RegExp(`${FONT_MARKER_START}[\\s\\S]*?${FONT_MARKER_END}`, 'u');
  const templateFontLink = /<link href="https:\/\/fonts\.googleapis\.com\/css2[^>]*>/u;
  let updated;
  if (existingBlock.test(indexHtml)) updated = indexHtml.replace(existingBlock, block);
  else if (templateFontLink.test(indexHtml)) updated = indexHtml.replace(templateFontLink, block);
  else updated = indexHtml.replace('</head>', `    ${block}\n  </head>`);
  await writeFile(indexHtmlPath, updated);
}

// 让这个产品可以被装到主屏上,并且断网时还画得出自己的外壳。
//
// 一份交付被判「Implement an honest installable PWA shell with cached recent data and
// recovery UI, and split the oversized initial bundle」——在此之前模板里没有 manifest、没有
// service worker,也就是说那句判语说的每一样都真的不存在。
//
// 三样东西缺一不可,浏览器才认这是「可安装」:一个 manifest、一个已注册的 service worker
// (`main.tsx` 注册 `public/sw.js`)、以及 https。这里出前一样,并且把它接到 `<head>` 上。
//
// 颜色从编译好的主题里取,不写死:每个行业包各自编出自己的强调色和底色,而 manifest 的
// `theme_color` 是使用者装上之后看到的启动画面和地址栏底色 —— 写死一个蓝色,等于让每个产品
// 的启动画面都不像它自己。取不到就整个键不写,而不是编一个:一个错的品牌色比没有更糟。
const MANIFEST_MARKER_START = '<!-- manifest:start -->';
const MANIFEST_MARKER_END = '<!-- manifest:end -->';

// `--business-color-*` 是 `compile-theme.mjs` 写进 `business-theme.css` 的那批,值是十六进制。
function themeColor(themeCss, name) {
  const found = new RegExp(`--business-color-${name}:\\s*(#[0-9a-fA-F]{3,8})`, 'u').exec(themeCss ?? '');
  return found?.[1] ?? null;
}

export async function writeWebManifest(outputRoot, { title, locale, dir, themeCss } = {}) {
  const accent = themeColor(themeCss, 'accent');
  const surface = themeColor(themeCss, 'surface') ?? themeColor(themeCss, 'background');
  const manifest = {
    name: title,
    // 主屏图标下面只放得下十来个字符,长标题会被系统自己截断且不告诉你在哪断。
    short_name: [...String(title ?? '')].slice(0, 12).join(''),
    start_url: '/',
    // `standalone` 而不是 `fullscreen`:这是个有导航的工具,不是一个游戏 —— 藏掉系统状态栏
    // 会让使用者看不到时间和电量,而这个产品并没有需要那块像素。
    display: 'standalone',
    ...(locale ? { lang: locale } : {}),
    ...(dir ? { dir } : {}),
    ...(accent ? { theme_color: accent } : {}),
    ...(surface ? { background_color: surface } : {}),
    // SVG 是由这里同步写出的确定性资产，因此 manifest 不会指向不存在的占位文件。
    // `sizes:any` 让浏览器按安装面板需要的尺寸栅格化，同一份资产也可作为 favicon。
    icons: [{ src: '/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
  };
  // 模板不一定带 `client/public/` —— 带了也无妨,`recursive` 对已存在的目录是空操作。
  await mkdir(path.join(outputRoot, 'client/public'), { recursive: true });
  await writeFile(
    path.join(outputRoot, 'client/public/manifest.webmanifest'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  const iconAccent = accent ?? '#2563eb';
  const iconLabel = String(title ?? 'A').trim().slice(0, 1).toLocaleUpperCase() || 'A';
  const escapedLabel = iconLabel.replace(/[<>&"']/gu, character => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[character]);
  await writeFile(
    path.join(outputRoot, 'client/public/app-icon.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${iconAccent}"/><text x="256" y="326" text-anchor="middle" font-family="system-ui,sans-serif" font-size="260" font-weight="700" fill="white">${escapedLabel}</text></svg>\n`,
  );

  const indexHtmlPath = path.join(outputRoot, 'client/index.html');
  const indexHtml = await readFile(indexHtmlPath, 'utf8').catch(error => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (indexHtml === null) return;
  const tags = [
    '<link rel="manifest" href="/manifest.webmanifest" />',
    '<link rel="icon" href="/app-icon.svg" type="image/svg+xml" />',
    ...(accent ? [`<meta name="theme-color" content="${accent}" />`] : []),
  ];
  const block = `${MANIFEST_MARKER_START}\n    ${tags.join('\n    ')}\n    ${MANIFEST_MARKER_END}`;
  const existing = new RegExp(`${MANIFEST_MARKER_START}[\\s\\S]*?${MANIFEST_MARKER_END}`, 'u');
  // 重新 scaffold 时替换而不是再插一份 —— 和上面字体那块同一个道理,同一种做法。
  const updated = existing.test(indexHtml)
    ? indexHtml.replace(existing, block)
    : indexHtml.replace('</head>', `    ${block}\n  </head>`);
  await writeFile(indexHtmlPath, updated);
}

const DELTA_FIELD_TO_APPLIED = Object.freeze({
  accent: 'accent',
  density: 'density',
  radius: 'radius',
  displaySerif: 'display-serif',
  dark: 'dark',
});

export function parseProposeVisualArgs(args) {
  const delta = {};
  let reason = '';
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--reason') reason = String(args[++index] ?? '');
    else if (flag === '--accent') delta.accent = String(args[++index] ?? '').toLowerCase();
    else if (flag === '--density') delta.density = String(args[++index] ?? '');
    else if (flag === '--radius') delta.radius = String(args[++index] ?? '');
    else if (flag === '--serif-display') delta.displaySerif = true;
    else if (flag === '--dark') delta.dark = true;
    else throw new Error(`Unknown propose-visual flag: ${flag}`);
  }
  return { delta, reason };
}

function validateProposeDelta(delta) {
  const problems = [];
  if (delta.accent !== undefined && !/^#[\da-f]{6}$/u.test(delta.accent)) {
    problems.push(`accent must be a #rrggbb hex, got "${delta.accent}"`);
  }
  if (delta.density !== undefined && classifyDensity(delta.density) !== delta.density) {
    problems.push(`density must be compact|spacious|airy, got "${delta.density}"`);
  }
  if (delta.radius !== undefined && classifyRadius(delta.radius) !== delta.radius) {
    problems.push(`radius must be sharp|small|medium|soft, got "${delta.radius}"`);
  }
  return problems;
}

// The AI-side channel: a bounded, validated, audited token delta. User-prompt
// directives always win; every accepted delta recompiles the theme through the
// same pipeline and appends a decision with its reason.
// 产品自己声明的语言,从已经落盘的契约读。读不到就当没有 —— 缺省行为与从前逐字节相同。
async function readAppLocale(appRoot) {
  const file = path.join(path.resolve(appRoot), 'industry/final-app-definition.json');
  try {
    const contract = JSON.parse(await readFile(file, 'utf8'));
    const locale = contract?.app?.locale ?? contract?.locale;
    return typeof locale === 'string' && locale ? locale : null;
  } catch {
    return null;
  }
}

export async function proposeVisualDelta({ appRoot, delta = {}, reason = '' }) {
  const base = { schemaVersion: 1, phase: 'propose-visual' };
  if (String(reason).trim().length < 8) {
    return { ...base, status: 'blocked', problems: ['--reason is required: name the concrete conflict between the compiled theme and the request content'] };
  }
  const fields = Object.keys(delta);
  if (fields.length === 0) {
    return { ...base, status: 'blocked', problems: ['propose at least one field: --accent, --density, --radius, --serif-display, --dark'] };
  }
  const problems = validateProposeDelta(delta);
  if (problems.length > 0) return { ...base, status: 'blocked', problems };

  const recordPath = path.join(path.resolve(appRoot), 'industry/visual-directives.json');
  const record = await readFile(recordPath, 'utf8').then(JSON.parse).catch(error => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!record?.effectiveRecommendation) {
    return { ...base, status: 'blocked', problems: ['no compiled theme record found; propose-visual only applies after scaffold compiles a theme'] };
  }

  const userLocked = new Set(
    (record.decisions ?? [])
      .filter(decision => decision.provenance === 'user')
      .flatMap(decision => decision.applied ?? []),
  );
  const allowed = {};
  const rejected = [];
  for (const field of fields) {
    if (userLocked.has(DELTA_FIELD_TO_APPLIED[field])) {
      rejected.push({ field, reason: 'user-prompt directive takes precedence' });
    } else {
      allowed[field] = delta[field];
    }
  }
  if (Object.keys(allowed).length === 0) {
    return { ...base, status: 'rejected', applied: [], rejected };
  }

  const { recommendation, applied } = applyVisualDirectives(record.effectiveRecommendation, allowed);
  if (applied.length === 0) {
    return { ...base, status: 'rejected', applied, rejected, problems: ['delta produced no effective change'] };
  }
  // 这个产品说的是哪种语言 —— 从它自己的契约读,那是 `appRoot` 上唯一权威的一份。
  const appLocale = await readAppLocale(appRoot);
  const themeCss = compileThemeCss(recommendation, { locale: appLocale });
  const themePath = path.join(path.resolve(appRoot), 'client/src/business-theme.css');
  await writeFile(themePath, themeCss);
  await injectThemeFontLinks(path.resolve(appRoot), recommendation, { locale: appLocale });
  const updated = {
    ...record,
    effectiveRecommendation: recommendation,
    decisions: [
      ...(record.decisions ?? []),
      { provenance: 'ai', reason: String(reason).trim(), applied, rejected },
    ],
  };
  await writeFile(recordPath, `${JSON.stringify(updated, null, 2)}\n`);
  return {
    ...base,
    status: rejected.length > 0 ? 'partial' : 'applied',
    applied,
    rejected,
    themePath: 'client/src/business-theme.css',
  };
}
