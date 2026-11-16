// Regras do RDW Atendimento WhatsApp pelo repositório real. Cada caso em SAVEPOINT.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const manager = { id: 'manager-probe', role: 'manager' };
const agent = { id: 'agent-probe', role: 'agent' };
const num = (value: unknown): number => Number(value) || 0;
let counter = 0;
const suffix = () => ' T' + Date.now().toString(36) + (counter++).toString(36);
const rowsOf = (entity: string) => domainRepository.list(entity, manager) as unknown as Array<Record<string, unknown>>;
const contact = (extra: Record<string, unknown> = {}) => domainRepository.create('Contact', { name: 'Contato' + suffix(), whatsappId: '5511' + Math.floor(Math.random() * 1e8), ...extra }, agent);
const conversation = (contactId: string) => domainRepository.create('Conversation', { title: 'Conversa' + suffix(), contact: contactId, status: 'aberta' }, agent);
const message = (conversationId: string, values: Record<string, unknown>) => domainRepository.create('Message', { conversation: conversationId, direction: 'recebida', kind: 'texto', ...values }, agent);
const flow = (trigger: string, values: Record<string, unknown> = {}) => domainRepository.create('AutoReplyFlow', { name: 'Fluxo ' + trigger + suffix(), trigger, message: 'Olá! Bem-vindo à RDW.', active: true, order: 1, ...values }, manager);
const messagesOf = (conversationId: string) => rowsOf('Message').filter(m => m.conversation === conversationId);

describe('RDW — regras de atendimento', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT rdw_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT rdw_probe'); domainDatabase.exec('RELEASE SAVEPOINT rdw_probe'); });

  it('mensagem duplicada é recusada: mesmo ID do WhatsApp, ou mesmo conteúdo no mesmo minuto; o link vira campo clicável', () => {
    const c = contact(); const conv = conversation(c.id);
    const m1 = message(conv.id, { body: 'Veja o catálogo em https://rdw.example/catalogo, obrigado.', whatsappMessageId: 'wamid.1', sentAt: '2026-09-06T10:00:10.000Z' });
    expect(m1.link).toBe('https://rdw.example/catalogo');
    expect(String(m1.summary)).toMatch(/^← Veja o catálogo/u);
    expect(() => message(conv.id, { body: 'outra', whatsappMessageId: 'wamid.1', sentAt: '2026-09-06T10:05:00.000Z' })).toThrow(/duplicada/u);
    expect(() => message(conv.id, { body: 'Veja o catálogo em https://rdw.example/catalogo, obrigado.', whatsappMessageId: 'wamid.2', sentAt: '2026-09-06T10:00:40.000Z' })).toThrow(/duplicada/u);
    const later = message(conv.id, { body: 'Veja o catálogo em https://rdw.example/catalogo, obrigado.', whatsappMessageId: 'wamid.3', sentAt: '2026-09-06T10:02:00.000Z' });
    expect(later.id).toBeTruthy();
    expect(messagesOf(conv.id).filter(m => m.direction === 'recebida').length).toBe(2);
  });

  it('a conversa carrega última mensagem e não lidas; fechar a conversa marca tudo como lido', () => {
    const c = contact(); const conv = conversation(c.id);
    message(conv.id, { body: 'oi', whatsappMessageId: 'a1', sentAt: '2026-09-06T09:00:00.000Z' });
    message(conv.id, { body: 'tudo bem?', whatsappMessageId: 'a2', sentAt: '2026-09-06T09:01:00.000Z' });
    let view = domainRepository.get('Conversation', conv.id, agent);
    expect(view.lastMessageAt).toBe('2026-09-06T09:01:00.000Z');
    expect(num(view.unreadCount)).toBe(2);
    expect(num(view.messageCount)).toBeGreaterThanOrEqual(2);
    domainRepository.transition('Conversation', conv.id, 'fechada', num(view.version), agent);
    view = domainRepository.get('Conversation', conv.id, agent);
    expect(num(view.unreadCount)).toBe(0);
  });

  it('automação: boas-vindas na primeira mensagem; menu ativo responde ao erro de entrada só na primeira vez; código alterado pausa tudo', () => {
    flow('boas_vindas', { message: 'Bem-vindo à RDW! Escolha uma opção.' });
    flow('menu', { message: 'Menu', buttons: 'Vendas; Suporte; Financeiro' });
    flow('erro_entrada', { message: 'Não entendi. Responda com 1, 2 ou 3.' });
    const c = contact(); const conv = conversation(c.id);
    message(conv.id, { body: 'oi', whatsappMessageId: 'b1', sentAt: '2026-09-06T09:00:00.000Z' });
    let autos = messagesOf(conv.id).filter(m => m.direction === 'automatica');
    expect(autos.length).toBe(1);
    expect(String(autos[0].body)).toMatch(/Bem-vindo/u);
    message(conv.id, { body: 'xyz', whatsappMessageId: 'b2', sentAt: '2026-09-06T09:01:00.000Z' });
    autos = messagesOf(conv.id).filter(m => m.direction === 'automatica');
    expect(autos.length).toBe(2);
    expect(autos.some(m => /Não entendi/u.test(String(m.body)))).toBe(true);
    message(conv.id, { body: 'abc', whatsappMessageId: 'b3', sentAt: '2026-09-06T09:02:00.000Z' });
    expect(messagesOf(conv.id).filter(m => m.direction === 'automatica').length).toBe(2); // só na primeira vez
    message(conv.id, { body: '2', whatsappMessageId: 'b4', sentAt: '2026-09-06T09:03:00.000Z' });
    expect(messagesOf(conv.id).filter(m => m.direction === 'automatica').length).toBe(2);
    // código do WhatsApp mudou → automações pausadas para o contato
    const changed = domainRepository.update('Contact', c.id, { whatsappId: '5511999990000' }, num(c.version), agent);
    expect(changed.autoRepliesPaused).toBe(true);
    const c2conv = conversation(c.id);
    message(c2conv.id, { body: 'oi de novo', whatsappMessageId: 'b5', sentAt: '2026-09-06T09:10:00.000Z' });
    expect(messagesOf(c2conv.id).filter(m => m.direction === 'automatica').length).toBe(0);
  });

  it('etiquetas: vínculo duplicado é recusado; a etiqueta conta os contatos; a transmissão filtra por etiqueta e conta destinatários', () => {
    const tag = domainRepository.create('Tag', { name: 'VIP' + suffix(), color: 'verde' }, manager);
    const a = contact(); const b = contact(); contact();
    domainRepository.create('ContactTag', { contact: a.id, tag: tag.id }, agent);
    domainRepository.create('ContactTag', { contact: b.id, tag: tag.id }, agent);
    expect(() => domainRepository.create('ContactTag', { contact: a.id, tag: tag.id }, agent)).toThrow(/já tem a etiqueta/u);
    expect(num(domainRepository.get('Tag', tag.id, manager).contactCount)).toBe(2);
    expect(num(domainRepository.get('Contact', a.id, manager).tagCount)).toBe(1);
    const bc = domainRepository.create('Broadcast', { title: 'Promo' + suffix(), message: 'Oferta especial: https://rdw.example/promo', tagFilter: tag.id, status: 'rascunho' }, manager);
    expect(num(bc.recipientCount)).toBe(2);
  });

  it('transmissão: agendar exige data futura; enviar cria um envio por destinatário e uma mensagem na conversa de cada um; enviada não se edita', () => {
    const tag = domainRepository.create('Tag', { name: 'Promo' + suffix(), color: 'azul' }, manager);
    const a = contact(); const b = contact();
    domainRepository.create('ContactTag', { contact: a.id, tag: tag.id }, agent); domainRepository.create('ContactTag', { contact: b.id, tag: tag.id }, agent);
    const bc = domainRepository.create('Broadcast', { title: 'Lançamento' + suffix(), message: 'Chegou a coleção nova! https://rdw.example/colecao', tagFilter: tag.id, status: 'rascunho', scheduledFor: '2020-01-01T10:00:00.000Z' }, manager);
    expect(() => domainRepository.transition('Broadcast', bc.id, 'agendada', num(bc.version), manager)).toThrow(/futur/u);
    const future = domainRepository.update('Broadcast', bc.id, { scheduledFor: '2030-01-01T10:00:00.000Z' }, num(bc.version), manager);
    const scheduled = domainRepository.transition('Broadcast', bc.id, 'agendada', num(future.version), manager);
    expect(scheduled.status).toBe('agendada');
    const sent = domainRepository.transition('Broadcast', bc.id, 'enviada', num(scheduled.version), manager);
    expect(sent.status).toBe('enviada');
    const view = domainRepository.get('Broadcast', bc.id, manager);
    expect(num(view.deliveredCount)).toBe(2);
    expect(String(view.sentAt)).toMatch(/^\d{4}/u);
    const deliveries = rowsOf('BroadcastDelivery').filter(d => d.broadcast === bc.id);
    expect(deliveries.map(d => d.status)).toEqual(['entregue', 'entregue']);
    const convA = rowsOf('Conversation').find(c => c.contact === a.id);
    expect(convA).toBeTruthy();
    const msg = messagesOf(String(convA?.id)).find(m => m.direction === 'enviada');
    expect(msg?.link).toBe('https://rdw.example/colecao');
    expect(() => domainRepository.update('Broadcast', bc.id, { message: 'editada' }, num(view.version), manager)).toThrow(/já enviada/u);
    expect(() => domainRepository.transition('Broadcast', bc.id, 'rascunho', num(view.version), manager)).toThrow();
  });

  it('atendente não apaga transmissões nem edita fluxos; gestor pode', () => {
    const f = flow('fora_horario');
    expect(() => domainRepository.update('AutoReplyFlow', f.id, { active: false }, num(f.version), agent)).toThrow();
    const off = domainRepository.update('AutoReplyFlow', f.id, { active: false }, num(f.version), manager);
    expect(off.active).toBe(false);
    const bc = domainRepository.create('Broadcast', { title: 'X' + suffix(), message: 'm', status: 'rascunho' }, manager);
    expect(() => domainRepository.remove('Broadcast', bc.id, num(bc.version), agent)).toThrow();
  });
});
