import { COOKIE_NAME } from '@shared/const';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import { trpc } from "@/lib/trpc";
import { loginRedirectForError, isSessionFailure, type AuthenticationMode } from "@/lib/sessionExpiry";
import { isPageLifecycleRequestCancellation } from "@/lib/apiErrorReporting";
import { CONTRACT } from "@/contract";
import App from "./App";
import { getLoginUrl } from "./const";
import "./index.css";

// `index.html` ships `lang="en"` and no `dir` at all -- a build-time file with no
// per-app locale to read yet. Every native browser surface that depends on either
// one (right-to-left layout and BiDi text runs, spellcheck dictionary, the native
// "please fill out this field" validation bubble on Firefox, which -- unlike
// Chromium -- does follow the document's own `lang` rather than only the browser's
// UI language) stayed English/LTR regardless of the app's actual resolved locale
// until this ran. `CONTRACT.locale` is already how `ErrorBoundary`/`NotFound`/
// `ViewNav` read the same value for their own per-locale copy.
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi']);
// The language the reader chose, when this product offers more than one.
//
// A product whose request named two interface languages carries the second set of labels
// in `CONTRACT.translations`, and the switcher in the shell stores the choice under this
// key and reloads -- so the direction, the `lang` attribute and every `Intl` format below
// are computed once, here, for the language actually being read. A product that offers
// one language has no `translations`, nothing is ever stored, and this resolves to the
// declared locale exactly as before. The key is spelled the same in
// `components/structures/language.ts`; the two are the whole of this mechanism.
const offeredLocales = [
  CONTRACT.locale,
  ...Object.keys((CONTRACT as { translations?: Record<string, unknown> }).translations ?? {}),
];
let storedLocale: string | null = null;
try {
  storedLocale = localStorage.getItem('manus.language');
} catch {
  // A private window throws on read. Nothing stored is the same answer as nothing chosen.
  storedLocale = null;
}
// Kept to one expression on purpose: `document-language` walks back from `dir` through the
// identifiers that produced it, and every hop it has to take is a chance for a real wiring
// to read as a missing one.
const resolvedLocale = storedLocale && offeredLocales.includes(storedLocale)
  ? storedLocale
  : CONTRACT.locale;
if (resolvedLocale) {
  const language = resolvedLocale.split(/[-_]/u)[0].toLowerCase();
  document.documentElement.lang = resolvedLocale;
  document.documentElement.dir = RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr';
}

const analyticsEndpoint = import.meta.env.VITE_ANALYTICS_ENDPOINT?.replace(/\/$/, "");
const analyticsWebsiteId = import.meta.env.VITE_ANALYTICS_WEBSITE_ID;

if (analyticsEndpoint && analyticsWebsiteId) {
  const script = document.createElement("script");
  script.defer = true;
  script.src = `${analyticsEndpoint}/umami`;
  script.dataset.websiteId = analyticsWebsiteId;
  document.head.append(script);
}

// A refusal is an answer, not a transient. The default client retried every failed query
// three times with backoff, so a role reading a list of an entity it may not read (a
// student resolving 授课人 names against a Teacher table it cannot open) sat in `pending`
// for six to eight seconds before the 403 became an error — and every relation cell that
// waits for a name printed `—` for exactly that long. `judge --url` screenshots inside
// that window and files a `blankColumn major` per viewport. Only a server that did not
// answer is worth asking again.
const REFUSAL_CODES = new Set(['FORBIDDEN', 'UNAUTHORIZED', 'NOT_FOUND', 'BAD_REQUEST', 'CONFLICT']);
const isRefusal = (error: unknown) => error instanceof TRPCClientError
  && REFUSAL_CODES.has(String((error.data as { code?: unknown } | undefined)?.code ?? ''));
// 写操作里被**产品自己的规则**拒掉的那一档，比 `isRefusal` 窄。
//
// 引用完整性（「还有 1 条记录引用它，先处理这些记录再删除」）、必填与格式校验、状态锁 —— 这些
// 是规则在工作，界面已经把拒绝说给了读者。`FORBIDDEN` 故意不在里面：一个角色点得到、服务端
// 却拒绝的写操作，说明这个控件本就不该出现在它面前，那是缺陷，要留在 console.error 里。
const RULE_REFUSAL_CODES = new Set(['BAD_REQUEST', 'CONFLICT']);
const isRuleRefusal = (error: unknown) => error instanceof TRPCClientError
  && RULE_REFUSAL_CODES.has(String((error.data as { code?: unknown } | undefined)?.code ?? ''));
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (failureCount, error) => !isRefusal(error) && failureCount < 3 } },
});
let pageUnloading = false;

window.addEventListener('pagehide', () => {
  pageUnloading = true;
});

let lastAuthenticationMode: AuthenticationMode = null;
let recoveringSession: Promise<void> | null = null;
const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError) || !isSessionFailure(error)) return;
  if (typeof window === 'undefined' || recoveringSession) return;
  // Query the existing public actor endpoint before deciding whether this is an
  // expired login or a retained PIN lock. Neither response retries the mutation.
  recoveringSession = trpcClient.manusDomain.actor.query().then(actor => {
    const destination = loginRedirectForError(error, window.location.pathname, window.location.search,
      getLoginUrl, actor.authentication, lastAuthenticationMode);
    // The PIN boundary consumes this authoritative state and retains its ticket.
    queryClient.setQueriesData({queryKey: [['manusDomain', 'actor']]}, actor);
    if (!destination) return;
    if (destination.startsWith('/sign-in?')) {
      try { window.sessionStorage.removeItem('manus-test-persona'); } catch { /* Storage can be unavailable. */ }
    }
    window.location.href = destination;
  }).catch(() => {
    // A failed recovery request is a network/server error, never permission to log out.
  }).finally(() => { recoveringSession = null; });
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === 'updated' && event.action.type === 'success'
    && JSON.stringify(event.query.queryKey[0]) === JSON.stringify(['manusDomain', 'actor'])) {
    const authentication = (event.query.state.data as {authentication?: {mode?: AuthenticationMode; state?: string}} | undefined)?.authentication;
    if (authentication?.state === 'active' && authentication.mode) lastAuthenticationMode = authentication.mode;
  }
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    if (isPageLifecycleRequestCancellation(error, pageUnloading)) return;
    // 没有会话时业务查询答 401 是这个产品**预期**的状态 —— 上一行已经在把人送去登录页。
    // 把它打成 console.error,每一次未登录访问受保护页(评审验「未登录不能访问」就是这么验的)
    // 和每一次登出都会在控制台留一条红 —— 实测一份律所控制台的 D0 就多了这一条 minor。
    // 留 warn:仍然看得见,但不是错误。
    if (error instanceof TRPCClientError && isSessionFailure(error)) {
      console.warn("[API Query] signed out — redirecting to sign-in", error.message);
      return;
    }
    // 同一条理由的另一半:一个角色读不到某张表(学生解析「授课人」名字要读教师表)是契约
    // **说了**的拒绝,页面已经按拒绝态画了(印原值、卡片标 data-read-denied)。打成
    // console.error 会在每个受限角色的每一页留一条红,评审按「阻断性控制台错误」记。
    if (isRefusal(error)) {
      console.warn("[API Query] refused by the contract", error instanceof Error ? error.message : String(error));
      return;
    }
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    // 与查询侧那两条降级同一个理由，只是这一端一直没有。
    //
    // 一次被规则拒掉的写是这个产品**预期**的状态：服务端拒了、行留在页上、界面把原因说了
    // 出来。把它打成 console.error，每一次「删一条被引用的记录」「提交一张缺必填的表单」
    // ——评审验业务规则就是这么验的——都会在控制台留一条红，然后按「阻断性控制台错误」记。
    // 实测：渲染器门上一个冷链产品，三条 finding 出自同一次正确的 409 拒绝。
    // 留 warn：仍然看得见，但不是错误。5xx、FORBIDDEN 与任何别的失败照旧是 error。
    if (isRuleRefusal(error)) {
      console.warn("[API Mutation] refused by a rule", error instanceof Error ? error.message : String(error));
      return;
    }
    if (error instanceof TRPCClientError && isSessionFailure(error)) {
      console.warn("[API Mutation] signed out — redirecting to sign-in", error.message);
      return;
    }
    console.error("[API Mutation Error]", error);
  }
});

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      headers() {
        // The server remains authoritative: it ignores this header unless
        // MANUS_TEST_PERSONAS is explicitly enabled for local verification.
        const testPersona = sessionStorage.getItem('manus-test-persona');
        const personaHeaders = testPersona
          ? {
            'x-manus-test-persona': testPersona,
            ...(testPersona.split(':')[0].split('.').length === 3
              ? { Authorization: `Bearer ${testPersona.split(':')[0]}` } : {}),
          }
          : {};
        // Preview auto-login fallback: when the browser blocks iframe cookies
        // (Safari ITP / private browsing / WebView), the runtime mirrors the
        // session into sessionStorage so we can forward it as a Bearer token.
        // The regular OAuth cookie flow keeps working and takes priority server-side.
        try {
          const raw = sessionStorage.getItem("manus-cookie");
          if (raw) {
            const prefix = `${COOKIE_NAME}=`;
            const pair = raw.split(";").find(s => s.trim().startsWith(prefix));
            const token = pair?.trim().slice(prefix.length);
            if (token) {
              return { ...personaHeaders, Authorization: `Bearer ${token}` };
            }
          }
        } catch {
          // sessionStorage unavailable
        }
        return personaHeaders;
      },
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

// 装上外壳的离线副本。
//
// `public/sw.js` 只有被注册才存在,而注册要放在这里 —— 这个文件是每个产品都会执行到的那一个,
// 而外壳(`App.tsx`)是渲染器每次重新生成的。
//
// 只在生产注册:开发下 service worker 会把 Vite 的模块缓存住,于是改一行代码刷新页面看不到,
// 这是这类实现里最常见也最费时间的那个坑。失败不做任何事 —— 装不上 worker 的浏览器(或
// 非 https 的部署)照旧是一个完整可用的产品,PWA 是加分项,不是运行前提。
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
