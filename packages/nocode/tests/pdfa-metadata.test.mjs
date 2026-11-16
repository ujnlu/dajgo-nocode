import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { applyArchiveProfile } from '../template-fragment/structures/pdfa-metadata.ts';

for (const invalid of ['\ufffe', '\uffff', '\u0001', '\ud800', '\udfff']) {
 test(`XMP XML round-trips multilingual title after removing ${JSON.stringify(invalid)}`, () => {
  const valid = '中文 Türkçe İıŞş 😀 <&>"\'\t\n\rfin';
  let metadata, infoTitle;
  // Capture the real metadata stream at the pdf-lib boundary, not a replica of
  // its serialization. Full PDF/A validation remains a separate integration gate.
  const document = {
   setTitle(value) { infoTitle = value; }, setProducer() {}, setCreator() {},
   setCreationDate() {}, setModificationDate() {}, catalog: {set() {}},
   context: {
    stream(bytes, options) { if (options.Subtype === 'XML') metadata = bytes; return bytes; },
    obj: value => value, register: value => value, trailerInfo: {},
   },
  };
  const pdf = {PDFName: {of: value => value}, PDFString: {of: value => value}, PDFHexString: {of: value => value}};
  const profile = new Uint8Array(128); profile.set(new TextEncoder().encode('acsp'), 36);
  applyArchiveProfile(document, pdf, profile, valid + invalid + 'suffix');
  const result = spawnSync(process.env.PYTHON ?? 'python3', ['-c', `
import sys, json, xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.buffer.read())
print(json.dumps(root.find('.//{http://www.w3.org/1999/02/22-rdf-syntax-ns#}li').text))
`], {input: metadata, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), valid + 'suffix');
  assert.equal(infoTitle, valid + 'suffix', 'PDF Info title and XMP title must agree');
 });
}
