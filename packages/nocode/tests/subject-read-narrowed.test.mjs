// subject 角色的 `read: true` 会被 scopeSubjectRoleReads 改写成「只看自己」;公开列表因此变空。
import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectReadsNarrowed } from '../scripts/derive-precheck.mjs';

const entities = [
  { name: 'Cliente', label: '客户', primaryField: 'nome', fields: [{ name: 'nome', label: '名', type: 'text' }] },
  { name: 'Anuncio', label: '广告', primaryField: 'titulo', fields: [{ name: 'titulo', label: '题', type: 'text' }, { name: 'cliente', label: '客户', type: 'relation', relationEntity: 'Cliente' }] },
  { name: 'Aviso', label: '公告', primaryField: 'titulo', fields: [{ name: 'titulo', label: '题', type: 'text' }] },
];

test('带关系指向主体实体的表上,subject 角色的 read/update: true 被列出,并说出改写后的表达式', () => {
  const rows = subjectReadsNarrowed({ entities, roles: { defaultRole: 'cliente', roles: {
    cliente: { subject: { entity: 'Cliente' }, entities: { Anuncio: { read: true, create: true, update: true }, Aviso: { read: true }, Cliente: { read: true } } },
    gestor: { access: '*' },
  } } });
  assert.deepEqual(rows.map(r => [r.role, r.entity, r.verbs.join('/'), r.becomes]), [['cliente', 'Anuncio', 'read/update', 'record.cliente == user.subjectId']]);
});

test('bindRelations:false、显式表达式、主体实体本身、没有关系的表都不列', () => {
  assert.deepEqual(subjectReadsNarrowed({ entities, roles: { cliente: { subject: { entity: 'Cliente', bindRelations: false }, entities: { Anuncio: { read: true } } } } }), []);
  assert.deepEqual(subjectReadsNarrowed({ entities, roles: { cliente: { subject: { entity: 'Cliente' }, entities: { Anuncio: { read: 'record.cliente == user.subjectId' }, Aviso: { read: true }, Cliente: { read: true } } } } }), []);
  assert.deepEqual(subjectReadsNarrowed({ entities, roles: { admin: { access: '*' } } }), []);
});

test('actorFields 点名的才是本人的链接:[] 不收窄也不报,点名一列时只按那一列', () => {
  const twoLinks = [
    ...entities.slice(0, 1),
    { name: 'Ticket', label: '工单', primaryField: 'titulo', fields: [{ name: 'titulo', label: '题', type: 'text' }, { name: 'solicitante', label: '申请人', type: 'relation', relationEntity: 'Cliente' }, { name: 'responsavel', label: '负责人', type: 'relation', relationEntity: 'Cliente' }] },
  ];
  assert.deepEqual(subjectReadsNarrowed({ entities: twoLinks, roles: { cliente: { subject: { entity: 'Cliente' }, entities: { Ticket: { read: true, actorFields: [] } } } } }), []);
  const rows = subjectReadsNarrowed({ entities: twoLinks, roles: { cliente: { subject: { entity: 'Cliente' }, entities: { Ticket: { read: true, actorFields: ['solicitante'] } } } } });
  assert.deepEqual(rows.map(r => r.becomes), ['record.solicitante == user.subjectId']);
});
