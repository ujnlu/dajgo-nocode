import assert from 'node:assert/strict';
import test from 'node:test';
import {
  codedWorkflowGateFailure,
  compactWorkflowCommandResult,
  conciseError,
  diagnostic,
  diagnostics,
  productSliceTooLargeError,
} from '../packages/shared/scripts/manus-app-workflow.mjs';
import { familySourceMarkers } from '../packages/shared/scripts/generation-governance.mjs';

const PNPM_VITE_FAILURE = [
  '> digital-memorial-portal-toc@1.0.0 build /Users/x/generated-toc',
  '> node .manus/quality/verify-generated-app.mjs . && vite build && esbuild server/_core/index.ts --platform=node --packages=external --bundle --format=esm --outdir=dist',
  '{"status":"skipped","reason":"workflow-finalize"}',
  'vite v7.1.9 building for production...',
  '✓ 120 modules transformed.',
  'error during build:',
  '[vite]: Rollup failed to resolve import "@/pages/MemorialHome" from "client/src/App.tsx".',
  'This is most likely unintended because it can break your application at runtime.',
  'Command failed: pnpm run build',
].join('\n');

test('a coded gate error becomes a structured failed result', () => {
  const result = codedWorkflowGateFailure(
    'complete-batch',
    new Error(
      'PAGE_FAMILY_SOURCE_INVALID: client/src/pages/Home.tsx lost its family marker; restore "family:portal-home"',
    ),
  );

  assert.equal(result.status, 'failed');
  assert.equal(result.phase, 'complete-batch');
  assert.equal(result.code, 'PAGE_FAMILY_SOURCE_INVALID');
  assert.match(result.errors[0], /lost its family marker/u);
  assert.equal(result.nextAction, 'repair-gate-failure-and-rerun');
  assert.ok(result.instruction.length > 0);
});

test('failed results keep their producer-authored diagnostics through compaction', () => {
  const printed = compactWorkflowCommandResult('context-brief', {
    schemaVersion: 1,
    status: 'failed',
    category: 'build',
    diagnostics: [{ code: 'BUILD_FAILED', category: 'build', message: 'tsc exited with 2' }],
    failureFingerprint: 'abc123',
    repairInstruction: 'Aggregate all diagnostics for this fingerprint before writing.',
    nextAction: 'repair-reported-slice-then-check',
    nextCommand: 'node manus-app-workflow.mjs check build ./generated-app',
  });

  assert.equal(printed.status, 'failed');
  assert.equal(printed.diagnostics[0].code, 'BUILD_FAILED');
  assert.ok(printed.repairInstruction.length > 0);
  assert.ok(printed.nextCommand.length > 0);
  assert.equal(printed.nextAction, 'repair-reported-slice-then-check');
});

test('a vite build failure keeps the actual cause, not the pnpm banner', () => {
  const message = conciseError(new Error(PNPM_VITE_FAILURE));
  assert.match(message, /Rollup failed to resolve import "@\/pages\/MemorialHome"/u);
  assert.doesNotMatch(message, /digital-memorial-portal-toc@1\.0\.0/u);
});

test('build diagnostics never attribute files from echoed command lines', () => {
  const result = diagnostic('build', new Error(PNPM_VITE_FAILURE));
  assert.equal(result.file, 'client/src/App.tsx');
  assert.notEqual(result.file, 'server/_core/index.ts');
  assert.equal(result.category, 'build');
});

const GENERATED_VERIFY_CRASH = [
  'Command failed: node /Users/x/generated-toc/.manus/quality/verify-generated-app.mjs /Users/x/generated-toc',
  'file:///Users/x/generated-toc/.manus/quality/verify-generated-app.mjs:1862',
  '    throw new Error(`Generated app final verification failed:\\n- ${gateFailures.join("\\n- ")}`);',
  '          ^',
  'Error: Generated app final verification failed:',
  '- implementation: Implementation contract anchor 悼念留言墙 for navigation:digital-memorial-portal-comments is missing on client',
  '- visual: Visual adoption is pending or stale: Missing visual adoption evidence; Missing visual adoption evidence kinds',
  '- interaction: Generated app contains non-functional controls:',
  'Inert button in client/src/pages/Home.tsx: <button data-business-action="search-memorial">',
  'Inert button in client/src/pages/Home.tsx: <button data-business-action="share-whatsapp">',
  'Contract leaf navigation must expose data-view-target controls and rendered data-view-id destinations; module or capability directories cannot replace leaf business Views',
  '- pre-browser-interaction: PRE_BROWSER_INTERACTION_GAP:',
  'missing create interaction wiring before browser QA',
  'missing detail interaction wiring before browser QA',
  '    at verifyGeneratedApp (file:///Users/x/generated-toc/.manus/quality/verify-generated-app.mjs:1862:11)',
  '    at async main (file:///Users/x/generated-toc/.manus/quality/verify-generated-app.mjs:1893:23)',
  'Node.js v25.9.0',
].join('\n');

test('multi-line gate failures keep detail lines and file attribution', () => {
  const results = diagnostics('verify', new Error(GENERATED_VERIFY_CRASH));

  assert.deepEqual(
    results.map(item => item.category),
    ['implementation', 'visual', 'interaction', 'pre-browser-interaction'],
  );
  assert.match(results[0].message, /悼念留言墙/u);
  const interaction = results[2];
  assert.match(interaction.message, /Inert button in client\/src\/pages\/Home\.tsx/u);
  assert.match(interaction.message, /data-view-target/u);
  assert.equal(interaction.file, 'client/src/pages/Home.tsx');
  assert.equal(results[3].code, 'PRE_BROWSER_INTERACTION_GAP');
  assert.match(results[3].message, /missing create interaction wiring/u);
  assert.match(results[3].message, /missing detail interaction wiring/u);
  for (const item of results) {
    assert.doesNotMatch(item.message, /verify-generated-app\.mjs|Node\.js v|throw new Error/u);
  }
});

test('a natural view-id mention satisfies the family marker gate', () => {
  const family = {
    id: 'family-digital-memorial-portal-photos',
    renderKey: 'family:digital-memorial-portal-photos',
  };
  const markers = familySourceMarkers(family);

  assert.ok(markers.includes('digital-memorial-portal-photos'));
  const source = '<section data-view="digital-memorial-portal-photos">…</section>';
  assert.ok(markers.some(marker => source.includes(marker)));

  const unmarked = 'export default function Home() { return null; }';
  assert.equal(markers.some(marker => unmarked.includes(marker)), false);
});

test('errors without a code prefix keep crashing as real bugs', () => {
  assert.throws(
    () => codedWorkflowGateFailure('complete-batch', new TypeError('x is not a function')),
    TypeError,
  );
  assert.throws(
    () => codedWorkflowGateFailure('preflight', new Error('Unsupported template: nope')),
    /Unsupported template/u,
  );
});

test('an oversized product slice names the full split-and-repoint repair', () => {
  const result = codedWorkflowGateFailure(
    'next-batch',
    productSliceTooLargeError('client/src/pages/Home.tsx', 26704),
  );

  assert.equal(result.code, 'PRODUCT_SLICE_TOO_LARGE');
  const message = result.errors[0];
  assert.match(message, /26704 bytes/u);
  assert.match(message, /16384 bytes/u);
  assert.match(message, /implementationPath in industry\/page-family-plan\.json/u);
  assert.match(message, /renderKey \(or family id\)/u);
  assert.match(message, /every family that shares the oversized file/u);
  assert.match(message, /stub file for families whose Views are not yet implemented/u);
  assert.match(message, /thin shell/u);
  assert.match(message, /rerun the same command/u);
});

// `查看 {record.name} 的详情` used to stitch into `查看 的详情`: a label no control
// carries and no test can name, demanded as click-result evidence on every rerun.
test('an interpolated button label is read from the declared label, not stitched', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(
    new URL('../packages/shared/scripts/verify-generated-app.mjs', import.meta.url),
    'utf8',
  );

  assert.match(source, /data-business-action-label/u);
  assert.doesNotMatch(
    source,
    /\.replace\(\/\\\{\[\\s\\S\]\*\?\\\}\/gu, ' '\)/u,
    'the stitching replace is gone',
  );
});

const TSC_FAILURE = [
  '> digital-memorial-portal-toc@1.0.0 check /Users/x/generated-toc',
  '> tsc --noEmit',
  "client/src/pages/Home.tsx(33,27): error TS2304: Cannot find name 'useState'.",
  "client/src/pages/families/family-memorial.tsx(58,11): error TS2741: Property 'fieldDefinitions' is missing in type '{ records: BusinessRecord[]; }' but required in type 'EntityDetailProps'.",
  'ELIFECYCLE  Command failed with exit code 2.',
].join('\n');

// vite build never typechecks, so both of these reached the browser as console errors
// after a ~100s QA run; tsc answers them in seconds — but only if the diagnostic keeps
// the type errors instead of the package-manager banner.
test('a typecheck failure keeps the type errors and their files', () => {
  const message = conciseError(new Error(TSC_FAILURE));
  assert.match(message, /Cannot find name 'useState'/u);
  assert.match(message, /fieldDefinitions/u);
  assert.doesNotMatch(message, /digital-memorial-portal-toc@1\.0\.0/u);
  assert.doesNotMatch(message, /ELIFECYCLE/u);

  const result = diagnostic('typecheck', new Error(TSC_FAILURE));
  assert.equal(result.category, 'typecheck');
  assert.equal(result.file, 'client/src/pages/Home.tsx');
  assert.match(result.code, /^TS\d+$/u);
});
