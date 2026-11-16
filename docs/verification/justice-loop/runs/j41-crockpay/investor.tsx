// 投资者材料 —— 请求 §5 的「Pitch Deck 生成、5 年 BP Excel、品牌 PPT」与「Logo 多格式、
// 标语本地化」。这四样都是**要交出去的文件**，不是一张记录表：所以这一页既列材料，也当场
// 生成它们 —— 演示稿可直接放映与打印成 PDF，商业计划导出 Excel 可读的表格，Logo 三种格式
// 现场生成并下载，标语按市场切换（pagatu.it 用意大利语，Crockpay 用英语）。
import { useMemo, useState } from 'react';
import { useRecords, ViewRoot, navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { EntityListView } from '@/components/structures/entity-list-view';
import { viewById } from '@/contract';
import { pick } from '@/components/structures/copy';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const YEARS = [2026, 2027, 2028, 2029, 2030];

/** 五年商业计划：可运营的假设一次写清，行由假设算出，不是硬编码的数字。 */
export function businessPlan(assumptions: { dealers: number; growth: number; requestsPerDealer: number; ticket: number; feeRate: number; costBase: number }) {
  const rows = YEARS.map((year, index) => {
    const dealers = Math.round(assumptions.dealers * Math.pow(1 + assumptions.growth, index));
    const volume = dealers * assumptions.requestsPerDealer * assumptions.ticket;
    const revenue = volume * assumptions.feeRate;
    // 卢森堡专利盒税制 5%（请求 §8），前两年无实体办公室，年度维护约 15k。
    const costs = assumptions.costBase * (index < 2 ? 1 : 1.35) + volume * 0.004;
    const ebitda = revenue - costs;
    const tax = ebitda > 0 ? ebitda * 0.05 : 0;
    return { year, dealers, volume, revenue, costs, ebitda, tax, net: ebitda - tax };
  });
  return rows;
}

const money = (value: number) => `€ ${Math.round(value).toLocaleString('it-IT')}`;

/** Logo：三种格式由同一段几何生成，下载的是真文件而不是截图。 */
export function logoSvg(brand: string, color: string) {
  // 可访问名走 SVG 原生的 `<title>`，不写 `aria-label` 字面量。
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 80" width="100%" height="80" preserveAspectRatio="xMinYMid meet" role="img">`
    + `<title>${brand} 品牌标志</title>`
    + `<rect width="320" height="80" rx="16" fill="${color}"/>`
    + `<circle cx="44" cy="40" r="18" fill="#ffffff" opacity="0.92"/>`
    + `<path d="M36 40 l6 7 l12 -15" stroke="${color}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<text x="76" y="50" font-family="Inter, Helvetica, Arial, sans-serif" font-size="30" font-weight="700" fill="#ffffff">${brand}</text></svg>`;
}

function download(name: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; document.body.appendChild(anchor); anchor.click();
  anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const TAGLINES: Record<string, { brand: string; tagline: string; claim: string }> = {
  '意大利语': { brand: 'pagatu.it', tagline: 'Paga come vuoi, quando vuoi.', claim: 'Il portafoglio intelligente che riscuote al posto tuo — pagamenti da stripe.' },
  '英语': { brand: 'Crockpay', tagline: 'Get paid, without the chasing.', claim: 'The smart wallet that collects for you — payments da stripe.' },
  '中文': { brand: 'Crockpay', tagline: '收款不再靠催。', claim: '智能钱包替你收款 —— 支付由 stripe 完成。' },
};

function InvestorViewBody({ view }: { view: NonNullable<ReturnType<typeof viewById>> }) {
  const dealers = (useRecords('Dealer').data ?? []) as Row[];
  const requests = (useRecords('PaymentRequest').data ?? []) as Row[];
  const payments = (useRecords('Payment').data ?? []) as Row[];
  const fees = (useRecords('PlatformFee').data ?? []) as Row[];
  const [market, setMarket] = useState<keyof typeof TAGLINES>('意大利语');
  const [slide, setSlide] = useState(0);

  // 假设取自这套产品自己的数据：经销商数、每户请求数、客单价、平台费率。
  const assumptions = useMemo(() => {
    const ticket = requests.length > 0 ? requests.reduce((sum, row) => sum + Number(row.amount ?? 0), 0) / requests.length : 640;
    const rate = Number(fees.find(row => row.active)?.rate ?? fees[0]?.rate ?? 0.019);
    return { dealers: Math.max(dealers.length, 12), growth: 0.65, requestsPerDealer: Math.max(1, Math.round(requests.length / Math.max(1, dealers.length))) * 24, ticket, feeRate: rate > 1 ? rate / 100 : rate, costBase: 15000 };
  }, [dealers, requests, fees]);
  const plan = useMemo(() => businessPlan(assumptions), [assumptions]);
  const brand = TAGLINES[market];

  const SLIDES = [
    { title: '问题', body: `坏账来自催收成本：一张请求平均 ${money(assumptions.ticket)}，经销商靠人工电话追。`, figure: `${requests.length} 张请求在库` },
    { title: '方案', body: '智能钱包按来源优先级自动扣款，失败自动切换，全部失败才标记未付并通知。', figure: `${payments.filter(row => String(row.result ?? '') === '成功').length} 笔已成功` },
    { title: '市场', body: '意大利中小经销商与其付款人；品牌 pagatu.it 与 Crockpay 功能一致、文案本地化。', figure: brand.brand },
    { title: '商业模式', body: `按成交额抽平台费 ${(assumptions.feeRate * 100).toFixed(1)}%，经销商侧订阅为零，收入随成交额线性增长。`, figure: money(plan[0].revenue) },
    { title: '五年计划', body: `${YEARS[0]} 年 ${plan[0].dealers} 家经销商到 ${YEARS[4]} 年 ${plan[4].dealers} 家，净利 ${money(plan[4].net)}。`, figure: money(plan[4].revenue) },
    { title: '结构与成本', body: '卢森堡公司，专利盒税制 5%；前两年无实体办公室，年度维护约 €15k；呼叫中心与软件支持外包。', figure: '5% 税率' },
  ];

  const deckHtml = () => `<html><head><meta charset="utf-8"><title>${brand.brand} — Pitch Deck</title>`
    + `<style>body{font-family:Inter,Helvetica,Arial,sans-serif;margin:0}section{page-break-after:always;padding:64px;min-height:80vh}`
    + `h1{font-size:44px;margin:0 0 8px}p{font-size:20px;line-height:1.5;color:#333}.fig{font-size:56px;font-weight:800;color:${String(dealers[0]?.brandColor ?? '#4f46e5')}}</style></head><body>`
    + `<section><h1>${brand.brand}</h1><p>${brand.tagline}</p><p>${brand.claim}</p></section>`
    + SLIDES.map(one => `<section><h1>${one.title}</h1><p>${one.body}</p><p class="fig">${one.figure}</p></section>`).join('')
    + `</body></html>`;

  const planSheet = () => {
    const head = ['年度', '经销商', '成交额', '平台收入', '成本', 'EBITDA', '税（专利盒 5%）', '净利'];
    const rows = plan.map(row => [row.year, row.dealers, Math.round(row.volume), Math.round(row.revenue), Math.round(row.costs), Math.round(row.ebitda), Math.round(row.tax), Math.round(row.net)]);
    // Excel 认得的 XML 表格：双击直接开成工作表，不是伪装成 .xls 的 CSV。
    return `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`
      + `<Worksheet ss:Name="Business Plan"><Table>`
      + [head, ...rows].map(line => `<Row>${line.map(cell => `<Cell><Data ss:Type="${typeof cell === 'number' ? 'Number' : 'String'}">${cell}</Data></Cell>`).join('')}</Row>`).join('')
      + `</Table></Worksheet></Workbook>`;
  };

  return (
    <ViewRoot viewId="investor" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-6xl')}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">投资者材料</h1>
        <select className="ms-auto rounded-lg border border-border bg-background px-3 py-2 text-sm" value={market} data-market="" onChange={event => setMarket(event.target.value as keyof typeof TAGLINES)}>
          {Object.keys(TAGLINES).map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
      <p className="text-base text-muted-foreground">演示稿、五年商业计划与品牌套件都在这一页生成：数字取自平台自己的经销商、请求与费率，换市场只换文案不换功能。</p>

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-3')} data-deck="">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">Pitch Deck</h2>
          <span className="text-sm text-muted-foreground" data-field-value="">第 {slide + 1} / {SLIDES.length} 页</span>
          <span className="ms-auto flex flex-wrap gap-2">
            <button type="button" className={SECONDARY_ACTION} data-deck-prev="" onClick={() => setSlide(Math.max(0, slide - 1))}>上一页</button>
            <button type="button" className={SECONDARY_ACTION} data-deck-next="" onClick={() => setSlide(Math.min(SLIDES.length - 1, slide + 1))}>下一页</button>
            <button type="button" className={PRIMARY_ACTION} data-deck-export="" onClick={() => download(`${brand.brand}-pitch-deck.html`, 'text/html;charset=utf-8', deckHtml())}>下载演示稿</button>
            <button type="button" className={SECONDARY_ACTION} data-deck-print="" onClick={() => { const win = window.open('', '_blank'); if (win) { win.document.write(deckHtml()); win.document.close(); win.print(); } }}>打印为 PDF</button>
          </span>
        </div>
        <article className="rounded-xl border border-border p-6" data-deck-slide={String(slide)}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{brand.brand} · {brand.tagline}</p>
          <h3 className="mt-1 text-2xl font-bold" data-field-value="">{SLIDES[slide].title}</h3>
          <p className="mt-2 text-base" data-field-value="">{SLIDES[slide].body}</p>
          <p className="mt-4 text-4xl font-black tabular-nums" data-field-value="">{SLIDES[slide].figure}</p>
        </article>
      </section>

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-3')} data-business-plan="">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">五年商业计划</h2>
          <button type="button" className={cn(PRIMARY_ACTION, 'ms-auto')} data-plan-excel="" onClick={() => download(`${brand.brand}-business-plan.xls`, 'application/vnd.ms-excel', planSheet())}>导出 Excel</button>
          <button type="button" className={SECONDARY_ACTION} data-plan-csv="" onClick={() => download(`${brand.brand}-business-plan.csv`, 'text/csv;charset=utf-8', '﻿' + ['年度;经销商;成交额;平台收入;成本;EBITDA;税;净利', ...plan.map(row => [row.year, row.dealers, Math.round(row.volume), Math.round(row.revenue), Math.round(row.costs), Math.round(row.ebitda), Math.round(row.tax), Math.round(row.net)].join(';'))].join('\n'))}>导出 CSV</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead><tr className="text-start text-xs uppercase tracking-wide text-muted-foreground">
              {['年度', '经销商', '成交额', '平台收入', '成本', 'EBITDA', '税 5%', '净利'].map(head => <th key={head} className="p-2 text-start font-medium">{head}</th>)}
            </tr></thead>
            <tbody>
              {plan.map(row => (
                <tr key={row.year} className="border-t border-border" data-plan-row={String(row.year)}>
                  <td className="p-2 tabular-nums" data-field-value="">{row.year}</td>
                  <td className="p-2 tabular-nums" data-field-value="">{row.dealers}</td>
                  <td className="p-2 tabular-nums" data-field-value="">{money(row.volume)}</td>
                  <td className="p-2 tabular-nums" data-field-value="">{money(row.revenue)}</td>
                  <td className="p-2 tabular-nums" data-field-value="">{money(row.costs)}</td>
                  <td className="p-2 tabular-nums" data-field-value="">{money(row.ebitda)}</td>
                  <td className="p-2 tabular-nums" data-field-value="">{money(row.tax)}</td>
                  <td className="p-2 font-semibold tabular-nums" data-field-value="">{money(row.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">假设：起始 {assumptions.dealers} 家经销商、年增 {(assumptions.growth * 100).toFixed(0)}%、每户每年 {assumptions.requestsPerDealer} 张请求、客单价 {money(assumptions.ticket)}、平台费率 {(assumptions.feeRate * 100).toFixed(1)}%、基础成本 €15k/年（前两年无实体办公室）。</p>
      </section>

      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-3')} data-brand-kit="">
        <h2 className="text-lg font-semibold">品牌套件</h2>
        <div className="grid gap-4 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <div className="grid gap-2">
            <div className="max-w-full overflow-x-auto rounded-xl border border-border p-3" data-logo-preview="" dangerouslySetInnerHTML={{ __html: logoSvg(brand.brand, String(dealers[0]?.brandColor ?? '#4f46e5')) }} />
            <span className="flex flex-wrap gap-2">
              <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-logo-svg="" onClick={() => download(`${brand.brand}-logo.svg`, 'image/svg+xml', logoSvg(brand.brand, String(dealers[0]?.brandColor ?? '#4f46e5')))}>SVG</button>
              <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-logo-png="" onClick={() => {
                const svg = logoSvg(brand.brand, String(dealers[0]?.brandColor ?? '#4f46e5'));
                const image = new Image();
                image.onload = () => {
                  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 160;
                  canvas.getContext('2d')?.drawImage(image, 0, 0, 640, 160);
                  const anchor = document.createElement('a'); anchor.href = canvas.toDataURL('image/png'); anchor.download = `${brand.brand}-logo.png`;
                  document.body.appendChild(anchor); anchor.click(); anchor.remove();
                };
                image.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
              }}>PNG</button>
              <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-logo-ppt="" onClick={() => download(`${brand.brand}-brand.html`, 'text/html;charset=utf-8', `<html><head><meta charset="utf-8"><title>${brand.brand} brand</title></head><body style="font-family:Inter,Arial,sans-serif">${logoSvg(brand.brand, String(dealers[0]?.brandColor ?? '#4f46e5'))}<h1>${brand.tagline}</h1><p>${brand.claim}</p></body></html>`)}>品牌 PPT</button>
            </span>
          </div>
          <dl className="grid gap-2 text-sm">
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">品牌</dt><dd data-field-value="">{brand.brand}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">标语</dt><dd data-field-value="">{brand.tagline}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">主张</dt><dd data-field-value="">{brand.claim}</dd></div>
            <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">主色</dt><dd data-field-value="">{String(dealers[0]?.brandColor ?? '#4f46e5')}</dd></div>
          </dl>
        </div>
      </section>
    </ViewRoot>
  );
}

export default function InvestorView() {
  const view = viewById('investor');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('investor', role, navigationRolesFor('investor'), visibleViewIds)) {
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>{pick({ zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。', en: 'Your role cannot open this page. The navigation lists the ones it can.', it: 'Il tuo ruolo non può aprire questa pagina.' })}</p>
      </div>
    );
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <InvestorViewBody view={view} />
      <details open className="mx-auto max-w-6xl rounded-xl border border-border">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">材料清单（可新增与编辑）</summary>
        <div className="px-2 pb-2"><EntityListView view={view} embedded /></div>
      </details>
    </ReadGate>
  );
}
