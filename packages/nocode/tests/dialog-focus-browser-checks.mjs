// Run through the connected in-app browser, against dialog-focus-browser.mjs.
// The fixture imports the real shared primitive, not a copy or a Radix mock.
import assert from 'node:assert/strict';

export async function checkDialogFocus(tab) {
  const results = [];
  const scenarios = [
    { name: 'controlled', close: 'button', expected: 'controlled-opener' },
    { name: 'controlled', close: 'escape', expected: 'controlled-opener' },
    { name: 'standard', alternate: true, close: 'button', expected: 'standard-opener' },
    { name: 'standard', close: 'button', expected: 'standard-opener' },
    { name: 'nonmodal', close: 'outside', expected: 'nonmodal-outside' },
    { name: 'nonmodal-trigger', close: 'outside', expected: 'nonmodal-trigger-outside' },
    { name: 'nonmodal', close: 'escape', expected: 'nonmodal-opener' },
    { name: 'outside-prevented', close: 'prevented-then-button', expected: 'outside-prevented-opener' },
    { name: 'custom', close: 'button', expected: 'custom-outside' },
    { name: 'removed', close: 'button', expected: '' },
  ];
  for (const scenario of scenarios) {
    await tab.reload();
    // Fresh page state also proves that the following locator belongs to this fixture.
    await tab.playwright.getByRole('heading', { name: 'Dialog focus regression', exact: true }).waitFor({ state: 'visible' });
    const name = scenario.name;
    await tab.playwright.getByRole('button', {
      name: `${scenario.alternate ? 'Alternate' : 'Open'} ${name}`, exact: true,
    }).click();
    const dialog = tab.playwright.getByRole('dialog', { name: `${name} dialog`, exact: true });
    await dialog.waitFor({ state: 'visible' });
    if (scenario.close === 'outside' || scenario.close === 'prevented-then-button') {
      await tab.playwright.getByRole('textbox', { name: `Outside ${name}`, exact: true }).click();
    }
    if (scenario.close === 'prevented-then-button' && !(await dialog.isVisible())) {
      throw new Error('A caller-prevented outside interaction dismissed the dialog');
    }
    if (scenario.close === 'escape') {
      await tab.playwright.getByRole('textbox', { name: `Inside ${name}`, exact: true }).press('Escape');
    } else if (scenario.close !== 'outside') {
      await tab.playwright.getByRole('button', { name: `Done ${name}`, exact: true }).click();
    }
    await dialog.waitFor({ state: 'hidden' });
    const actual = await tab.playwright.evaluate(() => document.activeElement?.id ?? '');
    results.push({ ...scenario, actual, passed: actual === scenario.expected });
  }
  assert.deepEqual(results.filter(result => !result.passed), [], 'Dialog focus regression');
  return results;
}
