// A submit the browser itself refused, and the finding that came out of it.
//
// The pass reported `no create request reached /api/trpc ... call create(data) from
// useCreateRecord(entity)` against a page whose submit handler does exactly that. The
// handler was never the reason no request was sent: an empty `required` input makes the
// browser refuse the submit before any handler runs, silently. Both halves are asserted
// in a real browser here, because both were true in source-text terms the whole time
// they were broken -- the click was a real click, the handler was a real handler, and
// the only thing that could tell them apart was what the DOM does with them.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { refusedSubmitCause } from '../../shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function chromiumOrNull() {
  const modulePath = path.join(here, '../../shared/node_modules/playwright-core');
  if (!existsSync(modulePath)) return null;
  const loaded = await import(`${modulePath}/index.js`);
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium || !existsSync(chromium.executablePath())) return null;
  return chromium;
}

// The read the collector performs on the form before it clicks, verbatim.
const INVALID_CONTROLS = element => (
  typeof element.checkValidity !== 'function' || element.checkValidity()
    ? []
    : [...element.querySelectorAll('input, select, textarea')]
      .filter(control => typeof control.checkValidity === 'function' && !control.checkValidity())
      .map(control => ({
        field: control.getAttribute('data-qa-field') || control.getAttribute('name') || control.type,
        message: control.validationMessage,
      }))
);

const FORM_PAGE = `<!doctype html><meta charset="utf-8">
<form data-view="EntityForm" data-mode="create">
  <input data-qa-field="orderNo" name="orderNo" required>
  <input data-qa-field="amount" name="amount">
  <button type="submit">保存</button>
</form>
<script>
  window.__sent = [];
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    window.__sent.push('create');
  });
</script>`;

test('an empty required input swallows the submit and no handler runs', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return; // no browser installed here; the pure assertions below still ran
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(FORM_PAGE);
    const form = page.locator('[data-view="EntityForm"][data-mode="create"]:visible').first();
    await form.locator('[data-qa-field="amount"]').fill('QA-Order-1-amount');

    // The whole failure in two lines: the click is real, the submit never happens, and
    // nothing on the page says so. Anything reading only "was a request sent" concludes
    // the handler is broken.
    const invalidControls = await form.evaluate(INVALID_CONTROLS);
    await form.locator('button[type="submit"]').click();
    assert.deepEqual(await page.evaluate(() => window.__sent), [], 'the browser refused it');

    assert.deepEqual(invalidControls.map(control => control.field), ['orderNo']);
    assert.ok(invalidControls[0].message, 'the browser supplies its own reason');
    const cause = refusedSubmitCause({ invalidControls, unfilledFields: [], calls: [] });
    assert.match(cause, /orderNo/u);
    assert.doesNotMatch(cause, /useCreateRecord/u, 'the handler is not what to change');

    // The same form, filled: the submit reaches the handler, so the diagnosis must not
    // fire on a page whose only problem is elsewhere.
    await form.locator('[data-qa-field="orderNo"]').fill('QA-Order-1');
    assert.deepEqual(await form.evaluate(INVALID_CONTROLS), []);
    await form.locator('button[type="submit"]').click();
    assert.deepEqual(await page.evaluate(() => window.__sent), ['create']);
  } finally {
    await browser.close();
  }
});

test('a control that mounts after the page settles is waited for, not called absent', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // This template renders its fields on the render after its queries settle, so
    // `waitForLoadState('networkidle')` returns with the form not yet in the DOM. The
    // measured gap on the generated coffee product was ~230ms.
    await page.setContent(`<!doctype html><meta charset="utf-8">
      <form data-view="EntityForm" data-mode="create"><button type="submit">保存</button></form>
      <script>
        setTimeout(() => {
          const input = document.createElement('input');
          input.setAttribute('data-qa-field', 'orderNo');
          input.required = true;
          document.querySelector('form').prepend(input);
        }, 400);
      </script>`);
    const form = page.locator('[data-view="EntityForm"][data-mode="create"]:visible').first();
    const control = form.locator('[data-qa-field="orderNo"], [name="orderNo"]').first();

    // What the loop used to do: ask once, and `continue` on the answer.
    assert.equal(await control.count(), 0, 'not there yet');

    await control.waitFor({ state: 'visible', timeout: 1_000 }).catch(() => {});
    assert.equal(await control.count(), 1);
    assert.equal(await control.isVisible(), true);
  } finally {
    await browser.close();
  }
});

test('a create that did reach the API is not this diagnosis', () => {
  // The precedence that matters: once a create request exists, an invalid control is a
  // leftover from a second render, not the reason the record is missing, and
  // `creationProjectionCause` owns that case.
  assert.equal(
    refusedSubmitCause({
      invalidControls: [{ field: 'orderNo', message: 'Please fill out this field.' }],
      unfilledFields: ['recipient'],
      calls: [{ procedure: 'manusDomain.create', status: 200 }],
    }),
    null,
  );
  // ... and a batched path, which is how httpBatchLink names it.
  assert.equal(
    refusedSubmitCause({ invalidControls: [{ field: 'a' }], unfilledFields: [], calls: [{ procedure: 'domain.create', status: 500 }] }),
    null,
  );
});

test('a field the pass never filled is reported as the pass’s own gap', () => {
  const cause = refusedSubmitCause({ invalidControls: [], unfilledFields: ['orderNo', 'recipient'], calls: [] });
  assert.match(cause, /never filled orderNo,recipient/u);
  // Not phrased as a defect: nothing in the product has been shown to be wrong yet.
  assert.doesNotMatch(cause, /useCreateRecord/u);
  assert.equal(refusedSubmitCause({ invalidControls: [], unfilledFields: [], calls: [] }), null);
});
