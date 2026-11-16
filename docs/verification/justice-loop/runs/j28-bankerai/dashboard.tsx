// BankerAi — hesaplama ve teklif sayfası (elle yazılmış tek sayfa). Hesaplama türü,
// güncel oran / manuel oran seçimi, elle eklenen masraf kalemleri, anüite taksiti ve
// PDF teklif çıktısı. Her hesaplama bir Quote kaydı olarak saklanır.
import { useMemo, useState } from 'react';
import { useCreateRecord, useRecords, ViewRoot } from '@/business';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK, FOCUS_RING } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
type Fee = { label: string; amount: number };
const TYPES = ['Kâr payı', 'Faiz', 'Konut', 'Taşıt', 'İş yeri'] as const;
const INPUT = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-base tabular-nums';

/** Eşit taksitli (anüite) aylık ödeme. */
export function annuityPayment(principal: number, monthlyRatePct: number, termMonths: number): number {
  if (!(principal > 0) || !(termMonths > 0)) return 0;
  const i = monthlyRatePct / 100;
  if (i === 0) return Math.round((principal / termMonths) * 100) / 100;
  const growth = (1 + i) ** termMonths;
  return Math.round((principal * i * growth / (growth - 1)) * 100) / 100;
}
const tl = (value: number) => `${(Math.round(value * 100) / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const ascii = (text: string) => text.replace(/[çÇğĞıİöÖşŞüÜ]/gu, ch => ({ ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' })[ch] ?? ch).replace(/[^\x20-\x7e]/gu, '?');

/** Saklanabilir bir data URL üç parça ister: MIME, dosya adı ve içeriğin SHA-256'sı. */
export async function storableDataUrl(mime: string, name: string, bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer as ArrayBuffer);
  const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${mime};name=${name};sha256=${hex};base64,${btoa(binary)}`;
}

/** Bağımlılık yok: tek sayfalık PDF'i elle kuruyoruz. */
export function buildPdfBytes(lines: readonly string[]): Uint8Array {
  const esc = (line: string) => ascii(line).replace(/\\/gu, '\\\\').replace(/\(/gu, '\\(').replace(/\)/gu, '\\)');
  const content = ['BT', '/F1 12 Tf', '50 790 Td', ...lines.flatMap((line, index) => [index === 0 ? '' : '0 -18 Td', `(${esc(line)}) Tj`]).filter(Boolean), 'ET'].join('\n');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offsets: number[] = [];
  objects.forEach((body, index) => { offsets.push(out.length); out += `${index + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, character => character.charCodeAt(0) & 0xff);
}

export default function DashboardView() {
  const rates = (useRecords('Rate').data ?? []) as Row[];
  const { create } = useCreateRecord('Quote');
  const [calcType, setCalcType] = useState<string>('Konut');
  const [customer, setCustomer] = useState('');
  const [principal, setPrincipal] = useState(1000000);
  const [term, setTerm] = useState(60);
  const [manualRate, setManualRate] = useState(false);
  const [rateId, setRateId] = useState<string>('');
  const [typedRate, setTypedRate] = useState(2.5);
  const [fees, setFees] = useState<Fee[]>([{ label: 'Komisyon', amount: 0 }]);
  const [logo, setLogo] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ pdf: string; code: string } | null>(null);
  const forType = useMemo(() => rates.filter(row => String(row.calcType ?? '') === calcType), [rates, calcType]);
  const chosen = forType.find(row => row.id === rateId) ?? forType[0];
  const rate = manualRate ? typedRate : Number(chosen?.monthlyRatePct ?? 0);
  const feeTotal = fees.reduce((sum, fee) => sum + (Number.isFinite(fee.amount) ? fee.amount : 0), 0);
  const monthly = annuityPayment(principal, rate, term);
  const total = Math.round((monthly * term + feeTotal) * 100) / 100;
  const pdfLines = [
    'BankerAi - Kredi Teklifi', '', `Musteri: ${customer || '-'}`, `Hesaplama turu: ${calcType}`,
    `Anapara: ${tl(principal)}`, `Vade: ${term} ay`, `Aylik oran: %${rate}  (${manualRate ? 'Manuel oran' : 'Guncel oran'})`,
    '', 'Masraf kalemleri:', ...fees.map(fee => `  - ${fee.label}: ${tl(fee.amount)}`), `  Masraf toplami: ${tl(feeTotal)}`,
    '', `Aylik taksit: ${tl(monthly)}`, `Toplam geri odeme: ${tl(total)}`, '',
    `Tarih: ${new Date().toLocaleDateString('tr-TR')}`, 'Tasarim: @mcytasarimhizmetleri  @mevlutcanyazici',
  ];
  const exportPdf = async () => {
    const bytes = buildPdfBytes(pdfLines);
    const pdf = await storableDataUrl('application/pdf', 'teklif.pdf', bytes);
    const record = await create({ customer: customer || 'Müşteri', calcType, principal, termMonths: term, monthlyRatePct: rate,
      rateSource: manualRate ? 'Manuel oran' : 'Güncel oran', fees: fees.map(fee => `${fee.label}: ${tl(fee.amount)}`).join('\n'),
      feeTotal, monthlyPayment: monthly, ...(logo ? { logo } : {}), pdf,
      createdOn: new Date().toISOString() }).catch(() => null);
    setSaved({ pdf, code: String((record as Row | null)?.code ?? 'TKF') });
  };
  return (
    <ViewRoot viewId="dashboard" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-4xl')}>
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-5')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Hesaplama ve teklif</h1>
          <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm', FOCUS_RING)}>
            {logo ? <img src={logo} alt="Logo" data-quote-logo="" className="h-8 w-auto" /> : <span>Logo yükle</span>}
            <input type="file" accept="image/*" className="sr-only" data-logo-input="" onChange={event => { const file = event.target.files?.[0]; if (!file) return; void file.arrayBuffer().then(async buffer => setLogo(await storableDataUrl(file.type || 'image/png', file.name || 'logo.png', new Uint8Array(buffer)))); }} />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">Hesaplama türü
            <select className={INPUT} value={calcType} data-calc-type="" onChange={event => { setCalcType(event.target.value); setRateId(''); }}>
              {TYPES.map(type => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">Müşteri
            <input className={INPUT} value={customer} data-calc-customer="" onChange={event => setCustomer(event.target.value)} placeholder="Müşteri adı" />
          </label>
          <label className="grid gap-1.5 text-sm">Anapara (TL)
            <input className={INPUT} type="number" min={0} value={principal} data-calc-principal="" onChange={event => setPrincipal(Number(event.target.value))} />
          </label>
          <label className="grid gap-1.5 text-sm">Vade (ay)
            <input className={INPUT} type="number" min={1} max={360} value={term} data-calc-term="" onChange={event => setTerm(Number(event.target.value))} />
          </label>
        </div>
        <fieldset className="grid gap-3 rounded-xl border border-border p-4">
          <legend className="px-1 text-sm font-semibold">Oran</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-2"><input type="radio" name="rate-source" checked={!manualRate} data-rate-current="" onChange={() => setManualRate(false)} />Güncel oran</label>
            <label className="inline-flex items-center gap-2"><input type="radio" name="rate-source" checked={manualRate} data-rate-manual="" onChange={() => setManualRate(true)} />Manuel oran</label>
          </div>
          {manualRate ? (
            <label className="grid gap-1.5 text-sm">Aylık oran (%)
              <input className={INPUT} type="number" step="0.01" min={0} value={typedRate} data-rate-input="" onChange={event => setTypedRate(Number(event.target.value))} />
            </label>
          ) : (
            <label className="grid gap-1.5 text-sm">Banka / güncel oran
              <select className={INPUT} value={chosen?.id ?? ''} data-rate-select="" onChange={event => setRateId(event.target.value)}>
                {forType.length === 0 && <option value="">Bu tür için güncel oran yok</option>}
                {forType.map(row => <option key={row.id} value={row.id}>{String(row.bank ?? row.name)} — %{String(row.monthlyRatePct)}</option>)}
              </select>
            </label>
          )}
        </fieldset>
        <fieldset className="grid gap-3 rounded-xl border border-border p-4" data-fees="">
          <legend className="px-1 text-sm font-semibold">Masraf kalemleri</legend>
          {fees.map((fee, index) => (
            <div key={index} className="flex flex-wrap items-end gap-2" data-fee-row={String(index)}>
              <input className={cn(INPUT, 'flex-1')} value={fee.label} data-fee-label="" onChange={event => setFees(previous => previous.map((item, position) => position === index ? { ...item, label: event.target.value } : item))} placeholder="Kalem adı" />
              <input className={cn(INPUT, 'w-40')} type="number" min={0} value={fee.amount} data-fee-amount="" onChange={event => setFees(previous => previous.map((item, position) => position === index ? { ...item, amount: Number(event.target.value) } : item))} />
              <button type="button" className={SECONDARY_ACTION} data-fee-remove="" onClick={() => setFees(previous => previous.filter((_, position) => position !== index))}>Sil</button>
            </div>
          ))}
          <div><button type="button" className={SECONDARY_ACTION} data-fee-add="" onClick={() => setFees(previous => [...previous, { label: 'Yeni kalem', amount: 0 }])}>+ Masraf ekle</button></div>
        </fieldset>
      </section>
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-4')} data-calc-result="">
        {logo && <img src={logo} alt="Teklif logosu" className="h-10 w-auto" />}
        <div className="grid gap-3 sm:grid-cols-3">
          <div><p className="text-sm text-muted-foreground">Aylık taksit</p><p className="text-3xl font-black tabular-nums" data-result-monthly={String(monthly)}>{tl(monthly)}</p></div>
          <div><p className="text-sm text-muted-foreground">Masraf toplamı</p><p className="text-2xl font-bold tabular-nums" data-result-fees={String(feeTotal)}>{tl(feeTotal)}</p></div>
          <div><p className="text-sm text-muted-foreground">Toplam geri ödeme</p><p className="text-2xl font-bold tabular-nums" data-result-total={String(total)}>{tl(total)}</p></div>
        </div>
        <p className="text-sm text-muted-foreground">{calcType} · {term} ay · aylık %{rate} ({manualRate ? 'manuel' : 'güncel'} oran) · anapara {tl(principal)}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={PRIMARY_ACTION} onClick={() => { void exportPdf(); }} data-export-pdf="">PDF teklif oluştur</button>
          {saved && <a href={saved.pdf} download={`${saved.code}.pdf`} className={SECONDARY_ACTION} data-download-pdf="">PDF indir ({saved.code})</a>}
        </div>
        <p className="text-xs text-muted-foreground">Tasarım: @mcytasarimhizmetleri · @mevlutcanyazici</p>
      </section>
    </ViewRoot>
  );
}
