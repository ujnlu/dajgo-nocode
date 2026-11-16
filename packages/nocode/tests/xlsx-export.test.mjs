import test from 'node:test';
import assert from 'node:assert/strict';
import {buildXlsx} from '../template-fragment/structures/xlsx-export.ts';
function contents(bytes){const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let i=0;const entries={};while(view.getUint32(i,true)===0x04034b50){const size=view.getUint32(i+18,true),nameLength=view.getUint16(i+26,true),extra=view.getUint16(i+28,true);const name=new TextDecoder().decode(bytes.slice(i+30,i+30+nameLength));const start=i+30+nameLength+extra;entries[name]=new TextDecoder().decode(bytes.slice(start,start+size));i=start+size;}return entries;}
test('equipment export preserves typed amounts and Unicode labels',()=>{const files=contents(buildXlsx(['Gerät','Stunden'],[['Prüfpumpe',8.75]]));assert.match(files['xl/worksheets/sheet1.xml'],/<c r="B2"><v>8.75<\/v><\/c>/);assert.match(files['xl/worksheets/sheet1.xml'],/Prüfpumpe/);assert.ok(files['[Content_Types].xml']);});
test('medical identifiers and spreadsheet formula text remain inert strings',()=>{const files=contents(buildXlsx(['Kimlik','Açıklama'],[['00123987','=HYPERLINK("https://example.test")']]));const xml=files['xl/worksheets/sheet1.xml'];assert.match(xml,/t="inlineStr"/);assert.match(xml,/00123987/);assert.doesNotMatch(xml,/<f[ >]/);});
test('empty result and XML characters produce a real worksheet',()=>{const files=contents(buildXlsx(['A<&'],[]));assert.match(files['xl/worksheets/sheet1.xml'],/A&lt;&amp;/);assert.equal((files['xl/worksheets/sheet1.xml'].match(/<row /g)||[]).length,1);});

test('download emits OOXML bytes and sanitized xlsx filename from selected rows only',async()=>{
 const {downloadXlsx}=await import('../template-fragment/structures/xlsx-export.ts');
 const savedDocument=globalThis.document,create=URL.createObjectURL,revoke=URL.revokeObjectURL;
 let blob,clicked=false;const anchor={style:{},click(){clicked=true;},remove(){}};
 globalThis.document={body:{append(value){assert.equal(value,anchor);}},createElement(tag){assert.equal(tag,'a');return anchor;}};
 URL.createObjectURL=value=>{blob=value;return 'blob:independent-export';};URL.revokeObjectURL=()=>{};
 try{
  const records=[{department:'Lab',hours:7.25,employee:'00123456'},{department:'Ward',hours:8.5,employee:'00987654'}];
  const selected=records.filter(row=>row.department==='Lab');
  downloadXlsx('Selected/shift.xlsx',['Employee','Hours'],selected.map(row=>[row.employee,row.hours]));
  assert.equal(clicked,true);assert.equal(anchor.download,'Selected-shift.xlsx');assert.equal(blob.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const files=contents(new Uint8Array(await blob.arrayBuffer()));const xml=files['xl/worksheets/sheet1.xml'];
  assert.match(xml,/00123456/);assert.match(xml,/<v>7.25<\/v>/);assert.doesNotMatch(xml,/00987654|8.5/);
 }finally{globalThis.document=savedDocument;URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
});


// Python's standard XML parser rejects XML 1.0 illegal characters; ZIP decoding
// also checks actual workbook bytes instead of a hand-picked XML substring.
import { spawnSync } from 'node:child_process';
for (const invalid of ['\ufffe', '\uffff', '\u0001', '\ud800', '\udfff']) {
 test(`XLSX XML round-trips multilingual text after removing ${JSON.stringify(invalid)}`, () => {
  const valid = '中文 Türkçe İıŞş 😀 <&>"\'\t\n\rfin';
  const input = valid + invalid + 'suffix';
  const result = spawnSync(process.env.PYTHON ?? 'python3', ['-c', `
import io, sys, json, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as workbook:
    parsed = {name: ET.fromstring(workbook.read(name)) for name in workbook.namelist()}
    sheet = parsed['xl/worksheets/sheet1.xml']
    print(json.dumps([e.text for e in sheet.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')]))
`], {input: buildXlsx([input], [[input]]), encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [valid + 'suffix', valid + 'suffix']);
 });
}
