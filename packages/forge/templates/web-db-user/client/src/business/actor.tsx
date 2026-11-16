// Who is looking, and what the server will let them do.
//
// The persona is not client state that the UI then honours -- it is a request
// header the server reads on every call (`main.tsx` attaches it from
// sessionStorage), and `manusDomain.actor` is the server's answer. Switching role
// therefore means writing the header and invalidating every query, not filtering
// records locally. A role switch that only changes labels is the recorded failure
// this shape exists to prevent: it must recompute authorized navigation, the visible
// records and the available actions, and only the server can do that.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { trpc } from '@/lib/trpc';
// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from './localized-contract';
import type { EntityPermissions } from './types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useQueryClient } from '@tanstack/react-query';
import { OwnPasswordSecurity } from './own-password-security';
import { SensitiveOperationSecurity } from './sensitive-operation-security';
import { TransitionInputProvider } from './transition-input';

// The zh-else-English split `ErrorBoundary.tsx`/`NotFound.tsx`/`lifecycle-stepper.tsx`
// already use for the one sentence a shipped default has to say something in.
const isChinese = String(CONTRACT.locale ?? '').split(/[-_]/u)[0].toLowerCase() === 'zh';

const PERSONA_KEY = 'manus-test-persona';

const DENIED: EntityPermissions = {
  canRead: false,
  canCreate: false,
  canUpdate: false,
  canDelete: false,
  actions: [],
  transitions: [],
  readableFields: [],
  // Denied-by-default like the verbs above it: before the actor query resolves, a form that
  // assumed every field was writable would render one frame of controls the role may not have.
  updatableFields: [],
};

export type Persona = { readonly id: string; readonly label: string };

/**
 * The record this actor *is*, when the contract says its role is one of an entity it may
 * not browse -- a `member` who fills in `Order.member`, a `visitor` who fills in
 * `QuoteRequest.customer`. The server resolves it by ownership and sends this much and
 * no more, so a form can print 下单会员 as a name instead of drawing a select with
 * nothing in it. `null` for every role that picks its relations normally.
 */
export type ActorSubject = { readonly entity: string; readonly id: string; readonly label: string };

/**
 * 这扇门要不要一句口令,以及它认哪些登录标识。
 *
 * PRD 反复给出「评测访问入口」表(登录标识 + 密码 + 角色),而这个流程给出的门是一个身份
 * 选择器。两者对不上时,一份交付被判「指定评测账号无法按要求登录」。口令由服务端校验,
 * 一步都不到浏览器;标识送过来是因为那张表本来就印给审阅者照着输的。
 */
export type EvalSignIn = {
  readonly pinRequired?: boolean;
  /** 不登录什么都看不到 —— 每条路由都重定向到 `/sign-in`。 */
  readonly required: boolean;
  readonly identifiers: readonly string[];
  /**
   * 要口令才能拿到的角色。
   *
   * 和 `required` 是两句话。一个公众目录 `required` 为假(陌生人照旧浏览)而这张名单不空
   * (换成管理员要口令)。少了它,角色选择器就还是一个免口令的提权入口 —— 一份家庭记账交付
   * 被判 blocker 的正是那一条:「成员账号可在演示身份菜单无口令切换为家庭所有者」。
   *
   * 服务端同时按这张名单拒绝 persona 串,所以这里是**画不画**的问题,不是**能不能**的问题。
   */
  readonly gatedRoles: readonly string[];
};

export type Actor = {
  readonly documents: readonly { id: string; entity: string; label: string; kind: 'receipt' | 'label'; familyOption?: boolean }[];
  readonly security: { pinRequired: boolean; pinIdleMs: number | null; pinLocked: boolean; canManageCredentials: boolean; canChangeOwnPassword?: boolean };
  readonly role: string;
  readonly subject: ActorSubject | null;
  readonly visibleViewIds: readonly string[];
  readonly permissions: Readonly<Record<string, EntityPermissions>>;
  readonly personas: readonly Persona[];
  readonly evalSignIn: EvalSignIn;
  /**
   * 服务端说这个请求是不是经过了门。
   *
   * 只有声明了 `evalAccess` 的产品会说 false —— 那种产品自己声明了「进来要凭账号和口令」,
   * 而服务端此时给的是一个契约没有声明过的角色,四个动词全 false、`visibleViewIds` 为空。
   * 其余产品恒为 true:那里的「没登录」是正常状态,不是被挡在外面。
   *
   * 由服务端说而不是前端按 `role` 是否为空去猜:一个前端自己推断出来的登录状态,在被绕过时
   * 什么也拦不住。旧服务端不发这个键,读作 `true`,行为一个字不变。
   */
  readonly signedIn: boolean;
  readonly loading: boolean;
  readonly switchTo: (personaId: string) => void;
  /**
   * 绑定一张**服务端签发**的票据 —— `evalSignIn` 校验口令之后回来的那个字符串。
   *
   * 和 `switchTo` 的区别不在客户端而在服务端:`switchTo` 写的是一个角色断言,服务端只检查
   * 那个角色声明过;这里写的是服务端自己发的票,内容不可伪造。声明了评测账号的构建服务端
   * 只认后者(`router.ts` 的 `actorFor`),所以登录页必须走这条,而不是拿返回的角色名再去
   * 调 `switchTo` —— 那样口令又变回了摆设。
   */
  readonly enterWithSession: (session: string) => void;
  /**
   * 出去。先让服务端作废这张票,再清掉浏览器里的那一份。
   *
   * 顺序不是随手写的:先清本地就再也没有票可以送去作废了,而那张票在服务端的表里还活着
   * 12 小时。一份交付被验收记成「缺少可见、可验证的退出登录流程」,「可验证」正是这一条——
   * 退出之后重放同一张票,服务端必须答「查不到」。
   *
   * 和 `switchTo` 不是一件事,尽管界面上挨着:换身份之后你仍然登录着,只是换了个人。
   */
  readonly signOut: () => Promise<void>;
  // Bumped once per role switch, and only once the server agrees the switch happened.
  //
  // A switch does not move the page: the URL is whatever it was, and if the role
  // arriving cannot open it the product answers with its refusal. That is correct
  // information and a poor way to hand somebody a product -- reported from a real run as
  // "切换账号老是先弹出这个玩意", standing on `/control/daily` while the navigation beside
  // it listed the thirteen pages the new role *could* open.
  //
  // Why a nonce keyed on the switch rather than a redirect on the refusal itself: a
  // refusal reached by typing a denied URL must still render. Browser QA's read-access
  // probe navigates straight to a View the active role cannot read and asserts the
  // refusal is there -- it is how a permission leak is caught at all -- and a page that
  // bounced instead would report the leak as a pass. The two cases differ by which event
  // arrived, not by what is on screen, so the event is what this carries.
  //
  // `0` until a switch settles, so nothing acts on it on first load.
  readonly roleSwitchNonce: number;
};

const ActorContext = createContext<Actor | null>(null);

export function ActorProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const queryClient = useQueryClient();
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const sessionGeneration = useRef(0);
  const getSessionGeneration = useCallback(() => sessionGeneration.current, []);
  const query = trpc.manusDomain.actor.useQuery(undefined, { refetchOnWindowFocus: false });
  // The role, known synchronously. The server is authoritative and arrives a tick
  // later; until then the contract's default (or the persona already in this
  // session) names the actor, and a switch names it again the instant it is clicked.
  //
  // Without this there is a window on every load and every switch where the role is
  // '' and anything keyed on it -- the navigation, most of all -- renders for nobody.
  // Browser QA snapshots inside that window: it read an empty navigation for the
  // first role it checked and a stale one for the next.
  const [optimisticRole, setOptimisticRole] = useState<string | null>(() => readPersonaRole());

  // The role a switch asked for, held until the server answers *for that role*. Until it
  // does, `visibleViewIds` still describes the previous actor, and a destination chosen
  // from it is a destination the new role may not be able to open either.
  const [pendingRole, setPendingRole] = useState<string | null>(null);
  const [roleSwitchNonce, setRoleSwitchNonce] = useState(0);

  const { refetch } = query;
  // 写头、清缓存、重取 —— 两扇门共用的那一段。`stored` 是要放进 sessionStorage 的整串,
  // `role` 只用来给首帧上色,服务端的答复到了就以服务端为准。
  const bind = useCallback((stored: string | null, role: string) => {
    sessionGeneration.current += 1;
    setSessionEpoch(sessionGeneration.current);
    try {
      if (stored) sessionStorage.setItem(PERSONA_KEY, stored);
      else sessionStorage.removeItem(PERSONA_KEY);
    } catch {
      // sessionStorage unavailable; the header simply will not be sent
    }
    // Everything the actor can see is server-derived, so nothing survives the switch.
    void utils.invalidate();
    // And this query in particular, explicitly. `utils.invalidate()` was observed to
    // refetch the record queries and not this one, which left `data-active-role`
    // showing the previous persona indefinitely -- the page's data changed and its
    // identity did not. Browser QA reports it as `role projection did not apply
    // within 3000ms`, and it is worse than a visible failure: the surface looks like
    // it switched.
    setOptimisticRole(role || null);
    setPendingRole(role || CONTRACT.defaultRole || '');
    void refetch();
  }, [utils, refetch]);

  const switchTo = useCallback((personaId: string) => {
    // `<actorId>:<role>`, not the bare role. The server's `resolveTestPersona`
    // splits on `:` and returns null when either half is missing, and a null
    // persona falls through to the local demo actor -- so a bare role id switches
    // nothing, reports no error, and leaves the page showing the previous
    // identity's records. Observed as `role projection did not apply within
    // 3000ms` after two other theories about the same symptom were wrong.
    //
    // 这条路径是**免口令**的演示身份切换,而服务端只在这份构建没有声明评测账号时才认它
    // (`router.ts` 的 `actorFor`)。声明了账号的构建里 `personas` 是空的,这个控件根本
    // 不渲染,所以这里不需要再判一次:能点到它,就说明服务端还开着这扇门。
    bind(personaId ? `persona-${personaId}:${personaId}` : null, personaId);
  }, [bind]);

  // 口令那扇门。存进去的是服务端发的票据整串(`sess-<随机>:<role>`),`main.tsx` 照旧原样
  // 转成 `x-manus-test-persona`,服务端只拿冒号前那段去查它自己的表。
  const enterWithSession = useCallback((session: string) => {
    bind(session, session.split(':')[1] ?? '');
  }, [bind]);

  // 服务端先作废,再解绑。失败也照样解绑:退出登录不该因为一次网络抖动把人留在里面 ——
  // 服务端那张票会自己过期,而使用者按下的那一下必须有结果。
  const signOutMutation = trpc.manusDomain.evalSignOut.useMutation();
  const signOut = useCallback(async () => {
    // End password confirmations immediately, before the logout response arrives.
    sessionGeneration.current += 1;
    setSessionEpoch(sessionGeneration.current);
    setPendingRole('');
    const outgoingGeneration = sessionGeneration.current;
    try {
      await signOutMutation.mutateAsync();
    } catch {
      // 票据可能已经过期,或者这份构建根本没开这扇门。两种情况下「退出」的答案都一样。
    }
    // A response for a previous identity must not clear a newly bound account.
    if (outgoingGeneration !== sessionGeneration.current) return;
    queryClient.clear();
    bind(null, CONTRACT.defaultRole ?? '');
  }, [bind, signOutMutation, queryClient]);

  // Settled: the server has answered, and it answered about the role that was asked for.
  const serverRole = query.data?.role ?? null;
  useEffect(() => {
    if (pendingRole === null || query.isFetching) return;
    if (serverRole !== pendingRole) return;
    setPendingRole(null);
    setRoleSwitchNonce(nonce => nonce + 1);
  }, [pendingRole, serverRole, query.isFetching]);

  const value = useMemo<Actor>(() => ({
    documents: query.data?.documents ?? [],
    security: query.data?.security ?? { pinRequired: false, pinIdleMs: null, pinLocked: false, canManageCredentials: false },
    role: query.data?.role ?? optimisticRole ?? CONTRACT.defaultRole ?? '',
    // No optimistic value: an identity guessed before the server answers is an identity
    // a form would bind a record to. Absent until known, like the permissions above.
    subject: (query.data?.subject ?? null) as ActorSubject | null,
    visibleViewIds: query.data?.visibleViewIds ?? [],
    permissions: (query.data?.permissions ?? {}) as Readonly<Record<string, EntityPermissions>>,
    personas: query.data?.testPersonas ?? [],
    evalSignIn: (query.data?.evalSignIn ?? {
      required: false,
      identifiers: [],
      gatedRoles: [],
    }) as EvalSignIn,
    signedIn: (query.data as { signedIn?: boolean } | undefined)?.signedIn ?? true,
    loading: query.isLoading,
    switchTo,
    enterWithSession,
    signOut,
    roleSwitchNonce,
  }), [query.data, query.isLoading, optimisticRole, switchTo, enterWithSession, signOut, roleSwitchNonce]);

  return <ActorContext.Provider value={value}><PinSecurityBoundary>
    <SensitiveOperationSecurity accountKey={`${sessionEpoch}:${value.role}:${value.subject?.id ?? ''}`}
      allowed={value.signedIn && !value.loading && pendingRole === null && value.security.canChangeOwnPassword === true}
      getSessionGeneration={getSessionGeneration}><TransitionInputProvider accountKey={`${sessionEpoch}:${value.role}:${value.subject?.id ?? ''}:${pendingRole ?? ''}`}
        getSessionGeneration={getSessionGeneration}>{children}</TransitionInputProvider></SensitiveOperationSecurity>
    <OwnPasswordSecurity key={sessionEpoch} accountKey={`${sessionEpoch}:${value.role}:${value.subject?.id ?? ''}`}
      signedIn={value.signedIn && !value.loading} canChangeOwnPassword={value.security.canChangeOwnPassword}
      elevated={value.security.canManageCredentials} signOut={signOut} />
  </PinSecurityBoundary></ActorContext.Provider>;
}

function PinSecurityBoundary({ children }: { children: ReactNode }) {
  const actor = useActor();
  const utils = trpc.useUtils();
  const { mutate: touch } = trpc.manusDomain.evalTouch.useMutation();
  const unlock = trpc.manusDomain.evalUnlock.useMutation();
  const change = trpc.manusDomain.changeCredentials.useMutation();
  const [localLock, setLocalLock] = useState(false);
  const [pin, setPin] = useState('');
  const [open, setOpen] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const ar = String(CONTRACT.locale).startsWith('ar');
  const locked = actor.security.pinRequired && (localLock || actor.security.pinLocked);
  const { pinRequired, pinIdleMs, pinLocked } = actor.security;
  useEffect(() => {
    if (!pinRequired || !pinIdleMs || !actor.signedIn || pinLocked || localLock) return;
    let timer: ReturnType<typeof setTimeout>;
    let lastTouch = Date.now();
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { setLocalLock(true); void utils.manusDomain.actor.invalidate(); }, pinIdleMs + 20);
    };
    const activity = () => {
      arm();
      if (Date.now() - lastTouch < 1000) return;
      lastTouch = Date.now();
      touch(undefined, { onError: () => { setLocalLock(true); void utils.manusDomain.actor.invalidate(); } });
    };
    arm();
    window.addEventListener('pointerdown', activity);
    window.addEventListener('keydown', activity);
    window.addEventListener('scroll', activity, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', activity);
      window.removeEventListener('keydown', activity);
      window.removeEventListener('scroll', activity, true);
    };
  }, [pinRequired, pinIdleMs, pinLocked, localLock, actor.signedIn, touch, utils]);
  if (locked) return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6" data-pin-locked="true">
      <form className="w-full max-w-sm space-y-5 rounded-xl border bg-card p-7" onSubmit={event => {
        event.preventDefault();
        unlock.mutate({ pin }, { onSuccess: ({ role, session }) => {
          setPin(''); setLocalLock(false);
          if (session) actor.enterWithSession(session); else actor.switchTo(role);
        }, onError: () => setPin('') });
      }}>
        <h1 className="text-xl font-semibold">{ar ? 'الجلسة مقفلة' : 'Session locked'}</h1>
        <p className="text-sm text-muted-foreground">{ar ? 'أدخل PIN للمتابعة بعد فترة عدم النشاط.' : 'Enter your PIN to continue after inactivity.'}</p>
        <Label htmlFor="unlock-pin">PIN</Label>
        <Input id="unlock-pin" type="password" inputMode="numeric" autoComplete="one-time-code" required
          minLength={4} maxLength={12} value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ''))} />
        {unlock.isError && <p role="alert" className="text-sm text-destructive">{ar ? 'تعذر فتح الجلسة. تحقق من PIN أو سجل الدخول مجدداً.' : 'Could not unlock. Check the PIN or sign in again.'}</p>}
        <Button className="w-full" disabled={unlock.isPending}>{ar ? 'فتح الجلسة' : 'Unlock'}</Button>
        <Button className="w-full" type="button" variant="ghost" onClick={() => { setLocalLock(false); setPin(''); void actor.signOut(); }}>{ar ? 'تسجيل الخروج' : 'Sign out'}</Button>
      </form>
    </main>
  );
  return <>{children}{actor.security.canManageCredentials && actor.signedIn && <>
    <Button type="button" variant="outline" className="fixed bottom-4 end-4 z-40 max-w-[calc(100vw-2rem)] truncate shadow-sm" onClick={() => setOpen(true)}>{ar ? 'إدارة الدخول' : 'Account security'}</Button>
    <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) { setPassword(''); setNewPin(''); } }}>
      <DialogContent><DialogHeader><DialogTitle>{ar ? 'إدارة كلمات المرور وPIN' : 'Manage passwords and PINs'}</DialogTitle>
        <DialogDescription>{ar ? 'تغيير بيانات الدخول ينهي جلسات الحساب المحدد.' : 'Changing credentials signs out the selected account.'}</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          change.mutate({ identifier, ...(password ? { password } : {}), ...(newPin ? { pin: newPin } : {}) }, {
            onSuccess: () => { setPassword(''); setNewPin(''); setOpen(false); void utils.invalidate(); },
            onError: () => { setPassword(''); setNewPin(''); },
          });
        }}>
          <Label htmlFor="security-account">{ar ? 'الحساب' : 'Account'}</Label>
          <select id="security-account" className="w-full rounded-md border bg-background p-2" required value={identifier} onChange={event => setIdentifier(event.target.value)}>
            <option value="">{ar ? 'اختر الحساب' : 'Select account'}</option>
            {actor.evalSignIn.identifiers.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <Label htmlFor="security-password">{ar ? 'كلمة مرور جديدة (اختياري)' : 'New password (optional)'}</Label>
          <Input id="security-password" type="password" autoComplete="new-password" minLength={8} maxLength={200} value={password} onChange={event => setPassword(event.target.value)} />
          <Label htmlFor="security-pin">{ar ? 'PIN جديد (اختياري)' : 'New PIN (optional)'}</Label>
          <Input id="security-pin" type="password" inputMode="numeric" autoComplete="one-time-code" minLength={4} maxLength={12} value={newPin} onChange={event => setNewPin(event.target.value.replace(/\D/g, ''))} />
          {change.isError && <p role="alert" className="text-sm text-destructive">{ar ? 'تعذر حفظ التغيير.' : 'Could not save the change.'}</p>}
          <Button disabled={change.isPending || (!password && !newPin)}>{ar ? 'حفظ التغيير' : 'Save change'}</Button>
        </form>
      </DialogContent>
    </Dialog>
  </>}</>;
}

export function useActor(): Actor {
  const actor = useContext(ActorContext);
  if (!actor) throw new Error('useActor must be used inside <ActorProvider>. It wraps the app in App.tsx.');
  return actor;
}

// Denied-by-default rather than permissive-by-default: before the actor query
// resolves, a permissive default renders every command for one frame and a browser
// pass that clicks in that frame reads an authority the server never granted.
// A surface that reads records somebody else maintains.
//
// The archive beside the live list: the same entity, the same role, the same grants —
// 「历史订单默认只读；修订需要明确权限和审计记录」 is an acceptance review's P1 against a
// product where one entity reached five pages that could each create, edit and delete it.
//
// A context rather than a prop threaded through eleven structures, and for the reason
// `RelationLabels` gives one line further out in `ViewRenderer`: a `switch` with twelve
// returns is twelve places for the next surface to forget the check. Read here rather than
// at each call site so that a dialog opened *from* a read-only page inherits it too — the
// form, the row menu and the lifecycle stepper all ask this one function.
//
// It narrows and never widens: a role denied `update` on the live page is not granted it
// here, because the grant map is still the server's answer and this only removes from it.
const ReadOnlySurface = createContext(false);

/** Marks its subtree as a surface that may read this entity and write nothing. */
export function ReadOnlySurfaceProvider(
  { readOnly, children }: { readOnly: boolean; children: ReactNode },
) {
  return <ReadOnlySurface.Provider value={readOnly}>{children}</ReadOnlySurface.Provider>;
}

// The read-only narrowing, in one place because two callers now apply it. It narrows and
// never widens, so a role denied `update` on the live page is not granted it here.
function underReadOnly(granted: EntityPermissions): EntityPermissions {
  // `canRead` survives: the records are the point of the page. Everything that writes is
  // emptied — the three verbs, the named commands, the state moves, and the field list a
  // form would collect. `actions`/`transitions` are `true | string[]`, and `[]` is the
  // shape both readers already treat as "none", so this needs no new spelling.
  return {
    ...granted,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    actions: [],
    transitions: [],
    // Read-only changes verbs, not which fields this role may see.
    readableFields: granted.readableFields,
    updatableFields: [],
  };
}

export function usePermissions(entity: string): EntityPermissions {
  const { permissions } = useActor();
  const readOnly = useContext(ReadOnlySurface);
  const granted = permissions[entity] ?? DENIED;
  return readOnly ? underReadOnly(granted) : granted;
}

/**
 * The same answer for a *list* of entities, in one hook call.
 *
 * `usePermissions` takes one entity, so a component that has to know about several — a
 * detail page deciding which of its related sections can actually contribute a record —
 * could only ask by calling it in a loop, which changes the hook count when the list
 * length changes and is therefore not allowed. That constraint was read as "this cannot
 * be known here", and a real defect was left standing on the strength of it: the page's
 * primary action was handed to the first related section positionally, so a page whose
 * first section happened to be one the reader may not add to promoted nothing at all and
 * every control on it stayed outline. `visual-score` reports that as `cta`.
 *
 * There was never a hook in the way. `permissions` is one object off `useActor()` holding
 * every entity the role can touch, so this is a lookup, not a query — the arity problem
 * belonged to `usePermissions`'s signature and not to the data behind it. Two fixed hooks
 * however long the list is.
 */
export function usePermissionsFor(entities: readonly string[]): Record<string, EntityPermissions> {
  const { permissions } = useActor();
  const readOnly = useContext(ReadOnlySurface);
  const answer: Record<string, EntityPermissions> = {};
  for (const entity of entities) {
    const granted = permissions[entity] ?? DENIED;
    answer[entity] = readOnly ? underReadOnly(granted) : granted;
  }
  return answer;
}

// `canRead` gates whether this role should see the entity at all -- a different
// question from whether the mutation buttons built on top of it render, which
// `permissions.canCreate`/`canUpdate` already answer on their own. Nothing forces a
// View to ask the first question before rendering real records, and evidently nothing
// reliably does: a delivered four-view back office (a booking queue, an audit log, a
// content-configuration table, a capacity calendar) checked `canRead` in none of its
// views, `canCreate`/`canUpdate` in three of them -- so an unauthenticated visitor who
// navigated to any of the four read every operational record, every draft and every
// disabled entry, and only the "create"/"edit" buttons were ever actually hidden.
//
// A component, not a hook returning a boolean, because a hook still leaves "and now
// branch on it, in every render path, correctly, on the first try" as the author's
// job -- the same reasoning `ActionButton` already applies to a missing `onAction`.
// Wrap a View's whole return in this once, near `<ViewRoot>`, rather than trusting
// every place inside it that reads the entity to remember the check individually.
export function ReadGate(
  { entity, children, fallback }: { entity: string; children: ReactNode; fallback?: ReactNode },
) {
  const { loading } = useActor();
  const { canRead } = usePermissions(entity);
  // Not the denial below while the actor query is in flight: `usePermissions` is
  // denied-by-default for exactly this window (see the comment on it), and a fallback that
  // renders during it reads as "this role is denied" to a browser pass that snapshots
  // before the real answer arrives, for a role the server was about to grant it to.
  //
  // But `null` was the wrong other choice, and it is what every generated app's **first
  // paint** looked like: the shell and its navigation rendered, and the entire content
  // area was blank until the actor resolved. Measured by delaying the request: with the
  // batch held for 2.5s the page showed the sidebar and nothing else — no heading, no
  // table, not even a frame. The per-surface skeletons downstream never got a chance,
  // because the surface itself had not mounted.
  //
  // A textless placeholder keeps the property the paragraph above is about — it says
  // nothing about permission, so nothing can read it as a denial — while giving the reader
  // the one thing blankness cannot: evidence that something is on its way.
  if (loading) {
    return (
      <div aria-busy="true" className="space-y-3 p-6 sm:p-8">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-full max-w-2xl" />
        <Skeleton className="h-4 w-2/3 max-w-xl" />
      </div>
    );
  }
  if (canRead) return <>{children}</>;
  return (
    <>
      {fallback ?? (
        <div role="alert" data-read-denied={entity}>
          {isChinese ? '当前角色无权查看此内容。' : 'Your role does not have access to this content.'}
        </div>
      )}
    </>
  );
}

export function readPersona(): string | null {
  try {
    return sessionStorage.getItem(PERSONA_KEY);
  } catch {
    return null;
  }
}

// The role half of a stored `<actorId>:<role>` persona, or of a `sess-<...>:<role>` ticket.
//
// 首帧上色用,不是权限来源。改它只会让第一帧的角色标签写错,服务端答复一到就被覆盖 ——
// 权限自始至终由服务端按票据决定(见 `enterWithSession` 与 `eval-session.ts`)。
export function readPersonaRole(): string | null {
  return readPersona()?.split(':')[1] ?? null;
}
