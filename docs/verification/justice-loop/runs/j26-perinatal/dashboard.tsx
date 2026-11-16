// Bussola Perinatale — the hand-authored quiz page. A branching questionnaire (the tree
// the request wrote down) routes a parent to one of the eight services the product's own
// Service entity holds, with an optional secondary service, the Calendly link and the phone.
import { useMemo, useState } from 'react';
import { useRecords, ViewRoot } from '@/business';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { LoadingLines } from '@/components/structures/loading-state';
import { LoadFailure } from '@/components/structures/load-failure';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
type Step = { id: string; question: string; hint?: string; multi?: boolean; options: { label: string; next?: string; service?: number; secondary?: number }[]; next?: string; service?: number; secondary?: number };

// The decision tree, one node per question. `next` moves on, `service` ends the quiz;
// a node-level `next`/`service` applies after a multi-select question.
const TREE: Record<string, Step> = {
  start: { id: 'start', question: 'Per chi stai cercando aiuto?', hint: 'Scegli la risposta più vicina: potrai sempre tornare indietro.', options: [
    { label: 'Per me, in gravidanza', next: 'pregnancy' }, { label: 'Per mio figlio / mia figlia', next: 'age' }, { label: 'Per me, come genitore', next: 'parent' }, { label: 'Per la famiglia o la coppia', service: 8, secondary: 3 } ] },
  pregnancy: { id: 'pregnancy', question: 'Di cosa hai bisogno in questo momento?', options: [
    { label: 'Prepararmi al parto', service: 7, secondary: 3 }, { label: 'Sostegno emotivo', service: 3, secondary: 7 } ] },
  parent: { id: 'parent', question: 'Il tuo bambino è già nato?', hint: 'La risposta non cambia il servizio: serve solo a capire come accoglierti.', options: [
    { label: 'Sì, è già nato', service: 3, secondary: 8 }, { label: 'Non ancora', service: 3, secondary: 7 } ] },
  age: { id: 'age', question: 'Quanti anni ha?', options: [
    { label: 'Meno di 18 mesi', next: 'feeding' }, { label: 'Da 18 mesi a 5 anni', next: 'reason-toddler' }, { label: '6 anni o più', next: 'reason-child' } ] },
  feeding: { id: 'feeding', question: 'Come si nutre? (puoi scegliere più risposte)', multi: true, options: [
    { label: 'Al seno' }, { label: 'Con il biberon' }, { label: 'Allattamento misto' }, { label: 'Ha iniziato lo svezzamento' } ], next: 'gut' },
  gut: { id: 'gut', question: 'Ci sono fastidi intestinali (coliche, reflusso, stitichezza)?', options: [
    { label: 'Sì, spesso', next: 'reason-baby' }, { label: 'Qualche volta', next: 'reason-baby' }, { label: 'No', next: 'reason-baby' } ] },
  'reason-baby': { id: 'reason-baby', question: 'Qual è il motivo principale per cui ci scrivi?', options: [
    { label: 'Allattamento e poppate', service: 1 }, { label: 'Sonno e risvegli', service: 1, secondary: 2 }, { label: 'Pianto e coliche', service: 1, secondary: 3 }, { label: 'Vorrei solo un confronto', service: 1, secondary: 3 } ] },
  'reason-toddler': { id: 'reason-toddler', question: 'Qual è il motivo principale?', options: [
    { label: 'Sonno o allattamento', service: 2, secondary: 3 }, { label: 'Emozioni e comportamento', service: 5, secondary: 3 }, { label: 'Caratteristiche neurodivergenti', service: 4, secondary: 5 } ] },
  'reason-child': { id: 'reason-child', question: 'Qual è il motivo principale?', options: [
    { label: 'Difficoltà a scuola', service: 6, secondary: 4 }, { label: 'Caratteristiche neurodivergenti', service: 4, secondary: 6 }, { label: 'Regolazione delle emozioni', service: 5, secondary: 3 } ] },
};
const MAX_STEPS = 6;

function ServiceCard({ row, primary }: { row: Row; primary: boolean }) {
  const phone = String(row.phone ?? '');
  const url = String(row.calendlyUrl ?? '');
  return (
    <section data-record-id={row.id} data-quiz-service={primary ? 'primary' : 'secondary'} className={cn(SURFACE, SURFACE_PAD, primary ? 'border-primary/40' : '')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{primary ? 'Il servizio consigliato' : 'Può esserti utile anche'}</p>
      <h2 className={cn('mt-1 font-bold', primary ? 'text-2xl' : 'text-xl')} data-field-value="name">{String(row.name ?? '')}</h2>
      {row.tagline ? <p className="mt-1 text-sm text-muted-foreground" data-field-value="tagline">{String(row.tagline)}</p> : null}
      <p className="mt-4 leading-relaxed" data-field-value="description">{String(row.description ?? '')}</p>
      {row.duration ? <p className="mt-2 text-sm text-muted-foreground">Primo incontro: <span data-field-value="duration">{String(row.duration)}</span></p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <a href={url} target="_blank" rel="noreferrer" data-external-link="" data-field-value="calendlyUrl" className={primary ? PRIMARY_ACTION : SECONDARY_ACTION}>Prenota un colloquio</a>
        <a href={`tel:${phone.replace(/\s+/gu, '')}`} data-field-value="phone" className={SECONDARY_ACTION}>Chiama: {phone}</a>
      </div>
    </section>
  );
}

export default function DashboardView() {
  const { data, isPending, isError, refetch } = useRecords('Service');
  const [path, setPath] = useState<string[]>(['start']);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<{ service: number; secondary?: number } | null>(null);
  const rows = (data ?? []) as Row[];
  const current = TREE[path[path.length - 1]];
  const byNumber = useMemo(() => new Map(rows.map(row => [Number(row.number), row])), [rows]);
  const answer = (option: Step['options'][number]) => {
    setPicked(previous => ({ ...previous, [current.id]: [option.label] }));
    if (option.service) setResult({ service: option.service, secondary: option.secondary });
    else if (option.next) setPath(previous => [...previous, option.next as string]);
  };
  const advanceMulti = () => {
    if (current.service) setResult({ service: current.service, secondary: current.secondary });
    else if (current.next) setPath(previous => [...previous, current.next as string]);
  };
  const back = () => { if (result) { setResult(null); return; } if (path.length > 1) setPath(previous => previous.slice(0, -1)); };
  const restart = () => { setPath(['start']); setPicked({}); setResult(null); };
  const stepNumber = path.length;
  const progress = result ? 100 : Math.round(((stepNumber - 1) / MAX_STEPS) * 100);
  const primary = result ? byNumber.get(result.service) : undefined;
  const secondary = result?.secondary ? byNumber.get(result.secondary) : undefined;
  return (
    <ViewRoot viewId="dashboard" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-3xl')}>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{result ? 'Il tuo risultato' : `Domanda ${stepNumber}`}</span>
        <span>{progress}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Avanzamento del quiz">
        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${progress}%` }} />
      </div>
      {isPending ? <LoadingLines lines={4} /> : isError ? <LoadFailure onRetry={() => { void refetch(); }} /> : !result ? (
        <section key={current.id} className={cn(SURFACE, SURFACE_PAD, 'animate-in fade-in-0 slide-in-from-bottom-2 duration-300')} data-quiz-step={current.id} aria-live="polite">
          <h1 className="text-2xl font-bold tracking-tight">{current.question}</h1>
          {current.hint && <p className="mt-1 text-sm text-muted-foreground">{current.hint}</p>}
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {current.options.map(option => {
              const chosen = (picked[current.id] ?? []).includes(option.label);
              return (
                <li key={option.label}>
                  <button type="button" data-quiz-option={option.label} aria-pressed={current.multi ? chosen : undefined}
                    className={cn('w-full rounded-xl border bg-white px-4 py-4 text-start text-base font-medium shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', chosen ? 'border-primary' : 'border-border hover:border-primary/40')}
                    onClick={() => current.multi
                      ? setPicked(previous => ({ ...previous, [current.id]: chosen ? (previous[current.id] ?? []).filter(item => item !== option.label) : [...(previous[current.id] ?? []), option.label] }))
                      : answer(option)}>
                    {option.label}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-6 flex items-center justify-between gap-3">
            <button type="button" className={SECONDARY_ACTION} disabled={path.length === 1} onClick={back}>← Indietro</button>
            {current.multi && <button type="button" className={PRIMARY_ACTION} disabled={(picked[current.id] ?? []).length === 0} onClick={advanceMulti} data-quiz-continue="">Avanti →</button>}
          </div>
        </section>
      ) : (
        <div className="grid gap-5 animate-in fade-in-0 slide-in-from-bottom-2 duration-300" data-quiz-results="">
          <h1 className="text-3xl font-bold tracking-tight">Ecco il servizio adatto a voi</h1>
          <p className="text-muted-foreground">Le tue risposte: {path.map(id => (picked[id] ?? []).join(', ')).filter(Boolean).join(' · ')}</p>
          {primary ? <ServiceCard row={primary} primary /> : <p className="text-sm text-muted-foreground">Il servizio n. {result.service} non è ancora pubblicato.</p>}
          {secondary && <ServiceCard row={secondary} primary={false} />}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={SECONDARY_ACTION} onClick={back} data-quiz-back="">← Torna alle domande</button>
            <button type="button" className={SECONDARY_ACTION} onClick={restart} data-quiz-restart="">Ricomincia</button>
          </div>
        </div>
      )}
    </ViewRoot>
  );
}
