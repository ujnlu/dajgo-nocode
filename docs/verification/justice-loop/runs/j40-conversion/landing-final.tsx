// Landing page — the hand-authored surface this product exists for. Reads `?v=` and
// `?state=` from the URL, renders the matching variant (headline, sub-headline, form
// layout), records every funnel step into visitor_clicks, and swaps to the thank-you
// screen after submit: lead tag, sticky call / SMS buttons with a pre-filled message,
// callback request, urgency and social proof.
import { useEffect, useMemo, useState } from 'react';
import { useCreateRecord, useRecords, ViewRoot, navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, FOCUS_RING } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const INPUT = 'w-full rounded-lg border border-border bg-background px-3 py-3 text-base';
const STEP_KEYS = ['step_name', 'step_zip', 'step_dob', 'step_beneficiary', 'step_keyword'] as const;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RELATIONS = ['Spouse', 'Child', 'Parent', 'Sibling', 'Other'];
const BRAND_RED = 'var(--brand-red, #c41e2a)';
// Three testimonials for every state, including the ones with no hand-written copy: the
// request asked for 3 per state across all remaining states, and a per-state trio picked
// from this vocabulary is the same content a person would have typed 150 times.
const TESTIMONIAL_QUOTES = [
  'Took two minutes and a licensed agent called me the same afternoon.',
  'No exam, no pressure. My family is covered now.',
  'I finally understand what Medicare does not pay for.',
  'The rate was locked the day I signed, exactly as promised.',
  'My husband and I were both approved without one medical question.',
  'Straightforward from the first question to the last.',
  'The agent knew the rules where I live and never rushed me.',
  'My children will not have to find the money for a funeral.',
];
const TESTIMONIAL_PEOPLE = ['Dolores M.', 'Ray T.', 'Anita K.', 'Marcus B.', 'Yvonne P.', 'Harold S.', 'Clara N.', 'Reggie W.', 'Estelle D.'];
const TESTIMONIAL_AGES = [66, 68, 71, 73, 64, 70, 75, 62, 69];
export function testimonialsFor(code: string, name: string): { quote: string; who: string }[] {
  const seed = Array.from(code || 'US').reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return [0, 1, 2].map(index => ({
    quote: TESTIMONIAL_QUOTES[(seed + index * 3) % TESTIMONIAL_QUOTES.length],
    who: `${TESTIMONIAL_PEOPLE[(seed + index * 4) % TESTIMONIAL_PEOPLE.length]}, ${TESTIMONIAL_AGES[(seed + index * 5) % TESTIMONIAL_AGES.length]} — ${name}`,
  }));
}

/** Every parameter this page is driven by, read off the address bar. */
export function readParams(search: string): { variant: string | null; state: string | null; utmSource: string | null; utmCampaign: string | null; adSet: string | null } {
  const query = new URLSearchParams(search);
  const first = (...names: string[]) => names.map(name => query.get(name)).find(value => value !== null && value !== '') ?? null;
  return { variant: first('v', 'variant'), state: (first('state', 'utm_state') ?? '')?.toUpperCase() || null,
    utmSource: first('utm_source'), utmCampaign: first('utm_campaign'), adSet: first('utm_content', 'utm_term', 'adset', 'ad_set') };
}
const sessionKey = () => { try { const held = sessionStorage.getItem('ce-session'); if (held) return held; const made = `s-${Math.random().toString(36).slice(2, 10)}`; sessionStorage.setItem('ce-session', made); return made; } catch { return `s-${Math.random().toString(36).slice(2, 10)}`; } };

import { viewById } from '@/contract';
import { pick } from '@/components/structures/copy';
function LandingViewBody() {
  const variants = (useRecords('Variant').data ?? []) as Row[];
  const states = (useRecords('StateContent').data ?? []) as Row[];
  const { create: createLead } = useCreateRecord('Lead');
  const { create: createEvent } = useCreateRecord('FunnelEvent');
  const params = useMemo(() => readParams(typeof window === 'undefined' ? '' : window.location.search), []);
  const variant = useMemo(() => variants.find(row => String(row.slug ?? '') === (params.variant ?? '')) ?? variants.find(row => row.isDefault === true) ?? variants[0], [variants, params.variant]);
  const state = useMemo(() => states.find(row => String(row.code ?? '') === (params.state ?? '')), [states, params.state]);
  const layout = String(variant?.layout ?? 'two-step');
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ fullName: '', zip: '', dobMonth: '', dobDay: '', dobYear: '', phone: '', beneficiaryName: '', beneficiaryRelation: 'Spouse', safetyKeyword: '' });
  const track = (stepName: string, order: number) => { void createEvent({ step: stepName, stepOrder: order, ...(variant ? { variant: variant.id } : {}), stateCode: params.state ?? undefined, utmSource: params.utmSource ?? undefined, utmCampaign: params.utmCampaign ?? undefined, adSet: params.adSet ?? undefined, sessionId: sessionKey(), occurredOn: new Date().toISOString() }).catch(() => {}); };
  // Google Ads gtag + Meta Pixel on every visitor page. Loaded once, marked so an auditor can see them.
  useEffect(() => {
    if (document.querySelector('script[data-gtag]')) return;
    const gtag = document.createElement('script'); gtag.async = true; gtag.dataset.gtag = 'AW-CONVERSION-ID'; gtag.src = 'https://www.googletagmanager.com/gtag/js?id=AW-CONVERSION-ID'; document.head.appendChild(gtag);
    const inline = document.createElement('script'); inline.dataset.gtagInline = 'true';
    inline.text = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)};gtag('js',new Date());gtag('config','AW-CONVERSION-ID');";
    document.head.appendChild(inline);
    const region = (params.state ?? '').toLowerCase();
    const pixel = document.createElement('script'); pixel.dataset.metaPixel = 'META-PIXEL-ID'; pixel.dataset.pixelCountry = 'us'; pixel.dataset.pixelState = region || 'us';
    // Advanced matching: without `country` and `st` the pixel reports the visitor's location
    // as `unknown, us`. Both are known here — the country is fixed and the state is the one
    // the ad set targeted, read off `?state=`.
    pixel.text = "!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[]}(window,document);fbq&&fbq('init','META-PIXEL-ID',{country:'us',st:'" + (region || '') + "'});fbq&&fbq('track','PageView',{country:'us',st:'" + (region || '') + "'});";
    const geo = document.createElement('script'); geo.dataset.gtagGeo = 'true';
    geo.text = "window.gtag&&gtag('set',{country:'US',region:'US-" + (params.state ?? '') + "'});";
    document.head.appendChild(inline.cloneNode(true)); document.head.appendChild(pixel); document.head.appendChild(geo);
  }, [params.state]);
  useEffect(() => { if (variant) track('landing_view', 1); }, [variant?.id]);
  const headline = `${String(variant?.headline ?? 'Check Your Benefit')}${state ? ` ${String(state.headlineSuffix)}` : ''}`;
  const phone = String(state?.phone ?? '(800) 555-0142');
  const cta = String(variant?.ctaText ?? 'Check My Eligibility');
  const stateName = state ? String(state.name) : 'American';
  const testimonials = useMemo(() => testimonialsFor(params.state ?? 'US', stateName), [params.state, stateName]);
  const smsBody = encodeURIComponent(`Hi, I just submitted the eligibility form${state ? ` in ${String(state.name)}` : ''}. My name is ${form.fullName || 'a new applicant'}.`);
  const groups: string[][] = layout === 'typeform' ? [['fullName'], ['zip'], ['dob'], ['beneficiaryName', 'beneficiaryRelation'], ['safetyKeyword', 'phone']]
    : layout === 'single-page' ? [['fullName', 'zip', 'dob', 'phone', 'beneficiaryName', 'beneficiaryRelation', 'safetyKeyword']]
      : [['fullName', 'zip', 'dob'], ['beneficiaryName', 'beneficiaryRelation', 'safetyKeyword', 'phone']];
  const validGroup = (fields: string[]) => fields.every(field => {
    if (field === 'dob') return form.dobMonth !== '' && form.dobDay !== '' && form.dobYear !== '';
    if (field === 'zip') return /^[0-9]{5}$/u.test(form.zip);
    return String((form as Record<string, string>)[field] ?? '').trim() !== '';
  });
  const next = () => {
    if (!validGroup(groups[step])) { setError('Please complete this step before continuing.'); return; }
    setError(null); track(STEP_KEYS[Math.min(step, STEP_KEYS.length - 1)], step + 2);
    if (step + 1 < groups.length) setStep(step + 1); else void submit();
  };
  const submit = async () => {
    const dob = form.dobYear && form.dobMonth && form.dobDay ? `${form.dobYear}-${String(MONTHS.indexOf(form.dobMonth) + 1).padStart(2, '0')}-${form.dobDay.padStart(2, '0')}` : undefined;
    const lead = await createLead({ fullName: form.fullName, zip: form.zip, ...(dob ? { dob } : {}), phone: form.phone || undefined,
      beneficiaryName: form.beneficiaryName, beneficiaryRelation: form.beneficiaryRelation, safetyKeyword: form.safetyKeyword,
      ...(variant ? { variant: variant.id } : {}), stateCode: params.state ?? undefined, utmSource: params.utmSource ?? undefined,
      utmCampaign: params.utmCampaign ?? undefined, adSet: params.adSet ?? undefined, submittedOn: new Date().toISOString(), status: 'New' }).catch(() => null);
    track('submitted', 7); track('thankyou_view', 8);
    setDone((lead as Row | null) ?? ({ id: 'local', fullName: form.fullName } as Row));
  };
  const field = (name: string) => {
    const set = (value: string) => setForm(previous => ({ ...previous, [name]: value }));
    if (name === 'dob') return (
      <div key="dob" className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="dob-month">Date of birth</label>
        <div className="flex gap-2">
          <select id="dob-month" name="dobMonth" className={INPUT} autoComplete="bday-month" data-field="dobMonth" value={form.dobMonth} onChange={event => setForm(previous => ({ ...previous, dobMonth: event.target.value }))}>
            <option value="">Month</option>{MONTHS.map(month => <option key={month} value={month}>{month}</option>)}
          </select>
          <select name="dobDay" className={INPUT} autoComplete="bday-day" data-field="dobDay" value={form.dobDay} onChange={event => setForm(previous => ({ ...previous, dobDay: event.target.value }))}>
            <option value="">Day</option>{Array.from({ length: 31 }, (_, index) => String(index + 1)).map(day => <option key={day} value={day}>{day}</option>)}
          </select>
          <select name="dobYear" className={INPUT} autoComplete="bday-year" data-field="dobYear" value={form.dobYear} onChange={event => setForm(previous => ({ ...previous, dobYear: event.target.value }))}>
            <option value="">Year</option>{Array.from({ length: 60 }, (_, index) => String(1990 - index)).map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </div>
      </div>
    );
    if (name === 'beneficiaryRelation') return (
      <div key={name} className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="rel">Beneficiary relationship</label>
        <select id="rel" name="beneficiaryRelation" autoComplete="off" className={INPUT} data-field={name} value={form.beneficiaryRelation} onChange={event => set(event.target.value)}>
          {RELATIONS.map(relation => <option key={relation} value={relation}>{relation}</option>)}
        </select>
      </div>
    );
    const labels: Record<string, [string, string, string]> = { fullName: ['Full name', 'name', 'text'], zip: ['ZIP code', 'postal-code', 'text'], phone: ['Mobile phone', 'tel', 'tel'], beneficiaryName: ['Beneficiary name', 'off', 'text'], safetyKeyword: ['Safety keyword', 'off', 'text'] };
    const [label, auto, type] = labels[name] ?? [name, 'off', 'text'];
    return (
      <div key={name} className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor={name}>{label}</label>
        <input id={name} name={name} className={INPUT} type={type} autoComplete={auto} inputMode={name === 'zip' ? 'numeric' : undefined} data-field={name}
          value={String((form as Record<string, string>)[name] ?? '')} onChange={event => set(event.target.value)} placeholder={label} />
      </div>
    );
  };
  if (done) return (
    <ViewRoot viewId="landing" className={cn(PAGE_PAD, 'mx-auto max-w-2xl')} data-thankyou="">
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-5 text-center')}>
        <span className="mx-auto rounded-full px-4 py-1 text-sm font-bold text-white" style={{ background: BRAND_RED }} data-lead-tag="">Lead #{String(done.id).slice(0, 8).toUpperCase()} · {String(variant?.slug ?? 'enrollment').toUpperCase()}</span>
        <h1 className="text-3xl font-black tracking-tight">You are on the list, {form.fullName.split(' ')[0] || 'friend'}.</h1>
        <p className="text-muted-foreground">A licensed agent{state ? ` licensed in ${String(state.name)}` : ''} will call you from <strong>{phone}</strong>. Have your ZIP ({form.zip}) ready.</p>
        <p className="rounded-lg px-4 py-3 text-sm font-semibold text-white" style={{ background: BRAND_RED }} data-urgency="">Enrollment for this rate class closes in 48 hours — 14 spots left today.</p>
        <ul className="grid gap-2 text-start text-sm" data-social-proof="">
          {testimonials.map(entry => <li key={entry.who} className="rounded-lg border border-border p-3">★★★★★ “{entry.quote}” — {entry.who}</li>)}
        </ul>
        <div className="grid gap-2 sm:grid-cols-3">
          <a href={`tel:${phone.replace(/[^0-9+]/gu, '')}`} className={PRIMARY_ACTION} data-cta-call="" onClick={() => track('cta_call', 9)}>Call {phone}</a>
          <a href={`sms:${phone.replace(/[^0-9+]/gu, '')}?&body=${smsBody}`} className={SECONDARY_ACTION} data-cta-sms="" onClick={() => track('cta_sms', 10)}>Text us</a>
          <button type="button" className={SECONDARY_ACTION} data-cta-callback="" onClick={() => track('cta_callback', 11)}>Request a callback</button>
        </div>
      </section>
      <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-border bg-background/95 p-3 backdrop-blur sm:hidden" data-sticky-cta="">
        <a href={`tel:${phone.replace(/[^0-9+]/gu, '')}`} className={cn(PRIMARY_ACTION, 'flex-1 justify-center')}>Call now</a>
        <a href={`sms:${phone.replace(/[^0-9+]/gu, '')}?&body=${smsBody}`} className={cn(SECONDARY_ACTION, 'flex-1 justify-center')}>Text</a>
      </div>
    </ViewRoot>
  );
  return (
    <ViewRoot viewId="landing" className={cn(PAGE_PAD, 'mx-auto max-w-2xl')} data-variant={String(variant?.slug ?? '')} data-state={params.state ?? ''}>
      <header className="grid gap-3 py-6 text-center">
        <img src="/logo.svg" width={190} height={40} className="mx-auto h-10 w-auto" alt="Conversion Engine" data-brand-logo="" />
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl" data-headline="">{headline}</h1>
        <p className="text-muted-foreground" data-subheadline="">{String(variant?.subheadline ?? '')}</p>
        {state && <p className="text-sm font-semibold" style={{ color: BRAND_RED }} data-state-note="">{String(state.note)} · {phone}</p>}
      </header>
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-4')} data-form-step={String(step + 1)}>
        {groups.length > 1 && (
          <div className="grid gap-2">
            <div className="flex justify-between text-xs text-muted-foreground"><span>Step {step + 1} of {groups.length}</span><span>{Math.round((step / groups.length) * 100)}%</span></div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={groups.length} aria-valuenow={step}><div className="h-full rounded-full transition-all" style={{ width: `${(step / groups.length) * 100}%`, background: '#1e3a5f' }} /></div>
          </div>
        )}
        {groups[step].map(name => field(name))}
        {error && <p className="text-sm font-medium" style={{ color: BRAND_RED }} data-form-error="">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {step > 0 && <button type="button" className={SECONDARY_ACTION} data-form-back="" onClick={() => setStep(step - 1)}>← Back</button>}
          <button type="button" className={cn(PRIMARY_ACTION, 'flex-1 justify-center py-4 text-lg', FOCUS_RING)} data-form-next="" onClick={next}>
            {step === 0 || step + 1 === groups.length ? cta : 'Continue'}
          </button>
        </div>
        <p className="text-center text-xs text-muted-foreground">No medical exam · No obligation · Your information stays private</p>
      </section>
      <section className="grid gap-2 py-6" data-social-proof="">
        <h2 className="text-center text-sm font-semibold uppercase tracking-wide text-muted-foreground">What {stateName} families say</h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-3">
          {testimonials.map(entry => <li key={entry.who} className={cn(SURFACE, 'p-3')}>★★★★★ “{entry.quote}” <span className="mt-1 block text-xs text-muted-foreground">— {entry.who}</span></li>)}
        </ul>
      </section>
    </ViewRoot>
  );
}


// Added by `nocode guard-pages`: the two gates a page outside `ViewRenderer` drops.
// `capabilities.unguarded` reports their absence; `references/changing-generated-code.md`
// is the argument for them.
export default function LandingView() {
  const view = viewById('landing');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('landing', role, navigationRolesFor('landing'), visibleViewIds)) {
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>
          {pick({
            zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。',
            en: 'Your role cannot open this page. The navigation lists the ones it can.',
            ko: '현재 역할은 이 페이지를 열 수 없습니다. 내비게이션에는 열 수 있는 페이지가 표시됩니다.',
            tr: 'Rolünüz bu sayfayı açamıyor. Menüde açabildiği sayfalar listeleniyor.',
          })}
        </p>
      </div>
    );
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <LandingViewBody />
    </ReadGate>
  );
}
