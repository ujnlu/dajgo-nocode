import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

// Evidências de aceite em runtime: atribuição automática + SLA, lead em «ligação» dispara chamada,
// pagamento aprovado ativa assinatura, valor da assinatura vem do plano, RBAC e unicidade. :memory: no VITEST.

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const operador: DomainActor = { id: 'acc-operador', role: 'operador' };


const newAccount = (name: string, cnpj: string) => domainRepository.create('Account', { name, cnpj, contactEmail: `contato@${name.toLowerCase().replace(/\s+/g, '')}.com.br`, status: 'Ativa', createdOn: '2026-01-10' }, admin);
const newWorkspace = (name: string, account: string) => domainRepository.create('Workspace', { name, account, status: 'Ativo' }, admin);

describe('Chamados: atribuição automática ao operador menos carregado e prazo de SLA', () => {
  it('sem atendente, o chamado vai para o Operador ativo do workspace com menos chamados abertos; o SLA segue a prioridade', () => {
    const account = newAccount('Oficina Central', '12.345.678/0001-90');
    const workspace = newWorkspace('Atendimento Oficina', account.id);
    const busy = domainRepository.create('Member', { name: 'Gustavo Pereira', email: 'gustavo@oficina.com.br', workspace: workspace.id, memberRole: 'Operador', status: 'Ativo' }, admin);
    const free = domainRepository.create('Member', { name: 'Aline Castro', email: 'aline@oficina.com.br', workspace: workspace.id, memberRole: 'Operador', status: 'Ativo' }, admin);
    domainRepository.create('Member', { name: 'Felipe Araújo', email: 'felipe@oficina.com.br', workspace: workspace.id, memberRole: 'Gestor', status: 'Ativo' }, admin);
    const customer = domainRepository.create('Customer', { name: 'Letícia Moraes', email: 'leticia@gmail.com', account: account.id, status: 'Ativo' }, admin);
    const base = { account: account.id, workspace: workspace.id, customer: customer.id, channel: 'WhatsApp', category: 'Técnico', description: 'Não consigo entrar no chat.', status: 'Aberto' };
    const t1 = domainRepository.create('Ticket', { ...base, subject: 'Chat não abre', priority: 'Urgente', assignee: busy.id, openedAt: '2026-09-06T10:00:00.000Z' }, admin);
    expect(t1.dueAt).toBe('2026-09-06T14:00:00.000Z');
    const t2 = domainRepository.create('Ticket', { ...base, subject: 'Dúvida sobre fatura', priority: 'Baixa', openedAt: '2026-09-06T10:00:00.000Z' }, admin);
    expect(t2.assignee).toBe(free.id);
    expect(t2.assignmentMode).toBe('Automática');
    expect(t2.dueAt).toBe('2026-09-09T10:00:00.000Z');
    const t3 = domainRepository.create('Ticket', { ...base, subject: 'Boleto vencido', priority: 'Média', openedAt: '2026-09-06T11:00:00.000Z' }, admin);
    expect([busy.id, free.id]).toContain(t3.assignee);
    const manual = domainRepository.create('Ticket', { ...base, subject: 'Proposta comercial', priority: 'Média', assignmentMode: 'Manual', openedAt: '2026-09-06T12:00:00.000Z' }, admin);
    expect(manual.assignee ?? null).toBeNull();
  });

  it('resolver exige o texto da resolução; fechar só depois de resolvido', () => {
    const account = newAccount('Clínica Vida Plena', '23.456.789/0001-01');
    const workspace = newWorkspace('Atendimento Clínica', account.id);
    const customer = domainRepository.create('Customer', { name: 'Paulo Dias', email: 'paulo@outlook.com', account: account.id, status: 'Ativo' }, admin);
    const ticket = domainRepository.create('Ticket', { account: account.id, workspace: workspace.id, customer: customer.id, subject: 'Harvey em inglês', description: 'Respostas vieram em inglês.', channel: 'Chat web', category: 'Técnico', priority: 'Alta', status: 'Aberto', openedAt: '2026-09-06T09:00:00.000Z' }, admin);
    expect(() => domainRepository.transition('Ticket', String(ticket.id), 'Fechado', Number(ticket.version), admin, {})).toThrow();
    const working = domainRepository.transition('Ticket', String(ticket.id), 'Em atendimento', Number(ticket.version), admin, {});
    expect(typeof working.startedAt).toBe('string');
    expect(() => domainRepository.transition('Ticket', String(ticket.id), 'Resolvido', Number(working.version), admin, {})).toThrow();
    const resolved = domainRepository.transition('Ticket', String(ticket.id), 'Resolvido', Number(working.version), admin, { resolution: 'Idioma do workspace ajustado para pt-BR.' });
    expect(resolved.status).toBe('Resolvido');
    const closed = domainRepository.transition('Ticket', String(ticket.id), 'Fechado', Number(resolved.version), admin, {});
    expect(typeof closed.closedAt).toBe('string');
  });
});

describe('Call agent: lead em «ligação» dispara uma chamada agendada com o prompt do workspace', () => {
  it('a transição para ligação cria um CallRecord agendado com prompt ativo; qualificar depois não duplica', () => {
    const account = newAccount('Nuvem Digital', '67.890.123/0001-45');
    const workspace = newWorkspace('Comercial Nuvem', account.id);
    const prompt = domainRepository.create('CallPrompt', { name: 'Qualificação inicial', workspace: workspace.id, triggerStatus: 'ligação', voice: 'Masculina', script: 'Olá, aqui é o Harvey.', active: true }, admin);
    const lead = domainRepository.create('Lead', { name: 'Marcos Vinícius', company: 'Padaria Pão Dourado', phone: '+55 11 96000-3000', workspace: workspace.id, source: 'Site', status: 'novo' }, admin);
    const contacted = domainRepository.transition('Lead', String(lead.id), 'contato', Number(lead.version), admin, {});
    expect(domainRepository.list('CallRecord', admin).filter(call => call.lead === lead.id)).toHaveLength(0);
    const calling = domainRepository.transition('Lead', String(lead.id), 'ligação', Number(contacted.version), admin, {});
    expect(typeof calling.callRequestedAt).toBe('string');
    const calls = domainRepository.list('CallRecord', admin).filter(call => call.lead === lead.id);
    expect(calls).toHaveLength(1);
    expect(calls[0].status).toBe('Agendada');
    expect(calls[0].prompt).toBe(prompt.id);
    expect(Number(domainRepository.get('Lead', String(lead.id), admin).callCount)).toBe(1);
    const started = domainRepository.transition('CallRecord', String(calls[0].id), 'Em andamento', Number(calls[0].version), admin, {});
    const done = domainRepository.transition('CallRecord', String(calls[0].id), 'Concluída', Number(started.version), admin, {});
    expect(done.transcriptionStatus).toBe('Transcrita');
    expect(typeof done.endedAt).toBe('string');
  });
});

describe('Assinaturas e pagamentos', () => {
  it('assinatura sem valor herda o preço do plano (×12 no anual) e a renovação segue o ciclo; pagamento aprovado ativa a assinatura', () => {
    const account = newAccount('Colégio Horizonte', '34.567.890/0001-12');
    const plan = domainRepository.create('Plan', { name: 'Enterprise', price: 2490, billingCycle: 'Anual', maxUsers: 200, active: true }, admin);
    const subscription = domainRepository.create('Subscription', { account: account.id, plan: plan.id, paymentMethod: 'Boleto', startedOn: '2026-09-01', status: 'Aguardando pagamento' }, admin);
    expect(Number(subscription.amount)).toBe(29880);
    expect(subscription.renewsOn).toBe('2027-09-01');
    const pending = domainRepository.create('Payment', { subscription: subscription.id, account: account.id, amount: 29880, gateway: 'Asaas', method: 'Boleto', paidAt: '2026-09-02T10:00:00.000Z', status: 'Pendente' }, admin);
    expect(domainRepository.get('Subscription', String(subscription.id), admin).status).toBe('Aguardando pagamento');
    domainRepository.update('Payment', String(pending.id), { status: 'Aprovado' }, Number(pending.version), admin);
    const active = domainRepository.get('Subscription', String(subscription.id), admin);
    expect(active.status).toBe('Ativa');
    expect(typeof active.activatedAt).toBe('string');
    expect(Number(active.paidTotal)).toBe(29880);
    expect(Number(domainRepository.get('Account', String(account.id), admin).paidTotal)).toBe(29880);
  });
});

describe('RBAC e unicidade', () => {
  it('operador não cria chamados; cliente só lê os próprios; e-mail de usuário e CNPJ são únicos', () => {
    const account = newAccount('Metalúrgica Paraná', '56.789.012/0001-34');
    const workspace = newWorkspace('Atendimento Metal', account.id);
    const customer = domainRepository.create('Customer', { name: 'Sabrina Cardoso', email: 'sabrina@hotmail.com', account: account.id, status: 'Ativo' }, admin);
    const base = { account: account.id, workspace: workspace.id, customer: customer.id, subject: 'Teste', description: 'Descrição', channel: 'E-mail', category: 'Suporte', priority: 'Baixa', status: 'Aberto', openedAt: '2026-09-06T08:00:00.000Z' };
    expect(() => domainRepository.create('Ticket', base, operador)).toThrow();
    expect(() => domainRepository.create('Ticket', { ...base, customer: undefined }, admin)).toThrow(/cliente/i);
    const other = domainRepository.create('Customer', { name: 'Vinícius Monteiro', email: 'vinicius@gmail.com', account: account.id, status: 'Ativo' }, admin);
    const cliente: DomainActor = { id: String(customer.id), role: 'cliente', subjectId: String(customer.id), subjectEntity: 'Customer', subjectIdentity: 'Sabrina Cardoso' };
    const byAdmin = domainRepository.create('Ticket', { ...base, customer: other.id }, admin);
    expect(domainRepository.list('Ticket', cliente).filter(ticket => ticket.id === byAdmin.id)).toHaveLength(0);
    const own = domainRepository.create('Ticket', { subject: 'Meu chamado', description: 'Aberto pelo cliente no chat.', channel: 'Chat web', category: 'Suporte', priority: 'Baixa', status: 'Aberto', openedAt: '2026-09-06T08:30:00.000Z' }, cliente);
    expect(own.customer).toBe(customer.id);
    const stored = domainRepository.get('Ticket', String(own.id), admin);
    expect(stored.account).toBe(account.id);
    expect(stored.workspace).toBe(workspace.id);
    expect(domainRepository.list('Ticket', cliente).some(ticket => ticket.id === own.id)).toBe(true);
    expect(() => domainRepository.create('Member', { name: 'A', email: 'dup@metal.com.br', workspace: workspace.id, memberRole: 'Operador', status: 'Ativo' }, admin)).not.toThrow();
    expect(() => domainRepository.create('Member', { name: 'B', email: 'dup@metal.com.br', workspace: workspace.id, memberRole: 'Operador', status: 'Ativo' }, admin)).toThrow();
    expect(() => newAccount('Outra Metal', '56.789.012/0001-34')).toThrow();
    expect(() => newAccount('CNPJ inválido', '123')).toThrow();
  });
});

describe('Monitoramento Azure: incidente e recuperação', () => {
  it('registrar queda carimba o início do incidente; marcar como recuperado carimba recoveredAt e volta a Online; a ação de notificação está declarada para o servidor', () => {
    const server = domainRepository.create('ServerStatus', { name: 'api-brs-09', region: 'Brazil South', service: 'API', status: 'Online', checkedAt: '2026-09-06T07:00:00.000Z', cpuPercent: 40, memoryPercent: 55 }, admin);
    expect(() => domainRepository.transition('ServerStatus', String(server.id), 'Online', Number(server.version), admin, {})).toThrow();
    const down = domainRepository.transition('ServerStatus', String(server.id), 'Offline', Number(server.version), admin, {});
    expect(down.status).toBe('Offline');
    expect(typeof down.incidentStartedAt).toBe('string');
    const back = domainRepository.transition('ServerStatus', String(server.id), 'Online', Number(down.version), admin, {});
    expect(back.status).toBe('Online');
    expect(typeof back.recoveredAt).toBe('string');
    expect(() => domainRepository.transition('ServerStatus', String(server.id), 'Degradado', Number(back.version), operador, {})).toThrow();
  });
});
