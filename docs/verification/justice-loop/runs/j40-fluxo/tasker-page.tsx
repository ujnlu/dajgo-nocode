// TaskerPage — a hand-authored surface, because what this request asks for is a
// front-end state machine: a 10-second countdown, a call to /tasks/my-ip whose answer
// decides the next phase, the Network Information API, and a dark help modal. None of
// those is a record projection, so `ViewRenderer` cannot draw them. Every phase change
// is still written to the domain (ConnectionAttempt), which is what the history panel
// underneath reads back.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReadGate, ViewLink, ViewRoot, actionProps, entityFields, navigationRolesFor, optionLabel,
  useActor, useCreateRecord, useRecords, useRunAction, useTransitionRecord, viewReachableBy,
} from '@/business';
import type { DomainRecord } from '@/business';
import { FieldValue } from '@/components/structures/field-render';
import { FOCUS_RING, PAGE_PAD, PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';
import { viewById } from '@/contract';
import { HelpCircle } from 'lucide-react';
import { fetchIp, fetchLastIp, isSameIp } from './tasker-logic';

type Row = DomainRecord;
type NetKind = 'wifi' | 'movel' | 'desconhecido';
type Check = { kind: 'ok' | 'igual' | 'erro'; ip?: string; detail?: string };

const AVIAO_SEGUNDOS = 10;
const DIAGNOSTICOS = 50;
const AMARELO = 'bg-[#f5b301] text-[#1a1204] hover:bg-[#ffc521] border-[#f5b301]';
const PASSOS: [string, string][] = [
  ['1', 'Confira o historico de conexoes no fim da pagina e anote o ultimo IP.'],
  ['2', 'Ative o Modo Aviao por 15 segundos e espere o cronometro zerar.'],
  ['3', 'Desative o Modo Aviao e clique em Feito.'],
  ['4', 'Clique em Verificar IP. O sistema consulta /tasks/my-ip e compara com o ultimo IP.'],
  ['5', 'Com o IP alterado, clique em Iniciar Ciclo.'],
  ['6', 'Espere os 50 diagnosticos terminarem sem fechar a pagina.'],
];
const PROBLEMAS: [string, string][] = [
  ['Mesma conexao detectada', 'Deixe o Modo Aviao ligado por mais tempo, ou troque de rede antes de tentar de novo.'],
  ['Erro tecnico (500)', 'A consulta de IP falhou. Clique em Recarregar Conexao para tentar outra vez.'],
  ['Wi-Fi ligado', 'Desconecte o Wi-Fi e use dados moveis. Verificar IP e Iniciar Ciclo ficam bloqueados ate isso.'],
];

/** Network Information API, with the graceful degradation the request asks for. */
function lerRede(): NetKind {
  if (typeof navigator === 'undefined') return 'desconhecido';
  const conexao = (navigator as unknown as { connection?: { type?: string; effectiveType?: string } }).connection;
  if (!conexao) return 'desconhecido';
  const tipo = String(conexao.type ?? '');
  if (tipo === 'wifi') return 'wifi';
  if (tipo === 'cellular') return 'movel';
  return 'desconhecido';
}

function ModalAjuda({ aoFechar }: { aoFechar: () => void }) {
  useEffect(() => {
    const tecla = (evento: KeyboardEvent) => { if (evento.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aoFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      role="presentation" data-help-overlay="" onClick={evento => { if (evento.target === evento.currentTarget) aoFechar(); }}>
      <div className="mt-10 w-full max-w-lg rounded-xl border border-[#2a2f3a] bg-[#171a21] p-5 text-[#e6e8ee] shadow-2xl"
        role="dialog" aria-modal="true" aria-label="Como Completar uma Tarefa" data-help-modal="">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">Como Completar uma Tarefa</h2>
          <button type="button" className={cn('rounded-md border border-[#2a2f3a] px-3 py-1 text-lg leading-none', FOCUS_RING)}
            aria-label="Fechar" data-help-close="" onClick={aoFechar}>X</button>
        </div>
        <ol className="mt-4 grid gap-3">
          {PASSOS.map(([numero, texto]) => (
            <li key={numero} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f5b301] text-sm font-bold text-[#1a1204]">{numero}</span>
              <span className="text-sm leading-relaxed">{texto}</span>
            </li>
          ))}
        </ol>
        <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-[#f5b301]">Solucao de problemas</h3>
        <ul className="mt-2 grid gap-2" data-help-troubleshooting="">
          {PROBLEMAS.map(([titulo, texto]) => (
            <li key={titulo} className="rounded-lg border border-[#2a2f3a] p-3 text-sm">
              <strong className="block">{titulo}</strong>
              <span className="text-[#aeb4c2]">{texto}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function DashboardView() {
  const { data: tentativas } = useRecords('ConnectionAttempt');
  const linhas = (tentativas ?? []) as Row[];
  const { create } = useCreateRecord('ConnectionAttempt');
  const { transition } = useTransitionRecord('ConnectionAttempt');
  const { run } = useRunAction('ConnectionAttempt');
  const campos = entityFields('ConnectionAttempt');

  const [atual, setAtual] = useState<Row | null>(null);
  const fase = String(atual?.fase ?? 'idle');
  const [ajuda, setAjuda] = useState(false);
  const [restante, setRestante] = useState(AVIAO_SEGUNDOS);
  const [check, setCheck] = useState<Check | null>(null);
  const [rede, setRede] = useState<NetKind>('desconhecido');
  const [simularWifi, setSimularWifi] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const desligado = useRef<number>(0);
  // The address this device is known to hold right now. It starts as the newest one in the
  // history and is replaced by every answer /tasks/my-ip gives, so the "did it change"
  // question is asked against what we last saw rather than against a stale seeded row.
  const ultimoVisto = useRef<string>('');

  // Network Information API: le o tipo agora e escuta 'change'. Sem a API, nao bloqueia.
  useEffect(() => {
    const atualizar = () => setRede(lerRede());
    atualizar();
    const conexao = (navigator as unknown as { connection?: EventTarget }).connection;
    conexao?.addEventListener('change', atualizar);
    return () => conexao?.removeEventListener('change', atualizar);
  }, []);
  const wifi = simularWifi || rede === 'wifi';

  // Cronometro de 10 segundos da fase modo aviao.
  useEffect(() => {
    if (fase !== 'airplane_mode') return;
    if (restante <= 0) return;
    const marca = window.setTimeout(() => setRestante(valor => valor - 1), 1000);
    return () => window.clearTimeout(marca);
  }, [fase, restante]);

  const ultimoIp = useMemo(() => fetchLastIp(linhas.filter(linha => linha.id !== atual?.id)), [linhas, atual?.id]);

  const ativarAviao = useCallback(async () => {
    setCheck(null); setRestante(AVIAO_SEGUNDOS); setProgresso(0);
    desligado.current = Date.now();
    // The address held *before* the airplane-mode window is this attempt's lastIp. Asking
    // for it here rather than reading a seeded row is what makes "IP ainda nao mudou" a
    // reachable answer: skip the window and the same address comes back.
    const antes = await fetchIp(0).then(resposta => resposta.ip).catch(() => ultimoIp);
    ultimoVisto.current = antes;
    const criada = await create({
      codigo: `CX-${new Date().toISOString().slice(11, 19).replace(/:/gu, '')}`,
      fase: 'idle', ipAnterior: antes || undefined,
      conexao: wifi ? 'wifi' : rede === 'movel' ? 'dados_moveis' : 'desconhecido', diagnosticos: 0,
    }).catch(() => null);
    if (!criada) return;
    const movida = await transition(criada as Row, 'airplane_mode').catch(() => criada);
    setAtual((movida ?? criada) as Row);
  }, [create, transition, ultimoIp, wifi, rede]);

  const feito = useCallback(async () => {
    if (!atual) return;
    const movida = await transition(atual, 'verify_ip').catch(() => atual);
    setAtual(movida as Row);
  }, [atual, transition]);

  const verificarIp = useCallback(async (offlineSegundos: number) => {
    if (!atual) return;
    setCheck(null);
    let ip = '';
    try { ip = (await fetchIp(offlineSegundos)).ip; }
    catch (erro) { setCheck({ kind: 'erro', detail: erro instanceof Error ? erro.message : 'Falha ao consultar /tasks/my-ip.' }); return; }
    const anterior = ultimoVisto.current || String(atual.ipAnterior ?? '') || ultimoIp;
    ultimoVisto.current = ip;
    if (isSameIp(anterior, ip)) { setCheck({ kind: 'igual', ip }); return; }
    setCheck({ kind: 'ok', ip });
    const movida = await transition({ ...atual, ipAtual: ip } as Row, 'ready', { ipAtual: ip }).catch(() => atual);
    setAtual({ ...(movida as Row), ipAtual: ip });
  }, [atual, transition, ultimoIp]);

  const voltarAviao = useCallback(async () => {
    if (!atual) return;
    setCheck(null); setRestante(AVIAO_SEGUNDOS); desligado.current = Date.now();
    const movida = await transition(atual, 'airplane_mode').catch(() => atual);
    setAtual(movida as Row);
  }, [atual, transition]);

  const iniciarCiclo = useCallback(async () => {
    if (!atual) return;
    const movida = await transition(atual, 'running').catch(() => atual);
    setAtual(movida as Row);
    for (let passo = 1; passo <= DIAGNOSTICOS; passo += 1) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise(resolver => { window.setTimeout(resolver, 30); });
      setProgresso(passo);
    }
    // `run` answers with the command's own result, not with the record, so the phase the
    // workflow moved to has to be carried here rather than read off its return value.
    await run(movida as Row, 'concluir-diagnosticos').catch(() => null);
    setAtual({ ...(movida as Row), fase: 'complete', diagnosticos: DIAGNOSTICOS } as Row);
  }, [atual, transition, run]);

  const podeVerificar = fase === 'verify_ip' && !wifi;
  const podeIniciar = fase === 'ready' && !wifi;
  const historico = linhas.slice(0, 8);
  const colunas = campos.filter(campo => ['codigo', 'fase', 'ipAnterior', 'ipAtual', 'conexao', 'diagnosticos'].includes(String(campo.name)));

  return (
    <ViewRoot viewId="dashboard" className={cn(PAGE_PAD, 'mx-auto max-w-3xl')} data-fase={fase}>
      <header className="flex items-center justify-between gap-3 pb-4">
        <div>
          <h1 className="text-2xl font-bold">TaskerPage</h1>
          <p className="text-sm text-muted-foreground">Troque de IP com o Modo Aviao e execute o ciclo de {DIAGNOSTICOS} diagnosticos.</p>
        </div>
        <button type="button" className={cn(SECONDARY_ACTION, FOCUS_RING)} data-help-open="" aria-haspopup="dialog" onClick={() => setAjuda(true)}>
          <HelpCircle aria-hidden="true" className="mr-2 h-5 w-5" />
          Como funciona?
        </button>
      </header>
      {ajuda && <ModalAjuda aoFechar={() => setAjuda(false)} />}

      {wifi && (
        <p className="mb-4 rounded-lg border border-[#c4451e] bg-[#2a1410] p-3 text-sm font-semibold text-[#ffb4a2]" role="alert" data-wifi-warning="">
          Voce esta conectado via Wi-Fi. Desconecte o Wi-Fi e use dados moveis para continuar.
        </p>
      )}

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-4')} data-tasker-panel="">
        {fase === 'idle' && <p className="text-sm text-muted-foreground">Comece ativando o Modo Aviao. Os outros botoes ficam bloqueados ate a hora certa.</p>}

        {fase === 'airplane_mode' && (
          <div className="grid gap-3 text-center" data-airplane-lock="">
            <p className="text-sm" data-airplane-guidance="">Para validar sua conexao, certifique-se de sair do Wi-Fi, ative o Modo Aviao por 10 segundos e desative-o para obter um novo IP movel.</p>
            <span className={cn('font-mono text-6xl font-black tabular-nums', restante <= 10 ? 'animate-pulse text-[#f5b301]' : 'text-foreground')}
              data-countdown="" aria-live="polite">{String(restante).padStart(2, '0')}s</span>
            {restante <= 0 && <p className="text-sm font-semibold text-[#f5b301]" data-countdown-done="">Tempo esgotado! Desative o modo avião e clique Feito</p>}
          </div>
        )}

        {check?.kind === 'ok' && <p className="rounded-lg border border-[#2f7d4f] bg-[#122a1c] p-3 text-sm font-semibold text-[#7ee2a8]" role="status" data-ip-ok="">IP alterado com sucesso! Novo IP: {check.ip}</p>}
        {check?.kind === 'igual' && <p className="rounded-lg border border-[#8a6d1f] bg-[#2a2410] p-3 text-sm font-semibold text-[#f5d98b]" role="status" data-ip-same="">IP ainda não mudou. Tente ativar o modo avião novamente.</p>}
        {check?.kind === 'erro' && <p className="rounded-lg border border-[#c4451e] bg-[#2a1410] p-3 text-sm font-semibold text-[#ffb4a2]" role="alert" data-ip-error="">{check.detail}</p>}

        {fase === 'running' && (
          <div className="grid gap-2" data-cycle-progress="">
            <p className="text-sm">Ciclo em execucao — diagnostico {progresso} de {DIAGNOSTICOS}.</p>
            <div className="h-3 w-full overflow-hidden rounded-full bg-muted"><div className="h-full bg-[#f5b301] transition-all" style={{ width: `${(progresso / DIAGNOSTICOS) * 100}%` }} /></div>
          </div>
        )}
        {fase === 'complete' && <p className="rounded-lg border border-[#2f7d4f] bg-[#122a1c] p-3 text-sm font-semibold text-[#7ee2a8]" role="status" data-cycle-done="">Ciclo completo: {DIAGNOSTICOS} diagnosticos concluidos.</p>}

        <div className="grid gap-2">
          {(fase === 'idle' || fase === 'complete') && (
            <button type="button" className={cn(PRIMARY_ACTION, AMARELO, FOCUS_RING, 'h-14 justify-center text-lg font-bold')} data-acao="ativar-aviao" onClick={() => void ativarAviao()}>
              Ativar Modo Aviao
            </button>
          )}
          {fase === 'airplane_mode' && restante <= 0 && (
            <button type="button" className={cn(PRIMARY_ACTION, AMARELO, FOCUS_RING, 'h-14 justify-center text-lg font-bold')} data-acao="feito" onClick={() => void feito()}>
              Feito! Ja desativei o Modo Aviao
            </button>
          )}
          <button type="button" disabled={!podeVerificar} aria-disabled={!podeVerificar} data-acao="verificar-ip"
            className={cn(PRIMARY_ACTION, FOCUS_RING, 'h-12 justify-center', podeVerificar ? AMARELO : 'opacity-40')}
            onClick={() => void verificarIp(Math.round((Date.now() - desligado.current) / 1000))}>
            Verificar IP
          </button>
          <button type="button" disabled={!podeIniciar} aria-disabled={!podeIniciar} data-acao="iniciar-ciclo"
            className={cn(PRIMARY_ACTION, FOCUS_RING, 'h-12 justify-center', podeIniciar ? AMARELO : 'opacity-40')}
            onClick={() => void iniciarCiclo()}>
            Iniciar Ciclo
          </button>
          {check?.kind === 'igual' && (
            <button type="button" className={cn(SECONDARY_ACTION, FOCUS_RING, 'justify-center')} data-acao="voltar-aviao" onClick={() => void voltarAviao()}>
              Voltar para o Modo Aviao
            </button>
          )}
          {check?.kind === 'erro' && (
            <button type="button" className={cn(SECONDARY_ACTION, FOCUS_RING, 'justify-center')} data-acao="recarregar" onClick={() => void verificarIp(Math.round((Date.now() - desligado.current) / 1000))}>
              Recarregar Conexão
            </button>
          )}
          {fase === 'verify_ip' && (
            <button type="button" className={cn(SECONDARY_ACTION, FOCUS_RING, 'justify-center text-xs')} data-acao="verificar-sem-aviao" onClick={() => void verificarIp(0)}>
              Nao ativei o Modo Aviao — verificar mesmo assim
            </button>
          )}
          {atual && (
            <span {...actionProps('concluir-diagnosticos')} className="text-xs text-muted-foreground">
              Comando do ciclo: {DIAGNOSTICOS} diagnosticos
            </span>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" name="simularWifi" checked={simularWifi} onChange={evento => setSimularWifi(evento.target.checked)} data-wifi-simulate="" />
          Simular Wi-Fi (para revisao em aparelho sem Network Information API — leitura real: {rede})
        </label>
      </section>

      <section className={cn(SURFACE, SURFACE_PAD, 'mt-5 grid gap-2')} data-history-panel="">
        <h2 className="text-base font-semibold">Historico de conexoes</h2>
        {historico.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma tentativa registrada ainda.</p>}
        {historico.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>{colunas.map(campo => <th key={String(campo.name)} className="p-2 text-start text-xs uppercase text-muted-foreground">{String(campo.label ?? campo.name)}</th>)}</tr></thead>
              <tbody>
                {historico.map(linha => (
                  <tr key={linha.id} className="border-t border-border" data-record-id={linha.id}>
                    {colunas.map(campo => (
                      <td key={String(campo.name)} className="p-2 align-top">
                        {String(campo.name) === 'codigo'
                          ? <ViewLink to="tentativa" className="underline underline-offset-2">{String(linha.codigo ?? '')}</ViewLink>
                          : String(campo.name) === 'fase'
                            ? optionLabel('ConnectionAttempt', 'fase', String(linha.fase ?? ''))
                            : <FieldValue field={campo} value={linha[String(campo.name)]} />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </ViewRoot>
  );
}

export default function DashboardPage() {
  const { role, visibleViewIds } = useActor();
  const view = viewById('dashboard');
  if (!view) return null;
  if (!viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) {
    return <p data-route-denied="" className="p-6 text-sm">Esta pagina nao esta disponivel para o seu perfil.</p>;
  }
  return <ReadGate entity="ConnectionAttempt"><DashboardView /></ReadGate>;
}
