// The role a person is looking at the product as, chosen once at the door instead of
// from a switcher in the corner — and labelled for what it is.
//
// Why this ships pre-written rather than being authored per product. A real integration
// asked for exactly this ("评测入口 /login, 四个预置账号"), found nothing here, and wrote
// its own: a password form that stored the chosen role in `sessionStorage` and, when the
// role did not take effect in production, set `MANUS_TEST_PERSONAS=1` in the app's own
// `start` script to make it. That switch is forge's *test-persona* mechanism — the server
// ignores the persona header unless it is on, which is the safety property — so turning it
// on in production is turning role enforcement off. Nothing in that run was careless; the
// fact lives in `manus-domain/router.ts` and an author of a login page has no reason to
// open it. A layer that is written once encodes it once; one that is authored per product
// has to rediscover it every time, and failing to rediscover it is silent.
//
// What this is NOT: authentication. The real identity is Manus OAuth (`ctx.user`), and
// this page never sees a password the server checks. It binds a *persona* through the same
// mechanism `RoleSwitcher` uses, which is why it refuses to render when the server has not
// enabled personas — a sign-in form that cannot enforce anything must not look like one.
// That refusal is the whole design: the alternative is a page that reads as a security
// boundary and is not one, which is the same class of defect as a fabricated record or a
// wrong icon, with higher stakes.
import { useState, type FormEvent, type ReactNode } from 'react';
import { CONTRACT } from './contract-i18n';
import { brandMonogram } from './brand-mark';
import { useActor } from '@/business';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { FOCUS_RING, FOCUS_WITHIN_RING, TITLE_DISPLAY, TITLE_PAGE } from './design-system';
import { pick } from './copy';

const COPY = {
  sessionExpired: pick({ ru: 'Сессия истекла. Войдите заново.', en: 'Your session has expired. Please sign in again.', pl: 'Twoja sesja wygasła. Zaloguj się ponownie.', zh: '登录已过期，请重新登录。', 'zh-TW': '登入已過期，請重新登入。', ja: 'セッションの有効期限が切れました。再度ログインしてください。', ko: '세션이 만료되었습니다. 다시 로그인해 주세요.', es: 'Tu sesión ha caducado. Vuelve a iniciar sesión.', pt: 'Sua sessão expirou. Entre novamente.', it: 'La sessione è scaduta. Accedi di nuovo.', tr: 'Oturumunuzun süresi doldu. Lütfen yeniden giriş yapın.', de: 'Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.', fr: 'Votre session a expiré. Connectez-vous à nouveau.', ar: 'انتهت صلاحية جلستك. يرجى تسجيل الدخول مرة أخرى.', in: 'Sesi Anda telah berakhir. Silakan masuk kembali.' }),
  title: pick({ in: 'Pilih peran untuk melanjutkan', zh: '选择身份进入', 'zh-TW': '選擇身份進入', pt: 'Escolha um perfil para continuar', ru: 'Выберите роль, чтобы продолжить', en: 'Choose a role to continue', pl: 'Wybierz rolę, aby kontynuować', fr: 'Choisissez un rôle pour continuer', de: 'Wählen Sie eine Rolle, um fortzufahren', it: 'Scegli un ruolo per continuare', es: 'Elige un rol para continuar', ja: '続けるには権限を選択してください', ar: 'اختر دوراً للمتابعة', ko: '계속하려면 역할을 선택하세요', tr: 'Devam etmek için bir rol seçin' }),
  // Said on the page, not only in this comment. A reader who is evaluating the product
  // needs to know the difference between this and a login, and so does anyone who finds
  // the URL later.
  notice: pick({ in: 'Pemilih peran untuk demo, bukan proses masuk: server membatasi data dan izin sesuai ',
    zh: '这是演示用的身份切换入口，不是登录：服务端按所选角色返回数据与权限，但不校验密码。真实身份由 OAuth 提供。', 'zh-TW': '這是演示用的身份切換入口，不是登錄：服務端按所選角色返回數據與權限，但不校驗密碼。真實身份由 OAuth 提供。',
    pt: 'Um seletor de perfil para demonstração, não um login: o servidor restringe os dados e '
      + 'as permissões ao perfil escolhido, mas não verifica senha. A identidade real vem do OAuth.',
    ru: 'Демонстрационный выбор роли, а не вход: сервер ограничивает данные и права ролью ', en: 'A demo role selector, not a sign-in: the server scopes data and permissions to the ', pl: 'Demonstracyjny wybór roli, nie logowanie: serwer ogranicza dane i uprawnienia do '
      + 'role you pick, but checks no password. Real identity comes from OAuth.',
    fr: 'Un sélecteur de rôle de démonstration, pas une connexion : le serveur limite les données '
      + 'et les droits au rôle choisi, mais ne vérifie aucun mot de passe. L’identité réelle vient d’OAuth.',
    de: 'Eine Demo-Rollenauswahl, keine Anmeldung: Der Server beschränkt Daten und Rechte auf die '
      + 'gewählte Rolle, prüft aber kein Passwort. Die echte Identität kommt von OAuth.',
    it: 'Un selettore di ruolo dimostrativo, non un accesso: il server limita dati e permessi al '
      + 'ruolo scelto, ma non verifica alcuna password. L’identità reale viene da OAuth.',
    es: 'Un selector de rol de demostración, no un inicio de sesión: el servidor limita los datos y '
      + 'permisos al rol elegido, pero no comprueba contraseña. La identidad real viene de OAuth.',
    ja: 'サインインではなくデモ用の権限切り替えです。サーバーは選んだ権限に合わせてデータと操作範囲を'
      + '絞り込みますが、パスワードは確認しません。実際の本人確認は OAuth が行います。',
    ar: 'أداة اختيار دور تجريبية، وليست تسجيل دخول: يقصر الخادم البيانات والصلاحيات على الدور الذي '
      + 'تختاره، لكنه لا يتحقق من أي كلمة مرور. الهوية الحقيقية تأتي من OAuth.',
    ko: '데모용 역할 선택기이며 로그인이 아닙니다: 서버는 선택한 역할에 맞춰 데이터와 권한을 '
      + '제한하지만 비밀번호는 확인하지 않습니다. 실제 신원은 OAuth로 확인합니다.',
    tr: 'Bir demo rol seçici, giriş değil: sunucu veri ve yetkileri seçtiğiniz role göre '
      + 'kapsar, ancak parola doğrulamaz. Gerçek kimlik OAuth ile gelir.',
  }),
  enter: pick({ in: 'Masuk', zh: '进入', 'zh-TW': '進入', pt: 'Entrar', ru: 'Войти', en: 'Enter', pl: 'Wejdź', fr: 'Entrer', de: 'Weiter', it: 'Entra', es: 'Entrar', ja: '開始', ar: 'دخول', ko: '입장', tr: 'Giriş' }),
  identifier: pick({ in: 'Pengenal masuk', zh: '登录标识', 'zh-TW': '登錄標識', pt: 'Identificador', ru: 'Логин', en: 'Sign-in identifier', pl: 'Identyfikator logowania', fr: 'Identifiant de connexion', de: 'Anmeldekennung', it: 'Identificativo di accesso', es: 'Identificador de acceso', ja: 'ログインID', ar: 'معرّف الدخول', ko: '로그인 식별자', tr: 'Oturum kimliği' }),
  passcode: pick({ in: 'Kata sandi', zh: '口令', 'zh-TW': '口令', pt: 'Senha', ru: 'Код доступа', en: 'Passcode', pl: 'Hasło', fr: 'Code d’accès', de: 'Zugangscode', it: 'Codice di accesso', es: 'Código de acceso', ja: 'パスコード', ar: 'رمز المرور', ko: '비밀번호', tr: 'Parola' }),
  // 一句话,不分「标识不存在」和「口令不对」。
  // 「加上缺失的实时密码 UX」—— 一份土耳其经销商销售交付的 D2 判词。一个只能盲打的口令框,
  // 在一份口令随交付公布、要被逐字抄进去的产品里,是最容易被打错又最难被发现的那一格。
  showPasscode: pick({ in: 'Tampilkan', zh: '显示', 'zh-TW': '顯示', pt: 'Mostrar', ru: 'Показать', en: 'Show', pl: 'Pokaż', fr: 'Afficher', de: 'Anzeigen', it: 'Mostra', es: 'Mostrar', ja: '表示', ar: 'إظهار', ko: '표시', tr: 'Göster' }),
  hidePasscode: pick({ in: 'Sembunyikan', zh: '隐藏', 'zh-TW': '隱藏', pt: 'Ocultar', ru: 'Скрыть', en: 'Hide', pl: 'Ukryj', fr: 'Masquer', de: 'Verbergen', it: 'Nascondi', es: 'Ocultar', ja: '非表示', ar: 'إخفاء', ko: '숨기기', tr: 'Gizle' }),
  rejected: pick({ in: 'Pengenal dan kata sandi itu tidak cocok dengan akun evaluasi mana pun.',
    zh: '这个登录标识和口令不匹配任何评测账号。', 'zh-TW': '這個登錄標識和口令不匹配任何評測賬號。',
    pt: 'Esse identificador e senha não correspondem a nenhuma conta de avaliação.',
    ru: 'Такой логин и код доступа не подходят ни к одной проверочной учётной записи.', en: 'That identifier and passcode do not match an evaluation account.', pl: 'Ten identyfikator i hasło nie pasują do żadnego konta ewaluacyjnego.', fr: 'Cet identifiant et ce code ne correspondent à aucun compte d’évaluation.', de: 'Kennung und Zugangscode passen zu keinem Evaluierungskonto.', it: 'Identificativo e codice non corrispondono a un account di valutazione.', es: 'Ese identificador y código no corresponden a una cuenta de evaluación.', ja: 'そのIDとパスコードは評価用アカウントと一致しません。', ar: 'لا يطابق هذا المعرّف ورمز المرور أي حساب تقييم.',
    ko: '이 로그인 식별자와 비밀번호는 어떤 평가 계정과도 일치하지 않습니다.',
    tr: 'Bu kimlik ve parola hiçbir değerlendirme hesabıyla eşleşmiyor.',
  }),
  // 要口令的门,说的仍然是同一句实话:校验发生在服务端,但被校验的是一份随交付印出来的
  // 口令,不是这个人的身份。
  credentialNotice: pick({ in: 'Pintu evaluasi: server memeriksa pengenal dan kata sandi yang diumumkan di catatan serah terima, lalu mengembalikan peran, data, dan izin akun tersebut. Ini bukan sistem akun — identitas sebenarnya berasal dari OAuth.',
    zh: '评测入口:服务端校验交付说明里给出的登录标识与口令,通过后按该账号的角色返回数据与权限。它不是账号体系,真实身份由 OAuth 提供。', 'zh-TW': '評測入口:服務端校驗交付說明裡給出的登錄標識與口令,通過後按該賬號的角色返回數據與權限。它不是賬號體系,真實身份由 OAuth 提供。',
    pt: 'Entrada de avaliação: o servidor verifica o identificador e a senha publicados na nota de entrega e devolve os dados e permissões daquele perfil. Não é um sistema de contas; a identidade real vem do OAuth.',
    ru: 'Вход для приёмки: сервер проверяет логин и код доступа, опубликованные в записке о передаче, и возвращает роль, данные и права этой учётной записи. Это не система учётных записей — настоящая личность приходит из OAuth.', en: 'Evaluation entrance: the server checks the identifier and passcode published in the handover note, then returns that account\'s role, data and permissions. It is not an account system — real identity comes from OAuth.', pl: 'Wejście ewaluacyjne: serwer sprawdza identyfikator i hasło opublikowane w notatce przekazania, a następnie zwraca rolę, dane i uprawnienia tego konta. To nie jest system kont — prawdziwa tożsamość pochodzi z OAuth.', fr: 'Entrée d’évaluation : le serveur vérifie l’identifiant et le code publiés dans la note de livraison, puis renvoie le rôle, les données et les droits de ce compte. Ce n’est pas un système de comptes — l’identité réelle vient d’OAuth.', de: 'Evaluierungszugang: Der Server prüft Kennung und Zugangscode aus der Übergabenotiz und liefert Rolle, Daten und Rechte dieses Kontos. Es ist kein Kontosystem — die echte Identität kommt von OAuth.', it: 'Ingresso di valutazione: il server verifica identificativo e codice pubblicati nella nota di consegna, poi restituisce ruolo, dati e permessi di quell’account. Non è un sistema di account — l’identità reale viene da OAuth.', es: 'Entrada de evaluación: el servidor comprueba el identificador y el código publicados en la nota de entrega y devuelve el rol, los datos y los permisos de esa cuenta. No es un sistema de cuentas — la identidad real viene de OAuth.', ja: '評価用の入口です。サーバーは引き渡し資料に記載のIDとパスコードを照合し、そのアカウントの権限・データ・操作範囲を返します。アカウント基盤ではありません — 本番の認証は OAuth です。', ar: 'مدخل التقييم: يتحقق الخادم من المعرّف ورمز المرور المنشورين في ملاحظة التسليم، ثم يعيد دور ذلك الحساب وبياناته وصلاحياته. ليس نظام حسابات — الهوية الحقيقية تأتي من OAuth.',
    ko: '평가용 입구: 서버가 인수인계 문서에 공개된 식별자와 비밀번호를 확인한 뒤 해당 계정의 역할과 데이터, 권한을 돌려줍니다. 계정 체계가 아니며 실제 신원은 OAuth로 확인합니다.',
    tr: 'Değerlendirme girişi: sunucu teslim notunda yayımlanan kimliği ve parolayı doğrular, sonra o hesabın rolünü, verisini ve yetkilerini döndürür. Bir hesap sistemi değildir; gerçek kimlik OAuth ile gelir.',
  }),
  unavailable: pick({ in: 'Identitas demo tidak diaktifkan di server ini; gunakan proses masuk yang sebenarnya.',
    zh: '当前服务端未开启演示身份，请使用正式登录。', 'zh-TW': '當前服務端未開啟演示身份，請使用正式登錄。',
    pt: 'Os perfis de demonstração não estão ativados neste servidor; use o login real.', ru: 'Демонстрационные роли на этом сервере отключены — используйте обычный вход.', en: 'Demo personas are not enabled on this server; use the real sign-in.', pl: 'Persony demonstracyjne nie są włączone na tym serwerze; użyj prawdziwego logowania.', fr: 'Les profils de démonstration ne sont pas activés sur ce serveur ; utilisez la vraie connexion.', de: 'Demo-Personas sind auf diesem Server nicht aktiviert; nutzen Sie die echte Anmeldung.', it: 'I profili dimostrativi non sono attivi su questo server; usa l’accesso reale.', es: 'Los perfiles de demostración no están activados en este servidor; usa el inicio de sesión real.', ja: 'このサーバーではデモ用ペルソナが無効です。実際のサインインをご利用ください。', ar: 'الشخصيات التجريبية غير مفعّلة على هذا الخادم؛ استخدم تسجيل الدخول الحقيقي.',
    ko: '이 서버에서는 데모 역할이 활성화되어 있지 않습니다. 실제 로그인을 사용하세요.', tr: 'Bu sunucuda demo kimlikleri açık değil; gerçek girişi kullanın.',
  }),
};

// The part that has to survive being redesigned, as something you import rather than a
// list you have to remember.
//
// `RoleSwitcher` already met this problem and answered it in a comment — "replace the
// whole control if the design calls for something else; the three markers, the immediate
// paint, the invalidate-on-switch … are the parts that must survive." That is the right
// rule and the wrong medium: a real integration replaced the control, kept none of them,
// and shipped a role selector the server never enforced. A constraint that only exists as
// prose is a constraint the next person has to read *before* writing the thing it governs.
//
// So the two load-bearing facts live here instead:
//   `available` — false when the server has not enabled personas, because a chooser it
//     will ignore is an inert control in the worst possible place. A custom surface that
//     reads this cannot forget to check it; one that ignores it is choosing to.
//   `enter`     — binds through `switchTo`, which writes the `<actorId>:<role>` persona
//     the server actually parses and invalidates every query. Writing the role into
//     storage directly is what does not work, and what a hand-written page reaches for.
//
// Everything above the fold — layout, copy, which roles to offer, how many entry points,
// whether it is one page or one per role — is yours. Import this, render anything.
export function useSignInGate() {
  const { personas, role, switchTo, enterWithSession, loading, evalSignIn } = useActor();
  return {
    /**
     * 这扇门要不要一句口令,以及它认哪些登录标识。
     *
     * `required` 为真时,身份选择器不该单独出现:PRD 给了账号表,而一个谁都能挑管理员的
     * 下拉答不上那张表 —— 一份交付被判「指定评测账号无法按要求登录」。口令由服务端对,
     * 一步都不到这里;`verify` 通过后拿到的是角色,绑定走的仍然是下面的 `enter`。
     */
    credentials: evalSignIn,
    /**
     * 这扇门能不能开。
     *
     * 两种开法,少判一种就等于把门关死:免口令的身份选择器要有 persona 可选,而**要口令的
     * 那扇门不需要 persona** —— 服务端声明了评测账号之后就不再列 persona 了(那个菜单能
     * 免口令换角色,留着等于抵消掉这道口令)。只判 `personas.length > 0` 会让声明了账号的
     * 产品在自己的登录页上说「本服务端未开启演示身份」,而那正是它唯一的入口。
     */
    available: personas.length > 0
      || evalSignIn.required === true
      // 只挡提权的那扇门:`required` 为假(公开浏览不要登录)而门是真的存在的。少了这一项,
      // 一个公众目录的 `/sign-in` 会说「本服务端未开启演示身份」,而它正是换管理员的唯一入口。
      || (evalSignIn.gatedRoles?.length ?? 0) > 0,
    /** Still resolving; neither offering nor refusing is right yet. */
    loading,
    personas,
    current: role,
    /** Bind the persona. The only correct way in; never write the role to storage. */
    enter: (personaId: string) => switchTo(personaId),
    /**
     * 绑定服务端校验口令后发回来的票据。要口令的那扇门必须走这条:`evalSignIn` 的答复里
     * 那个 `role` 是给页面看的,拿它去调 `enter` 会绕回客户端断言的老路 —— 而声明了账号的
     * 构建服务端根本不认那条路,登录会「成功」然后什么权限都没换到。
     */
    enterWithSession: (session: string) => enterWithSession(session),
  };
}

/**
 * The evaluation account the address bar carries, if any. `nocode preview` opens the
 * sign-in page as `/sign-in?identifier=<account>&passcode=<passcode>` so the credentials
 * reach the person looking at the page without anyone relaying them; nothing else writes
 * these two parameters. Read once, at first render — the page is the door, and the door
 * does not change its mind mid-visit.
 */
function prefilledCredentials(): { identifier: string; passcode: string } {
  if (typeof window === 'undefined') return { identifier: '', passcode: '' };
  const query = new URLSearchParams(window.location.search);
  return {
    identifier: (query.get('identifier') ?? '').trim(),
    passcode: query.get('passcode') ?? '',
  };
}

export type EvalSignInProps = {
  /** Where to go once a persona is bound. */
  readonly onEntered?: (role: string) => void;
  /** Replaces the product name in the identity panel. */
  readonly heading?: ReactNode;
  /** Replaces the one-line prompt above the chooser. */
  readonly prompt?: ReactNode;
  /** Narrows which personas this door offers — one entry point per team, say. */
  readonly only?: (persona: { id: string; label: string }) => boolean;
  /** Rendered under the chooser: a link to the real sign-in, a contact line, anything. */
  readonly footer?: ReactNode;
};

export function EvalSignIn({ onEntered, heading, prompt, only, footer }: EvalSignInProps) {
  const gate = useSignInGate();
  const personas = only ? gate.personas.filter(only) : gate.personas;
  const [chosen, setChosen] = useState(gate.current || personas[0]?.id || '');
  // 要口令的那一半。声明了评测账号的产品走这条:输标识和口令,服务端对完了返回角色,
  // 绑定仍然是同一个 `enter`,所以 persona 的那条安全性质一个字都没动。
  // 要不要口令,和「不登录能不能看」是两回事:只挡提权的那扇门 `required` 为假,而它同样是
  // 一扇口令门 —— 少了后半句,它会退化成一个谁都能挑管理员的身份选择器。
  const credentials = gate.credentials?.required === true
    || (gate.credentials?.gatedRoles?.length ?? 0) > 0;
  // Esta frase vive en la puerta de entrada: es la primera línea que lee quien evalúa el
  // producto, y estaba escrita como un binario árabe/inglés. Diez de los doce idiomas
  // entraban a un producto traducido entero por una puerta en inglés.
  const credentialNotice = gate.credentials?.pinRequired
    ? pick({ in: 'Masukkan akun, kata sandi, dan PIN Anda untuk melanjutkan.', zh: '请输入账号、密码和 PIN 后继续。', 'zh-TW': '請輸入帳號、密碼與 PIN 後繼續。', pt: 'Informe sua conta, senha e PIN para continuar.', ru: 'Введите учётную запись, пароль и PIN, чтобы продолжить.', en: 'Enter your account, password and PIN to continue.', pl: 'Wpisz konto, hasło i PIN, aby kontynuować.', fr: 'Saisissez votre compte, votre mot de passe et votre PIN pour continuer.', de: 'Geben Sie Konto, Passwort und PIN ein, um fortzufahren.', it: 'Inserisci account, password e PIN per continuare.', es: 'Escribe tu cuenta, contraseña y PIN para continuar.', ja: 'アカウント・パスワード・PIN を入力して続けてください。', ar: 'أدخل حسابك وكلمة المرور وPIN للمتابعة.', ko: '계정, 비밀번호, PIN을 입력하고 계속하세요.', tr: 'Devam etmek için hesabınızı, parolanızı ve PIN’inizi girin.' })
    : COPY.credentialNotice;
  // 预览打开的就是这一页，账号和口令在地址栏里（`/sign-in?identifier=&passcode=`）。
  // `nocode preview` 起完服务器直接开这个地址：口令原本只在那条命令的返回体里，返回体是
  // 给模型看的，用户看到的是一页空框。带在地址里，页面自己填进去，口令一并显示出来 ——
  // 一串随机字符预填成星号，和没填是同一个画面。
  const prefilled = prefilledCredentials();
  const [identifier, setIdentifier] = useState(prefilled.identifier || (gate.credentials?.identifiers?.[0] ?? ''));
  const [passcode, setPasscode] = useState(prefilled.passcode);
  const [pin, setPin] = useState('');
  const [passcodeVisible, setPasscodeVisible] = useState(prefilled.passcode !== '');
  const [rejected, setRejected] = useState(false);
  const signIn = trpc.manusDomain.evalSignIn.useMutation();

  // 加载态既不开门也不拒门 —— `useSignInGate` 自己那行注释就是这么写的(「neither offering
  // nor refusing is right yet」),而下面这一句从前只问 `available`,于是**首帧必然**渲染
  // 「本服务端未开启演示身份」。查询回来之前 `evalSignIn` 取的是兜底值,`required` 为假、
  // `gatedRoles` 为空,三个析取项全灭。
  //
  // 实测代价:一次 Playwright 复核连拍两张快照,页面上只有这一句话,于是「产品登录坏了」这个
  // 结论被写了下来,又去重启服务、重播种子、翻 `doorDeclared` —— 十几分钟之后才发现服务端
  // 的 `evalSignIn.required` 自始至终是 true,页面只是还在加载。一句假话比一页空白贵得多。
  //
  // 这一支刻意**不带** `data-eval-signin`:`visual-judge` 的 settle 等的就是这个属性
  // (`[data-view-id], [data-empty-state], [data-eval-signin], [data-route-denied]`),
  // 加载态带上它会让截图停在一张空页上。等真相出来再落 `ready` 或 `unavailable`。
  if (gate.loading) return <div className="mx-auto max-w-md p-8" aria-busy="true" />;

  // 要口令的那扇门没有 persona 列表(服务端有意不发),所以它只问 `available`。
  if (!gate.available || (!credentials && personas.length === 0)) {
    return (
      <div role="alert" data-eval-signin="unavailable" className="mx-auto max-w-md p-8">
        <p className="text-sm leading-relaxed text-muted-foreground">{COPY.unavailable}</p>
      </div>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (credentials) {
      if (!identifier.trim() || !passcode || (gate.credentials?.pinRequired && !pin)) return;
      setRejected(false);
      signIn.mutate({ identifier: identifier.trim(), passcode, ...(gate.credentials?.pinRequired ? { pin } : {}) }, {
        onSuccess: ({ role, session }) => {
          setPin('');
          setPasscode('');
          // 票据,不是角色名。服务端只认它自己发的这一串;把 `role` 写回存储是这道口令从前
          // 没有分量的原因 —— 那个字符串不登录也写得出来。
          if (session) gate.enterWithSession(session);
          else gate.enter(role);
          onEntered?.(role);
        },
        // 服务端只说一句「不匹配」,这里也只说一句。
        onError: () => { setPin(''); setRejected(true); },
      });
      return;
    }
    if (!chosen) return;
    gate.enter(chosen);
    onEntered?.(chosen);
  }

  // Two panels at desktop, stacked on a phone: the product on one side, the choice on the
  // other. A single centred card was the first cut and it read as a form in a box —
  // measured on a real console at 1440x900, a 400px card holding an eight-item radio
  // column, the product name wrapping to two lines above it. Nothing about it was
  // off-palette (every colour resolved to a pack token, six in total); it was
  // *undesigned*, which is a different failure and not one the token system prevents.
  //
  // The identity panel carries the tint rather than a decoration: `--primary` at low
  // opacity over the canvas is the one gradient this file draws, and it comes from the
  // same variable the button does, so a pack with a red brand gets a red door.
  return (
    <div
      data-eval-signin="ready"
      className="grid min-h-screen w-full lg:grid-cols-[1.05fr_0.95fr]"
    >
      <section className="relative hidden flex-col justify-between overflow-hidden bg-primary/8 p-10 lg:flex">
        {/* One mark, sized against the panel rather than the viewport — the decoration cap
            this template already learned once, when an unbounded mark fused into a
            full-viewport hero over three words of real content. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-24 -top-24 size-80 rounded-full bg-primary/10"
        />
        <div className="relative">
          <span className="inline-flex size-11 items-center justify-center gap-px rounded-xl bg-muted text-lg font-bold tracking-tight text-foreground ring-1 ring-inset ring-border">
            {brandMonogram(CONTRACT.name).map((letter, index, all) => (
              <span key={index} className={index === all.length - 1 && all.length > 1 ? 'text-primary' : undefined}>{letter}</span>
            ))}
          </span>
        </div>
        <div className="relative max-w-md">
          <h1 className={cn(TITLE_DISPLAY, 'leading-snug text-foreground')}>
            {heading ?? CONTRACT.name}
          </h1>
          {CONTRACT.subtitle && (
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{CONTRACT.subtitle}</p>
          )}
        </div>
        <p className="relative max-w-md text-xs leading-relaxed text-muted-foreground">
          {credentials ? credentialNotice : COPY.notice}
        </p>
      </section>

      <section className="flex flex-col justify-center px-6 py-12 sm:px-10">
        <div className="mx-auto w-full max-w-md">
          {/* The identity panel is `lg:` only, so the phone still gets the product name. */}
          <h1 className={cn(TITLE_PAGE, 'lg:hidden')}>{heading ?? CONTRACT.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground lg:mt-0">{prompt ?? COPY.title}</p>

          {new URLSearchParams(window.location.search).get('reason') === 'session-expired' && (
            <p role="status" className="mt-4 text-sm text-muted-foreground">{COPY.sessionExpired}</p>
          )}
          <form className="mt-6 space-y-4" onSubmit={submit}>
            {credentials && (
              <div className="grid gap-4" data-eval-signin-credentials="required">
                <div className="grid gap-1.5">
                  <Label htmlFor="eval-identifier">{COPY.identifier}</Label>
                  <Input
                    id="eval-identifier"
                    name="identifier"
                    autoComplete="username"
                    value={identifier}
                    onChange={event => setIdentifier(event.target.value)}
                    // 标识表印在 PRD 上,所以补全是省事而不是泄露。
                    list={gate.credentials.identifiers.length > 0 ? 'eval-identifiers' : undefined}
                  />
                  {gate.credentials.identifiers.length > 0 && (
                    <datalist id="eval-identifiers">
                      {gate.credentials.identifiers.map(value => <option key={value} value={value} />)}
                    </datalist>
                  )}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="eval-passcode">{COPY.passcode}</Label>
                  {/* 看得见自己打了什么。口令是随交付公布的一串随机字符,要被逐字抄进这一格,
                      而一个只能盲打的框把「抄错一个字」和「口令不对」变成同一个画面。
                      按钮在框里而不是框旁:框旁边那一版会把输入框挤窄,而这一格要装下的正是
                      一串没有断词的随机字符。 */}
                  <div className="relative">
                    <Input
                      id="eval-passcode"
                      name="passcode"
                      type={passcodeVisible ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={passcode}
                      onChange={event => setPasscode(event.target.value)}
                      className="pe-20"
                    />
                    <button
                      type="button"
                      data-passcode-visibility={passcodeVisible ? 'shown' : 'hidden'}
                      aria-pressed={passcodeVisible}
                      onClick={() => setPasscodeVisible(shown => !shown)}
                      className={cn(
                        'absolute inset-y-0 end-0 flex items-center px-3 text-sm font-medium',
                        'text-muted-foreground hover:text-foreground',
                        FOCUS_RING,
                      )}
                    >
                      {passcodeVisible ? COPY.hidePasscode : COPY.showPasscode}
                    </button>
                  </div>
                </div>
                {gate.credentials?.pinRequired && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="eval-pin">PIN</Label>
                    <Input id="eval-pin" name="pin" type="password" inputMode="numeric"
                      autoComplete="one-time-code" minLength={4} maxLength={12} required
                      value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ''))} />
                  </div>
                )}
                {rejected && (
                  <p role="alert" className="text-sm text-destructive">{COPY.rejected}</p>
                )}
              </div>
            )}
            {/* Two columns once there are enough of them to be a column: eight roles in
                one stack is a scroll, in two it is a glance. */}
            <div className={credentials ? 'hidden' : personas.length > 4 ? 'grid gap-2 sm:grid-cols-2' : 'grid gap-2'}>
              {personas.map(persona => (
                <label
                  key={persona.id}
                  // `FOCUS_WITHIN_RING`, not `FOCUS_RING`: what the browser focuses is
                  // the radio inside, and what a reader looks at is the row around it.
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2',
                    'text-sm transition-colors hover:bg-accent/40 has-[:checked]:border-primary',
                    'has-[:checked]:bg-primary/8 has-[:checked]:font-medium has-[:checked]:text-primary',
                    FOCUS_WITHIN_RING,
                  )}
                >
                  <input
                    type="radio"
                    name="persona"
                    value={persona.id}
                    checked={chosen === persona.id}
                    onChange={() => setChosen(persona.id)}
                    className="size-4 shrink-0 accent-[var(--primary)]"
                  />
                  <span className="truncate">{persona.label}</span>
                </label>
              ))}
            </div>
            <Button type="submit" className="min-h-11 w-full" disabled={signIn.isPending}>{COPY.enter}</Button>
          </form>
          {footer}

          <p className="mt-6 text-xs leading-relaxed text-muted-foreground lg:hidden">
            {credentials ? credentialNotice : COPY.notice}
          </p>
        </div>
      </section>
    </div>
  );
}
