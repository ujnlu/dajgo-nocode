// Chat da equipe — o pedido pede três coisas que a lista genérica não dá: público e privado
// separados, as mensagens agrupadas por semana, e a deduplicação por chave para a mesma
// operação não aparecer duas vezes quando chega pelo tempo real e pela releitura.
import { useMemo, useState } from 'react';
import { useCreateRecord, useRecords, useRemoveRecord, ViewRoot, navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { EntityListView } from '@/components/structures/entity-list-view';
import { viewById } from '@/contract';
import { pick } from '@/components/structures/copy';
import { weekLabel } from '@/components/structures/field-work';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const KINDS = ['Público', 'Privado', 'Sistema'] as const;

function ChatViewBody({ view }: { view: NonNullable<ReturnType<typeof viewById>> }) {
  // `refreshMs` é o tempo real desta tela: mensagem nova da equipe aparece sozinha.
  const messages = (useRecords('ChatMessage', { refreshMs: 5000 }).data ?? []) as Row[];
  const { create } = useCreateRecord('ChatMessage');
  const { remove } = useRemoveRecord('ChatMessage');
  const [tab, setTab] = useState<(typeof KINDS)[number]>('Público');
  const [body, setBody] = useState('');
  const [recipient, setRecipient] = useState('Coordenação');
  const sender = 'Eletricista';

  // Deduplicação: a mesma chave só vira uma linha na tela.
  const visible = useMemo(() => {
    const seen = new Set<string>();
    return messages
      .filter(row => String(row.kind ?? 'Público') === tab)
      // Privado é só entre quem enviou e quem recebeu.
      .filter(row => tab !== 'Privado' || [String(row.sender ?? ''), String(row.recipient ?? '')].includes(sender))
      .filter(row => { const key = String(row.dedupeKey ?? row.id); if (seen.has(key)) return false; seen.add(key); return true; })
      .sort((left, right) => String(left.sentOn ?? '').localeCompare(String(right.sentOn ?? '')));
  }, [messages, tab]);

  // Por semana, como o pedido pede que o histórico seja guardado.
  const weeks = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const row of visible) {
      const label = weekLabel(String(row.sentOn ?? ''));
      groups.set(label, [...(groups.get(label) ?? []), row]);
    }
    return [...groups.entries()];
  }, [visible]);

  const send = async () => {
    if (!body.trim()) return;
    await create({ kind: tab, sender, recipient: tab === 'Privado' ? recipient : '', body: body.trim(),
      dedupeKey: `${sender}-${Date.now()}`, sentOn: new Date().toISOString() }).catch(() => null);
    setBody('');
  };

  return (
    <ViewRoot viewId="chat" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-3xl')}>
      <h1 className="text-2xl font-bold tracking-tight">Chat da equipe</h1>
      <p className="text-base text-muted-foreground">Mensagens públicas, conversas privadas e o registro automático das operações — tudo guardado por semana.</p>
      <div className="flex flex-wrap gap-2" role="tablist">
        {KINDS.map(kind => (
          <button key={kind} type="button" role="tab" aria-selected={tab === kind} data-chat-tab={kind}
            className={cn(tab === kind ? PRIMARY_ACTION : SECONDARY_ACTION)} onClick={() => setTab(kind)}>
            {kind} ({messages.filter(row => String(row.kind ?? 'Público') === kind).length})
          </button>
        ))}
      </div>
      {tab !== 'Sistema' && (
        <div className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')}>
          {tab === 'Privado' && (
            <select className="rounded-lg border border-border bg-background px-3 py-2 text-sm" value={recipient} data-chat-recipient="" onChange={event => setRecipient(event.target.value)}>
              {['Coordenação', 'Eletricista', 'Supervisão'].map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Mensagem</span>
            <textarea className="min-h-20 rounded-lg border border-border bg-background px-3 py-2 text-sm" value={body} data-chat-body="" onChange={event => setBody(event.target.value)} placeholder="Escreva para a equipe" />
          </label>
          <span><button type="button" className={PRIMARY_ACTION} data-chat-send="" onClick={() => { void send(); }}>Enviar mensagem</button></span>
        </div>
      )}
      <div className="grid gap-4">
        {weeks.map(([label, rows]) => (
          <section key={label} className="grid gap-2" data-chat-week={label}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{label}</h2>
            {rows.map(row => (
              <article key={row.id} data-record-id={row.id} className={cn(SURFACE, 'px-4 py-3 text-sm')}>
                <p className="flex flex-wrap items-baseline gap-2">
                  <span className="font-semibold" data-field-value="">{String(row.sender ?? '')}</span>
                  {String(row.recipient ?? '') && <span className="text-xs text-muted-foreground" data-field-value="">para {String(row.recipient ?? '')}</span>}
                  <span className="text-xs text-muted-foreground" data-field-value="">{new Date(String(row.sentOn ?? '')).toLocaleString('pt-BR')}</span>
                </p>
                <p data-field-value="">{String(row.body ?? '')}</p>
                {String(row.sender ?? '') === sender && (
                  <button type="button" className={cn(SECONDARY_ACTION, 'mt-2 px-2 py-1 text-xs')} data-business-capability="delete" data-business-action="delete" data-chat-delete="" onClick={() => { void remove(row as never); }}>Apagar</button>
                )}
              </article>
            ))}
          </section>
        ))}
        {weeks.length === 0 && <p data-empty-state="" className={cn(SURFACE, SURFACE_PAD, 'text-sm text-muted-foreground')}>Nenhuma mensagem nesta aba ainda. Escreva a primeira acima — ela fica guardada na semana corrente.</p>}
      </div>
    </ViewRoot>
  );
}

// Os dois portões que uma página fora do `ViewRenderer` perde, na forma que
// `references/changing-generated-code.md` define.
export default function ChatView() {
  const view = viewById('chat');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('chat', role, navigationRolesFor('chat'), visibleViewIds)) {
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>{pick({ zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。', en: 'Your role cannot open this page. The navigation lists the ones it can.', pt: 'Seu perfil não pode abrir esta página. A navegação lista as que ele pode.', ko: '현재 역할은 이 페이지를 열 수 없습니다.', tr: 'Rolünüz bu sayfayı açamıyor.' })}</p>
      </div>
    );
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <ChatViewBody view={view} />
      <details open className="mx-auto max-w-3xl rounded-xl border border-border">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Todas as mensagens (tabela completa)</summary>
        <div className="px-2 pb-2"><EntityListView view={view} embedded /></div>
      </details>
    </ReadGate>
  );
}
