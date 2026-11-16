// Lets `node --test` import the local-sqlite adapter's TypeScript directly.
//
// The adapter is the runtime half of every generated product — authorization, row scope,
// state moves, what a write actually stores — and until this file existed, **no test in
// this repo executed a line of it.** `update-field-scope`, `write-delta`,
// `create-record-id-order` and the rest all read `repository.ts` as *text* and assert
// against regular expressions, which is the pattern this repo has repeatedly paid for:
// a check that stays true while the behaviour under it changes.
//
// Two things were in the way, and neither is a code problem:
//
//   - Types. Node strips them itself since 22.18 (`process.features.typescript`), so
//     there is nothing to compile and no toolchain to install.
//   - Extensionless relative imports (`./contract-runtime`). Node's ESM resolver does not
//     guess extensions; a bundler does. Generated apps also place the template's shared
//     modules next to the adapter server, so source tests resolve that same layout.
//
// Registered per test file rather than globally, because a hook is a property of the
// process and a test that needs one should say so where it is read.
import path from 'node:path';

const adapterShared = new URL('../../shared/ProviderAdapters/local-sqlite/shared/', import.meta.url);
const templateShared = new URL('../templates/web-db-user/shared/', import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    // Only a relative specifier with no extension, and only after the ordinary resolution
    // has already declined: a bare package that is genuinely missing must still fail as
    // itself rather than as a confusing `.ts` not found.
    if (specifier.startsWith('.') && path.extname(specifier) === '') {
      const source = new URL(`${specifier}.ts`, context.parentURL);
      if (error.code === 'ERR_MODULE_NOT_FOUND' && source.href.startsWith(adapterShared.href)) {
        return nextResolve(new URL(source.href.slice(adapterShared.href.length), templateShared).href, context);
      }
      return nextResolve(`${specifier}.ts`, context);
    }
    throw error;
  }
}
