import type { MutationAuthorizationContext } from './mutation-authorization';
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};
type Values = Record<string, unknown>;

export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

// O estoque é a única coisa deste produto que o contrato não consegue dizer: a quantidade
// mora em `Produto` e quem a move é `MovimentacaoEstoque`. Duas regras, e as duas leem
// outra linha — por isso estão aqui e não no payload.
//
//   1. Saída ou baixa maior que o saldo é recusada (400). O pedido diz "库存不能为负" e o
//      caminho contrário — deixar entrar e corrigir depois — grava um saldo negativo que
//      nenhuma tela distingue de um erro de digitação.
//   2. Toda movimentação grava de volta em `Produto.quantidadeEstoque` e recalcula
//      `nivelEstoque` (Esgotado / Baixo / Normal), que é o alerta que a lista de estoque e
//      o painel leem. Sem esta parte o "alerta de estoque baixo" seria uma coluna que
//      ninguém escreve.
//
// `Ajuste` é um acerto de inventário: a quantidade informada passa a ser o saldo.
const SIGNED: Record<string, number> = { Entrada: 1, Saída: -1, Baixa: -1 };

type ProdutoRow = { id: string; nome: string; quantidadeEstoque: number; quantidadeMinima: number };

function produtoDe(reference: unknown): ProdutoRow | null {
  const key = typeof reference === 'string' ? reference : '';
  if (key === '') return null;
  // A referência chega de dois jeitos: o id que o formulário guarda e o valor do campo de
  // identidade que a semente escreve. Os dois são aceitos — este repositório já pagou uma
  // vez por consultar só pelo id.
  const row = domainDatabase.prepare(
    'SELECT id, data FROM manus_records WHERE entity = ? AND (id = ? OR json_extract(data, \'$.nome\') = ?) LIMIT 1',
  ).get('Produto', key, key) as { id: string; data: string } | undefined;
  if (!row) return null;
  const data = JSON.parse(row.data) as Record<string, unknown>;
  return {
    id: row.id,
    nome: String(data.nome ?? ''),
    quantidadeEstoque: Number(data.quantidadeEstoque ?? 0),
    quantidadeMinima: Number(data.quantidadeMinima ?? 0),
  };
}

function nivelPara(saldo: number, minimo: number): string {
  if (saldo <= 0) return 'Esgotado';
  if (saldo <= minimo) return 'Baixo';
  return 'Normal';
}

function gravaSaldo(produto: ProdutoRow, saldo: number): void {
  const row = domainDatabase.prepare('SELECT data FROM manus_records WHERE id = ?')
    .get(produto.id) as { data: string } | undefined;
  if (!row) return;
  const data = JSON.parse(row.data) as Record<string, unknown>;
  data.quantidadeEstoque = saldo;
  data.nivelEstoque = nivelPara(saldo, Number(data.quantidadeMinima ?? produto.quantidadeMinima));
  domainDatabase.prepare('UPDATE manus_records SET data = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(data), Date.now(), produto.id);
}

function saldoDepois(produto: ProdutoRow, tipo: string, quantidade: number): number {
  if (tipo === 'Ajuste') return quantidade;
  return produto.quantidadeEstoque + (SIGNED[tipo] ?? 0) * quantidade;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'MovimentacaoEstoque') return;
    const tipo = String(input.tipo ?? '');
    const quantidade = Number(input.quantidade ?? 0);
    const produto = produtoDe(input.produto);
    if (!produto) return;
    const saldo = saldoDepois(produto, tipo, quantidade);
    if (saldo < 0) {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        `Estoque insuficiente de ${produto.nome}: saldo atual ${produto.quantidadeEstoque}, `
        + `movimentação de ${quantidade}. A quantidade em estoque não pode ficar negativa.`,
      );
    }
  },
  afterCreate(record, context) {
    if (context.entity !== 'MovimentacaoEstoque') return;
    const produto = produtoDe(record.produto);
    if (!produto) return;
    gravaSaldo(produto, saldoDepois(produto, String(record.tipo ?? ''), Number(record.quantidade ?? 0)));
  },
};
