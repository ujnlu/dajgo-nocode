import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { sharedFile } from './paths.mjs';
const source = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/upload-values.ts'));
const field = {name:'file',label:'Template',sourceType:'file'};
function upload(bytes,name='template.docx') {
 return `data:${name.endsWith('.txt')?'text/plain':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};name=${name};sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
}
function zip(xml,name='word/document.xml') {
 const bytes=Buffer.from(xml), data=deflateRawSync(bytes), filename=Buffer.from(name);
 const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(8,8);local.writeUInt32LE(data.length,18);local.writeUInt32LE(bytes.length,22);local.writeUInt16LE(filename.length,26);
 const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(8,10);central.writeUInt32LE(data.length,20);central.writeUInt32LE(bytes.length,24);central.writeUInt16LE(filename.length,28);
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(46+filename.length,12);end.writeUInt32LE(30+filename.length+data.length,16);
 return Buffer.concat([local,filename,data,central,filename,end]);
}
test('uploaded DOCX template supplies editable paragraphs and table cells',()=>{
 assert.equal(typeof source.templateTextFromUpload,'function','uploaded templates need an executable text reader');
 const bytes=zip('<w:document><w:body><w:p><w:r><w:t>نتيجة &amp; Result</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Value: ____</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>');
 assert.equal(source.templateTextFromUpload(field,upload(bytes)), 'نتيجة & Result\nValue: ____');
});
test('text templates preserve Unicode; files and templates are never fetched or executed',()=>{
 assert.equal(typeof source.templateTextFromUpload,'function');
 assert.equal(source.templateTextFromUpload(field,upload(Buffer.from('Name: ____\nالقيمة: ____'),'template.txt')),'Name: ____\nالقيمة: ____');
 for(const value of ['https://example.test/template.docx',upload(Buffer.from('%PDF-1.7'),'template.docx'),upload(zip('<w:t>x</w:t>','../word/document.xml'))]) assert.throws(()=>source.templateTextFromUpload(field,value));
});
test('template extraction bounds compressed output and rejects malformed/empty content',()=>{
 assert.equal(typeof source.templateTextFromUpload,'function');
 for(const xml of ['', '<!DOCTYPE x [<!ENTITY y SYSTEM "file:///secret">]><w:t>&y;</w:t>', '<w:t>'+ 'X'.repeat(1100000)+'</w:t>']) assert.throws(()=>source.templateTextFromUpload(field,upload(zip(xml))));
 const damaged=upload(zip('<w:t>Value</w:t>')).replace(/sha256=[a-f0-9]+/,'sha256='+'0'.repeat(64));
 assert.throws(()=>source.templateTextFromUpload(field,damaged));
});
