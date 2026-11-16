// node tests/record-pdf-browser.mjs ESBUILD_ROOT PDF_DEPENDENCY_ROOT OUTPUT_DIR
// Run via real browser buttons; saves only two named, local test artifacts.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [buildRoot, pdfRoot, outputDir] = process.argv.slice(2);
if (!buildRoot || !pdfRoot || !outputDir) throw new Error('Pass ESBUILD_ROOT PDF_DEPENDENCY_ROOT OUTPUT_DIR.');
const { build } = createRequire(path.resolve(buildRoot, 'package.json'))('esbuild');
const requirePdf = createRequire(path.resolve(pdfRoot, 'package.json'));
await mkdir(outputDir, { recursive: true });
const entry = fileURLToPath(new URL('./fixtures/record-pdf-browser.ts', import.meta.url));
const server = createServer(async (request, response) => {
  try {
    if (request.method === 'POST' && /^\/artifacts\/unicode-(short|long)\.pdf$/u.test(request.url)) {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 20_000_000) throw new Error('Test artifact too large');
        chunks.push(chunk);
      }
      await writeFile(path.join(outputDir, path.basename(request.url)), Buffer.concat(chunks));
      response.writeHead(201); response.end('saved');
    } else if (request.method === 'GET' && request.url === '/fixture.js') {
      const result = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm',
        alias: { 'pdf-lib': requirePdf.resolve('pdf-lib') }, external: ['@pdf-lib/fontkit'],
      });
      response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      response.end(result.outputFiles[0].contents);
    } else if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Record PDF regression</title><style>body{font:16px system-ui;padding:24px}button{padding:12px;margin:12px}</style><h1>Record PDF regression</h1><pre>Choose a local export</pre><script type="module" src="/fixture.js"></script></html>');
    } else {
      response.writeHead(404); response.end('Not found');
    }
  } catch (error) {
    response.writeHead(500); response.end(String(error));
  }
});
server.listen(0, '127.0.0.1', () => console.log(`PDF fixture: http://127.0.0.1:${server.address().port}`));
