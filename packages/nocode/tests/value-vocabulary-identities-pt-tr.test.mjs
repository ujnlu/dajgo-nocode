// pt / tr 的实体身份家族,以及 `vocabularyLanguage` 读词表自己的语言清单。
//
// 实测:一份 pt-BR 教会管理台的成员列表每一行都是「Membro No. 1」,而 PATTERNS_PT 早已
// 落盘 —— `vocabularyLanguage` 仍写死 zh/en,pt 表从没被一条种子读到过。
import test from 'node:test';
import assert from 'node:assert/strict';
import { identityValue, identityCapacity, vocabularyValue, VOCABULARY_LANGUAGES } from '../scripts/value-vocabulary.mjs';
import { vocabularyLanguage, identityFor } from '../scripts/fixtures.mjs';

test('vocabularyLanguage 认词表里有表的每一种语言,不多不少', () => {
  assert.deepEqual([...VOCABULARY_LANGUAGES].sort(), ['en', 'pt', 'tr', 'zh']);
  assert.equal(vocabularyLanguage('pt-BR'), 'pt');
  assert.equal(vocabularyLanguage('tr-TR'), 'tr');
  assert.equal(vocabularyLanguage('zh-CN'), 'zh');
  assert.equal(vocabularyLanguage('ko-KR'), null, '没有表的语言照旧是 null');
});

test('葡语的人物实体拿到葡语人名,不再是「Membro No. 1」', () => {
  assert.match(String(identityValue('Membro', 0, 'pt')), /^[A-ZÀ-Ú][a-zà-ú]+ /);
  assert.ok(identityCapacity('Novo convertido', 'pt') >= 6);
  const first = identityFor('Membro', 0, false, 'pt', { name: 'nome', label: 'Nome completo' }, 'Member');
  assert.doesNotMatch(first, /No\. 1/);
  // 标识列自己说了「全名」时,实体标签叫什么都不重要。
  assert.match(identityFor('Registro', 2, false, 'pt', { name: 'nomeCompleto', label: 'Nome completo' }, 'X'), /\S+ \S+/);
});

test('公司与单号各走各的家族,不会把人名塞给供应商', () => {
  assert.match(String(identityValue('Fornecedor', 0, 'pt')), /Distribuidora|Comercial|Suprimentos|Atacado|Grupo|Serviços|Casa|Logística|Oficina|Mercado|Construtora|Editora/);
  assert.match(String(identityValue('Pedido', 1, 'pt')), /^PED-\d{8}-\d{3}$/);
  assert.match(String(identityValue('Müşteri', 0, 'tr')), /^\S+ \S+$/);
  assert.match(String(identityValue('Sipariş', 0, 'tr')), /^SIP-/);
  assert.match(String(identityValue('Bayi', 0, 'tr')), /Dağıtım|Ticaret|Tedarik|Toptan|Lojistik|Yapı|Gıda|Elektrik|Turizm|Tekstil|Otomotiv|Mobilya/);
});

test('「谁」列在 pt / tr 里拿到人名;裸 nome / ad 不答', () => {
  assert.match(String(vocabularyValue({ label: 'Responsável', name: 'responsavel', type: 'text' }, 0, 'pt')), /^\S+ \S+/);
  assert.match(String(vocabularyValue({ label: 'Sorumlu', name: 'sorumlu', type: 'text' }, 0, 'tr')), /^\S+ \S+/);
  assert.equal(vocabularyValue({ label: 'Nome do produto', name: 'nome', type: 'text' }, 0, 'pt'), undefined);
  assert.equal(vocabularyValue({ label: 'Ürün Adı', name: 'ad', type: 'text' }, 0, 'tr'), undefined);
});

test('没有家族的实体照旧退回计数器 —— 不发明', () => {
  assert.equal(identityValue('Configuração', 0, 'pt'), undefined);
  assert.equal(identityFor('Configuração', 0, false, 'pt', { name: 'chave', label: 'Chave' }, 'Setting'), 'Configuração No. 1');
});
