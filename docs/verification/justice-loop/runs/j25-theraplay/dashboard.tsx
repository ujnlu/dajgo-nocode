// Quiz Theraplay — the one hand-authored page of this product. Four questions, one at a
// time, then 2–3 activities filtered on every answer; when nothing matches exactly the
// time-of-day filter is relaxed and the page says so. Records come from the product's
// own Activity entity through `useRecords`, so the editorial console keeps feeding it.
import { useMemo, useState } from 'react';
import { useRecords, ViewRoot } from '@/business';
import { CONTRACT } from '@/business/localized-contract';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { LoadingLines } from '@/components/structures/loading-state';
import { LoadFailure } from '@/components/structures/load-failure';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
type Answers = Record<string, string>;
const ENTITY = 'Activity';
const STEPS = [
  { field: 'eta', question: 'Quanti anni ha il tuo bambino?', hint: 'Le attività sono pensate dai 18 mesi in su.' },
  { field: 'momento', question: 'In quale momento della giornata?', hint: 'Scegli quando vi dedicherete all\'attività.' },
  { field: 'obiettivo', question: 'Che cosa vorresti ottenere?', hint: 'Un obiettivo per volta: potrai rifare il quiz.' },
  { field: 'profiloSensoriale', question: 'Come reagisce agli stimoli sensoriali?', hint: 'Seeker cerca stimoli, Avoider li evita, Misto un po\' e un po\'.' },
] as const;

const list = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? value.split(/[,，、]\s*/u).filter(Boolean) : [];
function optionsOf(field: string): string[] {
  const entity = CONTRACT.entities.find(candidate => candidate.name === ENTITY);
  const column = entity?.fields.find(candidate => candidate.name === field) as { options?: readonly unknown[] } | undefined;
  return (column?.options ?? []).map(option => String(typeof option === 'object' && option !== null ? (option as { value?: unknown }).value ?? '' : option)).filter(Boolean);
}
// Every answer must hold. When nothing matches, filters are relaxed one at a time — the
// time of day first (the request's own rule), then the sensory profile — and the page says
// which ones it let go, so a parent knows why an evening activity is on a morning list.
function matches(row: Row, answers: Answers, relaxed: { momento?: boolean; profilo?: boolean } = {}): boolean {
  if (!list(row.eta).includes(answers.eta)) return false;
  if (!relaxed.momento && !list(row.momento).includes(answers.momento)) return false;
  if (String(row.obiettivo ?? '') !== answers.obiettivo) return false;
  if (relaxed.profilo) return true;
  const profile = list(row.profiloSensoriale);
  return answers.profiloSensoriale === 'Misto' ? profile.includes('Misto') : profile.includes(answers.profiloSensoriale);
}
const TIERS: { relaxed: { momento?: boolean; profilo?: boolean }; note: string | null }[] = [
  { relaxed: {}, note: null },
  { relaxed: { momento: true }, note: 'senza il filtro sul momento della giornata' },
  { relaxed: { momento: true, profilo: true }, note: 'senza il filtro sul momento della giornata e sul profilo sensoriale' },
];
function pickRandom(rows: Row[], seed: number): Row[] {
  const shuffled = rows.map((row, index) => ({ row, key: Math.sin(seed * 9301 + index * 49297) * 233280 })).sort((a, b) => a.key - b.key).map(entry => entry.row);
  return shuffled.slice(0, 3);
}

export default function DashboardView() {
  const { data, isPending, isError, refetch } = useRecords(ENTITY);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [seed, setSeed] = useState(1);
  const rows = (data ?? []) as Row[];
  const done = step >= STEPS.length;
  const result = useMemo(() => {
    if (!done) return null;
    // 2–3 activities: exact matches first (three at random when there are more), topped up
    // to two from the nearest tier when the exact set is a single activity.
    const chosen: Row[] = []; let note: string | null = null;
    for (const tier of TIERS) {
      const pool = rows.filter(row => matches(row, answers, tier.relaxed) && !chosen.some(picked => picked.id === row.id));
      for (const row of pickRandom(pool, seed)) if (chosen.length < 3) chosen.push(row);
      if (tier.note && pool.length > 0 && chosen.some(row => pool.includes(row))) note = note ?? tier.note;
      if (chosen.length >= 2) break;
    }
    return { rows: chosen, relaxed: note !== null, note };
  }, [done, rows, answers, seed]);
  const restart = () => { setAnswers({}); setStep(0); setSeed(1); };
  const current = STEPS[Math.min(step, STEPS.length - 1)];
  return (
    <ViewRoot viewId="dashboard" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-3xl')}>
      {isPending ? <LoadingLines lines={4} /> : isError ? <LoadFailure onRetry={() => { void refetch(); }} /> : !done ? (
        <section key={step} className={cn(SURFACE, SURFACE_PAD, 'animate-in fade-in-0 slide-in-from-bottom-2 duration-300')} data-quiz-step={step + 1} aria-live="polite">
          <div className="mb-4 flex items-center justify-between text-sm text-muted-foreground">
            <span>Domanda {step + 1} di {STEPS.length}</span>
            <span>{Math.round((step / STEPS.length) * 100)}%</span>
          </div>
          <div className="mb-6 h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={step} aria-label="Avanzamento del quiz">
            <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${(step / STEPS.length) * 100}%` }} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{current.question}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{current.hint}</p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {optionsOf(current.field).map(option => (
              <li key={option}>
                <button type="button" data-quiz-option={option}
                  className="w-full rounded-xl border border-border bg-white px-4 py-4 text-start text-base font-medium shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  onClick={() => { setAnswers(previous => ({ ...previous, [current.field]: option })); setStep(step + 1); }}>
                  {option}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex items-center justify-between">
            <button type="button" className={SECONDARY_ACTION} disabled={step === 0} onClick={() => setStep(Math.max(0, step - 1))}>← Indietro</button>
            <span className="text-xs text-muted-foreground">{Object.values(answers).filter(Boolean).join(' · ')}</span>
          </div>
        </section>
      ) : (
        <section className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300" data-quiz-results="">
          <h1 className="text-3xl font-bold tracking-tight">La tua routine di regolazione</h1>
          <p className="mt-2 text-muted-foreground">{answers.eta} · {answers.momento} · {answers.obiettivo} · {answers.profiloSensoriale}</p>
          {result?.relaxed && (
            <p className="mt-4 rounded-lg border border-border bg-white px-4 py-3 text-sm" data-quiz-relaxed="">
              Non ci sono abbastanza attività che corrispondono a tutti i criteri: ti mostriamo anche le più vicine, {result.note}.
            </p>
          )}
          {result && result.rows.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Nessuna attività trovata per questa combinazione. Prova a cambiare obiettivo o profilo.</p>}
          <ul className="mt-6 grid gap-5">
            {(result?.rows ?? []).map(row => (
              <li key={row.id} data-record-id={row.id} className={cn(SURFACE, SURFACE_PAD)}>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold" data-field-value="nome">{String(row.nome ?? '')}</h2>
                  <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground" data-field-value="categoriaTheraplay">{String(row.categoriaTheraplay ?? '')}</span>
                  <span className="rounded-full border border-primary px-3 py-1 text-xs font-semibold text-primary" data-field-value="durataMinuti">{String(row.durataMinuti ?? '')} min</span>
                </div>
                <ol className="mt-4 list-decimal space-y-1 ps-5 text-sm leading-relaxed" data-field-value="descrizione">
                  {String(row.descrizione ?? '').split(/\n+/u).map(line => line.replace(/^\d+[.)]\s*/u, '')).filter(Boolean).map((line, index) => <li key={index}>{line}</li>)}
                </ol>
                {String(row.materiali ?? '').trim() !== '' && (
                  <div className="mt-4 text-sm">
                    <span className="font-semibold">Materiali: </span>
                    <ul className="mt-1 flex flex-wrap gap-2" data-field-value="materiali">
                      {list(row.materiali).map(item => <li key={item} className="rounded-full bg-muted px-3 py-1 text-xs">{item}</li>)}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" className={PRIMARY_ACTION} onClick={restart} data-quiz-restart="">Ricomincia</button>
            <button type="button" className={SECONDARY_ACTION} onClick={() => setSeed(seed + 1)} data-quiz-reshuffle="">Prova altre attività</button>
          </div>
        </section>
      )}
    </ViewRoot>
  );
}
