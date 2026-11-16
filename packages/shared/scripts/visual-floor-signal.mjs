// An absolute floor under type size and control contrast -- report-only.
//
// Every other visual check in this collector (`renderedHouseStyle`) compares a product
// against itself: does a minority of pages disagree with the majority on the four things
// it measures. None of that catches a product that is uniformly wrong -- consistently 10px
// body text, consistently low-contrast buttons -- because internal agreement is exactly
// what a consistently-too-small product has. Compared against a sibling skill
// (static-product-ui, `scripts/static-ui-quality-core.mjs`) that has both floors as real
// `getComputedStyle()` checks and found dajgo-forge had neither.
//
// Report-only, the same way `readAccessLeakFinding` was introduced: a newer question than
// the checks around it, findings threaded through `visualFloorFindings` and deliberately
// left out of `BLOCKER_FIELDS` (`browser-qa-evidence.mjs`) rather than failing `forge
// verify`. Promoting this to a blocking gate risks surfacing pre-existing findings across
// the catalogue's 416 packs all at once; that decision waits on real hit-rate data from
// report-only runs, not on this file.
//
// The contrast math (`parseColor`/`composite`/`luminance`/`contrast`/`effectiveBackground`)
// is the real WCAG 2.x relative-luminance formula, ported from static-product-ui's own
// implementation rather than re-derived -- it is exactly the number a contrast checker is
// supposed to produce, not an approximation invented for this file.

const MIN_FONT_PX = 12;
const MIN_CONTRAST = 3.0;
const MAX_FINDINGS = 40;

const BODY = `
  const MIN_FONT_PX = ${MIN_FONT_PX};
  const MIN_CONTRAST = ${MIN_CONTRAST};
  const MAX_FINDINGS = ${MAX_FINDINGS};

  const isVisible = element => {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return !element.closest('[aria-hidden="true"], [hidden], [inert]')
      && style.display !== 'none' && style.visibility !== 'hidden'
      && Number.parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
  };

  const describe = element => {
    const viewId = element.closest('[data-view-id]')?.getAttribute('data-view-id');
    const name = (element.getAttribute('aria-label') || element.textContent || '')
      .replace(/\\s+/gu, ' ').trim().slice(0, 60);
    const tag = element.tagName.toLowerCase();
    return [viewId, name ? \`\${tag}:\${name}\` : tag].filter(Boolean).join('#');
  };

  const parseColor = value => {
    const match = /^rgba?\\(([^)]+)\\)$/u.exec(value ?? '');
    if (!match) return null;
    const parts = match[1].split(/[,\\s/]+/u).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.slice(0, 3).some(part => !Number.isFinite(part))) return null;
    return { r: parts[0], g: parts[1], b: parts[2], a: Number.isFinite(parts[3]) ? parts[3] : 1 };
  };

  const composite = (foreground, background) => ({
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
  });

  const luminance = color => {
    const channel = value => {
      const normalized = value / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
  };

  const contrastRatio = (foreground, background) => {
    const rendered = foreground.a < 1 ? composite(foreground, background) : foreground;
    const first = luminance(rendered);
    const second = luminance(background);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  };

  const effectiveBackground = element => {
    let current = element;
    while (current) {
      const style = window.getComputedStyle(current);
      if (style.backgroundImage && style.backgroundImage !== 'none') return null;
      const parsed = parseColor(style.backgroundColor);
      if (parsed && parsed.a >= 0.95) return parsed;
      current = current.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };

  const findings = [];
  const controls = Array.from(document.querySelectorAll(
    'button, [role="button"], a[href], [role="link"], input:not([type="hidden"]), select, textarea',
  ));
  for (const element of controls) {
    if (findings.length >= MAX_FINDINGS) break;
    if (!isVisible(element)) continue;
    if (element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true') continue;
    const style = window.getComputedStyle(element);
    const foreground = parseColor(style.color);
    const background = effectiveBackground(element);
    if (!foreground || !background) continue;
    const ratio = contrastRatio(foreground, background);
    if (ratio < MIN_CONTRAST) {
      findings.push(
        \`visual-floor-control-contrast-low:\${describe(element)}:\${Math.round(ratio * 100) / 100}\`,
      );
    }
  }

  const textElements = Array.from(document.body?.querySelectorAll('*') ?? []);
  for (const element of textElements) {
    if (findings.length >= MAX_FINDINGS) break;
    if (/^(SCRIPT|STYLE|SVG|PATH)$/u.test(element.tagName) || !isVisible(element)) continue;
    const directText = Array.from(element.childNodes)
      .filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent || '').join(' ').replace(/\\s+/gu, ' ').trim();
    if (!directText) continue;
    const fontSize = Number.parseFloat(window.getComputedStyle(element).fontSize || '0');
    if (fontSize > 0 && fontSize < MIN_FONT_PX) {
      findings.push(
        \`visual-floor-text-too-small:\${describe(element)}:\${Math.round(fontSize * 100) / 100}px\`,
      );
    }
  }

  return findings;
`;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const measure = new AsyncFunction(BODY);

// `page` is a Playwright page already settled on the route being audited -- same calling
// shape as `inspectSearchBindings`/`inspectResultSelectors` and the collector's other
// self-contained, no-navigation audits. Returns finding strings in this codebase's
// `category:detail` convention (`visual-floor-text-too-small:<selector>:<size>px`,
// `visual-floor-control-contrast-low:<selector>:<ratio>`), capped at 40 per call so one
// uniformly-undersized page cannot flood a report.
export async function inspectVisualFloor(page) {
  return page.evaluate(measure);
}
