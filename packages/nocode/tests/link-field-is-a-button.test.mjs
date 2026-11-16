import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const structure = name => path.resolve(HERE, '../template-fragment/structures', name);

// 一条 `url` 字段的值是一个去处。原来它在每个面上都是整条地址：卡片上被 `truncate` 吃掉尾巴，
// 表格里把一列撑到别的列没地方站；而在 landing 卡片上它整个不出现（`cardFactFields` 的类型
// 名单里没有 `url`），于是一个联盟商品站的首页有商品、有价格，却没有任何一处可以点去买。
const fieldRender = readFileSync(structure('field-render.tsx'), 'utf8');
const landing = readFileSync(structure('toc-landing-view.tsx'), 'utf8');

test('an http(s) url value is a pill labelled by its host, with the whole address on title', () => {
  assert.match(fieldRender, /export function linkAnchorText\(href: string, text: string\)/u);
  assert.match(fieldRender, /title=\{isFileField\(field\.type\) \? fileNameOf\(href\) : href\}/u);
  assert.match(fieldRender, /data-external-link=\{isExternalLink\(field\.type, href\) \? '' : undefined\}/u);
  assert.match(fieldRender, /\{linkAnchorText\(href, text\)\}/u);
  // The host is what a reader needs; `www.` says nothing.
  const body = /export function linkAnchorText[\s\S]*?\n\}/u.exec(fieldRender)?.[0] ?? '';
  assert.match(body, /replace\(\/\^www\\\.\/iu, ''\)/u);
});

test('a social host draws its own brand icon and an unknown host the external-link arrow', () => {
  assert.match(fieldRender, /export function linkHostIcon\(href: string\): LucideIcon/u);
  for (const host of ['instagram', 'youtube', 'facebook', 'twitter', 'linkedin', 'github']) {
    assert.ok(fieldRender.includes(`${host}\\.com`), `host ${host} is mapped`);
  }
  assert.match(fieldRender, /\?\.\[1\] \?\? ExternalLink;/u);
});

test('landing cards draw the record\'s link field as a button that opens in a new tab', () => {
  assert.match(landing, /function linkFieldOf\(fields: readonly FieldContract\[\], primary: string \| null\)/u);
  assert.match(landing, /function CardLink\(/u);
  assert.match(landing, /href=\{href\} target="_blank" rel="noreferrer" title=\{href\}/u);
  // Both card renderers, not one: the teaser Card and the RecordSection card.
  assert.equal((landing.match(/<CardLink field=\{link\} value=\{record\[link\.name\]\}/gu) ?? []).length, 2);
  // The RecordSection card must not also print the address as a fact row.
  assert.match(landing, /new Set\(\[primary\?\.name, money\?\.name, blurb\?\.name, link\?\.name\]\)/u);
});

test('a hero with nothing to submit and nothing to browse falls back to the first reachable navigation entry', () => {
  assert.match(landing, /const navigationFallback = actionView \|\| browseView \? null :/u);
  assert.match(landing, /entry\.view !== view\.id && entry\.view !== consumerLanding/u);
  assert.match(landing, /\{\(actionView \|\| browseView \|\| navigationFallback\) && \(/u);
  assert.match(landing, /data-navigation-fallback=""/u);
});
