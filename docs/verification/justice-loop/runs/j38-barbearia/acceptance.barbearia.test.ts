// Regras da Barbearia Imperial pelo repositório real. Cada caso em SAVEPOINT.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const owner = { id: 'owner-probe', role: 'owner' };
const visitor = { id: 'visitor-probe', role: 'visitor' };
const num = (v: unknown): number => Number(v) || 0;
let counter = 0;
const suffix = () => ' T' + Date.now().toString(36) + (counter++).toString(36);
const rowsOf = (e: string) => domainRepository.list(e, owner) as unknown as Array<Record<string, unknown>>;
const servico = (nome: string, preco: number) => domainRepository.create('Servico', { nome: nome + suffix(), preco, duracaoMin: 30 }, owner);
const barbeiro = () => domainRepository.create('Barbeiro', { nome: 'Barbeiro' + suffix(), especialidade: 'Degradê' }, owner);
const agendar = (values: Record<string, unknown>, actor = visitor) =>
  domainRepository.create('Agendamento', { cliente: 'Cliente' + suffix(), telefone: '+55 11 90000-0000', data: '2026-09-10', hora: '10:00', status: 'confirmado', ...values }, actor);

describe('Barbearia Imperial — regras da agenda', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT barb_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT barb_probe'); domainDatabase.exec('RELEASE SAVEPOINT barb_probe'); });

  it('o preço vem do serviço escolhido, não do formulário: Corte 45, Barba 35, Corte+Barba 70', () => {
    const corte = servico('Corte', 45); const barba = servico('Barba', 35); const combo = servico('Corte+Barba', 70);
    const b = barbeiro();
    expect(num(agendar({ servico: corte.id, barbeiro: b.id, hora: '09:00', preco: 999 }).preco)).toBe(45);
    expect(num(agendar({ servico: barba.id, barbeiro: b.id, hora: '11:00' }).preco)).toBe(35);
    expect(num(agendar({ servico: combo.id, barbeiro: b.id, hora: '12:00' }).preco)).toBe(70);
  });

  it('o mesmo barbeiro não recebe dois clientes no mesmo dia e horário; outro barbeiro ou outro horário passa', () => {
    const corte = servico('Corte', 45); const a = barbeiro(); const b = barbeiro();
    agendar({ servico: corte.id, barbeiro: a.id, data: '2026-09-11', hora: '15:00' });
    expect(() => agendar({ servico: corte.id, barbeiro: a.id, data: '2026-09-11', hora: '15:00' })).toThrow(/já tem um cliente/u);
    expect(agendar({ servico: corte.id, barbeiro: b.id, data: '2026-09-11', hora: '15:00' }).id).toBeTruthy();
    expect(agendar({ servico: corte.id, barbeiro: a.id, data: '2026-09-11', hora: '16:00' }).id).toBeTruthy();
  });

  it('cancelar libera a vaga; um agendamento cancelado ou atendido não muda mais de data, horário ou barbeiro', () => {
    const corte = servico('Corte', 45); const b = barbeiro();
    const first = agendar({ servico: corte.id, barbeiro: b.id, data: '2026-09-12', hora: '18:00' });
    const cancelled = domainRepository.transition('Agendamento', first.id, 'cancelado', num(first.version), owner);
    expect(cancelled.status).toBe('cancelado');
    expect(agendar({ servico: corte.id, barbeiro: b.id, data: '2026-09-12', hora: '18:00' }).id).toBeTruthy();
    // 平台的终态锁（closed-record）先于本产品的规则开口，两句话说的是同一件事
    expect(() => domainRepository.update('Agendamento', first.id, { hora: '19:00' }, num(cancelled.version), owner)).toThrow(/closed|não mudam mais/u);
  });

  it('o cliente anônimo agenda mas não lê a agenda dos outros; o dono lê e conclui', () => {
    const corte = servico('Corte', 45); const b = barbeiro();
    const booked = agendar({ servico: corte.id, barbeiro: b.id, data: '2026-09-13', hora: '09:00' });
    expect(String(booked.codigo)).toMatch(/^AG-\d{8}-\d{3}$/u);
    expect(() => domainRepository.list('Agendamento', visitor)).toThrow();
    expect(rowsOf('Agendamento').some(r => r.id === booked.id)).toBe(true);
    const done = domainRepository.transition('Agendamento', booked.id, 'atendido', num(booked.version), owner);
    expect(done.status).toBe('atendido');
    expect(() => domainRepository.transition('Agendamento', booked.id, 'cancelado', num(done.version), owner)).toThrow();
  });
  it('o conflito é detectado mesmo quando um lado guarda o nome do barbeiro e o outro o id — as duas formas da referência', () => {
    const corte = servico('Corte', 45); const b = barbeiro();
    // a semente grava o nome; o formulário grava o id. As duas apontam para a mesma linha.
    agendar({ servico: corte.id, barbeiro: String(b.nome), data: '2026-09-20', hora: '14:00' });
    expect(() => agendar({ servico: corte.id, barbeiro: b.id, data: '2026-09-20', hora: '14:00' })).toThrow(/já tem um cliente/u);
    expect(() => agendar({ servico: String(corte.nome), barbeiro: String(b.nome), data: '2026-09-20', hora: '14:00' })).toThrow(/já tem um cliente/u);
    expect(agendar({ servico: corte.id, barbeiro: b.id, data: '2026-09-20', hora: '15:00' }).id).toBeTruthy();
  });
});
