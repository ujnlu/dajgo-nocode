import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// `DialogContent` is `fixed`, centered via `translate(-50%, -50%)`, and previously
// carried no `max-height` or `overflow-y`. A form long enough that its natural height
// exceeds the viewport centers itself half off-screen top and bottom, and nothing on
// the page can scroll to reach the rest -- the dialog itself has no overflow to scroll,
// and a `fixed`-positioned element does not move with page scroll in the first place.
//
// Found live on a 14-field create form (`reservation-slip-list`): the last field's
// `SelectTrigger` sat at y:955-999 in a 900px-tall viewport, `document.elementFromPoint`
// at its center returned null (off-viewport), and `scrollIntoViewIfNeeded()` did nothing
// because there is no scrollable ancestor -- confirmed via a direct Playwright
// reproduction before and after this fix (5003ms timeout -> 89ms click). Every
// `Dialog`+`EntityForm` page this framework's own scaffold pattern produces is exposed
// the moment a form has enough fields to exceed one viewport height, which most
// multi-entity generated apps eventually do.
const TEMPLATE_PATHS = [
  '../packages/forge/templates/web-db-user/client/src/components/ui/dialog.tsx',
  '../packages/shared/templates/web-db-user/client/src/components/ui/dialog.tsx',
  '../packages/shared/templates/web-static/client/src/components/ui/dialog.tsx',
];

for (const templatePath of TEMPLATE_PATHS) {
  test(`DialogContent in ${templatePath.split('/').slice(-2).join('/')} caps height and scrolls`, async () => {
    const source = await readFile(new URL(templatePath, import.meta.url), 'utf8');
    const classListMatch = source.match(/"bg-background[^"]*"/);
    assert.ok(classListMatch, 'DialogContent className string not found');
    const classList = classListMatch[0];
    assert.match(classList, /\boverflow-y-auto\b/);
    assert.match(classList, /\bmax-h-\[\d+(?:dvh|vh)\]/);
  });
}
