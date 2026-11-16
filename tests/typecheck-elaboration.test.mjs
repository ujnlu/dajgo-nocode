import assert from 'node:assert/strict';
import test from 'node:test';

import {
  collapseQuotedTypes,
  conciseError,
  typeErrorDiagnostics,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// Verbatim tsc output from a reproduced release failure. The header states the rule;
// the indented line under it is the only place the missing property is named, and the
// recorded run received the header alone and had to guess.
const TSC_OUTPUT = [
  'client/src/views/families/index.ts(30,3): error TS2322: Type \'{ readonly id: "contract-audit-1"; readonly name: "今晚菜单"; readonly pageJob: "循着开席时刻，浏览苔庭今晚的风味与菜品"; readonly topology: "以用餐时刻为线索，串联冷菜、热菜与餐末甜点"; readonly responsiveTransformation: "桌面呈现舒展的品味路径，移动端按开席顺序纵向阅读"; readonly industrySignature: "苔庭 · 今晚风味"; readonly viewIds: readonly [...]; readonly semanticVariants: readonly ...\' is not assignable to type \'PageFamilyPresentation | null\'.',
  '  Property \'presentation\' is missing in type \'{ readonly id: "contract-audit-1"; readonly name: "今晚菜单"; readonly pageJob: "循着开席时刻，浏览苔庭今晚的风味与菜品"; readonly topology: "以用餐时刻为线索，串联冷菜、热菜与餐末甜点"; readonly responsiveTransformation: "桌面呈现舒展的品味路径，移动端按开席顺序纵向阅读"; readonly industrySignature: "苔庭 · 今晚风味"; readonly viewIds: readonly [...]; readonly semanticVariants: readonly ...\' but required in type \'PageFamilyPresentation\'.',
].join('\n');

test('a type error keeps the line that names the property', () => {
  const message = conciseError(new Error(TSC_OUTPUT));

  assert.match(message, /error TS2322/u);
  assert.match(message, /Property 'presentation' is missing/u);
  assert.match(message, /required in type 'PageFamilyPresentation'/u);
  assert.match(message, /client\/src\/views\/families\/index\.ts\(30,3\)/u);
});

test('the reprinted type dump is collapsed so the property survives the cap', () => {
  const message = conciseError(new Error(TSC_OUTPUT));

  assert.ok(message.length < TSC_OUTPUT.length, 'the quoted literal types must shrink');
  assert.match(message, /…/u);
  assert.ok(
    message.indexOf("Property 'presentation'") < 2_400,
    'the payload must land inside the diagnostic budget',
  );
});

test('a short quoted type is left exactly as tsc wrote it', () => {
  assert.equal(
    collapseQuotedTypes("Type 'string' is not assignable to type 'number'."),
    "Type 'string' is not assignable to type 'number'.",
  );
});

test('every error keeps its own elaboration, not the previous one', () => {
  const diagnostics = typeErrorDiagnostics([
    "a.ts(1,1): error TS2322: Type 'A' is not assignable to type 'B'.",
    "  Property 'first' is missing in type 'A'.",
    "b.ts(2,2): error TS2345: Argument of type 'C' is not assignable.",
    "  Property 'second' is missing in type 'C'.",
  ].join('\n'));

  assert.equal(diagnostics.length, 2);
  assert.match(diagnostics[0], /a\.ts.*\n\s+Property 'first'/su);
  assert.match(diagnostics[1], /b\.ts.*\n\s+Property 'second'/su);
});

test('an error tsc did not elaborate keeps its single line', () => {
  const diagnostics = typeErrorDiagnostics(
    "a.ts(1,1): error TS2304: Cannot find name 'foo'.",
  );

  assert.deepEqual(diagnostics, ["a.ts(1,1): error TS2304: Cannot find name 'foo'."]);
});

test('package manager banner lines never become elaborations', () => {
  const diagnostics = typeErrorDiagnostics([
    '> app@1.0.0 typecheck',
    '> tsc --noEmit',
    "a.ts(1,1): error TS2322: Type 'A' is not assignable to type 'B'.",
    "  Property 'first' is missing in type 'A'.",
  ].join('\n'));

  assert.equal(diagnostics.length, 1);
  assert.ok(!diagnostics[0].includes('tsc --noEmit'));
});

// Recorded failure, build 1.64.0+ba8b7920820c: nine type errors across four family
// slices, and the report attached `Type 'FormField' is not assignable to type
// 'CoreEditableFieldDefinition'.` to every one of them -- including the two about a
// radius literal. `find` over the whole remainder of the output does not stop at the
// next error, so an error tsc did not elaborate borrowed one from further down. The
// repair instruction then groups by failure fingerprint, so one stray elaboration
// makes four unrelated root causes look like one.
test('an unelaborated error does not borrow an elaboration from further down', () => {
  const diagnostics = typeErrorDiagnostics([
    "a.tsx(205,13): error TS2322: Type '\"soft\"' is not assignable to type '\"none\" | \"large\"'.",
    "b.tsx(109,13): error TS2353: 'id' does not exist in type 'BusinessActions'.",
    "c.tsx(196,11): error TS2322: Type 'FormField[]' is not assignable to type 'CoreEditableFieldDefinition[]'.",
    "  Type 'FormField' is not assignable to type 'CoreEditableFieldDefinition'.",
  ].join('\n'));

  assert.equal(diagnostics.length, 3);
  assert.ok(!diagnostics[0].includes('FormField'), 'the radius error is not about FormField');
  assert.ok(!diagnostics[1].includes('FormField'));
  assert.match(diagnostics[2], /FormField' is not assignable/u);
});

// tsc nests the explanation: the top line restates the header and the member that
// actually disagrees is at the bottom. Keeping the top one answers "some type is not
// assignable to some other type" twice.
test('a nested elaboration keeps the member and the value, not the restatement', () => {
  const diagnostics = typeErrorDiagnostics([
    "c.tsx(196,11): error TS2322: Type 'FormField[]' is not assignable to type 'readonly CoreEditableFieldDefinition[]'.",
    "  Type 'FormField' is not assignable to type 'CoreEditableFieldDefinition'.",
    "    Types of property 'type' are incompatible.",
    "      Type 'string' is not assignable to type '\"string\" | \"number\" | \"boolean\" | undefined'.",
  ].join('\n'));

  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], /Types of property 'type' are incompatible/u);
  assert.match(diagnostics[0], /Type 'string' is not assignable/u);
});
