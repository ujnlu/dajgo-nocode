// Materializing the primitives the product imports.
//
// This is the step forge was missing, and its absence made the whole design a lie.
// The brief advertises 53 primitives importable from `@/components/ui/<name>`, and a
// scaffolded app contained four of them -- `create-vite-app` prunes template modules
// nothing imports, and the compiler-led pipeline puts them back inside
// `complete-batch`, which forge deleted along with the rest of the batch machinery.
//
// So every import the brief recommended failed to resolve, and the only way for a
// model to produce something that compiles was to hand-roll every surface from raw
// JSX. The recorded symptom is a memorial page built entirely from `<section
// className="hero">` and a hand-written `<form className="search-box">` -- not a
// model ignoring the library, a model that could not reach it.
//
// The fix follows the imports rather than guessing ahead of them: write the import
// you want, run this, and the module arrives. It is run once by `scaffold` for the
// open shell's own imports and again by the author for theirs.
//
// The 230 business components this file used to install are gone. Every recorded
// defect in that layer was one shape -- a card naming a binding it did not fully
// describe: first untyped, then one name with two incompatible shapes, then a type
// that stopped at the inheritance boundary -- and the shared props contract they all
// extended (`fields`, `labels`, `permissions`, `state`) is now the `@/business`
// layer, which binds to the server instead of to a prop.

import path from 'node:path';
import { assetPaths, forgeTemplatesRoot, FORGE_TEMPLATE } from './lib/assets.mjs';

export async function installComponents(appRoot) {
  const { scripts } = await assetPaths();
  const { materializeBaseUi } = await import(path.join(scripts, 'component-materialization.mjs'));

  // Primitives only. The business-component closure this used to walk came back with
  // the triaged 81 and went again with them: those components take `fields`, `labels`,
  // `permissions` and `state` as props, and `@/business` already answers the same
  // questions from the server. Materializing both would put a second, drift-prone
  // source of an actor's rights inside the app.
  //
  // Follows the imports of the product and of anything the business layer reaches
  // for. Run unconditionally: `@/components/ui/*` is the common case from the first
  // authored line, and `@/business` itself pulls in a handful.
  const ui = await materializeBaseUi({
    appRoot,
    templateRoot: path.join(forgeTemplatesRoot(), FORGE_TEMPLATE),
  });

  // Whether `node_modules` is already there, reported rather than assumed. This result
  // is the last thing read before the typecheck, and it used to say only that ten UI
  // files had been copied -- so a run that had no other signal reached for
  // `npm install && npm run check && npm run build` next. `scaffold` installs the
  // dependencies, so that install was a no-op, and it was a no-op that took longer
  // than the harness's shell limit: two of them timed out at 120s each before the run
  // thought to test for the directory, found it, and went straight to `check`. Four
  // minutes of wall clock to reinstall what was already on disk.
  const { access } = await import('node:fs/promises');
  const dependencies = await access(path.join(appRoot, 'node_modules'))
    .then(() => 'installed')
    .catch(() => 'missing');

  return {
    baseUiFiles: ui.copied?.length ?? 0,
    // Reported so a run can see the library actually arrived rather than assuming it.
    installedInto: 'client/src/components/ui',
    dependencies,
    next: dependencies === 'installed'
      ? '`scaffold` already installed the dependencies — do not run `npm install`, it is '
        + 'not a step in this flow and takes longer than most harness shell limits. '
        + 'Go straight to `forge verify <root> --static`.'
      : 'Dependencies are missing, which means `scaffold` did not finish. Rerun '
        + '`forge scaffold <root>` rather than installing them by hand.',
  };
}

// Adding a runtime package the pages need.
//
// `installComponents` copies files out of the template; it has never added an npm
// dependency, and nothing else did either -- so a page that needs `xlsx` for an export
// or `qrcode` for a code had no supported path. A recorded run reached for raw pnpm and
// two things went wrong at once. The install landed a `node_modules`, a `package.json`
// and a `pnpm-lock.yaml` at the *workspace* root rather than in the app, and the run's
// next move was to `mv` all three into `/tmp` -- a blocked command, and the right
// instinct. And the app pins `packageManager` to a pnpm version corepack refuses to
// switch to, so a bare `pnpm add` fails on a version check that says nothing about the
// package being added.
//
// Both are avoided by doing it where the app is and falling back the way `scaffold`
// already does: same two managers, same order, same reason.
export async function installPackages(appRoot, names) {
  const { readFile } = await import('node:fs/promises');
  const wanted = [...new Set(names.map(String).filter(Boolean))];
  if (wanted.length === 0) {
    throw new Error('install --package needs at least one package name');
  }
  for (const name of wanted) {
    // One exact official SheetJS release, not a general URL installation bypass.
    const officialXlsx = name === 'xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
    if (!officialXlsx && !/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:@[\w.^~><=|\s*-]+)?$/iu.test(name)) {
      throw new Error(`INSTALL_PACKAGE_INVALID: ${JSON.stringify(name)} is not a package name`);
    }
  }
  const packageJson = path.join(appRoot, 'package.json');
  const before = JSON.parse(await readFile(packageJson, 'utf8'));

  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  // `COREPACK_ENABLE_STRICT=0`, because the app pins `packageManager` to a pnpm
  // version corepack refuses to switch to and the check refuses the install outright:
  // `This project is configured to use 10.4.1 of pnpm. Your current pnpm is v11.22.0`.
  // With the variable set, corepack switches to the pinned version and installs. Two
  // other spellings were tried first and neither works: `--pm-on-fail=ignore` is not
  // an option this pnpm knows, and npm cannot install into this template at all --
  // `EUNSUPPORTEDPROTOCOL: Unsupported URL Type "workspace:"`. So npm is kept only for
  // the one case it is for, pnpm being absent entirely.
  const env = { ...process.env, COREPACK_ENABLE_STRICT: '0' };
  const attempts = [];
  for (const [manager, argv] of [
    ['pnpm', ['add', ...wanted]],
    ['npm', ['install', '--legacy-peer-deps', '--no-audit', '--no-fund', ...wanted]],
  ]) {
    try {
      // `cwd`, not `--dir`: pnpm resolves its workspace from the working directory, and
      // running it from above the app is how the lockfile ends up beside the project
      // instead of inside it.
      await run(manager, argv, { cwd: appRoot, env, maxBuffer: 64 * 1024 * 1024 });
      // 两份锁文件要一起走。
      //
      // `pnpm add` 只写 `pnpm-lock.yaml`,而这套模板同时交付一份 `package-lock.json` ——
      // 交付说明把 `npm ci` 印成第二条启动路径。装完一个能力包之后那份 npm 锁就过期了,
      // 于是**每一个选中了能力包的产品**在干净环境里都是:
      //   npm error `npm ci` can only install packages when your package.json and
      //   package-lock.json are in sync. Missing: xlsx@0.20.3 from lock file
      // 实测(号码生成产品,`export.xlsx`):照交付说明在干净目录 `npm ci`,直接失败;
      // 而评分标准里「干净环境复现、依赖声明完整」是一条带权判据。
      //
      // `--package-lock-only` 只解析并重写锁,不下载、不建 `node_modules`:实测 2 秒。
      // 失败不阻断安装本身 —— 包已经装好了,少一份同步的 npm 锁不该把这一步判成没做成。
      const lockSynced = manager === 'pnpm'
        ? await run('npm', ['install', '--package-lock-only', '--legacy-peer-deps', '--no-audit', '--no-fund'],
          { cwd: appRoot, env, maxBuffer: 64 * 1024 * 1024 })
          .then(() => true).catch(() => false)
        : true;
      const after = JSON.parse(await readFile(packageJson, 'utf8'));
      return {
        status: 'ok',
        manager,
        ...(lockSynced ? {} : { WARNING_NPM_LOCK: 'package-lock.json could not be refreshed; `npm ci` will refuse this app until it is' }),
        added: Object.fromEntries(wanted.map(name => {
          const key = name.split('@').filter(Boolean)[0].replace(/^/u, name.startsWith('@') ? '@' : '');
          return [key, after.dependencies?.[key] ?? after.devDependencies?.[key] ?? null];
        })),
        ...(JSON.stringify(before.dependencies) === JSON.stringify(after.dependencies)
          ? { WARNING: 'package.json dependencies did not change; the package may already be there' }
          : {}),
      };
    } catch (error) {
      const detail = String(error?.stderr ?? error?.message ?? error);
      attempts.push({ manager, detail: detail.slice(0, 300) });
      // Only when pnpm is missing. A pnpm that ran and refused has a real reason, and
      // npm's answer to this template is an unrelated `workspace:` error that buries it.
      if (/ENOENT|not found/u.test(detail) && manager === 'pnpm') continue;
      break;
    }
  }
  return {
    status: 'blocked',
    code: 'INSTALL_PACKAGE_FAILED',
    attempts,
    fix: `Run it by hand in the app root: cd ${appRoot} && pnpm add ${wanted.join(' ')}`,
  };
}
