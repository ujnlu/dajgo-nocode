// 土耳其语种子词表。`tr` 在已落盘的 68 份契约里占 9 份,是非中英里第二大的一块。
import test from 'node:test';
import assert from 'node:assert/strict';
import {vocabularyValue} from '../scripts/value-vocabulary.mjs';

const tr=(label,name='x')=>vocabularyValue({label,name,type:'text'},0,'tr');

test('土耳其语产品的常用列拿到土耳其语值',()=>{
 assert.equal(tr('Şehir'),'İstanbul');
 assert.equal(tr('Unvan'),'Analist');
 assert.equal(tr('Tedarikçi'),'Aurora Dağıtım');
 assert.equal(tr('Departman'),'Operasyon');
 const note=tr('Açıklama');
 assert.match(note,/[şğıöüçİ]|bekleniyor|kaydedildi|istedi|bulunmadı/,`不像土耳其语: ${note}`);
 assert.ok(!/[一-鿿]/.test(note),'不许混中文');
});

test('`birim` 是这门语言里最容易撞的键 —— 宁可不答,不能答错',()=>{
 // 它既是「单位(个/箱)」也是「部门」的常用说法。两条都收会让一个部门列被填成 adet。
 assert.equal(tr('Birim'),undefined,'裸 Birim 不该被计量那条答走');
 // 明确的两种写法各自答对。
 assert.equal(tr('Adet'),'adet');
 assert.equal(tr('Departman'),'Operasyon');
});

test('电话用明显是示例的号段',()=>{
 assert.match(String(tr('Telefon')),/^\+90 5\d\d 000 /);
});

test('加 tr 不影响 zh / en / pt',()=>{
 assert.equal(vocabularyValue({label:'电话',name:'phone',type:'text'},0,'zh'),'13801357924');
 assert.match(String(vocabularyValue({label:'Phone',name:'phone',type:'text'},0,'en')),/^\+1 555/);
 assert.equal(vocabularyValue({label:'Cidade',name:'city',type:'text'},0,'pt'),'São Paulo');
 // 没有表的语言照旧不会拿到土耳其语。
 assert.notEqual(vocabularyValue({label:'Stadt',name:'city',type:'text'},0,'de'),'İstanbul');
});
