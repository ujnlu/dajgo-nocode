// The update entry, in a browser, in the two shapes products actually author.
//
// Every other check on this path is a source-text assertion, and source text is exactly
// what was right the whole time this was broken: the selector read plausibly, the click
// read plausibly, and a run alternated between `missing update entry` and
// `missing update form` for 13 browser rounds over 31 minutes because neither shape
// survives contact with a real DOM. These assertions launch one.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  UPDATE_ENTRY_SELECTOR,
  selfClickableUpdateEntry,
  updateEntryControl,
} from '../../shared/scripts/browser-qa-collector.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function chromiumOrNull() {
  const modulePath = path.join(here, '../../shared/node_modules/playwright-core');
  if (!existsSync(modulePath)) return null;
  const loaded = await import(`${modulePath}/index.js`);
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium || !existsSync(chromium.executablePath())) return null;
  return chromium;
}

// `ActionButton` puts the attribute on the button; `recordEntryProps` puts it on the
// wrapper. The row's edit control is one or the other in every product.
const PAGE = `<!doctype html><meta charset="utf-8">
<style>
  .row { display: flex; justify-content: flex-end; width: 900px; }
  #form { display: none; }
  #form.open { display: block; }
</style>
<div id="surface">
  <div class="row" data-action="select" data-record-id="r1">
    <button type="button"
            data-business-action="update"
            data-business-action-label="保存修改"
            onclick="document.getElementById('form').classList.add('open')">编辑</button>
  </div>
</div>
<div id="form" data-view="EntityForm" data-mode="update">
  <input name="title"><button type="submit">保存</button>
</div>`;

// The same row with the wrapper's marker removed: the button alone carries it.
const BUTTON_ONLY_PAGE = PAGE.replace(' data-action="select" data-record-id="r1"', '');

test('a wrapper whose centre is empty space still opens its update form', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return; // no browser installed here; the source guards still ran
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const entry = page.locator('#surface').locator(UPDATE_ENTRY_SELECTOR).first();
    assert.equal(await entry.count(), 1, 'the wrapper is the entry');
    assert.equal(await entry.evaluate(el => el.tagName.toLowerCase()), 'div');

    // The regression this file exists for: clicking the entry itself is a silent no-op.
    // `justify-content: flex-end` on a 900px row puts nothing under the centre point,
    // the click dispatches on the div, and no handler runs.
    await entry.click();
    assert.equal(await page.locator('#form.open').count(), 0, 'clicking the wrapper does nothing');

    const control = await updateEntryControl(entry);
    assert.equal(await control.evaluate(el => el.tagName.toLowerCase()), 'button');
    await control.click();
    assert.equal(await page.locator('#form.open').count(), 1, 'clicking the control opens the form');
  } finally {
    await browser.close();
  }
});

test('the exercised identity is read off the button, not the wrapper around it', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const entry = page.locator('#surface').locator(UPDATE_ENTRY_SELECTOR).first();
    const control = await updateEntryControl(entry);
    const identity = await control.evaluate(element => ({
      businessLabel: element.getAttribute('data-business-action-label'),
      capability: element.getAttribute('data-business-capability')
        || element.getAttribute('data-business-action')
        || element.closest('[data-business-action]')?.getAttribute('data-business-action')
        || '',
    }));
    // `unverifiedBusinessActionTargets: <view>:update:保存修改` is keyed on exactly these
    // two. Read off the wrapper they are `null` and `''`, the verified key never matches
    // the visible one, and no edit the run can make closes the failure.
    assert.equal(identity.businessLabel, '保存修改');
    assert.equal(identity.capability, 'update');
  } finally {
    await browser.close();
  }
});

test('a button carrying the marker itself is an update entry', async () => {
  const chromium = await chromiumOrNull();
  if (!chromium) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(BUTTON_ONLY_PAGE);
    // The descendant form `[data-business-action="update"] button` cannot match this --
    // a button is not a descendant of itself -- and that alone reported
    // `missing update entry` on rows whose edit button worked under a human click.
    const entry = page.locator('#surface').locator(UPDATE_ENTRY_SELECTOR).first();
    assert.equal(await entry.count(), 1, 'the button is the entry');
    const control = await updateEntryControl(entry);
    assert.equal(await control.evaluate(el => el.tagName.toLowerCase()), 'button');
    await control.click();
    assert.equal(await page.locator('#form.open').count(), 1);
  } finally {
    await browser.close();
  }
});

test('what counts as clickable on its own', () => {
  for (const shape of [
    { tagName: 'button', role: null },
    { tagName: 'a', role: null },
    { tagName: 'select', role: null },
    { tagName: 'div', role: 'button' },
    { tagName: 'span', role: 'link' },
  ]) assert.equal(selfClickableUpdateEntry(shape), true, JSON.stringify(shape));
  for (const shape of [
    { tagName: 'div', role: null },
    { tagName: 'tr', role: null },
    { tagName: 'li', role: 'listitem' },
  ]) assert.equal(selfClickableUpdateEntry(shape), false, JSON.stringify(shape));
});
