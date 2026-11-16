// The in-page half of the visual judge: measurement only, no judgement.
//
// Everything here runs inside the page via `page.evaluate` and returns plain JSON.
// It deliberately decides nothing — no thresholds, no findings, no scores. That split
// is what makes the other half (`visual-score.mjs`) unit-testable without a browser:
// a recorded observation is a fixture, and a scoring change is a test, not a browser run.
//
// The measurements are geometry and computed style, not prose. A page that "feels
// empty" is a page whose content band covers 31% of the first viewport; a page with
// "no hierarchy" is one whose largest type step is 1.15x its body text. Those are the
// numbers below.

// Built as a source string rather than a function reference because `page.evaluate`
// serialises the function, and a serialised closure loses everything it referenced.
// One template literal keeps the whole probe in one place and one round trip.
export function probeSource({
  inkGridCols = 32, inkGridRows = 48, maxFindings = 60, signatureDepth = 4,
  // How many cells of one column come back with the observation. Two rules read them
  // (a column repeating one value, a column counting), and both are settled long before
  // forty rows; the cap is what keeps a 200-row table from turning one observation into
  // a fixture nobody can open. `columns[].total` still carries the true row count.
  columnValueSample = 40,
} = {}) {
  // An **async** IIFE, and only for the chart measurement at the bottom.
  //
  // `page.evaluate` awaits a returned promise, so every caller already works either way,
  // and nothing above the chart section waits for anything: the ink grid, the type scale,
  // the columns and the controls are all read from the DOM the probe arrives in, exactly
  // as before. Making the *whole* pass wait would move `fill` and `whitespace` on every
  // page with a chart on it — a growing bar is ink — and those numbers are calibrated
  // against runs recorded without it.
  //
  // What the chart section waits for is stated where it waits, in one sentence: recharts
  // mounts its bar shapes one or two animation frames after the page is otherwise
  // settled, measured at 26-54ms across twelve charts, and reading the DOM before that
  // reports a chart that draws nothing.
  return `(async () => {
  const SIGNATURE_DEPTH = ${signatureDepth};
  const GRID_COLS = ${inkGridCols};
  const GRID_ROWS = ${inkGridRows};
  const MAX = ${maxFindings};
  const COLUMN_VALUE_SAMPLE = ${columnValueSample};

  const round = (value, places = 2) => {
    const factor = 10 ** places;
    return Math.round(value * factor) / factor;
  };

  const visible = element => {
    if (!element || element.nodeType !== 1) return false;
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (Number.parseFloat(style.opacity || '1') <= 0.01) return false;
    if (element.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  // A stable-ish handle for a finding to point at. Not a CSS selector to re-query — a
  // human-readable location, because a finding whose evidence is "div > div > div" is
  // one nobody can act on.
  const describe = element => {
    if (!element || element.nodeType !== 1) return '?';
    const tag = element.tagName.toLowerCase();
    const marker = element.getAttribute('data-business-action')
      || element.getAttribute('data-field-name')
      || element.getAttribute('data-slot');
    const text = (element.getAttribute('aria-label') || element.textContent || '')
      .replace(/\\s+/gu, ' ').trim().slice(0, 40);
    return [tag, marker && '@' + marker, text && '"' + text + '"'].filter(Boolean).join(' ');
  };

  // 现代 \`color()\` 语法也要认,不然整块视觉判据在一整类产品上静默失效。
  //
  // 这里原先只认 \`rgb()\` / \`rgba()\`。而当一个产品的色板经过 \`oklch\` 或 \`color-mix\` 求值时,
  // Chrome 的 \`getComputedStyle\` 回的是 \`color(srgb 0.90149 0.92223 0.956471)\` —— 这个正则
  // 匹配不上,\`parseColor\` 返回 null,于是那个控件的 \`filled\` 是 false、\`backgroundDistance\`
  // 是 null。\`primaryControls\` 要求 \`filled && backgroundDistance >= 60\`,所以**页面上明明有
  // 实心主按钮,判据数出来是零**,报一条 \`no control on the page reads as the primary action\`。
  //
  // 实测(一份 ar-SA 事件管理产物,同一份渲染器):按判据自己的三个条件在浏览器里复算,
  // \`/incident\` 有 2 个、\`/incident-timeline\` 有 13 个合格主按钮,而 judge 报的是 0,
  // 六条 \`cta major\` 全是假的。另一份产物的主色序列化成 \`rgb(36,122,94)\` 就一条都没报 ——
  // 差别只在浏览器怎么序列化同一个颜色。
  //
  // \`parseColor\` 还喂着前景色与对比度那两段,所以这不只少报主按钮:一段解析不出来的文字
  // 根本不进对比度统计,\`belowAA: 0\` 于是既可能是「都合格」,也可能是「都没量到」。
  const parseColor = value => {
    const text = String(value || '').trim();
    const legacy = /^rgba?\\(([^)]+)\\)$/u.exec(text);
    if (legacy) {
      const parts = legacy[1].split(/[,\\s/]+/u).filter(Boolean).map(Number);
      if (parts.length < 3 || parts.slice(0, 3).some(part => !Number.isFinite(part))) return null;
      return { r: parts[0], g: parts[1], b: parts[2], a: Number.isFinite(parts[3]) ? parts[3] : 1 };
    }
    // \`color(srgb r g b / a)\`:分量是 0–1,这里换算成和 rgb() 同一个 0–255 标度,
    // 下游的色距与对比度公式一个字都不用改。只认 srgb 家族 —— display-p3 的分量不是
    // 同一个空间,按 srgb 读会给出一个看着合理却错的距离,那比不认更坏。
    const modern = /^color\\(\\s*(srgb|srgb-linear)\\s+([^)]+)\\)$/u.exec(text);
    if (!modern) return null;
    const parts = modern[2].split(/[\\s/]+/u).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.slice(0, 3).some(part => !Number.isFinite(part))) return null;
    return {
      r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255,
      a: Number.isFinite(parts[3]) ? parts[3] : 1,
    };
  };

  const composite = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });

  const luminance = color => {
    const channel = value => {
      const n = value / 255;
      return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
  };

  const contrastRatio = (fg, bg) => {
    const rendered = fg.a < 1 ? composite(fg, bg) : fg;
    const first = luminance(rendered);
    const second = luminance(bg);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  };

  const effectiveBackground = element => {
    let current = element;
    while (current && current.nodeType === 1) {
      const style = window.getComputedStyle(current);
      if (style.backgroundImage && style.backgroundImage !== 'none') return null;
      const parsed = parseColor(style.backgroundColor);
      if (parsed && parsed.a >= 0.95) return parsed;
      current = current.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };

  const directText = element => Array.from(element.childNodes)
    .filter(node => node.nodeType === 3)
    .map(node => node.textContent || '')
    .join(' ').replace(/\\s+/gu, ' ').trim();

  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;

  // The content region, not the whole window. Every "how full is this page" number
  // below is meaningless measured over a layout whose left third is a fixed sidebar:
  // a console with a wide nav would score dense while its actual page stayed blank.
  const surfaceElement = document.querySelector('[data-view-id]')
    || document.querySelector('main')
    || document.body;
  const surfaceRect = surfaceElement.getBoundingClientRect();
  const surface = {
    viewId: surfaceElement.getAttribute && surfaceElement.getAttribute('data-view-id') || null,
    left: round(surfaceRect.left), top: round(surfaceRect.top),
    width: round(surfaceRect.width), height: round(surfaceRect.height),
  };

  // ---- ink grid -------------------------------------------------------------
  // "How much of the first screen carries anything at all", computed from geometry.
  // A cell counts as inked when a painting element covers it: text, an image, or a
  // box that differs from what is behind it (a card, a button, a bordered row).
  // Grid rather than a union of rectangles because overlapping rects double-count and
  // a grid does not, and because the row profile it leaves behind is what finds the
  // dead band at the bottom of a three-row table.
  const grid = new Uint8Array(GRID_COLS * GRID_ROWS);
  const cellWidth = viewportWidth / GRID_COLS;
  const cellHeight = viewportHeight / GRID_ROWS;
  const paint = rect => {
    const x0 = Math.max(0, Math.floor(rect.left / cellWidth));
    const x1 = Math.min(GRID_COLS - 1, Math.ceil(rect.right / cellWidth) - 1);
    const y0 = Math.max(0, Math.floor(rect.top / cellHeight));
    const y1 = Math.min(GRID_ROWS - 1, Math.ceil(rect.bottom / cellHeight) - 1);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) grid[y * GRID_COLS + x] = 1;
    }
  };

  const all = Array.from(document.body.querySelectorAll('*'));
  const typography = new Map();
  const contrastFindings = [];
  const clipped = [];
  const overflowing = [];
  let imageCount = 0;
  let brokenImages = 0;
  let pendingImages = 0;
  let tinyImages = 0;

  for (const element of all) {
    const tag = element.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD' || tag === 'META' || tag === 'LINK') continue;
    if (!visible(element)) continue;
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);

    // Anything reaching past the document's own width is the overflow the user feels
    // as a sideways scrollbar. Recorded with its own right edge so the finding can
    // name the element instead of the page.
    //
    // 除非它在自己的横向滚动容器里。一张宽表放进 overflow-x: auto 的盒子里滚,是这套东西
    // **自己推荐**的解法 —— visual-score.mjs 的 fix 原话就是「give the widest element a
    // min-width of 0 (or overflow-x: auto on its own scroller)」,而同一个文件里缩放那条
    // 判据也写着「局部容器自己滚是允许的，整页滚不行」。只有这一条不认,于是照着提示做完的
    // 产品照旧被判溢出 —— 而 overflow 在移动视口是 blocker,还进 DISQUALIFYING。
    // 实测一份 14 视图的产品:390px 下 documentElement 的 scrollWidth 与 clientWidth 相等
    // (整页根本没横向滚动),判据仍报出 10 条。
    //
    // 判据是结构,不是宽度:祖先里有没有一个真的能横向滚的盒子。整页那一层不算 ——
    // html/body 滚就是「整页滚」,那正是这条要抓的东西。
    const inOwnScroller = (() => {
      let node = element.parentElement;
      while (node && node !== document.body && node !== document.documentElement) {
        const overflow = window.getComputedStyle(node).overflowX;
        if ((overflow === 'auto' || overflow === 'scroll')
          && node.scrollWidth > node.clientWidth + 1) return true;
        node = node.parentElement;
      }
      return false;
    })();
    if (rect.right > document.documentElement.clientWidth + 1 && rect.width > 4
      && !inOwnScroller
      && overflowing.length < MAX && style.position !== 'fixed') {
      overflowing.push({
        element: describe(element),
        right: round(rect.right), limit: document.documentElement.clientWidth,
        width: round(rect.width),
      });
    }

    // The same map-attribution exemption as inNav below: the library's 12px credits line
    // ("Data from OpenStreetMap") is not this product's text either.
    const text = element.closest('.maplibregl-ctrl-attrib, .leaflet-control-attribution') ? '' : directText(element);
    const fontSize = Number.parseFloat(style.fontSize || '0');

    // Text hidden from sighted readers on purpose is not text with its tail cut off.
    //
    // \`sr-only\` is \`position:absolute; width:1px; height:1px; overflow:hidden\` plus a clip,
    // which satisfies the clipping test exactly — and it is *correct* markup, added because
    // a delivered review recorded 「套餐表缺少 caption 或可访问名称」. Measured before this
    // guard existed: a four-page product scored 12 clipping findings across three viewports,
    // 12 of 12 on the one \`<caption class="sr-only">\` every table carries, on every nocode
    // product there will ever be. Acting on any of them means deleting the accessible name.
    //
    // Keyed on the rendered geometry rather than on a class name, because the class is
    // \`sr-only\` in Tailwind, \`visually-hidden\` in Bootstrap and whatever a hand-rolled
    // stylesheet calls it, while the box is 1px in all three. A box this small carrying text
    // is never a visual label — the smallest legible glyph is several pixels tall — so this
    // cannot suppress a real finding.
    const hiddenFromSight = rect.width <= 4 || rect.height <= 4
      || style.clipPath === 'inset(50%)' || (style.clip && style.clip !== 'auto');
    //
    // 这条豁免原先只写在裁切那一端。对比度那一端照旧去量 \`sr-only\`,而 \`sr-only\` 的前景色
    // 从来不是给眼睛看的:一个 1px 见方、被 clip 掉的盒子里的文字,和它身后那块背景的对比度
    // 是一个没有意义的数。实测:一份产物的 \`<span class="sr-only">提醒</span>\` 在**每一个
    // 视图**上都贡献一条 3.48:1 的 belowAA —— 判据在替一段没人看得见的文字报警。
    //
    // 所以判据抬到这里,两端共用。参见既有记录里「豁免只写了一端」那一条:写约定时
    // 立刻 grep 另一端,两端一起进测试。
    if (text) {
      // Type steps, counted by rendered size+weight rather than by class name — the
      // question is what the reader sees, and two different classes at the same size
      // are one step to them.
      const key = Math.round(fontSize) + '/' + (style.fontWeight || '400');
      const step = typography.get(key)
        || { px: Math.round(fontSize), weight: String(style.fontWeight || '400'), count: 0, chars: 0, sample: '' };
      step.count += 1;
      step.chars += text.length;
      if (!step.sample) step.sample = text.slice(0, 30);
      typography.set(key, step);

      const foreground = parseColor(style.color);
      const background = effectiveBackground(element);
      if (foreground && background && !hiddenFromSight && contrastFindings.length < MAX) {
        const ratio = contrastRatio(foreground, background);
        const large = fontSize >= 24 || (fontSize >= 18.66 && Number.parseFloat(style.fontWeight) >= 700);
        contrastFindings.push({
          element: describe(element), ratio: round(ratio), fontPx: round(fontSize), large,
        });
      }
      paint(rect);
    }

    // Text that does not fit the box it was given. \`overflow: hidden\` plus a wider
    // scroll width is a label with its tail cut off — the failure a screenshot shows
    // and a DOM dump does not, because \`textContent\` still holds the whole string.
    const overflowX = style.overflowX;
    const overflowY = style.overflowY;
    if (text && !hiddenFromSight && clipped.length < MAX) {
      const clipsX = (overflowX === 'hidden' || overflowX === 'clip') && element.scrollWidth > element.clientWidth + 1;
      const clipsY = (overflowY === 'hidden' || overflowY === 'clip') && element.scrollHeight > element.clientHeight + 1;
      if (clipsX || clipsY) {
        clipped.push({
          element: describe(element),
          axis: clipsX ? 'x' : 'y',
          scroll: clipsX ? element.scrollWidth : element.scrollHeight,
          client: clipsX ? element.clientWidth : element.clientHeight,
          // \`text-overflow: ellipsis\` is the single-line spelling. The multi-line one is
          // \`-webkit-line-clamp\`, and the browser draws the same ellipsis for it — so a
          // probe that reads only the first calls every clamped paragraph a hard clip.
          // This renderer clamps deliberately (\`line-clamp-2\` / \`line-clamp-3\` in
          // \`toc-landing-view.tsx\` and \`record-cards.tsx\`), so the false positive fired on
          // every product with a blurb longer than its clamp, once per viewport, as a
          // \`clipping/major\` — and the fix it printed ("let the control size to its text")
          // asks the author to delete the design decision. A real hard clip has neither
          // property and still reports.
          ellipsis: style.textOverflow === 'ellipsis'
            || Number.parseInt(style.webkitLineClamp ?? style.getPropertyValue('-webkit-line-clamp'), 10) > 0,
        });
      }
    }

    if (tag === 'IMG') {
      imageCount += 1;
      // \`complete === false\` means "still loading", which is a measurement-timing
      // fact about this probe, not a defect in the page. Reported separately so the
      // scorer can stay silent on it instead of calling a good image broken.
      if (!element.complete) pendingImages += 1;
      else if (element.naturalWidth === 0) brokenImages += 1;
      else if (rect.width < 24 || rect.height < 24) tinyImages += 1;
      paint(rect);
    } else if (tag === 'SVG' || tag === 'CANVAS' || tag === 'VIDEO') {
      paint(rect);
    } else {
      // A box paints when it differs from its parent: a card on a page, a button in a
      // toolbar, a bordered row in a table. Comparing to the parent rather than to
      // white is what keeps a full-bleed wrapper from marking the whole screen inked.
      const own = parseColor(style.backgroundColor);
      const parentBackground = element.parentElement ? effectiveBackground(element.parentElement) : null;
      const differs = own && own.a > 0.02 && parentBackground
        && (Math.abs(own.r - parentBackground.r) + Math.abs(own.g - parentBackground.g)
          + Math.abs(own.b - parentBackground.b) > 12);
      const bordered = ['borderTopWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderRightWidth']
        .some(side => Number.parseFloat(style[side] || '0') > 0);
      const shadowed = style.boxShadow && style.boxShadow !== 'none';
      const imaged = style.backgroundImage && style.backgroundImage !== 'none';
      if (differs || bordered || shadowed || imaged) paint(rect);
    }
  }

  let inked = 0;
  const rowProfile = new Array(GRID_ROWS).fill(0);
  for (let y = 0; y < GRID_ROWS; y += 1) {
    let rowInk = 0;
    for (let x = 0; x < GRID_COLS; x += 1) if (grid[y * GRID_COLS + x]) rowInk += 1;
    rowProfile[y] = rowInk;
    inked += rowInk;
  }

  // The same profile restricted to the content column, so a full-height sidebar
  // cannot pass for a full page. Only *fully contained* columns count: rounding the
  // other way (floor on the left edge) hands the surface the boundary column it
  // shares with a fixed sidebar, and a full-height sidebar then paints every row of
  // the "content" profile -- which silently pinned dead-tail at 0 on every desktop
  // view until a screenshot disagreed with the score.
  const surfaceX0 = Math.max(0, Math.ceil(surfaceRect.left / cellWidth));
  const surfaceX1 = Math.min(GRID_COLS - 1, Math.floor(surfaceRect.right / cellWidth) - 1);
  const surfaceRowProfile = new Array(GRID_ROWS).fill(0);
  let surfaceInk = 0;
  const surfaceCols = Math.max(1, surfaceX1 - surfaceX0 + 1);
  for (let y = 0; y < GRID_ROWS; y += 1) {
    let rowInk = 0;
    for (let x = surfaceX0; x <= surfaceX1; x += 1) if (grid[y * GRID_COLS + x]) rowInk += 1;
    surfaceRowProfile[y] = rowInk;
    surfaceInk += rowInk;
  }

  // ---- controls and the primary action --------------------------------------
  const controlNodes = Array.from(document.querySelectorAll(
    'button, [role="button"], a[href], input:not([type="hidden"]), select, textarea',
  )).filter(visible);
  const controls = controlNodes.slice(0, 200).map(element => {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const background = parseColor(style.backgroundColor);
    const pageBackground = effectiveBackground(document.body);
    const foreground = parseColor(style.color);
    return {
      element: describe(element),
      action: element.getAttribute('data-business-action') || null,
      text: (element.textContent || '').replace(/\\s+/gu, ' ').trim().slice(0, 30),
      width: round(rect.width), height: round(rect.height),
      top: round(rect.top), left: round(rect.left),
      // A map library's attribution credits (OpenFreeMap · © OpenMapTiles · OpenStreetMap)
      // are chrome the library draws at 14px on every map in the world, not a control the
      // product offers; measured on a restaurant's contact page they were the only three
      // "tap targets under 44px" on an otherwise clean mobile audit.
      inNav: Boolean(element.closest('nav, [data-view-target], aside, .maplibregl-ctrl-attrib, .leaflet-control-attribution')),
      // Inside a row or a card, rather than on the page. A row's 编辑 / 启用 / 删除 is a
      // verb about *that record*; it can never be the page's call to action, and filling
      // one of five of them is the competing-primaries defect one branch down.
      inRecord: Boolean(element.closest('[data-record-id]')),
      // "Weight" is the thing a reader actually ranks buttons by: a filled control
      // whose background departs from the page reads as primary, an outline one does
      // not. Recorded as the raw distance so the scorer, not the page, decides.
      backgroundDistance: background && pageBackground && background.a > 0.5
        ? round(Math.abs(background.r - pageBackground.r) + Math.abs(background.g - pageBackground.g)
          + Math.abs(background.b - pageBackground.b))
        : 0,
      filled: Boolean(background && background.a > 0.5),
      contrast: background && foreground && background.a > 0.5
        ? round(contrastRatio(foreground, background)) : null,
      area: round(rect.width * rect.height),
    };
  });

  // ---- control access ---------------------------------------------------------
  // Whether a control can be *reached* and *named*, which is a different question from
  // whether it is big enough to hit. Borrowed from static-product-ui's quality core (its
  // rules 8, 9, 10 and 13), thresholds unchanged. Measured only, like everything here:
  // \`visual-score.mjs\` decides what each list costs.
  //
  // The accessible name is read generously on purpose. The spec says a placeholder is not
  // a name; a search box with only a placeholder is still a control a reader can find,
  // and calling it unnamed on every list page of every product would be a finding nobody
  // acts on. What this catches is the icon-only button with nothing at all.
  const ROVING = new Set(['menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'option', 'treeitem', 'gridcell', 'row']);
  const nameOf = element => {
    const own = element.getAttribute('aria-label') || element.getAttribute('title') || element.getAttribute('placeholder') || '';
    if (own.trim()) return own.trim();
    const by = element.getAttribute('aria-labelledby');
    if (by) {
      const text = by.split(/\\s+/u).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
      if (text) return text;
    }
    if (element.labels && element.labels.length > 0) {
      const text = Array.from(element.labels).map(label => label.textContent || '').join(' ').trim();
      if (text) return text;
    }
    const wrapping = element.closest('label');
    if (wrapping && (wrapping.textContent || '').trim()) return (wrapping.textContent || '').trim();
    const inner = (element.textContent || '').trim()
      || Array.from(element.querySelectorAll('img[alt], svg[aria-label], [aria-label]'))
        .map(node => node.getAttribute('alt') || node.getAttribute('aria-label') || '').join(' ').trim();
    if (inner) return inner;
    if (element.tagName === 'INPUT' && ['submit', 'reset', 'button'].includes(element.type)) return element.value || element.type;
    return '';
  };
  const access = { unnamed: [], unreachable: [], deadLinks: [], compositesWithoutTabStop: [] };
  for (const element of controlNodes.slice(0, 200)) {
    const tag = element.tagName.toLowerCase();
    const role = element.getAttribute('role') || '';
    const disabled = element.disabled === true || element.getAttribute('aria-disabled') === 'true';
    if (!nameOf(element) && access.unnamed.length < MAX) {
      access.unnamed.push({ element: describe(element), tag, role: role || null });
    }
    if (!disabled && element.tabIndex < 0 && !ROVING.has(role) && access.unreachable.length < MAX) {
      access.unreachable.push({ element: describe(element), tag, role: role || null, tabIndex: element.tabIndex });
    }
    if (tag === 'a') {
      const href = (element.getAttribute('href') || '').trim();
      if ((href === '' || href === '#' || /^javascript:/iu.test(href)) && access.deadLinks.length < MAX) {
        access.deadLinks.push({ element: describe(element), href });
      }
    }
  }
  for (const composite of document.querySelectorAll('[role="tablist"], [role="menu"], [role="menubar"], [role="listbox"], [role="radiogroup"]')) {
    if (!visible(composite)) continue;
    const items = Array.from(composite.querySelectorAll('[role]'))
      .filter(item => visible(item) && item.getAttribute('aria-disabled') !== 'true' && item.disabled !== true);
    if (items.length === 0) continue;
    if (!items.some(item => item.tabIndex >= 0) && !(composite.tabIndex >= 0) && access.compositesWithoutTabStop.length < MAX) {
      access.compositesWithoutTabStop.push({ element: describe(composite), role: composite.getAttribute('role'), items: items.length });
    }
  }

  // ---- CJK cells rendered near-vertically -------------------------------------
  // A narrow column holding Chinese, Japanese or Korean wraps one or two glyphs per line
  // and reads top-to-bottom — legible only to someone who already knows what it says.
  // static-product-ui's rule 15, thresholds unchanged: at least three CJK glyphs, in a
  // horizontal writing mode, in a box narrower than 3.2 em, over at least three visual
  // lines, at 1.6 glyphs per line or fewer. Cells only: prose in a narrow card wraps too,
  // and that is a paragraph, not a column.
  const CJK = /[\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uac00-\\ud7af]/gu;
  const cjkNearVertical = [];
  for (const cell of document.querySelectorAll('td, th')) {
    if (cjkNearVertical.length >= MAX) break;
    if (!visible(cell)) continue;
    const text = (cell.textContent || '').replace(/\\s+/gu, '').trim();
    const glyphs = (text.match(CJK) || []).length;
    if (glyphs < 3) continue;
    const style = window.getComputedStyle(cell);
    if (!String(style.writingMode || 'horizontal-tb').startsWith('horizontal')) continue;
    const fontSize = Number.parseFloat(style.fontSize || '16') || 16;
    const rect = cell.getBoundingClientRect();
    if (rect.width >= fontSize * 3.2) continue;
    const lineHeight = Number.parseFloat(style.lineHeight) || fontSize * 1.4;
    const lines = Math.round(rect.height / lineHeight);
    if (lines < 3) continue;
    if (glyphs / lines > 1.6) continue;
    cjkNearVertical.push({
      element: describe(cell),
      field: cell.querySelector('[data-field-value]')?.getAttribute('data-field-value')
        ?? cell.getAttribute('data-field-value') ?? cell.getAttribute('data-field-name') ?? null,
      width: round(rect.width), lines, glyphs, sample: text.slice(0, 20),
    });
  }

  // ---- records, columns, empty state ----------------------------------------
  const recordNodes = Array.from(document.querySelectorAll('[data-record-id]')).filter(visible);
  const emptyStateNode = document.querySelector('[data-empty-state]');
  const emptyStateVisible = Boolean(emptyStateNode && visible(emptyStateNode));

  // Per-column fill. The two markers are not interchangeable and reading them as if
  // they were is how this measured every column as 100% filled: \`data-field-name\` is on
  // the *column header* (it is how QA reads the declared projection), \`data-field-value\`
  // is on the *cell*, and its attribute value is the field's name, not the field's value
  // -- the rendered value is the element's text. Reading \`getAttribute('data-field-value')
  // ?? textContent\` off a header therefore returned the column's label and scored it as
  // a filled cell, so a column blank on every row could never be reported.
  //
  // Card and board surfaces put both markers on one node, which is also correct there:
  // that node is the value.
  const columns = new Map();
  const columnFor = name => {
    const entry = columns.get(name) || { field: name, label: null, total: 0, filled: 0, values: [] };
    columns.set(name, entry);
    return entry;
  };
  for (const node of document.querySelectorAll('[data-field-name]')) {
    if (!visible(node)) continue;
    const entry = columnFor(node.getAttribute('data-field-name'));
    // The column's human name, so a finding can say 性别 rather than \`gender\`. Read off
    // whichever marker is *visible* at this width, which is how the same measurement
    // works on both layouts without knowing about either: \`record-table\` renders the
    // header \`th\` (visible on desktop) and a per-cell label span (\`lg:hidden\`, visible
    // on the phone) with the same \`data-field-name\`, so exactly one of them answers.
    //
    // Never taken from a node that is also the *value* marker: a Kanban card writes
    // \`data-field-name\` and \`data-field-value\` on one node whose text is the record's
    // name, and reading a label from it would print 葛明轩 as the name of the column.
    if (entry.label === null && !node.hasAttribute('data-field-value')) {
      const text = (node.textContent ?? '').replace(/\\s+/gu, ' ').trim();
      if (text !== '') entry.label = text.slice(0, 30);
    }
  }
  // What the reader reads in the cell, with the cell's own label taken back out.
  //
  // \`textContent\` is the whole cell, and on a table cell that is *label plus value*:
  // \`record-table\` puts a \`lg:hidden\` \`<span data-field-name>订单数</span>\` inside every
  // \`<td data-field-value>\` so the phone layout can show a label beside the number. Read
  // raw, the six cells of that column read 订单数15 / 订单数35 / … — every one distinct,
  // every one unparseable as a number, and both column-shaped checks below go silent on
  // the page they were written for. The label subtree is a strict descendant, so it comes
  // out by containment rather than by matching the text against the header's.
  const valueTextOf = node => {
    let text = '';
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let cursor = walk.nextNode(); cursor; cursor = walk.nextNode()) {
      const host = cursor.parentElement;
      const label = host ? host.closest('[data-field-name]') : null;
      if (label && label !== node && node.contains(label)) continue;
      text += cursor.nodeValue;
    }
    return text.replace(/\\s+/gu, ' ').trim();
  };
  // A cell is filled when it carries a value, and a value is not always text. The
  // browser-QA collector already draws this line -- \`carriesValue\` counts a visible
  // \`img[src]\` in the cell -- and this did not, so the moment \`record-table\` started
  // rendering an image column as a thumbnail instead of its URL, every image column read
  // 0% filled and \`blankColumn\` fired on the page the fix had just repaired. The judge
  // caught its own regression path; the two halves have to agree on what a value is.
  const VALUE_MEDIA = 'img[src], picture, video[src], canvas, svg';
  const carriesMedia = node => node.matches(VALUE_MEDIA)
    || Array.from(node.querySelectorAll(VALUE_MEDIA)).some(visible);
  let valueMarkers = 0;
  for (const node of document.querySelectorAll('[data-field-value]')) {
    if (!visible(node)) continue;
    valueMarkers += 1;
    const entry = columnFor(node.getAttribute('data-field-value'));
    entry.total += 1;
    const text = valueTextOf(node);
    const meaningful = text !== '' && text !== '-' && text !== '--' && text !== '—'
      && text !== 'null' && text !== 'undefined';
    if (meaningful || carriesMedia(node)) entry.filled += 1;
    // The values themselves, so a rule can ask what the column *says* and not only
    // whether it says anything. Capped and truncated: this is a fixture that has to stay
    // small enough to read, and the two rules that consume it (a column that repeats one
    // value, a column that counts) are both settled by the first few dozen rows. \`total\`
    // stays the true row count, so a rule can tell a sample from a census.
    if (entry.values.length < COLUMN_VALUE_SAMPLE) entry.values.push(text.slice(0, 40));
  }

  // ---- the lanes of a board, and how wide the empty ones are ------------------
  //
  // The one thing a row-major ink profile cannot see. \`fillMetrics\` folds the surface
  // into rows and asks how many carry anything, so a four-lane board whose right half is
  // two empty columns measures the same as a full one: every row of the band is inked by
  // the two lanes on the left. Measured on a delivered 客户档案 board — 草稿 3, 生效 0,
  // 停用 3, 已归档 0, the right 48% of a 1136px band showing two dashes — scored 100.
  //
  // Width rather than lane count, because width is what the reader loses. Two empty lanes
  // out of four in a scrolling band of eight is a board with room for more states; two out
  // of four *on screen* is half a page. \`overflowScroll\` says which of those it is, so a
  // rule can stay quiet about lanes that were never on screen to begin with.
  //
  // Records are counted by distinct id, not by node: \`kanban-board\` wraps each card in a
  // draggable that repeats \`data-record-id\`, so a three-card lane counts six nodes.
  const laneBands = new Map();
  const lanes = [];
  for (const element of document.querySelectorAll('[data-kanban-column]')) {
    if (!visible(element)) continue;
    const rect = element.getBoundingClientRect();
    const ids = new Set();
    for (const card of element.querySelectorAll('[data-record-id]')) {
      if (visible(card)) ids.add(card.getAttribute('data-record-id'));
    }
    const heading = element.querySelector('[data-field-name]');
    const parent = element.parentElement;
    if (parent && !laneBands.has(parent)) laneBands.set(parent, laneBands.size);
    lanes.push({
      id: element.getAttribute('data-kanban-column'),
      label: (heading?.textContent ?? '').replace(/\\s+/gu, ' ').trim().slice(0, 20) || null,
      band: parent ? laneBands.get(parent) : 0,
      width: round(rect.width),
      // Where the lane sits, so the scorer can tell a band from a stack. Below its
      // breakpoint \`kanban-board\` gives every lane \`w-full\` and they come down the page
      // one under the other — the same four lanes, none of them costing the reader any
      // width, and \`whitespace\` is the dimension that grades vertical emptiness.
      left: round(rect.left),
      top: round(rect.top),
      records: ids.size,
      emptyState: Boolean(element.querySelector('[data-empty-state]')),
      // A band wider than its own box is a band the reader scrolls: the lanes past the
      // edge are not whitespace on the screen, they are lanes off it.
      overflowScroll: Boolean(parent && parent.scrollWidth > parent.clientWidth + 1),
    });
  }

  // ---- what a chart actually draws, against the height it took ----------------
  //
  // A plot is a promise about how much there is to compare. Measured on a delivered
  // 销售排行榜: four categories on the axis, two of them zero, two blue slabs, 352px of
  // panel above a six-row table that says the same thing in less room. Every existing
  // dimension scored it 100 — the panel has ink, contrast, a heading and a caption.
  //
  // Marks, not buckets. A zero bucket keeps its axis tick and paints nothing, so counting
  // ticks says the chart is comparing four things when the reader sees two. \`recharts\`
  // draws one \`g.recharts-bar-rectangle\` per bucket and puts a \`<path>\` inside only the
  // ones with a value, so the two selectors below are "how many categories" and "how many
  // of them are drawn".
  //
  // Presence of the shape, **not** its measured height, and that is the whole reason this
  // pair exists. \`recharts\` grows a bar from zero over 1.5s, so a height-based count reads
  // whatever frame the probe happened to land on: measured across 124 observations of one
  // product, \`report-spending\` came back 0-of-6 on desktop and 6-of-6 on the phone while
  // \`sell-particulars\` came back the other way round — the same six bars, twice, one of
  // them mid-animation. The \`<path>\` is there in the first frame and absent for a zero
  // bucket in every frame, which makes it the same measurement without the clock in it.
  //
  // Found the same way: a *descendant* search, not a child one. Mid-animation \`recharts\`
  // wraps the shape in a layer of its own, so \`g.recharts-bar-rectangle > path\` matched
  // nothing on seven of twelve charts in the same sweep — a selector that is right about
  // the settled DOM and wrong about the one the probe is standing in.
  //
  // A line's dots and a pie's sectors are the mark itself rather than a slot holding one,
  // so they have no inner shape to look for and \`marks\` equals \`buckets\` there. That is
  // the honest answer for both: a line draws a dot at a zero value.
  const CHART_MARKS = [
    ['bar', 'g.recharts-bar-rectangle', 'path'],
    ['line', '.recharts-line-dot', null],
    ['pie', '.recharts-pie-sector', null],
  ];
  // The one wait in this file, and the only reason the probe is async.
  //
  // \`recharts\` mounts a bar's \`<path>\` one or two animation frames after the page is
  // otherwise settled. Measured over twelve charts on a delivered product, twice each:
  // the shapes appeared at 26-54ms and never moved again through 1.5s. Reading before
  // that reports a chart that draws nothing, and it does so *sometimes* — three passes
  // over the same seven pages disagreed with each other on five of them, which is a
  // finding that flickers rather than a measurement.
  //
  // Resolves the moment any slot holds a shape, so the common cost is one frame. The
  // deadline is what a genuinely all-zero chart pays, once, and it answers with
  // \`marks: 0\` — which the scorer is deliberately silent about, because zero marks is
  // also what an unfinished animation looks like and the two cannot be told apart here.
  // Keyed on the *panel* being there, not on a slot being there. A first cut waited only
  // when at least one slot already existed, which is the easier half of the same race:
  // measured on a delivered dashboard, its 营业额走势 panel came back with no slots of any
  // kind and \`kind: null\`, because the chart had not mounted its shapes yet and the guard
  // read that as "no chart to wait for".
  // And **every** panel, not any of them. A dashboard carrying three charts satisfied an
  // any-panel condition the moment its two pie charts drew, and its line chart was still
  // measured unmounted: 12 marks on the phone, \`kind: null\` on the desktop, same page.
  const CHART_SLOTS = 'g.recharts-bar-rectangle, .recharts-line-dot, .recharts-pie-sector';
  const drawnIn = panel => {
    // A line wide enough drops its dots and draws only the curve (measured: the same
    // twelve-point series renders twelve \`.recharts-line-dot\` at 332px and none at
    // 679px), so the curve counts as drawn or every dashboard carrying one pays the
    // whole deadline for a chart that is already on screen.
    if (panel.querySelector('.recharts-line-curve')) return true;
    const slots = Array.from(panel.querySelectorAll(CHART_SLOTS));
    return slots.length > 0
      && slots.some(slot => slot.querySelector('path') || slot.matches('circle, path'));
  };
  const chartPanels = Array.from(document.querySelectorAll('[data-chart-panel]'));
  if (chartPanels.length > 0) {
    // The ceiling is a \`setTimeout\`, deliberately, and it is the only thing standing
    // between this probe and a run that never returns. \`requestAnimationFrame\` does not
    // fire in a tab the compositor considers hidden — which is every tab but one when the
    // driver holds several contexts — so an rAF loop that also *checks the clock in the
    // rAF callback* has no way to notice it has run out of time. A timer resolves on its
    // own; the polling loop just gets there sooner when the chart draws.
    await new Promise(resolve => {
      const ceiling = setTimeout(resolve, 600);
      const stop = () => { clearTimeout(ceiling); resolve(); };
      const tick = () => {
        if (chartPanels.every(drawnIn)) stop();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  const charts = [];
  for (const panel of document.querySelectorAll('[data-chart-panel]')) {
    if (!visible(panel)) continue;
    const svg = panel.querySelector('svg.recharts-surface') || panel.querySelector('svg');
    if (!svg) continue;
    const plot = panel.querySelector('.recharts-wrapper') || svg;
    const plotRect = plot.getBoundingClientRect();
    let kind = null;
    let marks = 0;
    let buckets = 0;
    for (const [name, bucketSelector, markSelector] of CHART_MARKS) {
      const slots = Array.from(svg.querySelectorAll(bucketSelector));
      if (slots.length === 0) continue;
      kind = name;
      buckets = slots.length;
      // Per slot, never \`svg.querySelectorAll(markSelector)\`: the shape selector is
      // \`path\` and a plot is full of paths that are not marks the moment the chart type
      // draws its axes or its grid with one. Asking each bucket whether *it* drew keeps
      // the count tied to the buckets it is a count of. A \`null\` selector means the slot
      // is the mark (a line's dot, a pie's sector), so every slot counts.
      marks = slots.filter(slot => markSelector === null || slot.querySelector(markSelector) !== null).length;
      break;
    }
    // A line that dropped its dots. Above a certain width per point \`recharts\` draws the
    // curve alone — measured on one delivered dashboard, the same twelve-point series
    // rendered twelve \`.recharts-line-dot\` at 332px and none at 679px, so the desktop
    // copy of that chart came back unclassified and unmeasurable while the phone copy was
    // read correctly. The curve still passes through one point per category, and the
    // x-axis still carries one tick per category, so that is the count: a line draws a
    // mark wherever it turns, dot or no dot.
    // Counted off the curve's own path, not off the axis. \`recharts\` thins x-axis ticks
    // when they will not fit — the twelve-point series above shows 12 ticks at 332px and
    // 6 at 679px — and a thinned tick count under-reports the marks, which is the
    // direction that invents a finding. The path has one vertex command per point in both
    // the \`linear\` and the \`monotone\` build (\`M\` then n-1 of \`L\` or \`C\`), so counting
    // commands counts points.
    if (kind === null) {
      const curve = svg.querySelector('.recharts-line-curve');
      const drawn = ((curve?.getAttribute('d') ?? '').match(/[MLCSQTA]/gu) ?? []).length;
      if (drawn > 0) {
        kind = 'line';
        buckets = drawn;
        marks = drawn;
      }
    }
    charts.push({
      caption: (panel.getAttribute('data-chart-panel') || '').slice(0, 60),
      title: (panel.querySelector('h2, h3')?.textContent ?? '').replace(/\\s+/gu, ' ').trim().slice(0, 40),
      kind,
      plotHeight: round(plotRect.height),
      plotWidth: round(plotRect.width),
      // Every tick the axis carries, drawn or not. Reported beside \`marks\` so a finding
      // can say "2 of 4" rather than "2", which is the sentence a reader can act on.
      buckets,
      marks,
    });
    if (charts.length >= MAX) break;
  }

  // ---- machine values that reached the page as text --------------------------
  // The defect this exists for: a 门店照片 column rendered
  // \`https://images.unsplash.com/photo-1560472354-...\` as body copy, in a cell beside
  // the leading thumbnail already showing that same photograph. Every geometry check
  // scored the page 100 -- the cell had ink, the column was filled, the type scale was
  // fine -- because nothing here was looking at what the text *said*.
  //
  // Deliberately narrow, because this is the dimension most able to invent findings.
  // Only text whose *whole* content is one of these, so prose mentioning a link is not
  // a finding; and never inside an anchor, because a link labelled with its own URL is
  // what a \`url\` field is supposed to look like. \`code\`/\`pre\` are out for the same
  // reason: a code sample showing a URL is showing a URL on purpose.
  const RAW_PATTERNS = [
    { kind: 'url', test: value => /^(?:https?:\\/\\/|data:|blob:)\\S+$/u.test(value) },
    // Never a value anybody meant to show. \`[object Object]\` is a relation or a nested
    // record formatted as a string; \`Invalid Date\` is a date field holding something
    // that is not one; the rest are a missing value that reached the DOM unguarded.
    { kind: 'placeholder', test: value => /^(?:\\[object Object\\]|undefined|null|NaN|Invalid Date|NaN-NaN-NaN)$/u.test(value) },
  ];
  const rawValues = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const skipInside = 'a, code, pre, script, style, [data-visual-judge-ignore]';
  for (let node = walker.nextNode(); node && rawValues.length < MAX; node = walker.nextNode()) {
    const value = (node.nodeValue || '').replace(/\\s+/gu, ' ').trim();
    if (value === '' || value.length > 2000) continue;
    const match = RAW_PATTERNS.find(pattern => pattern.test(value));
    if (!match) continue;
    const host = node.parentElement;
    if (!host || host.closest(skipInside) || !visible(host)) continue;
    rawValues.push({
      kind: match.kind,
      field: host.closest('[data-field-value]')?.getAttribute('data-field-value')
        ?? host.closest('[data-field-name]')?.getAttribute('data-field-name') ?? null,
      element: describe(host),
      sample: value.slice(0, 80),
    });
  }

  // ---- structural signature --------------------------------------------------
  // What this page *is*, coarsely: the shape of the content region two levels deep,
  // plus the surface kinds it carries. Two pages with the same signature render the
  // same way — which is the finding when a product's every page shares one.
  //
  // Run-length collapsed on purpose: a list of 3 rows and a list of 12 rows are the
  // same page shape, and an uncollapsed signature says they are not -- which is how a
  // first cut of this measured seven identically-shaped EntityLists as seven distinct
  // structures and reported no repetition at all.
  //
  // Collapse is by *shape*, not by tag name. Collapsing consecutive same-tag siblings
  // instead folds a page header and the table beneath it into one \`div*\` -- they are
  // both divs and they are adjacent -- and the signature then stops describing the page
  // above its own header.
  const shapeOf = (node, depth) => {
    const role = node.getAttribute('data-slot') || node.tagName.toLowerCase();
    if (depth >= SIGNATURE_DEPTH) return role;
    const parts = [];
    let run = null;
    let runCount = 0;
    for (const child of node.children) {
      if (!visible(child)) continue;
      const shape = shapeOf(child, depth + 1);
      if (shape === run) runCount += 1;
      else {
        if (run !== null) parts.push(run + (runCount > 1 ? '*' : ''));
        run = shape;
        runCount = 1;
      }
    }
    if (run !== null) parts.push(run + (runCount > 1 ? '*' : ''));
    return parts.length === 0 ? role : role + '(' + parts.join(',') + ')';
  };
  const signature = shapeOf(surfaceElement, 0).slice(0, 600);

  const navItems = Array.from(document.querySelectorAll('[data-view-target]'))
    .filter(visible)
    .map(element => {
      const rect = element.getBoundingClientRect();
      return {
        label: (element.textContent || '').replace(/\\s+/gu, ' ').trim().slice(0, 30),
        hasIcon: Boolean(element.querySelector('svg, img')),
        width: round(rect.width), height: round(rect.height),
        current: element.getAttribute('aria-current') === 'page',
      };
    });

  // 悬浮控件与它可能压住的那些能点的东西 —— 两份矩形,判据在 \`visual-score.mjs\` 的
  // \`obstructedControls\` 里(纯几何,这里只负责量)。
  //
  // 「悬浮」的判据是 \`position: fixed\`,而不是一张写死的选择器名单:\`app-support.tsx\` 的
  // 反馈入口是 \`fixed bottom-5 end-5 z-40\`,而下一个被加进模板的悬浮控件不会来改这个文件。
  // \`sticky\` 不算 —— 一个吸顶的表头仍然在文档流里占位,它不会坐在别人身上。
  //
  // 排除模态:一个 \`role="dialog"\` 的遮罩层**就是要**盖住整页,那是它的工作。同理排除
  // \`aria-hidden\` 之下的东西(\`visible\` 已经在管)。这条边界很要紧:不排除的话,任何一个
  // 打开的对话框都会把它底下整页的控件报成被遮挡。
  const FIXED_MAX = 12;
  const floating = [];
  const interactive = [];
  const INTERACTIVE_SELECTOR = 'button, a[href], input, select, textarea, [role="button"], [role="combobox"], [role="tab"], [tabindex]:not([tabindex="-1"])';
  for (const element of all) {
    if (!visible(element)) continue;
    if (window.getComputedStyle(element).position !== 'fixed') continue;
    // 对话框、遮罩与它们内部的东西不算悬浮控件:盖住整页是模态的本职。
    if (element.closest('[role="dialog"], [role="alertdialog"], [data-slot="dialog-overlay"]')) continue;
    const rect = element.getBoundingClientRect();
    // 铺满整个视口的那一层是背景/遮罩,不是一个坐在别人身上的控件。
    if (rect.width >= viewportWidth - 1 && rect.height >= viewportHeight - 1) continue;
    if (rect.width <= 4 || rect.height <= 4) continue;
    // 自己是个能点的东西,或者里面装着能点的东西 —— 一片纯装饰的固定定位色块压住什么都
    // 不影响点击(它不接事件的情形很常见),报它是噪音。
    if (!element.matches(INTERACTIVE_SELECTOR) && !element.querySelector(INTERACTIVE_SELECTOR)) continue;
    // 只留最外面那一层:\`fixed\` 的容器和它里面的按钮会各自命中,而它们是同一个悬浮块 ——
    // 报两条等于把一个缺陷说成两个。
    if (floating.some(item => item.node.contains(element))) continue;
    if (floating.length < FIXED_MAX) {
      floating.push({ node: element, element: describe(element), rect: { left: round(rect.left), top: round(rect.top), right: round(rect.right), bottom: round(rect.bottom) } });
    }
  }
  if (floating.length > 0) {
    for (const element of document.querySelectorAll(INTERACTIVE_SELECTOR)) {
      if (!visible(element)) continue;
      if (window.getComputedStyle(element).position === 'fixed') continue;
      // 悬浮块**里面**那些按钮不算被这个悬浮块压住 —— 它们是它的一部分。
      //
      // 上面那句 \`position !== 'fixed'\` 挡不住它们:\`app-support.tsx:44\` 是一个
      // \`fixed\` 的 \`div\`,而它里面的「使用指南」按钮和「反馈入口」链接都是
      // \`position: static\` —— 定位是父级给的,子级自己的计算值仍然是 \`static\`。于是它们
      // 通过这道过滤进了 \`interactive\`,而它们的矩形当然落在父级的矩形里面,判据把这个
      // 悬浮块报成压住了它自己的两个按钮。
      //
      // 实测(1440×900,冷链仓储产物 \`/inventory-lots\` 与 \`/outbound-orders\` 两页各一份):
      // \`floating\` 采到 \`div "使用指南反馈入口"\` @ (1218,836)-(1420,880) 一条,而
      // \`obstructedControls\` 报出 \`button "使用指南"\` 与 \`a "反馈入口"\` 两条 —— 两条都是
      // 那个 \`div\` 自己的孩子,两条都是假的。这是这道门在真页面上唯一会说的话,而它全错。
      //
      // \`visual-score.mjs\` 那头挡不住:它按 \`describe()\` 出来的字符串比对,而父与子的描述
      // 本来就不一样(\`div "使用指南反馈入口"\` vs \`button "使用指南"\`)。判据在几何上也无从
      // 分辨 —— 包含关系恰好是遮挡关系最强的那一种。所以这一条只能在量的时候按 DOM 判,
      // 而这里有 \`node\` 句柄,那头没有。
      if (floating.some(item => item.node.contains(element))) continue;
      if (element.closest('[role="dialog"], [role="alertdialog"]')) continue;
      const rect = element.getBoundingClientRect();
      // 滚出视口的东西压不压得住是滚动位置的函数,不是布局的性质。只看当前这一屏。
      if (rect.bottom <= 0 || rect.top >= viewportHeight) continue;
      if (interactive.length >= MAX) break;
      interactive.push({ element: describe(element), rect: { left: round(rect.left), top: round(rect.top), right: round(rect.right), bottom: round(rect.bottom) } });
    }
  }

  return {
    viewport: { width: viewportWidth, height: viewportHeight },
    document: {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
    },
    surface,
    ink: {
      cols: GRID_COLS, rows: GRID_ROWS,
      cells: GRID_COLS * GRID_ROWS, inked,
      rowProfile,
      surfaceCols, surfaceInk, surfaceRowProfile,
    },
    typography: Array.from(typography.values()).sort((left, right) => right.px - left.px),
    contrast: contrastFindings,
    clipped,
    overflowing,
    // \`node\` 是量的时候用来去重的 DOM 句柄,不能跨 \`evaluate\` 的边界回去 —— 它不可序列化,
    // 留着会让整份观测在返回时变成 undefined。
    obstruction: {
      floating: floating.map(item => ({ element: item.element, rect: item.rect })),
      interactive,
    },
    controls,
    records: {
      count: recordNodes.length,
      // Field markers without record markers means the page *has* content the record
      // query cannot see -- a missing QA marker, not an empty page. The scorer needs
      // both numbers to tell those two apart.
      fieldMarkers: valueMarkers,
      emptyStateMarked: Boolean(emptyStateNode),
      emptyStateVisible,
    },
    columns: Array.from(columns.values()),
    lanes,
    charts,
    signature,
    nav: navItems,
    images: { count: imageCount, broken: brokenImages, pending: pendingImages, tiny: tinyImages },
    // Recorded, not assumed away: \`settle()\` waits for this to clear, and a page that
    // reaches the probe still busy has to be reported as unmeasured rather than scored
    // as an empty one.
    rawValues,
    access,
    cjkNearVertical,
    busy: Boolean(document.querySelector('[aria-busy="true"]')),
    // Whether this is the product's page at all, recorded rather than inferred from its
    // emptiness. Both screens below render no records and identical markup on every
    // route, so a judge that only counts records reads them as \`emptyState\` +
    // \`repetition\` findings *about the product* — which is exactly what happened when
    // \`routesFor\` guessed \`/\${view.id}\`: 55 not-found pages, 165 findings, none of
    // them about a page the product actually draws.
    // \`crashed\` is first because it outranks the other two: the error boundary replaces
    // the whole route, so whatever the router had decided is no longer what is on screen.
    // React sends a render-time throw here rather than letting it reach the window, which
    // is why \`page.on('pageerror')\` stays empty on a page showing a stack trace to its
    // user -- measured on a generated app with a deliberate throw in one View: 8.3s to
    // load, fill down to 0.32, and not one error event. Every number taken off that page
    // describes the error screen.
    outcome: document.querySelector('[data-error-boundary]') ? 'crashed'
      : document.querySelector('[data-route-denied]') ? 'denied'
        : document.querySelector('#not-found-button-group') ? 'not-found'
          : 'rendered',
    // Which role's projection this is. Two runs of the same app under different roles
    // render different navigation and different Views, and a comparison that does not
    // record the role compares two products.
    role: document.querySelector('[data-active-role]')?.getAttribute('data-active-role') ?? null,
    heading: (document.querySelector('h1, h2, [data-slot="page-title"]')?.textContent || '')
      .replace(/\\s+/gu, ' ').trim().slice(0, 60),
  };
  })()`;
}
