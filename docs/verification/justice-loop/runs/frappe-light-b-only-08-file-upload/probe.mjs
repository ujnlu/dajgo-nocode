import { chromium } from '/home/ubuntu/lhs/dajago/dajgo-app-template/assets/manus-web-dev/node_modules/playwright-core/index.mjs';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const BASE = process.env.URL ?? 'http://127.0.0.1:4322';
const APP = '/home/ubuntu/lhs/dajago/justice-apps/jt-fileupload/app/generated-app';
const CHROME = process.env.CHROME;
const results = []; const say = (ok, name, detail='') => { results.push({ok,name,detail}); console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+detail:''}`); };
const stamp = Date.now().toString(36);
const fileName = `probe-notes-${stamp}.md`;
const tmp = path.join('/tmp', fileName);
writeFileSync(tmp, Array.from({length: 6}, (_, i) => `# 第 ${i+1} 段\n\n` + '这是一段用于摄入测试的中文文本。'.repeat(30)).join('\n\n'));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text()); });
const wait = ms => new Promise(r => setTimeout(r, ms));
try {
  // 1 login → /dashboard
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=identifier]', 'eval.role1@example.test');
  await page.fill('input[name=passcode]', 'EvalOnly!2026');
  await page.click('button[type=submit]');
  await page.waitForURL(u => !String(u).includes('/login'), { timeout: 15000 }).catch(()=>{});
  await wait(2500);
  say(page.url().includes('/dashboard'), 'eval account signs in and lands on /dashboard', page.url());
  // 2 upload a real file
  await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' }); await wait(800);
  const form = page.locator('[data-view="EntityForm"]');
  say(await form.count() > 0, 'upload form renders at /upload');
  const fileInput = page.locator('input[type=file]').first();
  const attrs = await fileInput.evaluate(el => ({ multiple: el.hasAttribute('multiple'), dir: el.hasAttribute('webkitdirectory'), accept: el.getAttribute('accept') })).catch(()=>null);
  say(!!attrs, 'a file picker exists on the upload form', JSON.stringify(attrs));
  say(!!attrs?.multiple, 'picker accepts several files at once (multiple)', JSON.stringify(attrs));
  say(await page.locator('input[data-qa-field="content-folder"]').evaluate(el => el.hasAttribute('webkitdirectory')).catch(()=>false), 'a second picker takes a folder (webkitdirectory)');
  await page.fill('input[name=fileName]', fileName).catch(()=>{});
  await fileInput.setInputFiles(tmp);
  await wait(1200);
  await page.click('[data-action-intent="save"]');
  await wait(2500);
  const toasts = (await page.locator('[role=status], [role=alert], [data-sonner-toast]').allTextContents().catch(()=>[])).join(' | ');
  say(!/必填|失败|错误/u.test(toasts), 'save did not surface an error', toasts.slice(0,160));
  // 3 list shows stored path + chunks
  await page.goto(`${BASE}/files`, { waitUntil: 'networkidle' }); await wait(1200);
  const listText = (await page.textContent('main')).replace(/\s+/g,' ');
  say(listText.includes(`data/uploads/${fileName}`), 'file list shows the storage path data/uploads/<name>', listText.slice(0,200));
  say(listText.includes('已摄入'), 'uploaded record is marked 已摄入');
  const onDisk = path.join(APP, 'data/uploads', fileName);
  say(existsSync(onDisk) && statSync(onDisk).size > 1000, 'the bytes really landed in data/uploads/ on the server', existsSync(onDisk) ? `${statSync(onDisk).size} bytes` : 'missing');
  // 4 upload same name again → suffix
  await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' }); await wait(800);
  await page.fill('input[name=fileName]', fileName).catch(()=>{});
  await page.locator('input[type=file]').first().setInputFiles(tmp); await wait(1200);
  await page.click('[data-action-intent="save"]'); await wait(1500);
  if (await page.locator('[data-confirm-accept]').count()) { await page.click('[data-confirm-accept]'); await wait(2000); }
  await page.goto(`${BASE}/files`, { waitUntil: 'networkidle' }); await wait(1200);
  const listText2 = (await page.textContent('main')).replace(/\s+/g,' ');
  const suffixed = fileName.replace(/\.md$/u, '-1.md');
  say(listText2.includes(`data/uploads/${suffixed}`), 'second upload of the same name gets a numeric suffix', suffixed);
  // 5 chunks
  await page.goto(`${BASE}/chunks`, { waitUntil: 'networkidle' }); await wait(1200);
  const chunkText = (await page.textContent('main')).replace(/\s+/g,' ');
  say(chunkText.includes(`${fileName}#1`) && chunkText.includes(`${fileName}#2`), 'ingest produced chunks visible in 摄入切块', chunkText.slice(0,160));
  // 5b multi-file upload: three files at once → three records, three files on disk
  const multi = ['alpha','beta','gamma'].map(n => { const p = path.join('/tmp', `multi-${stamp}-${n}.txt`); writeFileSync(p, `${n} 文件内容\n`.repeat(40)); return p; });
  await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' }); await wait(800);
  const picker = page.locator('input[type=file]').first();
  const attrs2 = await picker.evaluate(el => ({ multiple: el.hasAttribute('multiple') }));
  say(attrs2.multiple, 'picker now accepts several files (multiple)', JSON.stringify(attrs2));
  await page.fill('input[name=fileName]', 'batch').catch(()=>{});
  await picker.setInputFiles(multi); await wait(1500);
  const shown = (await page.textContent('[data-view="EntityForm"]')).replace(/\s+/g,' ');
  say(multi.every(p => shown.includes(path.basename(p))), 'the form lists every picked file by name', shown.slice(0,160));
  await page.click('[data-action-intent="save"]'); await wait(3500);
  if (await page.locator('[data-confirm-accept]').count()) { await page.click('[data-confirm-accept]'); await wait(2500); }
  const onDiskMulti = multi.filter(p => existsSync(path.join(APP, 'data/uploads', path.basename(p))));
  say(onDiskMulti.length === 3, 'three files landed in data/uploads/ from one multi-file upload', `${onDiskMulti.length}/3`);
  await page.goto(`${BASE}/files`, { waitUntil: 'networkidle' }); await wait(1200);
  const listText3 = (await page.textContent('main')).replace(/\s+/g,' ');
  say(multi.every(p => listText3.includes(`data/uploads/${path.basename(p)}`)), 'each of the three shows its own storage path in the list');
  // 5c folder upload via the folder picker
  const folder = path.join('/tmp', `folder-${stamp}`); mkdirSync(folder, { recursive: true });
  for (const n of ['one','two']) writeFileSync(path.join(folder, `${n}.md`), `# ${n}\n\n` + '段落。'.repeat(50));
  await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' }); await wait(800);
  const folderInput = page.locator('input[data-qa-field="content-folder"]');
  say(await folderInput.count() === 1 && await folderInput.evaluate(el => el.hasAttribute('webkitdirectory')), 'a folder picker (webkitdirectory) is on the form');
  let folderOk = false;
  try { await folderInput.setInputFiles(folder); folderOk = true; } catch (e) { try { await folderInput.setInputFiles(['one','two'].map(n => path.join(folder, `${n}.md`))); folderOk = true; } catch (e2) { say(false, 'folder picker accepted files', String(e2).slice(0,120)); } }
  if (folderOk) {
    await wait(1500);
    await page.fill('input[name=fileName]', 'folder').catch(()=>{});
    await page.click('[data-action-intent="save"]'); await wait(3500);
    if (await page.locator('[data-confirm-accept]').count()) { await page.click('[data-confirm-accept]'); await wait(2500); }
    const got = ['one','two'].filter(n => existsSync(path.join(APP, 'data/uploads', `${n}.md`)));
    say(got.length === 2, 'folder upload saved every file inside it to data/uploads/', `${got.length}/2`);
  }
  // 6 path ingest: existing + missing
  await page.goto(`${BASE}/path-ingest-form`, { waitUntil: 'networkidle' }); await wait(800);
  await page.fill('input[name=path]', `data/uploads/${fileName}`);
  await page.click('[data-action-intent="save"]'); await wait(2500);
  await page.goto(`${BASE}/path-ingest-form`, { waitUntil: 'networkidle' }); await wait(800);
  await page.fill('input[name=path]', `data/uploads/does-not-exist-${stamp}.pdf`);
  await page.click('[data-action-intent="save"]'); await wait(2500);
  await page.goto(`${BASE}/path-ingest`, { waitUntil: 'networkidle' }); await wait(1200);
  const pathText = (await page.textContent('main')).replace(/\s+/g,' ');
  say(pathText.includes('200：已摄入') || pathText.includes('已摄入'), 'path-based ingest of an existing upload succeeds', pathText.slice(0,200));
  say(pathText.includes('404') && pathText.includes('失败'), 'path-based ingest of a missing path fails with a 404-style message');
  // 7 empty submit refused
  await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' }); await wait(800);
  await page.fill('input[name=fileName]', 'empty.txt').catch(()=>{});
  await page.click('[data-action-intent="save"]'); await wait(1500);
  const emptyText = (await page.textContent('body')).replace(/\s+/g,' ');
  say(page.url().includes('/upload') && /必填|required|请|文件内容/u.test(emptyText), 'submitting without a file is refused with a message', emptyText.slice(0,160));
  // 8 mobile no overflow
  const mobile = await context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/dashboard','/files','/upload']) {
    await mobile.goto(`${BASE}${route}`, { waitUntil: 'networkidle' }); await wait(1000);
    const over = await mobile.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    say(over <= 1, `no horizontal overflow at 390px on ${route}`, `overflow=${over}px`);
  }
  await mobile.close();
  // 9 detail page shows the path + message
  await page.goto(`${BASE}/files`, { waitUntil: 'networkidle' }); await wait(1000);
  const detail = page.locator(`text=${fileName}`).first();
  say(await detail.count() > 0, 'uploaded record is findable by name');
} catch (error) { say(false, 'probe crashed', String(error).slice(0,300)); }
say(errors.length === 0, 'no pageerror / console error during the flow', errors.slice(0,3).join(' | ').slice(0,300));
await browser.close();
const pass = results.filter(r=>r.ok).length; console.log(`\n${pass}/${results.length} PASS`);
writeFileSync(path.join(path.dirname(import.meta.url.replace('file://','')), 'probe-results.json'), JSON.stringify(results,null,1));
