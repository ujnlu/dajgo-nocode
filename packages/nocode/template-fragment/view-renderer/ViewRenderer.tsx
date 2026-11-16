// One component per route instead of one hand-authored page per route. Reads the
// canonicalKind `render-app.mjs` baked into `view-registry.ts` for this View at
// scaffold time (see scripts/archetype-map.mjs for how that kind was decided) and
// dispatches to the matching generic structure. This file is the whole reason
// dajgo-nocode does not ship a `data-forge-placeholder` stub per View: nothing here
// is left for a model to fill in.
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useRecordStateNotifications } from '@/components/structures/record-notifications';
const GeographicMapView = lazy(() => import('@/components/structures/geographic-map-view').then(module => ({default:module.GeographicMapView})));
import '@/components/structures/action-intents.css';
import { TemporalCalendarView } from '@/components/structures/temporal-calendar-view';
import { IntegrationSettingsPanel } from '@/components/structures/integration-settings-panel';
import { useLocation } from 'wouter';
import { DashboardView } from '@/components/structures/dashboard-view';
import { ConfirmHost } from '@/components/structures/confirm';
import { EntityDetailView } from '@/components/structures/entity-detail-view';
import { EntityListView } from '@/components/structures/entity-list-view';
import { BoardView, CalendarView, FormView, TimelineView } from '@/components/structures/entity-view-adapters';
import { AttachmentsView, GalleryView } from '@/components/structures/catalog-views';
import { ChartView } from '@/components/structures/chart-view';
import { ActivityFeed } from '@/components/structures/activity-feed';
import { TrashView } from '@/components/structures/trash-view';
import { PeriodReportView } from '@/components/structures/period-report-view';
import { AppFooter, AppSupport } from '@/components/structures/app-support';
import { TransitionReceipt } from '@/components/structures/transition-receipt';
import { InitialPasswordReceipt } from '@/components/structures/initial-password-receipt';
import { ToCLandingView } from '@/components/structures/toc-landing-view';
import { firstReachableView } from '@/components/structures/view-destinations';
import { RelationLabels } from '@/components/structures/field-render';
import {
  navigationRolesFor, ReadOnlySurfaceProvider, useActor, usePermissions, viewReachableBy,
} from '@/business';
import type { ViewContract } from '@/business/types';
import { translateView } from '@/business/contract-translation';
import { CONTRACT } from '@/components/structures/contract-i18n';
import { AUDIENCE, CANONICAL_KIND, LANDING_VIEW_ID } from './view-registry';
import { pick } from '@/components/structures/copy';
import { BODY_MUTED, PAGE_PAD, PRIMARY_ACTION, TITLE_PAGE } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';


// These kinds put one entity's entire result behind `ReadGate`. A create-only actor can
// reach the route but can use none of that result, so the usable reading is its create
// form instead. Dashboard is deliberately absent: it gates each entity card separately
// and already renders a create entry for its first entity, so replacing the whole
// composite because that one entity is create-only would hide other readable cards.
// Form is absent because it already asks `canCreate` rather than `canRead` itself.
const READ_GATED_KINDS = new Set([
  'List', 'Detail', 'Board', 'Calendar', 'Timeline', 'Chart', 'Gallery', 'Attachments', 'Map',
]);

// A route this role may not open, refused here rather than by each structure.
//
// `ReadGate` inside every structure already answers "may this role read this entity".
// What nothing answered is the other half — "is this View one this role's navigation
// reaches at all" — so a route typed into the address bar rendered whatever the
// structure rendered. An integrator who needed that gate wrote one against
// `actor.visibleViewIds`, which is an *additive* list of Views an explicit `visibility`
// rule grants (87 of 416 packs declare one; for the rest it is empty for every role),
// and every page of a delivered product read 「无权访问」 while the navigation beside it
// still listed them.
//
// `viewReachableBy` is the same function `ViewNav` filters with, so the two cannot
// disagree: a destination that renders in the navigation opens, and one that does not is
// refused with a way back rather than a blank frame.
//
// The copy names no direction, and that is a correction rather than a style. It read
// 「左侧导航列出的是这个角色可以打开的页面。」 and `render-app.mjs` picks the shell with
// `audience === 'toc' ? tocShell() : tobShell()` — the ToC shell is a `<header>` with a
// horizontal `<ViewNav>` and no rail anywhere on the page. So every consumer product
// refused a route by pointing its reader at a left-hand column that does not exist, and
// a generated freediving school shipped exactly that: `shell` skipped with 「this pack
// does not ask for a sidebar」 while the denial page sent visitors looking down the left
// edge of a top bar.
//
// Naming the shell here instead — reading `AUDIENCE`, or a baked-in constant — would
// only move the assertion: the generated `App.tsx` says in its own header that the shell
// and the nav layout are not load-bearing and are the author's to restyle, so any
// position this file states can be made false downstream without touching this file.
// What is true for every shell is that the navigation exists and lists what this role
// may open, which is what the English string already said and what the Chinese now says
// too. Same reasoning as the icon table one directory over: an assertion that can be
// false is worse than one not made.
// The way out of a refusal has to be a page this role can actually open.
//
// It was `CONTRACT.views[0].path` — the product's first View, unconditionally — and that
// is the one page a denied role is *least* likely to hold: a console's first View is its
// home dashboard, and a role scoped to one department is exactly the role that cannot
// read it. Reproduced with a browser on the hotel console: 财务 opened /dish-catalog,
// got 无权访问 with 「返回首页」, clicked it, and landed on /dashboard-home — denied
// again, with the navigation beside it listing thirteen pages that would have opened.
// Worse on a delivered lab product, where the denied page *was* views[0]: the button
// read 返回运营总览 while standing on 运营总览, so the only control on the page was a
// link to itself.
//
// So the destination is the first entry of this role's *own* navigation that is not the
// page being refused — the same list the reader can see in the sidebar, resolved through
// the same `viewReachableBy` the route gate just used, so the button cannot point at a
// second denial. It is named, too: 「返回预留单」 says where it goes, where 「返回首页」
// asserted a home page this role may not have.
//
// A role with no reachable destination at all gets no button. That is a contract defect
// rather than a page state — `capability-coverage` and forge's own role gates are where
// it belongs — and a dead link is a worse way to report it than a sentence.
//
// The resolution itself lives in `structures/view-destinations.ts` and not here, because
// the root route needs the same answer and had a literal instead — see
// `firstReachableView`'s own note. Two spellings of one rule is how the refusal page came
// to point somewhere sensible while `/` still sent the same role to the same denial.
function backFrom(viewId: string, role: string, visibleViewIds: readonly string[]) {
  const openable = firstReachableView(
    CONTRACT.navigation,
    CONTRACT.views,
    candidate => viewReachableBy(candidate, role, navigationRolesFor(candidate), visibleViewIds),
    { excluding: viewId },
  );
  return CONTRACT.views.find(view => view.id === openable) ?? null;
}

function RouteDenied({ view }: { view: ViewContract }) {
  const { role, visibleViewIds, roleSwitchNonce } = useActor();
  const back = backFrom(view.id, role, visibleViewIds);
  const [, navigate] = useLocation();
  // A role switch does not move the page, so switching to a role that cannot open the
  // current one lands here — reported from a real run as 「切换账号老是先弹出这个玩意」,
  // standing on a denied route while the navigation beside it listed the thirteen pages
  // the new role could open. The product already knows where that role belongs: it is the
  // same `back` the button below offers, resolved by the same rule that refused.
  //
  // Keyed on the switch and not on the refusal, and that distinction is the whole design.
  // A refusal reached by *typing* a denied URL must still render: browser QA's read-access
  // probe navigates straight to a View the active role cannot read and asserts the refusal
  // is on screen, which is how a permission leak is caught at all. A page that redirected
  // on every refusal would report a leak as a pass. `roleSwitchNonce` only advances when a
  // switch settles, so a direct navigation moves nothing.
  const actedOn = useRef(roleSwitchNonce);
  useEffect(() => {
    if (roleSwitchNonce === actedOn.current) return;
    actedOn.current = roleSwitchNonce;
    // No destination is not a redirect loop waiting to happen — it is a role with no page
    // open to it at all, which the prose below says outright.
    if (back) navigate(back.path, { replace: true });
  }, [roleSwitchNonce, back, navigate]);
  return (
    /* The one page still written in the vocabulary `design-system.ts` replaced: its
       own reading width (`max-w-xl`, a sixth one), its own gutter (`p-6 sm:p-8`, the
       hardcoded rhythm the tokens exist to remove), a page title spelled out instead
       of taken from the ladder — so it rendered in `--business-font-body` while every
       other page title in the product rendered in `--business-font-display` — and a
       primary button open-coded a seventh way. `max-w-xl` stays, because a refusal is
       four lines of prose and `PAGE_QUIET`'s `max-w-5xl` is a measure nobody reads;
       everything else comes off the ladder now. */
    <div role="alert" data-route-denied="true" className={cn('mx-auto max-w-xl', PAGE_PAD)}>
      <h1 className={TITLE_PAGE}>
        {pick({ in: 'Tidak ada akses', ru: 'Нет доступа', zh: '无权访问', 'zh-TW': '無權訪問', en: 'No access', pl: 'Brak dostępu', pt: 'Sem acesso', fr: 'Aucun accès', de: 'Kein Zugriff', it: 'Nessun accesso', es: 'Sin acceso', ja: 'アクセス権なし', ar: 'لا صلاحية', ko: '접근 권한 없음', tr: 'Erişim yok' })}
      </h1>
      <p className={cn(BODY_MUTED, 'mt-3 leading-relaxed')}>
        {back
          ? pick({ in: 'Peran Anda tidak dapat membuka halaman ini. Navigasi menampilkan halaman yang bisa dibuka.',
            ru: 'У вашей роли нет доступа к этой странице. В навигации перечислены страницы, которые она может открыть.', zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。', 'zh-TW': '當前角色無權查看此頁面。導航中列出的，是這個角色可以打開的頁面。',
            en: 'Your role cannot open this page. The navigation lists the ones it can.', pl: 'Twoja rola nie może otworzyć tej strony. Nawigacja pokazuje te, które może.', pt: 'Seu perfil não pode abrir esta página. A navegação lista as que ele pode.', fr: 'Votre rôle ne peut pas ouvrir cette page. La navigation liste celles qu’il peut ouvrir.', de: 'Ihre Rolle kann diese Seite nicht öffnen. Die Navigation zeigt die zugänglichen Seiten.', it: 'Il tuo ruolo non può aprire questa pagina. La navigazione elenca quelle consentite.', es: 'Tu rol no puede abrir esta página. La navegación muestra las que sí puede.', ja: 'この権限ではこのページを開けません。開けるページはナビゲーションに表示されています。', ar: 'لا يمكن لدورك فتح هذه الصفحة. تعرض قائمة التنقل الصفحات المتاحة له.',
            ko: '현재 역할은 이 페이지를 열 수 없습니다. 내비게이션에는 열 수 있는 페이지가 표시됩니다.', tr: 'Rolünüz bu sayfayı açamıyor. Menüde açabildiği sayfalar listeleniyor.',
          })
          : pick({ in: 'Peran Anda tidak dapat membuka halaman ini, dan tidak ada halaman di produk ini yang terbuka untuknya. ',
            ru: 'У вашей роли нет доступа к этой странице, и ни одна страница продукта ей не открыта. Это вопрос настройки прав, а не этой страницы.', zh: '当前角色无权查看此页面，并且没有任何一个页面对它开放。这是权限配置的问题，不是这一页的问题。', 'zh-TW': '當前角色無權查看此頁面，並且沒有任何一個頁面對它開放。這是權限配置的問題，不是這一頁的問題。',
            en: 'Your role cannot open this page, and no page in this product is open to it. ', pl: 'Twoja rola nie może otworzyć tej strony, a żadna strona w tym produkcie nie jest dla niej dostępna. ', pt: 'Seu perfil não pode abrir esta página e nenhuma página deste produto está aberta a ele. '
              + 'That is a permissions problem rather than a problem with this page.',
            fr: 'Votre rôle ne peut pas ouvrir cette page, et aucune page de ce produit ne lui est '
              + 'accessible. C’est un problème de droits, pas un problème de cette page.',
            de: 'Ihre Rolle kann diese Seite nicht öffnen, und keine Seite dieses Produkts steht ihr '
              + 'offen. Das ist ein Rechteproblem, kein Problem dieser Seite.',
            it: 'Il tuo ruolo non può aprire questa pagina e nessuna pagina di questo prodotto gli è '
              + 'accessibile. È un problema di permessi, non di questa pagina.',
            es: 'Tu rol no puede abrir esta página y ninguna página de este producto está abierta para '
              + 'él. Es un problema de permisos, no de esta página.',
            ja: 'この権限ではこのページを開けず、この製品内に開けるページもありません。'
              + 'これはこのページの問題ではなく、権限設定の問題です。',
            ar: 'لا يمكن لدورك فتح هذه الصفحة، ولا توجد صفحة في هذا المنتج متاحة له. '
              + 'هذه مشكلة في إعدادات الصلاحيات، لا في هذه الصفحة.',
            ko: '현재 역할은 이 페이지를 열 수 없고, 이 제품의 어떤 페이지도 이 역할에 열려 있지 않습니다. '
              + '이는 이 페이지의 문제가 아니라 권한 설정의 문제입니다.',
            tr: 'Rolünüz bu sayfayı açamıyor ve bu üründe ona açık olan hiçbir sayfa yok. '
              + 'Bu, bu sayfanın değil, izin ayarlarının sorunudur.',
          })}
      </p>
      {back && (
        <a
          href={back.path}
          data-route-denied-back={back.id}
          className={cn(PRIMARY_ACTION, 'mt-6')}
        >
          {pick({ in: `Kembali ke ${back.title}`, ru: `Назад к разделу «${back.title}»`, zh: `返回${back.title}`, 'zh-TW': `返回${back.title}`, en: `Back to ${back.title}`, pl: `Wróć do: ${back.title}`, pt: `Voltar para ${back.title}`, es: `Volver a ${back.title}`, de: `Zurück zu ${back.title}`, it: `Torna a ${back.title}`, fr: `Retour à ${back.title}`, ja: `${back.title} に戻る`, ar: `العودة إلى ${back.title}`, ko: `${back.title}(으)로 돌아가기`, tr: `${back.title} sayfasına dön` })}
        </a>
      )}
    </div>
  );
}

export function ViewRenderer({ view: declaredView }: { view: ViewContract }) {
  // The reader's own watch list: records they filed, told about when their state moves.
  useRecordStateNotifications();
  const view = translateView(declaredView, CONTRACT.translations?.[CONTRACT.locale ?? '']);
  const { role, loading, visibleViewIds } = useActor();
  // Read here rather than inside the `List` branch below: the branch is after a
  // conditional return, and a hook cannot be.
  const permissions = usePermissions(view.entities[0] ?? '');
  // Not while the actor query is in flight: `usePermissions` is denied-by-default for
  // that window, and refusing during it reads as a denial for a role the server was
  // about to grant — the same reasoning `ReadGate` records.
  if (!loading && !viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) {
    return <RouteDenied view={view} />;
  }
  const kind = CANONICAL_KIND[view.id] ?? 'Dashboard';
  // A records surface this role may not read, over an entity it may create, is a dead
  // end — and on a consumer product it is the dead end the whole page points at.
  // Browser-verified on a generated coffee roastery: the visitor holds
  // `create: true, read: false` on the booking entity (correct data — a visitor submits
  // a tasting booking and must not browse other people's), the pack's only surface over
  // it is an `EntityList`, and `EntityListView` wraps its whole body in `ReadGate`. So
  // the landing page's 立即咨询 opened 「当前角色无权查看此内容。」 with no way to submit
  // anything. The product's single conversion path ended in a denial, and every static
  // gate passed.
  //
  // Every read-gated record kind can be that dead end, and this stood inside `case
  // 'List'` — so it repaired the roastery and left every other kind exactly as broken.
  // `viewReachableBy` routes on *any* grant, create included, so a create-only role
  // reaches a Board, a Calendar or a Gallery over that entity exactly as readily as it
  // reached the roastery's List, and every one of those wraps its body in `ReadGate`.
  //
  // Browser QA cannot see this class either: its `create-grant-unreachable` check reads
  // the create control off the View's own `[data-view-id]` surface, and a `ReadGate`
  // denial renders no such surface, so the loop `continue`s at the refusal before it
  // ever asks the question. Neither is this something the audited baselines would have
  // caught — both `mixed-furniture` and `tob-coldchain` were checked pair by pair and
  // hold zero role × entity pairs in this shape, which is why the case is exercised by a
  // synthetic role rather than by either product.
  //
  // `FormView` is the surface this role can actually use, and it already owns this exact
  // reasoning one level down — it deliberately skips `ReadGate` because a create-only
  // submission surface is the ordinary shape of a public form; it also falls back to the
  // list itself when `canCreate` turns out false.
  //
  // Not while the actor is loading: `usePermissions` denies by default in that window,
  // and swapping the structure on it would flash a form on a page that is about to be a
  // table. `canCreate` alone gates it, so a role with neither grant still gets
  // `ReadGate`'s denial, which is the honest answer for that role. And not the ToC front
  // door: a landing page is the product's shop window rather than a surface over one
  // entity's records, so substituting a bare form there would take the home page away
  // from the very visitor it is written for.
  const landing = AUDIENCE === 'toc' && view.id === LANDING_VIEW_ID;
  // Every surface below draws relation fields, and a relation stores a reference rather
  // than a name. Wrapped once here rather than in each of the eleven structures: the
  // targets are a contract read off this View's own entities, and one provider over the
  // whole page resolves them for the table, the cards, the detail rows and the dialogs
  // alike -- including any structure added after this line was written. See
  // `RelationLabels` for why it costs no request a page was not already making.
  // Read-only is a property of the *page*, so it is declared once over the whole subtree
  // for the same reason the relation labels are: the row menu, the lifecycle stepper, the
  // create dialog and every structure written after this line all ask `usePermissions`,
  // and a page that answers "you may write here" in one of twelve places is a page whose
  // archive still edits records. Outside `RelationLabels` rather than inside it because
  // the labels are about the records and this is about the surface.
  return (
    <ReadOnlySurfaceProvider readOnly={view.readOnly === true}>
      <RelationLabels entities={view.entities}>
        <AppSupport />
        {view.systemResource === 'trash' ? <TrashView view={view} /> : view.systemResource === 'report' ? <PeriodReportView view={view} /> : view.schedule && kind === 'Calendar' ? <TemporalCalendarView view={view} /> : surfaceFor(kind, view, landing, loading, permissions)}
        {view.integrationSettings ? <IntegrationSettingsPanel view={view} /> : null}
        {view.activity === true ? <ActivityFeed entities={view.entities} /> : null}
        {/* 「确定吗？」画在这里,每个 View 表面之下一次。放在这里而不是应用根,是因为这个
            片段要能装到任何一个模板版本上 —— 根组件是模板的,`ViewRenderer` 是片段自己的。
            没挂上宿主的表面会退回 `window.confirm`,少一句确认才是缺陷。 */}
        <ConfirmHost />
        <InitialPasswordReceipt />
        <TransitionReceipt />
        {/* 页脚在表面**之后**，因为它是读完这一页之后才看的东西；`AppSupport` 的横幅在之前，
            因为它是读这一页之前要知道的事。两者同一个契约键，位置相反。 */}
        <AppFooter />
      </RelationLabels>
    </ReadOnlySurfaceProvider>
  );
}

// Which structure draws this View. Extracted from `ViewRenderer` when the relation-label
// provider went in above it: a `switch` with twelve `return`s cannot be wrapped without
// wrapping each one, and twelve copies of a provider is twelve places for the next kind
// to be forgotten.
function surfaceFor(
  kind: string,
  view: ViewContract,
  landing: boolean,
  loading: boolean,
  permissions: { canRead: boolean; canCreate: boolean },
) {
  if (!loading && !landing && READ_GATED_KINDS.has(kind)
    && !permissions.canRead && permissions.canCreate) {
    return <FormView view={view} />;
  }
  switch (kind) {
    case 'List':
      return <EntityListView view={view} />;
    case 'Detail':
      return <EntityDetailView view={view} />;
    case 'Board':
      return <BoardView view={view} />;
    case 'Calendar':
      return <CalendarView view={view} />;
    case 'Timeline':
      return <TimelineView view={view} />;
    case 'Form':
      return <FormView view={view} />;
    // The three kinds added after the full-corpus audit. Each one's precondition was
    // already checked against the contract at scaffold time (see `supportsKind` in
    // scripts/archetype-map.mjs), so a View only reaches these branches when the entity
    // can actually supply what the surface draws; the components keep their own runtime
    // fallback anyway, because the registry is written once and the data arrives later.
    case 'Map':
      return <Suspense fallback={<div role="status">{pick({ ru: 'Загрузка карты…', en: 'Loading map…', pl: 'Ładowanie mapy…', zh: '正在加载地图…', 'zh-TW': '正在載入地圖…', ja: '地図を読み込み中…', ko: '지도 불러오는 중…', es: 'Cargando mapa…', pt: 'Carregando mapa…', it: 'Caricamento della mappa…', tr: 'Harita yükleniyor…', de: 'Karte wird geladen…', fr: 'Chargement de la carte…', ar: 'جارٍ تحميل الخريطة…', in: 'Memuat peta…' })}</div>}><GeographicMapView view={view} /></Suspense>;
    case 'Chart':
      return <ChartView view={view} />;
    case 'Gallery':
      return <GalleryView view={view} />;
    case 'Attachments':
      return <AttachmentsView view={view} />;
    case 'Dashboard':
    default:
      // The *front door* of a ToC product is a landing surface rather than an operator's
      // stat grid — see toc-landing-view.tsx for why that is a real structural difference
      // and not a restyle of DashboardView.
      //
      // Only the front door. This read `AUDIENCE === 'toc'` alone, which made every
      // Dashboard-kind View in a consumer product a landing page. Measured on a generated
      // coffee roastery: 运营总览, an operations overview whose navigation entry is granted
      // to `admin` and nobody else, rendered the customer homepage — same brand title,
      // same hero subtitle, same 立即咨询 call to action, same product card grid. The
      // admin's overview and the visitor's home were the same page, and a reviewer
      // comparing the run's screenshots could not tell the two routes apart. Consumer
      // products routinely carry a back-office Dashboard next to their landing page, so
      // the audience says which *kind* of surface the front door is, and `LANDING_VIEW_ID`
      // says which View that is.
      return landing ? <ToCLandingView view={view} /> : <DashboardView view={view} />;
  }
}
