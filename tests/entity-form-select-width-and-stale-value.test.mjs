import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const ENTITY_FORM = new URL(
  '../packages/forge/templates/web-db-user/client/src/components/structures/entity-form.tsx',
  import.meta.url,
);

// `SelectTrigger`'s own primitive className is `w-fit` (`components/ui/select.tsx`),
// while `Input`'s is `w-full` (`components/ui/input.tsx`) -- a real inconsistency
// between two primitives from the same shadcn source. `EntityForm` composes both into
// one uniform field list and never overrode the Select's width, so every option or
// relation field in every generated app's create/update dialogs rendered narrower than
// its neighboring Input/Textarea fields -- collapsing to just its chevron icon when the
// current value also has nowhere to show (see the stale-value case below), which is
// what a delivered product's screenshot showed: three Select fields shrunk to an arrow
// with no visible text, beside normal-width fields showing real labels.
test('every Select field gets an explicit width instead of relying on SelectTrigger\'s own w-fit default', async () => {
  const source = await readFile(ENTITY_FORM, 'utf8');
  const triggers = source.match(/<SelectTrigger\b[^>]*>/gu) ?? [];
  assert.ok(triggers.length >= 2, 'expected both the option-Select and relation-Select branches');
  // 判据是「这个触发器有没有一个显式宽度」,不是「它是不是逐字写着 `className="w-full"`」。
  // 后来这两处为了 `aria-invalid` 的描边改成了 `className={cn('w-full', invalidControl)}` ——
  // 同一个不变式,另一种拼法,而按拼法数会得到 0 并报「一个都没有」,红在一个已经满足的要求上。
  for (const trigger of triggers) {
    assert.match(trigger, /(?<![-\w])w-full(?![-\w])/u,
      'every SelectTrigger must carry an explicit width');
  }
});

// Radix's controlled `Select` renders neither the current value nor the placeholder
// when `value` does not match any of its own `SelectItem`s -- a blank trigger, not a
// visible fallback. A stale value (the linked record was renamed, reassigned, or
// removed since this value was set; an option was renamed) is a real, ordinary case in
// a generated app with seeded fixture data, not a corrupt-state crash, so it must fall
// back to `''` and let the placeholder show -- the same as no value ever having been set.
test('a value not present in the rendered options falls back to empty (placeholder shows), for both Select branches', async () => {
  const source = await readFile(ENTITY_FORM, 'utf8');
  assert.match(
    source,
    /value=\{value !== undefined && options\.includes\(String\(value\)\) \? String\(value\) : ''\}/u,
    'the option-Select branch must validate value against options before passing it through',
  );
  assert.match(
    source,
    /value=\{value !== undefined && relations\.some\(option => option\.id === String\(value\)\) \? String\(value\) : ''\}/u,
    'the relation-Select branch must validate value against relations before passing it through',
  );
});

// The old, unconditional `value === undefined ? '' : String(value)` pattern is exactly
// what let a stale value straight through to Radix -- if it is still present on either
// Select branch, the fallback above was only added and never actually wired to replace it.
test('neither Select branch still uses the old unconditional value passthrough', async () => {
  const source = await readFile(ENTITY_FORM, 'utf8');
  const selectBlock = source.slice(
    source.indexOf('{options.length > 0 ? ('),
    source.indexOf("type === 'boolean' ?"),
  );
  assert.doesNotMatch(selectBlock, /value=\{value === undefined \? '' : String\(value\)\}/u);
});
