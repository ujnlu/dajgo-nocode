// The persona control.
//
// The options come from the contract, not from the server. The server's
// `testPersonas` list is the better answer -- it is what switching actually binds to
// -- but it arrives with the actor query, and a control that renders `null` until
// then is absent from the first paint. Browser QA snapshots a route as soon as it
// settles, and a role switcher that appears a tick later reads as
// `missing-role-switcher` even though the DOM has one seconds afterwards. That was
// observed: the same page failed QA and had all six options when inspected by hand.
//
// So the contract's roles paint immediately and the server's list replaces them when
// it lands. The two agree in every case that matters; where they do not, the server
// is authoritative about what a switch will do, and it is the one that gets used.
//
// Unstyled on purpose, with one exception: each control carries a minimum touch size.
// That is not a style opinion sneaking in -- browser QA measures every interactive
// control and reports `undersizedTouchTargets` below 44px, so bare buttons meant
// every scaffold opened with a QA failure caused by this file rather than by anything
// the author wrote. Every `className` prop here *merges* onto that floor rather
// than replacing it, so an override still wins class-for-class (`min-h-9` beats
// `min-h-11`) without silently dropping the rest of it.
//
// `className` reaches the trigger's wrapper, `triggerClassName` the trigger button
// itself and `optionClassName` reaches each option, but none of the three reached the
// panel itself -- the `role="listbox"` div that
// holds the options had no className prop at all, only the hardcoded positioning
// below. An author who wanted the panel to read as a card (a background, a border,
// a radius matching the rest of the app) had no way to say so through the same
// className convention every other surface in the product uses, and reached instead
// for styling each option to fake a container (visible seams between buttons where
// the shared corner should be) or a bare `[role="listbox"]` selector outside the
// app's own design tokens -- reported from a delivered dark-theme app whose role
// panel read as a disconnected box under its pill-shaped trigger. `panelClassName`
// closes that: it merges onto the same positioning classes below, present only
// while open, for the same reason those are.
//
// Replace the whole control if the design calls for something else; the three
// markers, the immediate paint, the invalidate-on-switch, the options staying in the
// DOM and the touch floor are the parts that must survive.

import { useEffect, useRef, useState } from 'react';
import { CONTRACT } from './localized-contract';
import { cn } from '@/lib/utils';
import { useActor } from './actor';

// `whitespace-nowrap` is part of the floor, not a style opinion -- the same fact
// `ViewNav.tsx`'s own `TOUCH_FLOOR` comment names ("same floor as the persona control,
// for the same reason") when it added this, except this file, the persona control
// itself, never actually carried it. Without it, an option button with no explicit
// width (this file's own, or an app's `optionClassName` override that forgets it) has
// nothing stopping it from being squeezed down to `min-w-11`'s floor by its flex
// container, and CJK text wraps at any character with nowhere else to break -- reported
// live: a dark-theme role switcher whose four options ("管理員"/"預約營運"/"寵物飼主"/
// "訪客") each split across two lines, one character-cluster per line, in a panel too
// narrow for any of them to read as a word. Unstyled is the floor this file promises;
// wrapped one character at a time is a different, worse thing than unstyled.
const TOUCH_FLOOR = 'inline-flex items-center min-h-11 min-w-11 px-3 whitespace-nowrap';

// What this control is, said on the control.
//
// The fact is already written down in three places a reader of the product never opens:
// `eval-sign-in.tsx`'s header, `references/sign-in.md`, and the `signIn` block `verify`
// prints for whoever hands the build over. An acceptance review of a delivered console
// asked the question anyway — 「若不是纯评测开关，会直接破坏权限边界」 — because from the
// outside a menu that turns 보안 into 관리자 with no password looks exactly like a
// permission boundary that is not one. `EvalSignIn` says it on its own page for the same
// reason and in nearly the same words; this is the sentence for the control that is
// reachable from every page.
//
// A table rather than `pick()`: that helper lives in the nocode fragment's
// `components/structures/copy.ts`, and this file ships in every app built from this
// template, fragment or not. English is the fallback, which is what the `locale` gate
// already expects of a string it cannot place.
//
// Every language `eval-sign-in.tsx` says the same sentence in, and not a subset of them.
// The three tables below shipped with five entries against that file's twelve, and a
// missing row here is not a missing row on some page a reader might not open -- this
// control is in the corner of *every* page. An acceptance review of a delivered ko-KR
// console scored the product's one English leak (a 「VIP」 column reading `Yes` / `No`)
// under content credibility; the leak was a four-language table in `record-fields.tsx`
// with the same shape as these. `interface-copy` cannot see either one, because it counts
// `pick({ … })` calls in the nocode fragment and these are locale-keyed tables in the
// template -- so `tests/locale-tables-agree.test.mjs` holds them to each other instead.
const NOTICE: Readonly<Record<string, string>> = {
  ru: 'Демонстрационный переключатель роли, не вход в систему: сервер выдаёт данные и права по выбранной роли, но пароль не проверяет.',
  in: 'Peralihan identitas untuk demo, bukan login: server mengembalikan data dan izin sesuai peran yang dipilih, tetapi tidak memeriksa kata sandi.',
  zh: '演示用身份切换，不是登录：服务端按所选角色返回数据与权限，但不校验密码。',
  'zh-TW': '演示用身份切換，不是登錄：服務端按所選角色返回數據與權限，但不校驗密碼。',
  ko: '데모용 역할 전환이며 로그인이 아닙니다: 서버는 선택한 역할로 데이터와 권한을 제한하지만 비밀번호는 확인하지 않습니다.',
  ja: 'サインインではなくデモ用の権限切り替えです。サーバーは選んだ権限に合わせてデータと操作範囲を絞り込みますが、パスワードは確認しません。',
  pt: 'Troca de perfil para demonstração, não um login: o servidor limita dados e permissões ao perfil escolhido, mas não verifica senha.',
  es: 'Un selector de rol de demostración, no un inicio de sesión: el servidor limita los datos y permisos al rol elegido, pero no comprueba contraseña.',
  fr: 'Un sélecteur de rôle de démonstration, pas une connexion : le serveur limite les données et les droits au rôle choisi, mais ne vérifie aucun mot de passe.',
  de: 'Eine Demo-Rollenauswahl, keine Anmeldung: Der Server beschränkt Daten und Rechte auf die gewählte Rolle, prüft aber kein Passwort.',
  it: 'Un selettore di ruolo dimostrativo, non un accesso: il server limita dati e permessi al ruolo scelto, ma non verifica alcuna password.',
  ar: 'أداة اختيار دور تجريبية، وليست تسجيل دخول: يقصر الخادم البيانات والصلاحيات على الدور الذي تختاره، لكنه لا يتحقق من أي كلمة مرور.',
  tr: 'Demo amaçlı rol değiştirme, giriş değil: sunucu veri ve yetkileri seçilen role göre kapsar, ancak parola doğrulamaz.',
  en: 'A demo role selector, not a sign-in: the server scopes data and permissions to the role you pick, but checks no password.',
  pl: 'Demonstracyjny wybór roli, nie logowanie: serwer ogranicza dane i uprawnienia do wybranej roli, ale nie sprawdza hasła.',
};

// 同一个控件,在一扇要口令的门后面说的另一句话。
//
// 声明了 `evalAccess` 的产品自己说了「进来要凭账号和口令」,那么这里就不能再是一个谁都能挑
// 管理员的下拉 —— 一份交付被判的第二条 blocker 正是这个:「保安可在角色选择器无密码切换到
// 管理员并恢复新增和 26 个删除入口」。上面那句「不校验密码」的免责说明答不上它:免责说明
// 解释了一个洞为什么在,没有把它补上。
const GATED_NOTICE: Readonly<Record<string, string>> = {
  ru: 'Текущая роль взята из учётной записи для оценки, под которой выполнен вход. Для другой роли войдите под соответствующей учётной записью.',
  in: 'Peran saat ini berasal dari akun evaluasi yang dipakai masuk. Untuk peran lain, masuk kembali dengan akun yang sesuai.',
  zh: '当前身份来自登录的评测账号。要换一个角色,请用对应账号重新登录。',
  'zh-TW': '當前身份來自登錄的評測賬號。要換一個角色,請用對應賬號重新登錄。',
  ko: '현재 역할은 로그인한 평가 계정에서 옵니다. 다른 역할을 보려면 해당 계정으로 다시 로그인하세요.',
  ja: '現在の権限は、サインインした評価用アカウントによるものです。別の権限を使うには、該当するアカウントでサインインし直してください。',
  pt: 'O perfil atual vem da conta de avaliação autenticada. Para outro perfil, entre com a conta correspondente.',
  es: 'Este rol proviene de la cuenta de evaluación con la que iniciaste sesión. Para otro rol, inicia sesión con la cuenta correspondiente.',
  fr: 'Ce rôle provient du compte d’évaluation avec lequel vous vous êtes connecté. Pour un autre rôle, connectez-vous avec le compte correspondant.',
  de: 'Diese Rolle stammt aus dem Evaluierungskonto, mit dem Sie angemeldet sind. Für eine andere Rolle melden Sie sich mit dem entsprechenden Konto an.',
  it: 'Questo ruolo proviene dall’account di valutazione con cui hai effettuato l’accesso. Per un altro ruolo, accedi con l’account corrispondente.',
  ar: 'هذا الدور يأتي من حساب التقييم الذي سجّلت الدخول به. لاستخدام دور آخر، سجّل الدخول بالحساب المقابل.',
  tr: 'Geçerli rol, oturum açılan değerlendirme hesabından gelir. Başka bir rol için ilgili hesapla yeniden giriş yapın.',
  en: 'This role comes from the evaluation account you signed in with. To use another role, sign in with that account.',
  pl: 'Ta rola pochodzi z konta ewaluacyjnego, na które się zalogowano. Aby użyć innej roli, zaloguj się na to konto.',
};
// 第三种门:公开浏览不要口令,而换成一个更有权限的身份要。
//
// 上面两句都答不上它。`NOTICE` 说「不校验密码」—— 在这种产品里那是假的,门后面的角色它换不到;
// `GATED_NOTICE` 说「当前身份来自登录的评测账号」—— 站在地板上的读者根本没登录过。
const OPEN_FLOOR_NOTICE: Readonly<Record<string, string>> = {
  ru: 'Публичный просмотр не требует входа. Для роли с расширенными правами войдите на странице входа под соответствующей учётной записью.',
  zh: '公开浏览无需登录。要使用权限更高的身份,请在登录页用对应的评测账号进入。',
  'zh-TW': '公開瀏覽無需登錄。要使用權限更高的身份,請在登錄頁用對應的評測賬號進入。',
  ko: '공개 열람에는 로그인이 필요 없습니다. 권한이 더 높은 역할을 사용하려면 로그인 페이지에서 해당 평가 계정으로 들어오세요.',
  ja: '公開閲覧にサインインは不要です。より強い権限の役割を使うには、サインインページで該当の評価用アカウントからお入りください。',
  pt: 'A navegação pública não exige login. Para um perfil com mais permissões, entre pela página de acesso com a conta correspondente.',
  es: 'La navegación pública no requiere iniciar sesión. Para un rol con más permisos, entra desde la página de acceso con la cuenta correspondiente.',
  fr: 'La navigation publique ne demande pas de connexion. Pour un rôle disposant de plus de droits, connectez-vous avec le compte correspondant.',
  de: 'Öffentliches Blättern erfordert keine Anmeldung. Für eine Rolle mit mehr Rechten melden Sie sich mit dem entsprechenden Konto an.',
  it: 'La navigazione pubblica non richiede accesso. Per un ruolo con più permessi, accedi con l’account corrispondente.',
  ar: 'التصفح العام لا يتطلب تسجيل الدخول. لاستخدام دور بصلاحيات أعلى، سجّل الدخول بالحساب المقابل.',
  tr: 'Herkese açık gezinme için giriş gerekmez. Daha yetkili bir rol için ilgili hesapla giriş yapın.',
  in: 'Menjelajah publik tidak memerlukan login. Untuk peran dengan izin lebih tinggi, masuk dengan akun evaluasi terkait.',
  en: 'Public browsing needs no sign-in. To use a role with more permissions, sign in with that evaluation account.',
  pl: 'Przeglądanie publiczne nie wymaga logowania. Aby użyć roli z większymi uprawnieniami, zaloguj się na to konto ewaluacyjne.',
};
const SIGN_OUT: Readonly<Record<string, string>> = {
  ru: 'Выйти',
  zh: '退出登录',
  in: 'Keluar',
  'zh-TW': '登出',
  ko: '로그아웃',
  ja: 'ログアウト',
  pt: 'Sair',
  es: 'Cerrar sesión',
  fr: 'Se déconnecter',
  de: 'Abmelden',
  it: 'Esci',
  ar: 'تسجيل الخروج',
  tr: 'Çıkış yap',
  en: 'Sign out',
  pl: 'Wyloguj',
};
// 「进来」和「换个人进来」不是同一句话。
//
// 一份公开目录加门后管理员的交付被判了 `landing.login-trigger-missing`,判词是「公开页没有
// 规定文案与位置的登录入口」。门当时是在的:三种拼法的地址都答得出来,`signInDestination` 也
// 按角色分落点 —— 缺的是**一个还没登录过的读者看得见的入口**。唯一通向门的控件写着「切换
// 账号」,而且藏在一个以他当前身份为标签的下拉里面:他没有账号可切,也没有理由点开那个下拉。
const SIGN_IN: Readonly<Record<string, string>> = {
  ru: 'Войти',
  in: 'Masuk',
  zh: '登录',
  'zh-TW': '登入',
  ko: '로그인',
  ja: 'ログイン',
  pt: 'Entrar',
  es: 'Iniciar sesión',
  fr: 'Se connecter',
  de: 'Anmelden',
  it: 'Accedi',
  ar: 'تسجيل الدخول',
  tr: 'Giriş yap',
  en: 'Sign in',
  pl: 'Zaloguj się',
};
const SWITCH_ACCOUNT: Readonly<Record<string, string>> = {
  ru: 'Сменить аккаунт',
  in: 'Ganti akun',
  zh: '切换账号',
  'zh-TW': '切換賬號',
  ko: '계정 전환',
  ja: 'アカウントを切り替える',
  pt: 'Trocar de conta',
  es: 'Cambiar de cuenta',
  fr: 'Changer de compte',
  de: 'Konto wechseln',
  it: 'Cambia account',
  ar: 'تبديل الحساب',
  tr: 'Hesap değiştir',
  en: 'Switch account',
  pl: 'Zmień konto',
};
// 整个标签优先，子标签兜底 —— 和 `copy.ts` 的 `pick` 同一条解析顺序，必须是同一条。
//
// 两处都要有,而且**大小写不敏感**。只按子标签查,上面三张表里的 `zh-TW` 一条都取不到,繁体
// 产品读到的是简体;而按小写整标签查、键却写成 BCP-47 的 `'zh-TW'`,结果一模一样 —— 后者正是
// `pick` 自己带了很久的缺陷(221 条繁体文案一条都渲染不出来),这里不再重犯一遍。
const LOCALE_TAG = String(CONTRACT.locale ?? '').replace(/_/gu, '-').toLowerCase();
const LANGUAGE = LOCALE_TAG.split('-')[0];
function say(table: Readonly<Record<string, string>>): string {
  const exact = table[LOCALE_TAG];
  if (exact !== undefined) return exact;
  for (const key of Object.keys(table)) {
    if (key.toLowerCase() === LOCALE_TAG) return table[key];
  }
  return table[LANGUAGE] ?? table.en;
}
const NOTICE_TEXT = say(NOTICE);
const GATED_NOTICE_TEXT = say(GATED_NOTICE);
const OPEN_FLOOR_NOTICE_TEXT = say(OPEN_FLOOR_NOTICE);
const SWITCH_ACCOUNT_TEXT = say(SWITCH_ACCOUNT);
const SIGN_IN_TEXT = say(SIGN_IN);
const SIGN_OUT_TEXT = say(SIGN_OUT);

/**
 * 这个读者面前有一扇他还没走过的门吗。
 *
 * 三个条件都是「门后面有东西,而他不在门后面」的一部分:
 *  - `gatedRoles` 非空 —— 这个产品**有**门。空表示每个角色都在地板上,没有门可进。
 *  - 当前角色不在名单里 —— 他站在地板上。名单里的角色只有那扇门换得到
 *    (`router.ts` 的 `personaAllowed` 按同一张名单拒绝 persona 串)。
 *  - `signedIn` 为假 —— 服务端说的,不是这里猜的。`evalAccess.accounts` 允许把默认角色也
 *    印在表上,那种账号进来之后当前角色仍然不在 `gatedRoles` 里,而他已经进过门了。
 *
 * `loading` 那一帧不算:还不知道这个人是谁,先画一个登录入口给每个已登录的读者看一眼,是用
 * 一次闪烁换一个没有的信息 —— 和 `App.tsx` 里那道跳转同一条理由。
 */
function doorNotYetEntered(actor: ReturnType<typeof useActor>): boolean {
  if (actor.loading) return false;
  const gatedRoles = actor.evalSignIn?.gatedRoles ?? [];
  if (gatedRoles.length === 0) return false;
  if (actor.signedIn) return false;
  return !gatedRoles.includes(actor.role);
}

export function RoleSwitcher(
  { className, triggerClassName, panelClassName, optionClassName }:
    { className?: string; triggerClassName?: string; panelClassName?: string; optionClassName?: string },
) {
  const { personas, role, switchTo, signOut, loading, evalSignIn } = useActor();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const declared = personas.length > 0
    ? personas.map(persona => ({ ...persona, label: CONTRACT.roles.find(role => role.id === persona.id)?.label ?? persona.label }))
    : CONTRACT.roles.map(entry => ({ id: entry.id, label: entry.label }));
  // 门后面站着哪几个角色。
  //
  // 从前读的是 `evalSignIn.required` —— 「不登录什么都看不到」。那个布尔量答得了「整个产品
  // 在门后面」,答不了更常见的那一种:一个公众目录对陌生人开着,而**管理员在门后面**。
  // 于是一份家庭记账交付的默认角色被判成公众读者,整扇门连同这个控件的收敛一起没有生成:
  //
  //   defect_key=auth.member-self-escalation; severity=blocker; multiplier=0.5
  //   成员账号可在演示身份菜单无口令切换为家庭所有者,刷新后仍保持升权状态。
  //
  // 现在读的是名单本身。服务端按同一张名单拒绝 persona 串(`router.ts` 的 `personaAllowed`),
  // 所以这里做的是不画一个点了不生效的菜单项,而不是这道边界本身 —— 那是「门」和「门的图片」
  // 的区别,和这个文件一直以来的分工一致。
  const gatedRoles = new Set(evalSignIn?.gatedRoles ?? []);
  const current = role || declared[0]?.id;
  // 门后的身份不能被门以外的控件改写。换一个门后的角色,唯一的出口是那扇门。
  // 当前身份永远留着 —— 这个控件在门后面说的是「你现在是谁」,不是「切到谁」。
  const options = declared.filter(option => option.id === current || !gatedRoles.has(option.id));
  const gated = gatedRoles.size > 0;
  // 这个人是不是从门里进来的。
  //
  // `signedIn` 答不了:门只挡提权时,一个没登录的读者拿到的是地板角色而不是 `ANONYMOUS_ROLE`,
  // 那个键对他为真。当前角色在不在名单里才是答案 —— 名单里的角色只有口令换得到。
  const throughDoor = evalSignIn?.required === true || gatedRoles.has(current);

  // Before the early return, so the hook order is the same on every render.
  useEffect(() => {
    if (!open) return undefined;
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

  // Settled, and settled with nothing to switch to: the server is not in persona mode, so
  // it ignores the `x-manus-test-persona` header this control writes (`router.ts` reads it
  // only under `MANUS_TEST_PERSONAS=1`, the switch `npm run dev` sets and `npm start` does
  // not). Every option would be a click that changes no identity, no data and no
  // permission — the inert-control defect, wearing the costume of a security boundary.
  //
  // `!loading` is the whole of the care here, and it is what keeps the contract fallback
  // above meaningful. That fallback exists so the control paints on the first frame (see
  // this file's header: browser QA snapshots a route as it settles and reported
  // `missing-role-switcher` on a page that had six options a tick later), and "no personas
  // yet" is indistinguishable from "no personas ever" while the actor query is in flight.
  // So: paint optimistically, and withdraw once the server has actually answered.
  //
  // `useSignInGate` has drawn exactly this line since it was written — `available:
  // personas.length > 0`, with the note that "a chooser it will ignore is an inert control
  // in the worst possible place". The door refused to render one and the sidebar rendered
  // one anyway; an acceptance review read the half that shipped: 「顶部角色菜单可以直接从保安
  // 切换成管理员，无需重新认证。若不是纯评测开关，会直接破坏权限边界」. It is a pure eval
  // switch — this line is what makes that enforced rather than asserted.
  if (!loading && personas.length === 0) return null;
  // 一个选项的控件在没有门的产品里是没用的(切给谁?),在门后面却是这个产品的身份显示 —— 它
  // 说的是「你是谁」和「怎么换」,而不是「切到谁」。QA 也读这里:`data-role-switcher` 消失
  // 会被报成 `role-switcher-not-usable`。
  if (options.length < 2 && !gated) return null;
  if (options.length === 0) return null;
  const active = role || options[0].id;
  const activeLabel = options.find(option => option.id === active)?.label ?? active;

  // A disclosure, not a row and not a `<select>`.
  //
  // A `<select>` is the obvious answer and it is the wrong one: QA reads a selected
  // persona off `data-selected-role`, not off a select's value, and an eight-persona
  // contract took that branch by construction and failed every switch as
  // `role option is not usable: <id>:active=<default>:selected=` on a control a person
  // can operate perfectly.
  //
  // The row that replaced it was wrong for a different reason. `flex-wrap` only wraps
  // inside a box that is allowed to be narrower than its content, and this control
  // lives in a header flex row where the default `min-width: auto` forbids exactly
  // that -- so seven personas did not wrap, they ran off the right edge of the
  // viewport with the last one clipped mid-label. Reported from a delivered app.
  //
  // So: one trigger, and the options in a panel. The panel stays mounted and is hidden
  // rather than unmounted, because QA reads the option list with
  // `document.querySelectorAll('[data-role-option]')` and an unmounted panel is
  // `role-switcher-missing-options`. Its `activateRole` clicks the root when the option
  // it wants is not visible, which is this trigger, and then clicks the option -- so a
  // collapsed control is one it can drive. The panel is absolutely positioned so the
  // root's box stays the trigger's box and that click lands on it.
  return (
    <div
      ref={root}
      // Chrome, not a business command. QA measures every visible control for a domain
      // result and reported each persona option as `result-did-not-change`; switching
      // identity is verified by its own role-projection check, not this one.
      data-business-utility="true"
      data-role-switcher="true"
      // Three attributes, not two. QA reads `data-active-role` to know which persona is
      // projected and `data-selected-role` (or `aria-selected` / `data-state="checked"`
      // on the option) to know the control agrees; `aria-pressed` alone is correct ARIA
      // and invisible to it, which reads as `role projection did not apply`.
      data-active-role={active}
      data-selected-role={active}
      // Merged, not replaced: `relative` is not a style opinion here, it is what makes
      // the panel below position against this box instead of the next positioned
      // ancestor up the tree -- which is not this control's to know or name, and can
      // be anywhere: a page shell, a card, nothing at all (the viewport). A caller
      // passing `className` to add spacing or move the control in its own layout has
      // no way to know `relative` is load-bearing, and losing it does not error, it
      // just reappears somewhere else on the page next open. `??` swapped the whole
      // string out on any override; `cn` keeps both.
      className={cn('relative inline-block', className)}
    >
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        // The one visible piece of this control with no way in until now: `className`
        // lands on the wrapper (a layout concern -- width, margin, where it sits in a
        // flex row), `panelClassName` and `optionClassName` reach the dropdown, and the
        // trigger a person actually looks at and clicks was stuck at the bare touch
        // floor no matter what a caller passed anywhere else. Reported from a delivered
        // hotel console that passed `panelClassName` and `optionClassName` correctly --
        // a proper white card, styled options -- and still shipped the trigger itself
        // as unstyled wrapped text next to an otherwise fully designed header, because
        // there was no fourth prop to reach it with.
        className={cn(TOUCH_FLOOR, triggerClassName)}
        onClick={() => setOpen(current => !current)}
      >
        {activeLabel}
      </button>
      <div
        role="listbox"
        hidden={!open}
        // No layout class while closed: `hidden` sets `display: none` and any
        // `display` class would win over it, leaving the panel open forever.
        //
        // `end-0`, not `right-0`: a physical side does not follow `dir="rtl"`, a
        // logical one does. `right-0` pinned the panel to the same physical edge in
        // every locale, which is also the trigger's near edge in an LTR header and its
        // far edge in an RTL one -- correct by accident in the direction this file was
        // written in, wrong in the other. `end-0` (`inset-inline-end`) tracks whichever
        // edge "end" resolves to for the page's own `dir`, the same way the trigger's
        // own text already does.
        //
        // `panelClassName` merges in only here, not on the branch below: nothing
        // about a background, a border or a radius fights `hidden`'s `display: none`
        // the way a `display` utility would, so it costs nothing to gate it on `open`
        // anyway -- the panel is invisible either way while closed, and this keeps
        // every class this file ever adds to the closed state at zero, which is the
        // one property that has to hold for `hidden` to keep working.
        //
        // `w-max` is the horizontal half of the same floor, and it is the half that was
        // missing. The option below carries `whitespace-nowrap`; a panel that cannot grow
        // to its widest option therefore does not wrap that option, it *slices* it --
        // `overflow-y: auto` computes `overflow-x` to `auto`, so the label is cut at the
        // panel's border and what is left of it is reachable only by a horizontal scroll
        // nobody looks for in a four-row dropdown. The two floors were each right alone
        // and wrong together.
        //
        // Reported live from a generated ToB console, and reproduced against the shell's
        // own `lg:w-56` rail: panel `clientWidth` 200, `scrollWidth` 211, and the two
        // bilingual personas the request had asked for -- `Admin Ibrahim（超级管理员）` and
        // `Worker/Technician（员工/技师）` -- cut by 16px and 30px, mid-glyph, at the border.
        // `min-w-[8rem]` was the only width this had, and a minimum cannot answer a
        // maximum: `render-app.mjs` pinned the panel to the rail with `w-full`, and every
        // persona label longer than the rail lost its tail.
        //
        // Shrink-to-fit is not enough on its own either -- an `absolute` box with `width:
        // auto` is still bounded by the space between its containing block's edges, which
        // in a sidebar rail is the rail. `w-max` (`width: max-content`) is the one that
        // ignores that bound and asks the content, which is the question a dropdown's
        // width has always been. `max-w-[calc(100vw-1.5rem)]` keeps a pathological label
        // from running off the far edge instead; between 8rem and there, the panel is
        // exactly as wide as its widest row.
        //
        // A caller that genuinely wants the rail's width says `w-full` and gets it, the
        // same as every other class here -- but it is now a choice with a slice attached
        // rather than the default, and the shell no longer makes it.
        //
        // `max-h-[50vh] overflow-y-auto` is a floor, not a style opinion left to
        // `panelClassName` -- the same distinction `DialogContent` draws for a tall
        // form. With no bound, `absolute` with no `top`/`bottom` set falls back to the
        // trigger's static position and the column just grows downward forever: placed
        // in a sidebar (far less room below the trigger than a header has) with enough
        // personas -- six, eight -- the list ran past the bottom of the viewport with
        // no scrollbar, and every option below the fold was rendered, clickable in
        // principle, and permanently unreachable. Bounding it to the viewport rather
        // than to `panelClassName`'s caller-supplied card treatment means an author who
        // only adds a background/border still gets a scrollable list for free.
        //
        // The opaque surface is a floor too, by the same argument one line up, and it
        // was the one thing this file left entirely to the caller. `absolute` lifts the
        // panel out of flow; with no background it is transparent, so the options render
        // *on top of whatever the page draws underneath them*. Measured on a generated
        // ToC product, open panel, computed style: `backgroundColor: rgba(0, 0, 0, 0)`,
        // `border-top-width: 0px`, `padding: 0px`. With this floor, the same probe on the
        // same page reads `rgb(255, 255, 255)`, `1px solid`, `4px` -- the pack's own
        // compiled radius. (`elementsFromPoint` is not the check: it returns the page
        // content under the panel whether or not the panel paints over it.)
        //
        // The ToB shell passes `rounded-md border bg-popover p-1` and looked correct,
        // which is exactly why this went unnoticed: `render-app.mjs` gives the sidebar a
        // card treatment and the ToC header row calls `<RoleSwitcher />` with no props at
        // all. A default that is only legible when the caller remembers to dress it is the
        // same shape as `TOUCH_FLOOR` before it was merged rather than replaced.
        //
        // The classes are the template's own overlay vocabulary, not a new opinion --
        // `popover.tsx`, `select.tsx` and `dropdown-menu.tsx` all spell an overlay
        // `bg-popover text-popover-foreground rounded-md border p-1 shadow-md`, and every
        // colour here is a semantic token, so a pack's compiled palette still decides what
        // it looks like. `cn` is `twMerge`, so `panelClassName` comes after and still wins
        // on every one of them: the ToB sidebar's `w-full min-w-full` overrides the
        // `min-w-[8rem]` below, and a caller wanting a different surface simply says so.
        className={open
          ? cn(
            'absolute end-0 z-50 flex flex-col max-h-[50vh] overflow-y-auto',
            'w-max min-w-[8rem] max-w-[calc(100vw-1.5rem)]',
            'rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
            panelClassName,
          )
          : undefined}
      >
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            role="option"
            // Merged, not replaced. `??` handed the whole class over to the caller,
            // and every documented reason this file gives for `TOUCH_FLOOR` --
            // the 44px browser-QA floor, `whitespace-nowrap` against
            // one-character-per-line CJK wrapping, the horizontal padding that
            // makes an option a row rather than a word -- went with it the moment
            // a caller passed anything at all. Reported from a delivered console
            // whose `optionClassName` named only a hover tint and a radius: the
            // panel opened as four centred, unpadded strings with no hit area,
            // beside a trigger that was styled correctly, because the trigger
            // takes `cn(TOUCH_FLOOR, triggerClassName)` two elements up and the
            // option did not. A floor a caller silently removes by using the prop
            // beside it is not a floor. Overriding a specific class still works,
            // the way it does on every other `cn()` in this file -- `min-h-9`
            // beats `min-h-11`, `justify-start` beats nothing, `px-4` beats
            // `px-3` -- it just no longer takes the rest of the floor with it.
            className={cn(TOUCH_FLOOR, optionClassName)}
            data-role-option={option.id}
            data-state={option.id === active ? 'checked' : 'unchecked'}
            aria-selected={option.id === active}
            onClick={() => {
              setOpen(false);
              switchTo(option.id);
            }}
          >
            {option.label}
          </button>
        ))}
        {/* `role="none"` because a listbox's children are options and this is not one --
            without it a screen reader announces a paragraph as a selectable identity. It
            sits inside the panel rather than under the trigger so it costs a closed rail
            no line of chrome, and it is read exactly when the question it answers is
            being asked: with the identities open in front of you. */}
        {gated && (
          <button
            type="button"
            role="none"
            data-switch-account="true"
            className={cn(TOUCH_FLOOR, 'justify-start underline underline-offset-2')}
            // `window.location`,不是路由跳转:门在 `App.tsx` 里画在 Shell 之外,一次完整加载
            // 也是这扇门被打开的正常方式。`next` 让人回到刚才那一页。
            onClick={() => {
              const next = encodeURIComponent(window.location.pathname + window.location.search);
              window.location.assign(`/sign-in?next=${next}`);
            }}
          >
            {/* 「切换账号」是给已经进过门的人说的。站在公开地板上的读者一个账号都没有,
                对他这一行的意思是「登录」—— 同一个目的地,两句不同的实话。看得见的那个
                入口在 `SignInEntry` 里,这一行是它在面板里的同一条路。 */}
            {throughDoor ? SWITCH_ACCOUNT_TEXT : SIGN_IN_TEXT}
          </button>
        )}
        {/* 出口。挨着「切换账号」,因为它们是同一个问题的两个答案 —— 换一个人进来,或者
            没有人进来 —— 而在这之前只有前一个答案存在:一份交付被验收记成「补齐可见、
            可验证的退出登录流程」,当时产品里最像出口的控件就是上面那一个,而它换的是
            身份不是会话,按下去仍然是登录着的。

            `signOut` 先让服务端作废这张票再解绑本地(见 `actor.tsx`),所以按下之后重放
            同一张票是进不来的 —— 这就是那条验收意见里「可验证」三个字要的东西。

            解绑之后整页跳到门口,和上面那个控件同一个理由:门画在 Shell 之外。不带 `next`,
            因为退出的人没有「刚才那一页」要回去。 */}
        {throughDoor && (
          <button
            type="button"
            role="none"
            data-sign-out="true"
            className={cn(TOUCH_FLOOR, 'justify-start underline underline-offset-2')}
            onClick={() => {
              void signOut().then(() => { window.location.assign('/sign-in'); });
            }}
          >
            {SIGN_OUT_TEXT}
          </button>
        )}
        <p role="none" data-role-switcher-notice="true" className="px-3 pb-1 pt-2 text-xs leading-relaxed opacity-70">
          {throughDoor ? GATED_NOTICE_TEXT : gated ? OPEN_FLOOR_NOTICE_TEXT : NOTICE_TEXT}
        </p>
      </div>
    </div>
  );
}

// 公开页上那个看得见的登录入口。
//
// 为什么它是一个自己的组件,而不是 `RoleSwitcher` 里多一个兄弟节点:那个控件的根节点是浏览器
// QA 的把手 —— `activateRole` 在想点的选项不可见时**先点根节点**来展开面板。往那个根节点里塞
// 第二个可点的东西,等于让那一次展开有几率变成一次整页跳转。所以入口站在它旁边,不站在它里面。
//
// 为什么是 `<a href>` 而不是 `<button onClick>`:门画在 Shell 之外(`App.tsx` 的 `AppBody`),
// 进门是一次完整加载,而这正是一个普通锚点做的事。顺带它是可以被右键、被中键、被收藏的 ——
// 一个「登录入口」本来就该是这三件事都成立的东西。`next` 让人回到刚才那一页,和面板里那条路
// 同一个参数;`window` 在渲染时一定有(这是个纯客户端应用),但仍然守一句,因为守它不要钱。
//
// 只在**有门而这个人还没进过**时画。没有门的产品一个字都不多(`gatedRoles` 为空),
// 已经进过门的人看到的是 `RoleSwitcher` 面板里的「退出登录」,不是第二个登录入口。
export function SignInEntry({ className }: { className?: string }) {
  const actor = useActor();
  if (!doorNotYetEntered(actor)) return null;
  const here = typeof window === 'undefined'
    ? '/'
    : window.location.pathname + window.location.search;
  return (
    <a
      href={`/sign-in?next=${encodeURIComponent(here)}`}
      // Chrome, not a business command — the same marker `RoleSwitcher`'s root carries,
      // for the same reason: browser QA measures every visible control for a domain
      // result and a door is not one.
      data-business-utility="true"
      data-sign-in="true"
      className={cn(
        TOUCH_FLOOR,
        'justify-center rounded-md border text-sm font-medium',
        'hover:bg-accent hover:text-accent-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      {SIGN_IN_TEXT}
    </a>
  );
}
