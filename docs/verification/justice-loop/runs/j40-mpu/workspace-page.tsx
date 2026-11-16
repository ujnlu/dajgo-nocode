// Betriebs-Arbeitsplatz — von Hand geschrieben, weil die Anforderung hier vier Dinge nennt,
// die keine Datensatzprojektion sind: FocusMode, AdaptiveWorkspace, die semantische Suche
// und der KI-Betriebsassistent (Engpaesse, Teamlast, Prozessvorschlaege). Alles darunter
// rechnet auf den echten Datensaetzen des Vertrags, nicht auf erfundenen Zahlen.
import { useMemo, useState } from 'react';
import type { DomainRecord } from '@/business';
import {
  ReadGate, ViewLink, ViewRoot, navigationRolesFor, useActor, useCreateRecord, usePermissions, useRecords, viewReachableBy,
} from '@/business';
import { FOCUS_RING, PAGE_PAD, PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';
import { viewById } from '@/contract';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Row = DomainRecord;
const STUFEN = ['Lead', 'Auftrag', 'Vollmacht', 'Aktenanforderung', 'Aktenanalyse', 'Maßnahme', 'Therapie/Beratung', 'Abstinenz', 'MPU Prüfung', 'Nachsorge'];
const PFLICHT_DOKUMENTE: Record<string, string[]> = {
  Aktenanalyse: ['Vollmacht', 'Führerscheinakte'],
  'Therapie/Beratung': ['Vollmacht', 'Führerscheinakte', 'Einwilligung'],
  Abstinenz: ['Vollmacht', 'Führerscheinakte', 'Einwilligung'],
  'MPU Prüfung': ['Vollmacht', 'Führerscheinakte', 'Einwilligung', 'Abstinenznachweis'],
  Nachsorge: ['Vollmacht', 'Führerscheinakte', 'Einwilligung', 'Abstinenznachweis', 'Gutachten'],
};
// Die semantische Schicht: umgangssprachliche Absicht -> Vertragsbegriffe. Ohne sie findet
// eine Teilstring-Suche nach "Rueckfall" oder "Geld" nichts, obwohl beides im System steht.
const ABSICHT: [RegExp, string[], string][] = [
  [/r(ü|ue)ckf(a|ä|ae)ll|abbruch|vers(ä|ae)umt|nicht erschienen|fehlt(e)? beim termin|abwesen/iu, ['Versäumt', 'Abstinenz'], 'Abbruch- und Rückfallsignale'],
  [/geld|zahlung|rechnung|offen(er)? betrag|schuld|mahnung/iu, ['Zahlung', 'Rechnung', 'Offen'], 'Finanzen'],
  [/akte|unterlage|beh(ö|oe)rde|f(ü|ue)hrerschein/iu, ['Führerscheinakte', 'Aktenanforderung', 'Aktenanalyse'], 'Aktenlage'],
  [/risiko|kritisch|eskalation|gef(ä|ae)hrdet/iu, ['Hoch', 'KRITISCH', 'ART9_SENSITIV'], 'Risiko'],
  [/termin|kalender|sitzung|beratung|therapie/iu, ['Therapie/Beratung', 'Einzelgespräch', 'Gruppe'], 'Termine'],
  [/pr(ü|ue)fung|mpu|gutachten|begutachtung/iu, ['MPU Prüfung', 'Gutachten'], 'MPU-Prüfung'],
  [/neu(e|er)? kunde|zugang|intake|interessent/iu, ['Lead', 'Neu', 'Kontaktiert'], 'Neuzugänge'],
];
const norm = (wert: unknown) => String(wert ?? '').toLocaleLowerCase('de-DE');
const heute = () => new Date().toISOString().slice(0, 10);
function naechsterWerktag(ab: string, versatz: number): string {
  const tag = new Date(`${ab}T00:00:00Z`);
  let gezaehlt = 0;
  while (gezaehlt <= versatz) {
    tag.setUTCDate(tag.getUTCDate() + 1);
    const wochentag = tag.getUTCDay();
    if (wochentag !== 0 && wochentag !== 6) gezaehlt += 1;
  }
  return tag.toISOString().slice(0, 10);
}

function ArbeitsplatzBody() {
  const { role } = useActor();
  const kunden = (useRecords('Customer').data ?? []) as Row[];
  const leads = (useRecords('Lead').data ?? []) as Row[];
  const aufgaben = (useRecords('FollowUpTask').data ?? []) as Row[];
  const schritte = (useRecords('WeeklyCareStep').data ?? []) as Row[];
  const dokumente = (useRecords('Document').data ?? []) as Row[];
  const zahlungen = (useRecords('Payment').data ?? []) as Row[];
  const standorte = (useRecords('Location').data ?? []) as Row[];
  const mitarbeiter = (useRecords('Employee').data ?? []) as Row[];
  const { create: neuerSchritt, isPending } = useCreateRecord('WeeklyCareStep');
  // Was diese Rolle von den vier Entitaeten der View nicht lesen darf. Eine Grenze muss
  // ausgesprochen werden: eine leere Seite liest sich als kaputtes Produkt, nicht als
  // Berechtigung — genau das meldet `smoke` als `denied-renders-empty`.
  const gesperrt = ([
    ['Customer', 'Kunden'], ['Lead', 'Leads'], ['FollowUpTask', 'Aufgaben'], ['Payment', 'Zahlungen'],
  ] as const).filter(([name]) => !usePermissions(name).canRead);

  const [fokus, setFokus] = useState(false);
  const [standort, setStandort] = useState('alle');
  const [suche, setSuche] = useState('');
  const [notiz, setNotiz] = useState<string | null>(null);

  const standortName = (id: unknown) => standorte.find(ort => ort.id === id)?.name ?? '';
  const imStandort = (satz: Row) => standort === 'alle' || String(satz.branch ?? '') === standort;
  const kundenImStandort = useMemo(() => kunden.filter(imStandort), [kunden, standort]);
  const leadsImStandort = useMemo(() => leads.filter(imStandort), [leads, standort]);

  // --- Engpaesse: welche Stufe haelt die meisten Faelle, und wie lange schon.
  const engpaesse = useMemo(() => STUFEN.map(stufe => {
    const drin = kundenImStandort.filter(kunde => String(kunde.stage ?? '') === stufe);
    const offeneAufgaben = aufgaben.filter(aufgabe => String(aufgabe.status ?? '') !== 'Erledigt'
      && drin.some(kunde => kunde.id === aufgabe.customer));
    return { stufe, faelle: drin.length, offeneAufgaben: offeneAufgaben.length };
  }).sort((a, b) => (b.faelle * 2 + b.offeneAufgaben) - (a.faelle * 2 + a.offeneAufgaben)), [kundenImStandort, aufgaben]);

  // --- Teamlast: offene Aufgaben und geplante Sitzungen je Mitarbeiter.
  const teamlast = useMemo(() => mitarbeiter.map(person => {
    const offen = aufgaben.filter(aufgabe => aufgabe.assignee === person.id && String(aufgabe.status ?? '') !== 'Erledigt').length;
    const sitzungen = schritte.filter(schritt => schritt.therapist === person.id && String(schritt.status ?? '') === 'Geplant').length;
    return { person, offen, sitzungen, last: offen + sitzungen };
  }).sort((a, b) => b.last - a.last), [mitarbeiter, aufgaben, schritte]);
  const mittlereLast = teamlast.length ? teamlast.reduce((summe, eintrag) => summe + eintrag.last, 0) / teamlast.length : 0;

  // --- Abwesenheitsmuster: zwei oder mehr versaeumte Sitzungen sind ein Muster, kein Zufall.
  const muster = useMemo(() => kundenImStandort.map(kunde => {
    const meine = schritte.filter(schritt => schritt.customer === kunde.id);
    const versaeumt = meine.filter(schritt => String(schritt.status ?? '') === 'Versäumt').length;
    return { kunde, versaeumt, gesamt: meine.length };
  }).filter(eintrag => eintrag.versaeumt >= 2).sort((a, b) => b.versaeumt - a.versaeumt), [kundenImStandort, schritte]);

  // --- Fehlende Pflichtdokumente je Fall.
  const luecken = useMemo(() => kundenImStandort.map(kunde => {
    const noetig = PFLICHT_DOKUMENTE[String(kunde.stage ?? '')] ?? [];
    const vorhanden = new Set(dokumente.filter(dok => dok.customer === kunde.id).map(dok => String(dok.docType ?? '')));
    const fehlend = noetig.filter(art => !vorhanden.has(art));
    return { kunde, fehlend };
  }).filter(eintrag => eintrag.fehlend.length > 0), [kundenImStandort, dokumente]);

  // --- Terminvorschlaege: freier Werktag, Therapeut mit der geringsten Last, kein Doppeltermin.
  const vorschlaege = useMemo(() => {
    const therapeuten = mitarbeiter.filter(person => String(person.domain ?? '') === 'Therapie' && String(person.status ?? '') === 'Aktiv');
    if (therapeuten.length === 0) return [];
    const offeneFaelle = kundenImStandort.filter(kunde => ['Maßnahme', 'Therapie/Beratung', 'Abstinenz'].includes(String(kunde.stage ?? ''))
      && !schritte.some(schritt => schritt.customer === kunde.id && String(schritt.status ?? '') === 'Geplant' && String(schritt.scheduledOn ?? '') >= heute()));
    return offeneFaelle.slice(0, 4).map((kunde, index) => {
      const tag = naechsterWerktag(heute(), index);
      const frei = therapeuten
        .map(person => ({
          person,
          belegt: schritte.some(schritt => schritt.therapist === person.id && String(schritt.scheduledOn ?? '') === tag),
          last: schritte.filter(schritt => schritt.therapist === person.id && String(schritt.status ?? '') === 'Geplant').length,
        }))
        .filter(eintrag => !eintrag.belegt)
        .sort((a, b) => a.last - b.last)[0];
      const konflikt = therapeuten.length - (frei ? 1 : 0);
      return { kunde, tag, frei, konflikt };
    });
  }, [kundenImStandort, mitarbeiter, schritte]);

  // --- Semantische Suche ueber alle Fallobjekte.
  const treffer = useMemo(() => {
    const frage = suche.trim();
    if (frage.length < 2) return null;
    const absichten = ABSICHT.filter(([muster]) => muster.test(frage));
    const begriffe = [frage, ...absichten.flatMap(([, woerter]) => woerter)].map(norm);
    const passt = (satz: Row, felder: string[]) => {
      const heuhaufen = felder.map(feld => norm(satz[feld])).join(' ');
      const getroffen = begriffe.filter(begriff => begriff.length >= 2 && heuhaufen.includes(begriff));
      return getroffen.length;
    };
    const sammeln = (saetze: Row[], felder: string[], art: string, view: string) => saetze
      .map(satz => ({ satz, art, view, punkte: passt(satz, felder) }))
      .filter(eintrag => eintrag.punkte > 0);
    const alle = [
      ...sammeln(kundenImStandort, ['name', 'stage', 'riskLevel', 'sensitivity', 'notes', 'measurePlan', 'tenant'], 'Kunde', 'customers'),
      ...sammeln(leadsImStandort, ['name', 'status', 'reason', 'notes', 'email'], 'Lead', 'leads'),
      ...sammeln(dokumente, ['title', 'docType', 'sensitivity', 'aiSummary', 'status'], 'Dokument', 'documents'),
      ...sammeln(schritte, ['topic', 'status', 'format', 'notes'], 'Betreuungsschritt', 'care-steps'),
      ...sammeln(zahlungen, ['code', 'status', 'method'], 'Zahlung', 'payments'),
    ].sort((a, b) => b.punkte - a.punkte).slice(0, 12);
    return { absichten: absichten.map(([, , name]) => name), alle };
  }, [suche, kundenImStandort, leadsImStandort, dokumente, schritte, zahlungen]);

  // Die beiden im Vertrag deklarierten Diagramme, aus denselben Datensaetzen gerechnet.
  const kundenJePhase = useMemo(() => STUFEN.map(stufe => ({
    name: stufe, wert: kundenImStandort.filter(kunde => String(kunde.stage ?? '') === stufe).length,
  })), [kundenImStandort]);
  const zahlungJeMonat = useMemo(() => {
    const nach = new Map<string, number>();
    for (const zahlung of zahlungen) {
      const bezahlt = String(zahlung.paidOn ?? '');
      if (bezahlt.length < 7) continue;
      const monat = bezahlt.slice(0, 7);
      nach.set(monat, (nach.get(monat) ?? 0) + Number(zahlung.amount ?? 0));
    }
    return [...nach.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, wert]) => ({ name, wert }));
  }, [zahlungen]);

  const meineAufgaben = aufgaben.filter(aufgabe => String(aufgabe.status ?? '') !== 'Erledigt');
  const heuteFaellig = meineAufgaben.filter(aufgabe => String(aufgabe.dueOn ?? '') <= heute());
  const offeneZahlungen = zahlungen.filter(zahlung => String(zahlung.status ?? '') === 'Offen');

  // AdaptiveWorkspace: welche Regionen diese Rolle ueberhaupt zu sehen bekommt, und in
  // welcher Reihenfolge. Nicht kosmetisch — eine Rolle ohne Finanzen bekommt keine
  // Finanzregion, und der Fokusmodus kuerzt jede Rolle auf ihre erste Region.
  const regionen = useMemo(() => {
    const alle = [
      { id: 'faellig', titel: 'Heute fällig', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'teamleiter', 'standard_user'] },
      { id: 'vorschlaege', titel: 'Terminvorschläge', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'teamleiter', 'standard_user'] },
      { id: 'luecken', titel: 'Fehlende Pflichtdokumente', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'teamleiter', 'standard_user'] },
      { id: 'muster', titel: 'Abwesenheitsmuster', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'teamleiter'] },
      { id: 'engpass', titel: 'KI-Betriebsassistent: Engpässe', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'teamleiter', 'ki_system'] },
      { id: 'teamlast', titel: 'KI-Betriebsassistent: Teamlast', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'teamleiter', 'ki_system'] },
      { id: 'finanzen', titel: 'Offene Zahlungen', fuer: ['ultra_admin', 'super_admin', 'domain_admin', 'kundenportal'] },
      { id: 'meineTermine', titel: 'Meine Termine', fuer: ['kundenportal'] },
      { id: 'meineDokumente', titel: 'Meine Dokumente', fuer: ['kundenportal'] },
    ].filter(region => region.fuer.includes(role));
    return fokus ? alle.slice(0, 2) : alle;
  }, [role, fokus]);
  const sichtbar = (id: string) => regionen.some(region => region.id === id);

  const karte = (titel: string, kinder: React.ReactNode, region: string) => (
    <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')} data-region={region} key={region}>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{titel}</h2>
      {kinder}
    </section>
  );

  return (
    <ViewRoot viewId="dashboard" className={cn(PAGE_PAD, 'grid gap-4')}
      data-adaptive-workspace="" data-workspace-role={role} data-workspace-regions={regionen.length}
      {...(fokus ? { 'data-focus-mode': '' } : {})}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Betriebs-Arbeitsplatz</h1>
          <p className="text-sm text-muted-foreground">
            AdaptiveWorkspace: {regionen.length} Region(en) für die Rolle <strong>{role}</strong>
            {standort !== 'alle' ? ` · Standort ${standortName(standort)}` : ' · alle Standorte'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm" htmlFor="standort-wahl">Standort</label>
          <select id="standort-wahl" name="standort" data-location-switcher=""
            className={cn('rounded-lg border border-border bg-background px-3 py-2 text-sm', FOCUS_RING)}
            value={standort} onChange={ereignis => setStandort(ereignis.target.value)}>
            <option value="alle">Alle Standorte</option>
            {standorte.map(ort => <option key={ort.id} value={ort.id}>{String(ort.name ?? '')}</option>)}
          </select>
          <button type="button" data-focus-toggle="" aria-pressed={fokus}
            className={cn(fokus ? PRIMARY_ACTION : SECONDARY_ACTION, FOCUS_RING)}
            onClick={() => setFokus(!fokus)}>
            {fokus ? 'FocusMode beenden' : 'FocusMode aktivieren'}
          </button>
        </div>
      </header>

      {gesperrt.length > 0 && (
        <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-1')}>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Nicht freigegeben</h2>
          {gesperrt.map(([name, label]) => (
            <p key={name} data-read-denied={name} className="text-sm text-muted-foreground">
              {label}: Für Ihre Rolle nicht freigegeben. Ihr Arbeitsplatz zeigt nur die Daten, die Ihnen zugeordnet sind.
            </p>
          ))}
        </section>
      )}

      {fokus && (
        <p className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm" role="status" data-focus-banner="">
          FocusMode ist aktiv: nur die zwei Regionen mit fälliger Arbeit sind sichtbar. {regionen.length} von 7 Regionen werden angezeigt.
        </p>
      )}

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')} data-semantic-search="">
        <label className="text-sm font-semibold" htmlFor="semantische-suche">Semantische Suche über Fälle, Leads, Dokumente, Sitzungen und Zahlungen</label>
        <input id="semantische-suche" name="semantischeSuche" type="search" data-search-input=""
          className={cn('w-full rounded-lg border border-border bg-background px-3 py-2 text-sm', FOCUS_RING)}
          placeholder="z. B. „wer ist rückfällig?“, „offenes Geld“, „Akte fehlt“"
          value={suche} onChange={ereignis => setSuche(ereignis.target.value)} />
        {treffer && (
          <div className="grid gap-2" data-search-results="">
            <p className="text-sm text-muted-foreground">
              {treffer.absichten.length > 0
                ? `Erkannte Absicht: ${treffer.absichten.join(', ')} — die Suche wurde um die passenden Fachbegriffe erweitert.`
                : 'Keine bekannte Absicht erkannt — es wird wörtlich gesucht.'}
              {' '}{treffer.alle.length} Treffer.
            </p>
            {treffer.alle.length === 0 && <p className="text-sm text-muted-foreground">Nichts gefunden. Versuchen Sie einen Begriff aus dem Fall, z. B. einen Namen oder eine Stufe.</p>}
            <ul className="grid gap-1">
              {treffer.alle.map(eintrag => (
                <li key={`${eintrag.art}-${eintrag.satz.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                  <span><strong>{eintrag.art}</strong> · {String(eintrag.satz.name ?? eintrag.satz.title ?? eintrag.satz.topic ?? eintrag.satz.code ?? '')}</span>
                  <ViewLink to={eintrag.view} className="text-sm underline underline-offset-2">öffnen</ViewLink>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {sichtbar('faellig') && karte('Heute fällig', (
          <>
            <p className="text-3xl font-black tabular-nums">{heuteFaellig.length}</p>
            <ul className="grid gap-1 text-sm">
              {heuteFaellig.slice(0, 5).map(aufgabe => (
                <li key={aufgabe.id} className="flex justify-between gap-2 border-t border-border pt-1">
                  <span>{String(aufgabe.title ?? '')}</span>
                  <span className="text-muted-foreground">{String(aufgabe.dueOn ?? '')}</span>
                </li>
              ))}
              {heuteFaellig.length === 0 && <li className="text-muted-foreground">Nichts fällig — der Rückstand ist abgearbeitet.</li>}
            </ul>
          </>
        ), 'faellig')}

        {sichtbar('vorschlaege') && karte('Terminvorschläge (Ressourcenlage)', (
          <ul className="grid gap-2 text-sm" data-appointment-suggestions="">
            {vorschlaege.length === 0 && <li className="text-muted-foreground">Alle laufenden Fälle haben einen geplanten Termin.</li>}
            {vorschlaege.map(vorschlag => (
              <li key={String(vorschlag.kunde.id)} className="grid gap-1 border-t border-border pt-2">
                <span><strong>{String(vorschlag.kunde.name ?? '')}</strong> · {String(vorschlag.kunde.stage ?? '')}</span>
                <span className="text-muted-foreground">
                  {vorschlag.frei
                    ? `Vorschlag: ${vorschlag.tag} bei ${String(vorschlag.frei.person.name ?? '')} (geringste Last: ${vorschlag.frei.last} geplante Sitzungen).`
                    : `Am ${vorschlag.tag} ist kein Therapeut frei — ${vorschlag.konflikt} Kollisionen.`}
                </span>
                {vorschlag.frei && (
                  <button type="button" disabled={isPending} data-suggestion-accept={String(vorschlag.kunde.id)}
                    className={cn(SECONDARY_ACTION, FOCUS_RING, 'justify-self-start text-sm')}
                    onClick={() => {
                      void neuerSchritt({
                        topic: `Beratungstermin ${String(vorschlag.kunde.name ?? '')}`,
                        customer: vorschlag.kunde.id, weekNumber: 1,
                        therapist: vorschlag.frei?.person.id, scheduledOn: vorschlag.tag,
                        format: 'Einzelgespräch', status: 'Geplant',
                        notes: 'Automatisch vorgeschlagen: freier Werktag, Therapeut mit der geringsten Last.',
                      }).then(() => setNotiz(`Termin am ${vorschlag.tag} angelegt.`)).catch(() => setNotiz('Termin konnte nicht angelegt werden.'));
                    }}>
                    Termin übernehmen
                  </button>
                )}
              </li>
            ))}
          </ul>
        ), 'vorschlaege')}

        {sichtbar('luecken') && karte('Fehlende Pflichtdokumente', (
          <ul className="grid gap-1 text-sm" data-missing-documents="">
            {luecken.length === 0 && <li className="text-muted-foreground">Alle Fälle sind vollständig belegt.</li>}
            {luecken.slice(0, 6).map(eintrag => (
              <li key={String(eintrag.kunde.id)} className="flex flex-wrap justify-between gap-2 border-t border-border pt-1">
                <span>{String(eintrag.kunde.name ?? '')} · {String(eintrag.kunde.stage ?? '')}</span>
                <span className="font-medium text-destructive">fehlt: {eintrag.fehlend.join(', ')}</span>
              </li>
            ))}
          </ul>
        ), 'luecken')}

        {sichtbar('muster') && karte('Abwesenheitsmuster (≥ 2 versäumte Sitzungen)', (
          <ul className="grid gap-1 text-sm" data-absence-pattern="">
            {muster.length === 0 && <li className="text-muted-foreground">Kein Fall mit wiederholten Versäumnissen.</li>}
            {muster.map(eintrag => (
              <li key={String(eintrag.kunde.id)} className="flex justify-between gap-2 border-t border-border pt-1">
                <span>{String(eintrag.kunde.name ?? '')}</span>
                <span className="font-semibold text-destructive">{eintrag.versaeumt} von {eintrag.gesamt} versäumt · Risiko {String(eintrag.kunde.riskLevel ?? '')}</span>
              </li>
            ))}
          </ul>
        ), 'muster')}

        {sichtbar('engpass') && karte('KI-Betriebsassistent: Engpässe und Prozessvorschläge', (
          <div className="grid gap-2 text-sm" data-ai-bottleneck="">
            {engpaesse.slice(0, 3).map((eintrag, rang) => (
              <p key={eintrag.stufe} className="border-t border-border pt-1">
                <strong>{rang + 1}. {eintrag.stufe}</strong> — {eintrag.faelle} Fall/Fälle, {eintrag.offeneAufgaben} offene Aufgaben.
                {rang === 0 && eintrag.faelle > 0 && ` Vorschlag: diese Stufe zuerst abbauen; ${eintrag.offeneAufgaben > eintrag.faelle ? 'die Aufgaben pro Fall häufen sich, also Aufgaben bündeln' : 'ein zusätzlicher Slot pro Woche reicht rechnerisch aus'}.`}
              </p>
            ))}
            {luecken.length > 0 && <p className="border-t border-border pt-1">Vorschlag: {luecken.length} Fall/Fälle warten auf Pflichtdokumente — Aktenanforderung vorziehen, sie blockiert die nächste Stufe.</p>}
          </div>
        ), 'engpass')}

        {sichtbar('teamlast') && karte('KI-Betriebsassistent: Teamlast', (
          <ul className="grid gap-1 text-sm" data-ai-team-load="">
            {teamlast.slice(0, 6).map(eintrag => (
              <li key={String(eintrag.person.id)} className="flex items-center justify-between gap-2 border-t border-border pt-1">
                <span>{String(eintrag.person.name ?? '')} · {String(eintrag.person.domain ?? '')}</span>
                <span className={cn('tabular-nums', eintrag.last > mittlereLast * 1.5 ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                  {eintrag.offen} Aufgaben · {eintrag.sitzungen} Sitzungen{eintrag.last > mittlereLast * 1.5 ? ' · überlastet' : ''}
                </span>
              </li>
            ))}
            <li className="border-t border-border pt-1 text-sm text-muted-foreground">Mittlere Last: {mittlereLast.toFixed(1)} Vorgänge je Person.</li>
          </ul>
        ), 'teamlast')}

        {sichtbar('meineTermine') && karte('Meine Termine', (
          <ul className="grid gap-1 text-sm">
            {schritte.length === 0 && <li className="text-muted-foreground">Noch keine Termine vereinbart.</li>}
            {schritte.slice(0, 6).map(schritt => (
              <li key={schritt.id} className="flex justify-between gap-2 border-t border-border pt-1">
                <span>{String(schritt.topic ?? '')}</span>
                <span className="text-muted-foreground">{String(schritt.scheduledOn ?? '')} · {String(schritt.status ?? '')}</span>
              </li>
            ))}
          </ul>
        ), 'meineTermine')}

        {sichtbar('meineDokumente') && karte('Meine Dokumente', (
          <ul className="grid gap-1 text-sm">
            {dokumente.length === 0 && <li className="text-muted-foreground">Noch keine Dokumente freigegeben.</li>}
            {dokumente.slice(0, 6).map(dok => (
              <li key={dok.id} className="flex justify-between gap-2 border-t border-border pt-1">
                <span>{String(dok.title ?? '')}</span>
                <span className="text-muted-foreground">{String(dok.docType ?? '')}</span>
              </li>
            ))}
          </ul>
        ), 'meineDokumente')}

        {sichtbar('finanzen') && karte('Offene Zahlungen', (
          <ul className="grid gap-1 text-sm">
            <li className="text-3xl font-black tabular-nums">{offeneZahlungen.length}</li>
            {offeneZahlungen.slice(0, 5).map(zahlung => (
              <li key={zahlung.id} className="flex justify-between gap-2 border-t border-border pt-1">
                <span>{String(zahlung.code ?? '')}</span><span className="text-muted-foreground">fällig {String(zahlung.dueOn ?? '')}</span>
              </li>
            ))}
          </ul>
        ), 'finanzen')}
      </div>

      {!fokus && (
        <div className="hidden gap-4 md:grid md:grid-cols-1 lg:grid-cols-2" data-workspace-charts="">
          <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Kunden je Prozessphase</h2>
            <div className="h-56" role="img" aria-label="Kunden je Prozessphase"
              data-chart-type="bar" data-chart-point-count={kundenJePhase.length} data-chart-invalid-count="0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={kundenJePhase} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} interval={0} angle={-35} textAnchor="end" height={64} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="wert" fill="var(--chart-1, #2563eb)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-2')}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Zahlungseingang je Monat</h2>
            <div className="h-56" role="img" aria-label="Zahlungseingang je Monat"
              data-chart-type="bar" data-chart-point-count={zahlungJeMonat.length} data-chart-invalid-count="0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={zahlungJeMonat} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="wert" fill="var(--chart-2, #16a34a)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}

      {notiz && <p className="rounded-lg border border-border p-3 text-sm" role="status" data-workspace-note="">{notiz}</p>}

      <p className="text-sm text-muted-foreground">
        Fälle im Blick: {kundenImStandort.length} · Leads: {leadsImStandort.length} · Dokumente: {dokumente.length} · Sitzungen: {schritte.length}
      </p>
    </ViewRoot>
  );
}

export default function DashboardPage() {
  const { role, visibleViewIds } = useActor();
  const view = viewById('dashboard');
  if (!view) return null;
  if (!viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) {
    return <p data-route-denied="" className="p-6 text-sm">Diese Seite ist für Ihre Rolle nicht verfügbar.</p>;
  }
  // The gate names an entity *this* role can read. Every role lands here, and they do not
  // read the same tables: the customer portal reads its own documents but never the customer
  // list, and the sales role reads customers but no payments. Gating the whole workspace on
  // one fixed entity turns one of those landings into a denial page — measured on both.
  return <ReadGate entity={role === 'kundenportal' ? 'Document' : 'Customer'}><ArbeitsplatzBody /></ReadGate>;
}
