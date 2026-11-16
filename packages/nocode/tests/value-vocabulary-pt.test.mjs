// 葡萄牙语种子词表。
//
// `BY_LANGUAGE` 原先只有 zh 与 en,而已落盘的 68 份契约里 **35 份(51%)** 用别的语言,
// 其中 `pt` 占 14 份 —— 非中英里最大的一块。那些产品的自由文本列只能落到中性兜底
// (编码、日期)或身份占位符,`fixture-quality` 因此报「seed values are not in the
// language this product speaks」并把整轮 fixtures 判 blocked,种子只能人工写。
// 这个文件自己的注释指明了正解:「that gap is closed by writing a table, not by pretending」。
import test from 'node:test';
import assert from 'node:assert/strict';
import {vocabularyValue} from '../scripts/value-vocabulary.mjs';

const pt=(label,name='x')=>vocabularyValue({label,name,type:'text'},0,'pt');

test('葡语产品的常用列拿到葡语值,而不是占位符',()=>{
 assert.equal(pt('Cidade'),'São Paulo');
 assert.equal(pt('Cargo'),'Analista');
 assert.equal(pt('Fornecedor'),'Distribuidora Aurora');
 assert.equal(pt('Departamento'),'Operações');
 assert.equal(pt('Unidade'),'peça');
 // 自由文本是一句葡语,不是英文也不是中文。
 const note=pt('Observação');
 assert.match(note,/[ãçõéú]|Aguardando|Registrado|Cliente|Conferido/,`不像葡语: ${note}`);
 assert.ok(!/[一-鿿]/.test(note),'不许混中文');
});

test('电话用文档保留段 —— 不发明打得通的号码',()=>{
 // 这是这个文件既有的纪律(英文表用 555 号段),葡语表跟着它。
 assert.match(String(pt('Telefone')),/^\+55 \d\d 5550-/);
});

test('加 pt 不影响既有的 zh / en',()=>{
 assert.equal(vocabularyValue({label:'电话',name:'phone',type:'text'},0,'zh'),'13801357924');
 assert.match(String(vocabularyValue({label:'Phone',name:'phone',type:'text'},0,'en')),/^\+1 555/);
 // 没有表的语言照旧退回中性兜底/占位符,不会拿到葡语。
 const de=vocabularyValue({label:'Stadt',name:'city',type:'text'},0,'de');
 assert.notEqual(de,'São Paulo');
});

test('语言限定列仍然压过语言表 —— 「阿拉伯语姓名」不能用葡语答',()=>{
 // LANGUAGE_QUALIFIED 的既有纪律:标签自称某语言时,别的语言表一律不答。
 assert.equal(vocabularyValue({label:'Nome em árabe',name:'name',type:'text'},0,'pt'),undefined);
});
