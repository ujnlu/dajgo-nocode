// Start with: node tests/dialog-focus-browser.mjs /path/to/generated-app
// Uses the generated app's installed dependencies; adds no Skill runtime dependency.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forgeRoot } from '../scripts/lib/assets.mjs';

if (!process.argv[2]) throw new Error('Pass a generated app with installed dependencies.');
const app = path.resolve(process.argv[2]);
const requireApp = createRequire(path.join(app, 'package.json'));
const { build } = requireApp('esbuild');
const forge = await forgeRoot();
const client = path.join(forge, 'templates/web-db-user/client/src');
const entry = fileURLToPath(new URL('./fixtures/dialog-focus.tsx', import.meta.url));
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Dialog focus regression</title><style>
body {font:16px system-ui; padding:24px} section {border-top:1px solid #ccc;padding:8px}
button,input {font:inherit;margin:8px;padding:8px} label {display:inline-block}
[data-slot="dialog-overlay"] {position:fixed;inset:0;background:#0006}
[data-slot="dialog-content"] {position:fixed;right:16px;top:16px;width:420px;
background:white;border:1px solid #555;padding:32px;z-index:10}
[data-slot="dialog-close"] {position:absolute;right:4px;top:4px}
.sr-only {position:absolute;clip:rect(0,0,0,0);width:1px;height:1px;overflow:hidden}
</style><div id="root"></div><script type="module" src="/fixture.js"></script></html>`;
const server = createServer(async (request, response) => {
  if (request.url !== '/fixture.js') {
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end(html);
    return;
  }
  try {
    const result = await build({
      entryPoints: [entry], bundle: true, write: false, format: 'esm', jsx: 'automatic',
      nodePaths: [path.join(app, 'node_modules')],
      alias: {
        'dialog-under-test': path.join(client, 'components/ui/dialog.tsx'),
        '@/lib/utils': path.join(client, 'lib/utils.ts'),
        '@/contract': path.join(app, 'client/src/contract.ts'),
      },
    });
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    response.end(result.outputFiles[0].contents);
  } catch (error) {
    response.writeHead(500);
    response.end(String(error));
  }
});
server.listen(0, '127.0.0.1', () => {
  console.log(`Dialog fixture: http://127.0.0.1:${server.address().port}`);
});
