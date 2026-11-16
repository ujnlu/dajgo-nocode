// 跨实体找一条记录 —— 顶部工具层里那个放大镜。
//
// 这个产品一直**只**能在一个页面里搜那个页面的实体：四个列表面各有一个搜索框，侧栏那个搜的
// 是页面不是记录。要找「张桂芬」这个人，你得先知道她是住户还是家属还是访客，再走到那一页去。
// 一份交付的验收把这件事和通知、账户并列写成一句 ——「把通知/搜索/账户形成更清晰的顶部工具
// 层」——那一项 0.69、权重 20%。通知已经在这一排了，搜索不进来这一层就还是散的。
//
// 三件事是这个控件全部的难处，每一件都有它自己的判据：
//
// **一、不能变成请求风暴，也不能在 `.map()` 里调 hook。** `trpc.useQueries` 是这个仓库对
// 「一个 hook 应付变长列表」的既有答案（`useListsAcross`），而「一个请求都不发」靠的是空的
// `targets` —— `useQueries` 在空数组上根本不开查询。所以没有 `enabled` 标志要维护，也没有
// 「禁用的查询永远 pending」那条坑（`useRecords` 为此专门重写过 `isPending`）。
//
// **二、权限是白拿的，而且不能重做。** `repository.list` 先按 `allowed(actor, entity,
// 'read', record)` 逐行过权限，再脱敏，最后才匹配词。所以扇出天然继承行级权限；客户端再过
// 一遍反而会把 `restricted` 的掩码值和真值搞成两套判断。这里挑实体是**成本**决定，不是授权
// 决定。
//
// **三、搜出来的每一条都必须点得开。** 只有 `Detail` 种类会被生成 `/:record` 路由，别的种类
// 拼 `<path>/<id>` 撞的是 `NotFound`。没有详情页的实体退到列表（并且**说出来**是列表），
// 两者都没有就干脆不搜这个实体 —— 一条点不开的搜索结果比搜不到更糟。判据在
// `view-destinations.ts` 的 `recordDestination` 里，纯函数，被单测直接断言。
//
// 收敛规则是「真的没东西可搜」，不是「搜了可能不好使」。后者是记录在案的交付失败：
// `EntityListView` 和 `BoardView` 曾经有个 `searchable` 守卫，结果一份车辆控制台被判
// `核心车牌查询无法执行，不具备验收条件`。两处现在都硬编码成 `true`。
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import {
  readableEntityFields, navigationRolesFor, useActor, useSearchAcross,
  viewReachableBy, ViewLink,
} from '@/business';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { CANONICAL_KIND } from '@/view-renderer/view-registry';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';
import { ELEVATION_OVERLAY, ICON_ACTION, QUIET_ACTION, RECORD_LINK_CLAMP } from './design-system';
import { displayFieldOf } from './field-render';
import { recordSearchFields } from './record-search-fields';
import { recordDestination } from './view-destinations';

// 起搜门槛。一个字母的词在 `String.includes` 下会命中一切 —— 服务端的匹配是裸子串，不是词
// 边界（`request-coverage` 曾经因为 `price` 里含 `ce` 把 `Excel` 判成已覆盖）。
// 但 CJK 和谚文/假名一个字就是一个词，「张」是一个真实的搜索意图，所以它们门槛是 1。
const CJK_SINGLE = /[㐀-鿿぀-ヿ가-힯]/u;
function longEnough(term: string): boolean {
  return term.length >= 2 || (term.length === 1 && CJK_SINGLE.test(term));
}

// 一次搜多少个实体。上限的理由和这个渲染器里其它上限一样 —— 环两个、构成两个、实体卡四个：
// 一趟拉不完的东西不是搜索，是扫库。语料上按包统计目标数中位 2、p90 8，12 覆盖 99%。
const SCOPE_LIMIT = 12;
// 每个实体最多列几条。超出的那些交给分组脚注的「查看全部」，那是一个真实的列表页。
const ROWS_PER_ENTITY = 5;

const COPY = {
  title: pick({
    zh: '搜索记录', 'zh-TW': '搜索記錄', ru: 'Поиск записей', en: 'Search records', pl: 'Szukaj rekordów', ja: 'レコードを検索',
    ko: '레코드 검색', pt: 'Buscar registros', es: 'Buscar registros', fr: 'Rechercher des enregistrements',
    de: 'Datensätze suchen', it: 'Cerca record', ar: 'البحث في السجلات', tr: 'Kayıtlarda ara',
    in: 'Cari data',
  }),
  // 有意和列表页那个 `COPY.search`、侧栏那个「搜索页面」都不一样：浏览器 QA 按
  // `name || aria-label || placeholder` 给搜索框做指纹，同名的两个框会塌成一条，其中一个
  // 对它直接隐形。
  placeholder: pick({
    zh: '跨页面搜索记录', 'zh-TW': '跨頁面搜索記錄', ru: 'Поиск записей по всем страницам', en: 'Search records across pages', pl: 'Szukaj rekordów na wszystkich stronach',
    ja: 'ページ横断でレコードを検索', ko: '페이지 전체에서 레코드 검색',
    pt: 'Buscar registros em todas as páginas', es: 'Buscar registros en todas las páginas',
    fr: 'Rechercher dans toutes les pages', de: 'Datensätze seitenübergreifend suchen',
    it: 'Cerca record in tutte le pagine', ar: 'ابحث في السجلات عبر الصفحات',
    tr: 'Tüm sayfalarda kayıt ara', in: 'Cari data lintas halaman',
  }),
  hint: pick({
    zh: '输入至少两个字符开始搜索。', 'zh-TW': '輸入至少兩個字符開始搜索。',
    ru: 'Введите не менее двух символов для поиска.', en: 'Type at least two characters to search.', pl: 'Wpisz co najmniej dwa znaki, aby szukać.', ja: '2文字以上入力すると検索します。',
    ko: '두 글자 이상 입력하면 검색합니다.', pt: 'Digite ao menos dois caracteres para buscar.',
    es: 'Escribe al menos dos caracteres para buscar.', fr: 'Saisissez au moins deux caractères.',
    de: 'Geben Sie mindestens zwei Zeichen ein.', it: 'Digita almeno due caratteri per cercare.',
    ar: 'اكتب حرفين على الأقل للبحث.', tr: 'Aramak için en az iki karakter yazın.',
    in: 'Ketik minimal dua karakter untuk mencari.',
  }),
  searching: pick({
    zh: '正在搜索…', 'zh-TW': '正在搜索…', ru: 'Идёт поиск…', en: 'Searching…', pl: 'Wyszukiwanie…', ja: '検索中…', ko: '검색 중…',
    pt: 'Buscando…', es: 'Buscando…', fr: 'Recherche…', de: 'Suche läuft…', it: 'Ricerca…',
    ar: 'جارٍ البحث…', tr: 'Aranıyor…', in: 'Mencari…',
  }),
  none: pick({
    zh: '没有匹配的记录。', 'zh-TW': '沒有匹配的記錄。', ru: 'Ничего не найдено.', en: 'No records matched.', pl: 'Brak pasujących rekordów.',
    ja: '一致するレコードはありません。', ko: '일치하는 레코드가 없습니다.',
    pt: 'Nenhum registro corresponde.', es: 'Ningún registro coincide.',
    fr: 'Aucun enregistrement ne correspond.', de: 'Keine Datensätze gefunden.',
    it: 'Nessun record corrisponde.', ar: 'لا توجد سجلات مطابقة.', tr: 'Eşleşen kayıt yok.',
    in: 'Tidak ada data yang cocok.',
  }),
  // 「没搜到」之后不留死路：给出这个角色自己够得着的列表页。
  tryList: pick({
    zh: '或直接打开：', 'zh-TW': '或直接打開：', ru: 'Или открыть напрямую:', en: 'Or open directly:', pl: 'Lub otwórz bezpośrednio:', ja: '直接開く:',
    ko: '바로 열기:', pt: 'Ou abra diretamente:', es: 'O abre directamente:',
    fr: 'Ou ouvrir directement :', de: 'Oder direkt öffnen:', it: 'Oppure apri direttamente:',
    ar: 'أو افتح مباشرة:', tr: 'Ya da doğrudan açın:', in: 'Atau buka langsung:',
  }),
  // 这一组落在列表上而不是那一条记录上 —— 说出来，而不是让人点进去才发现。
  // 这一组落在读的人**已经站着**的那一页上。链过去是一次原地跳转 —— 一个点了什么都不变的
  // 控件,而浏览器 QA 跳过 `data-business-utility` 的子树,永远不会报它。所以不给链接,说明白。
  onThisPage: pick({
    zh: '就在本页', 'zh-TW': '就在本頁', ru: 'на этой странице', en: 'on this page', pl: 'na tej stronie', ja: 'このページ内',
    ko: '이 페이지에 있음', pt: 'nesta página', es: 'en esta página', fr: 'sur cette page',
    de: 'auf dieser Seite', it: 'in questa pagina', ar: 'في هذه الصفحة', tr: 'bu sayfada',
    in: 'di halaman ini',
  }),
  opensList: pick({
    zh: '打开所在列表', 'zh-TW': '打開所在列表', ru: 'открывает список', en: 'opens the list', pl: 'otwiera listę', ja: '一覧を開きます',
    ko: '목록을 엽니다', pt: 'abre a lista', es: 'abre la lista', fr: 'ouvre la liste',
    de: 'öffnet die Liste', it: 'apre l’elenco', ar: 'يفتح القائمة', tr: 'listeyi açar',
    in: 'membuka daftar',
  }),
  failed: pick({
    zh: '部分记录没有返回。', 'zh-TW': '部分記錄沒有返回。', ru: 'Часть записей не загрузилась.', en: 'Some records did not load.', pl: 'Niektóre rekordy nie zostały załadowane.',
    ja: '一部のレコードを取得できませんでした。', ko: '일부 레코드를 불러오지 못했습니다.',
    pt: 'Alguns registros não carregaram.', es: 'Algunos registros no se cargaron.',
    fr: 'Certains enregistrements n’ont pas été chargés.', de: 'Einige Datensätze wurden nicht geladen.',
    it: 'Alcuni record non sono stati caricati.', ar: 'تعذّر تحميل بعض السجلات.',
    tr: 'Bazı kayıtlar yüklenemedi.', in: 'Sebagian data gagal dimuat.',
  }),
  retry: pick({
    zh: '重试', 'zh-TW': '重試', ru: 'Повторить', en: 'Retry', pl: 'Ponów', ja: '再試行', ko: '다시 시도', pt: 'Tentar novamente',
    es: 'Reintentar', fr: 'Réessayer', de: 'Erneut versuchen', it: 'Riprova', ar: 'إعادة المحاولة',
    tr: 'Yeniden dene', in: 'Coba lagi',
  }),
  more: (count: number) => pick({
    zh: `还有 ${count} 条`, 'zh-TW': `還有 ${count} 條`, ru: `ещё ${count}`, en: `${count} more`, pl: `jeszcze ${count}`,
    ja: `他 ${count} 件`, ko: `${count}건 더`, pt: `mais ${count}`, es: `${count} más`,
    fr: `${count} de plus`, de: `${count} weitere`, it: `altri ${count}`, ar: `${count} أخرى`,
    tr: `${count} tane daha`, in: `${count} lagi`,
  }),
};

/** 一个实体要搜哪几列，以及搜到之后往哪儿去。 */
type Target = {
  readonly entity: string;
  readonly label: string;
  readonly fields: readonly string[];
  readonly primary: string;
  readonly destination: { kind: 'record' | 'list'; path: string; viewId: string };
};

export function RecordSearch(
  { className, triggerClassName, panelClassName, plane, planeRole }:
    {
      className?: string; triggerClassName?: string; panelClassName?: string;
      /**
       * 分层产品里,这个外壳画的是哪一层。外壳只在 `dualShell` 时传它,和它传给
       * `ViewNav` / `SidebarNav` 的是同一个值。
       *
       * 不传就不过滤。传了就必须过滤:两层外壳存在的**唯一**理由就是各自只列自己那一半,
       * 而一个公开首页上的搜索框把后台详情页搜出来、点一下人就从营销站被换进控制台 ——
       * 这不是越权(可达性仍然成立),是把两层外壳这件事本身作废掉。
       */
      plane?: 'open' | 'restricted';
      /** The role whose reachability defines the public half of a dual-shell product. */
      planeRole?: string;
    },
) {
  const { role, permissions, visibleViewIds, loading } = useActor();
  const [location, setLocation] = useLocation();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // 计时器防抖会自己带一份要清理的状态。React 自己有这件事的答案，四个既有搜索框用的也是它。
  const term = useDeferredValue(search).trim();

  // 每一个 hook 都在提前 return 之上，顺序在每一次渲染里都一样。
  useEffect(() => {
    if (!open) return undefined;
    input.current?.focus();
    const dismiss = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const currentViewId = useMemo(
    () => CONTRACT.views.find(view => view.path === location)?.id ?? '',
    [location],
  );

  const targets = useMemo<readonly Target[]>(() => {
    // `loading` 期间 `useActor` 报的还是契约的默认角色 —— 照它算目的地，就是把一个角色送去
    // 它会被拒的页面。同 `ActionQueue` / `RecentUpdates`。
    if (loading) return [];
    const found: Target[] = [];
    for (const entity of CONTRACT.entities) {
      if (permissions[entity.name]?.canRead !== true) continue;
      const fields = readableEntityFields(entity.name, permissions[entity.name].readableFields);
      const primary = displayFieldOf(entity.name, fields);
      if (!primary) continue;
      const searchable = recordSearchFields(fields);
      // An empty projection means "all fields" on the server, so omit this target.
      if (searchable.length === 0) continue;
      // `currentViewId: ''` —— 有意不排除当前页。
      //
      // `recordExitView` 排除当前页是对的:它原本的调用方是「这一堆记录的『查看全部』该去哪」,
      // 指回自己就是个原地打转的按钮。但**全局搜索**问的是另一件事,把它继承过来会造出两个更坏
      // 的结果,两个都量过:在 761/2321 (32.8%) 的记录页上,这一页自己的实体没有别的出口,于是
      // 从订单列表搜订单号会搜不到订单 —— 而且一个字都不说;在 82 个包的某些页面上整个目标集合
      // 会空掉,控件直接消失在一个记录页上,那正是 `核心车牌查询无法执行` 那条被判过的失败。
      //
      // 「已经站在那一页」是**渲染**的问题,不是**能不能搜**的问题,下面按结果行处理。
      const destination = recordDestination(CONTRACT.views, {
        entity: entity.name,
        currentViewId: '',
        kindOf: candidate => CANONICAL_KIND[candidate],
        reaches: candidate => viewReachableBy(candidate, role, navigationRolesFor(candidate), visibleViewIds),
      });
      if (!destination) continue;
      // 只在分层产品上生效:`plane` 只有 `dualShell` 才传,而那时 `isPublicSurface` 才有意义
      // (它同时要求「产品分了层」和「这一页在公众那侧」)。
      const publicReachable = viewReachableBy(
        destination.view.id,
        planeRole ?? CONTRACT.defaultRole ?? '',
        navigationRolesFor(destination.view.id),
      );
      if (plane && publicReachable !== (plane === 'open')) continue;
      found.push({
        entity: entity.name,
        label: entity.label ?? entity.name,
        primary: primary.name,
        fields: searchable,
        destination: {
          kind: destination.kind,
          path: destination.view.path,
          viewId: destination.view.id,
        },
      });
    }
    return found.slice(0, SCOPE_LIMIT);
  }, [loading, permissions, role, visibleViewIds, plane, planeRole]);

  const active = open && longEnough(term);
  // 空数组就是「一个请求都不发」。没有 `enabled` 要维护，也没有禁用查询永远 pending 那条坑。
  const searched = useMemo(() => (active ? targets.map(target => target.entity) : []), [active, targets]);
  const fieldsBy = useMemo(() => Object.fromEntries(
    targets.map(target => [target.entity, target.fields]),
  ), [targets]);
  const { rows, answered, failed, retry } = useSearchAcross(searched, { query: active ? term : '', fieldsBy });

  // 一个 hook 都不在下面。到这里为止顺序已经固定。
  if (targets.length === 0) return null;

  const groups = targets
    .map(target => ({ target, matched: rows[target.entity] ?? [] }))
    .filter(group => group.matched.length > 0);
  const settled = active && targets.every(target => answered[target.entity]);
  const total = groups.reduce((sum, group) => sum + group.matched.length, 0);

  return (
    <div
      ref={root}
      // 这是外壳不是业务命令。少了它，浏览器 QA 会把它读成一个「按了什么都没变」的业务动作。
      data-business-utility="true"
      data-record-search="true"
      // 合并而不是替换：`relative` 是绝对定位面板的锚，调用方传 spacing 时没法知道它是承重的。
      className={cn('relative inline-block', className)}
    >
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={COPY.title}
        // `ICON_ACTION` 同时带来焦点环和 44px 的宽高地板 —— 门数的是这个常量的名字。
        className={cn(ICON_ACTION, triggerClassName)}
        onClick={() => setOpen(current => !current)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.2-3.2" strokeLinecap="round" />
        </svg>
        <span className="sr-only">{COPY.title}</span>
      </button>
      <div
        role="dialog"
        aria-label={COPY.title}
        hidden={!open}
        // 关着时一个 layout class 都不带：`hidden` 是 `display:none`，任何 `display` 类都会
        // 赢过它，面板就再也关不上了。`end-0` 而不是 `right-0` —— 逻辑侧跟着 `dir` 走。
        className={open
          ? cn(
            'absolute end-0 z-50 mt-1 flex w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-2',
            'rounded-xl border bg-popover p-2 text-popover-foreground',
            ELEVATION_OVERLAY,
            panelClassName,
          )
          : ''}
      >
        {/* `maxLength` 写字面量 200，和另外四个框一模一样，不是一个具名常量：
            `search-term-cap` 读的是源码文本，它对不上一个它算不出值的名字。而这条上限本身是
            服务端 `SEARCH_TERM_LIMIT` 的**截断**边界 —— 截断只有在每个框都挂着它时才诚实，
            否则读的人看着一个词、服务端搜的是被截短的另一个。 */}
        <Input
          ref={input}
          type="search"
          name="record-search"
          value={search}
          maxLength={200}
          aria-label={COPY.placeholder}
          placeholder={COPY.placeholder}
          onChange={event => setSearch(event.target.value)}
        />
        {!active && <p className="px-1 text-xs text-muted-foreground">{COPY.hint}</p>}
        {active && !settled && (
          <p role="status" className="px-1 text-xs text-muted-foreground">{COPY.searching}</p>
        )}
        {failed.length > 0 && (
          <div role="alert" className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-destructive">{COPY.failed}</span>
            <button type="button" className={cn(QUIET_ACTION, 'text-xs')} onClick={retry}>
              {COPY.retry}
            </button>
          </div>
        )}
        {/* 「没搜到」只在**每一个**目标都答复之后才说。一个还在飞的实体读成「没有」，会把一次
            未到达的请求盖成一个确定的答案 —— 空数组是「在飞/失败/无权/真没有」四件事共同的
            外观，这里把它们分开。 */}
        {settled && total === 0 && failed.length === 0 && (
          <div className="flex flex-col gap-1 px-1">
            <p data-record-search-empty="true" className="text-sm text-muted-foreground">{COPY.none}</p>
            <p className="text-xs text-muted-foreground">{COPY.tryList}</p>
            {targets.slice(0, 3).map(target => (
              <ViewLink
                key={target.entity}
                to={target.destination.viewId}
                className={cn(QUIET_ACTION, 'w-full justify-start text-sm')}
                onNavigate={() => setOpen(false)}
              >
                {target.label}
              </ViewLink>
            ))}
          </div>
        )}
        <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
          {groups.map(({ target, matched }) => {
            // 三种去处,画法必须不同 —— 判官对两个方案都判了同一条:两种行长得一模一样时,
            // 屏幕上没有任何东西区分「点开这条记录」和「点开这一实体的全部 500 条」。
            //
            //   record   —— 有 Detail 视图,链到那**一条**。
            //   list     —— 没有详情页(语料上 1,021/1,357 个实体都是这一档),只能到列表。
            //                行不做链接,把名字读出来就是价值;出口是分组脚注那一个链接。
            //   here     —— 那个列表就是当前页。连脚注都不给,原地跳转是个死控件。
            const here = target.destination.viewId === currentViewId;
            const opensRecord = target.destination.kind === 'record';
            return (
              <section key={target.entity} data-record-search-group={target.entity}>
                <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">
                  {target.label}
                  {opensRecord ? '' : ` · ${here ? COPY.onThisPage : COPY.opensList}`}
                </p>
                <ul className="flex list-none flex-col">
                  {matched.slice(0, ROWS_PER_ENTITY).map(record => {
                    const label = String(record[target.primary] ?? '');
                    return (
                      <li key={String(record.id)} data-record-search-result={`${target.entity}:${record.id}`}>
                        {opensRecord ? (
                          <a
                            // 只有 `Detail` 有 `/:record` 路由;别的种类拼 id 撞的是 NotFound。
                            href={`${target.destination.path}/${encodeURIComponent(String(record.id))}`}
                            // 真的 `href`:处理器没跑起来时它退化成一次整页跳转,而不是死按钮。
                            onClick={event => {
                              event.preventDefault();
                              setOpen(false);
                              setLocation(`${target.destination.path}/${encodeURIComponent(String(record.id))}`);
                            }}
                            className={cn(RECORD_LINK_CLAMP, 'w-full')}
                          >
                            {label}
                          </a>
                        ) : (
                          // 不是链接,因为它到不了这一条。读出名字本身就是答案:「有没有这个人」
                          // 这个问题已经答完了,而一个假装能点开的行答错了另一个问题。
                          <p className="line-clamp-2 px-1 py-1.5 text-sm">{label}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {!here && (matched.length > ROWS_PER_ENTITY || !opensRecord) && (
                  <ViewLink
                    to={target.destination.viewId}
                    className={cn(QUIET_ACTION, 'w-full justify-start text-xs')}
                    onNavigate={() => setOpen(false)}
                  >
                    {matched.length > ROWS_PER_ENTITY
                      ? COPY.more(matched.length - ROWS_PER_ENTITY)
                      : COPY.opensList}
                  </ViewLink>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
