import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// The compiled operational shell renders its navigation buttons as
// `<span>{label}</span><span aria-hidden="true">{index}</span>`. The collector read
// raw textContent, so the audit reported a business action named "新增逝者02" — a
// label no contract declares and no flow can verify. Home.tsx is compiler-owned and
// absent from allowedWrites, so the model could only fix it by writing outside its
// lease. The compiler already followed ARIA; the collector did not.

const COLLECTOR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/scripts/browser-qa-collector.mjs',
);

// Mirrors the in-page helper, which cannot be imported: it is serialized into the
// browser context. Kept in step by the source assertions below.
function visibleLabelText(node) {
  const clone = node.cloneNode(true);
  for (const hidden of clone.querySelectorAll('[aria-hidden="true"], [hidden]')) hidden.remove();
  return clone.textContent || '';
}

function fakeButton(parts) {
  const children = parts.map(part => ({
    text: part.text,
    hidden: Boolean(part.hidden),
    cloneNode() {
      return { ...this, cloneNode: this.cloneNode, querySelectorAll: () => [] };
    },
  }));
  const node = {
    children,
    cloneNode() {
      const copy = children.map(child => ({ ...child }));
      return {
        querySelectorAll: () => copy.filter(child => child.hidden),
        get textContent() {
          return copy.filter(child => !child.removed).map(child => child.text).join('');
        },
      };
    },
  };
  // remove() marks the child so textContent skips it, mirroring DOM removal.
  const original = node.cloneNode;
  node.cloneNode = () => {
    const copy = children.map(child => ({ ...child }));
    return {
      querySelectorAll: () => copy.filter(child => child.hidden).map(child => ({
        remove() {
          child.removed = true;
        },
      })),
      get textContent() {
        return copy.filter(child => !child.removed).map(child => child.text).join('');
      },
    };
  };
  void original;
  return node;
}

test('a decorative counter inside a button is not part of its label', () => {
  const button = fakeButton([
    { text: '新增逝者' },
    { text: '02', hidden: true },
  ]);

  assert.equal(visibleLabelText(button), '新增逝者');
});

test('ordinary label text is unaffected', () => {
  assert.equal(visibleLabelText(fakeButton([{ text: '新建记录' }])), '新建记录');
});

test('the collector derives labels from visible text, never raw textContent', async () => {
  const source = await readFile(COLLECTOR, 'utf8');

  // Both accessibleText implementations must go through the helper.
  assert.equal((source.match(/visibleLabelText\(/gu) ?? []).length >= 2, true);
  assert.doesNotMatch(source, /\n\s+element\.textContent,\n\s+\]\.find/u);
  assert.doesNotMatch(source, /\n\s+item\.textContent,\n\s+\]\.find/u);
});
