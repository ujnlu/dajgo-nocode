// 接受邀请的整页 —— 管理员在「用户管理」里生成的那条链接落在这里。
//
// 服务端把链接拼成 `<公开地址>/invite/<token>`(`users.ts` 的 `inviteLink`),所以外壳把这个
// 组件挂在 `/invite/:token` 上,令牌从路由段里取。带 `?token=` 的形状也认一下:一封被邮件客户端
// 重写过的链接会把路径段挪到查询串上,而一个只认一种形状的页面对读者来说就是「链接坏了」。
//
// 这一页在登录之前被打开,所以两个过程都是 `publicProcedure`:`usersInvitePeek` 只答「这条令牌
// 还认不认、是给谁的」,`usersInviteAccept` 设口令并作废令牌。**先 peek 再画表单**:一条过期的
// 链接应该当场说清楚,而不是等人想好一个口令、打两遍、按下按钮之后才说。
//
// 成功之后不自动进去,而是指向登录页 —— 口令是这个人刚刚自己定的,让他立刻用一次,是这条路上
// 唯一一次能发现「我记的和我打的不一样」的机会。
import { useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { Link, useParams } from 'wouter';
import { CheckCircle2, KeyRound, ShieldAlert } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';
import { BODY_MUTED, FOCUS_RING, MICRO_LABEL, PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, TITLE_PAGE } from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;
const MIN_PASSWORD = 8;

const COPY = {
  title: pick({ zh: '接受邀请', en: 'Accept your invitation', 'zh-TW': '接受邀請', ja: '招待を受ける', ko: '초대 수락', pt: 'Aceitar o convite', es: 'Aceptar la invitación', fr: 'Accepter l’invitation', de: 'Einladung annehmen', it: 'Accetta l’invito', ru: 'Принять приглашение', pl: 'Przyjmij zaproszenie', ar: 'قبول الدعوة', tr: 'Daveti kabul et', in: 'Terima undangan' }),
  checking: pick({ zh: '正在检查这条邀请…', en: 'Checking this invitation…', 'zh-TW': '正在檢查這條邀請…', ja: 'この招待を確認しています…', ko: '이 초대를 확인하는 중…', pt: 'Verificando este convite…', es: 'Comprobando esta invitación…', fr: 'Vérification de l’invitation…', de: 'Einladung wird geprüft…', it: 'Verifica dell’invito…', ru: 'Проверяем приглашение…', pl: 'Sprawdzanie zaproszenia…', ar: 'جارٍ التحقق من الدعوة…', tr: 'Bu davet denetleniyor…', in: 'Memeriksa undangan ini…' }),
  invalidTitle: pick({ zh: '这条邀请已经不能用了', en: 'This invitation is no longer usable', 'zh-TW': '這條邀請已經不能用了', ja: 'この招待は使用できません', ko: '이 초대는 더 이상 사용할 수 없습니다', pt: 'Este convite não pode mais ser usado', es: 'Esta invitación ya no se puede usar', fr: 'Cette invitation n’est plus utilisable', de: 'Diese Einladung ist nicht mehr verwendbar', it: 'Questo invito non è più utilizzabile', ru: 'Это приглашение больше не действует', pl: 'To zaproszenie nie jest już użyteczne', ar: 'لم تعد هذه الدعوة صالحة للاستخدام', tr: 'Bu davet artık kullanılamıyor', in: 'Undangan ini sudah tidak dapat dipakai' }),
  invalidBody: pick({ zh: '有三种可能:链接过了 7 天的有效期、已经被用过一次,或者这个账号被停用了。请让管理员重新发一条邀请。', en: 'Three things can cause this: the seven-day window has passed, the link has already been used once, or the account was disabled. Ask an administrator for a fresh invitation.', 'zh-TW': '有三種可能:連結過了 7 天的有效期、已經被用過一次,或者這個帳號被停用了。請讓管理員重新發一條邀請。', ja: '原因は三つ考えられます。7日間の有効期限が切れた、リンクがすでに一度使われた、またはアカウントが停止された、のいずれかです。管理者に新しい招待を依頼してください。', ko: '원인은 세 가지입니다. 7일의 유효 기간이 지났거나, 링크를 이미 한 번 사용했거나, 계정이 비활성화되었습니다. 관리자에게 새 초대를 요청하세요.', pt: 'Três causas possíveis: a janela de sete dias passou, o link já foi usado uma vez, ou a conta foi desativada. Peça um novo convite a um administrador.', es: 'Tres causas posibles: pasó la ventana de siete días, el enlace ya se usó una vez, o la cuenta se desactivó. Pide una invitación nueva a un administrador.', fr: 'Trois causes possibles : le délai de sept jours est écoulé, le lien a déjà servi une fois, ou le compte a été désactivé. Demandez une nouvelle invitation à un administrateur.', de: 'Dafür gibt es drei Gründe: Die Frist von sieben Tagen ist abgelaufen, der Link wurde bereits einmal benutzt, oder das Konto wurde deaktiviert. Bitten Sie eine Administratorin um eine neue Einladung.', it: 'Tre cause possibili: la finestra di sette giorni è scaduta, il link è già stato usato una volta, oppure l’account è stato disattivato. Chiedi a un amministratore un nuovo invito.', ru: 'Причин может быть три: истёк семидневный срок, ссылкой уже воспользовались, либо учётную запись отключили. Попросите администратора прислать новое приглашение.', pl: 'Możliwe są trzy przyczyny: minęło siedem dni, link został już raz użyty, albo konto zostało wyłączone. Poproś administratora o nowe zaproszenie.', ar: 'ثلاثة أسباب محتملة: انقضت مهلة الأيام السبعة، أو استُخدم الرابط مرة من قبل، أو عُطّل الحساب. اطلب من المسؤول دعوة جديدة.', tr: 'Bunun üç nedeni olabilir: yedi günlük süre doldu, bağlantı bir kez kullanıldı ya da hesap devre dışı bırakıldı. Bir yöneticiden yeni davet isteyin.', in: 'Ada tiga kemungkinan: tenggat tujuh hari lewat, tautan sudah dipakai sekali, atau akun dinonaktifkan. Mintalah undangan baru kepada administrator.' }),
  missingToken: pick({ zh: '这个地址里没有邀请令牌。请直接打开邀请邮件里的完整链接。', en: 'This address carries no invitation token. Open the full link from the invitation instead.', 'zh-TW': '這個位址裡沒有邀請權杖。請直接開啟邀請郵件裡的完整連結。', ja: 'このアドレスには招待トークンがありません。招待メールの完全なリンクを開いてください。', ko: '이 주소에는 초대 토큰이 없습니다. 초대 메일의 전체 링크를 여세요.', pt: 'Este endereço não traz um token de convite. Abra o link completo do convite.', es: 'Esta dirección no lleva un token de invitación. Abre el enlace completo de la invitación.', fr: 'Cette adresse ne porte aucun jeton d’invitation. Ouvrez le lien complet de l’invitation.', de: 'Diese Adresse enthält kein Einladungs-Token. Öffnen Sie den vollständigen Link aus der Einladung.', it: 'Questo indirizzo non porta alcun token di invito. Apri il link completo dell’invito.', ru: 'В этом адресе нет токена приглашения. Откройте полную ссылку из приглашения.', pl: 'Ten adres nie zawiera tokenu zaproszenia. Otwórz pełny link z zaproszenia.', ar: 'لا يحمل هذا العنوان رمز دعوة. افتح الرابط الكامل من الدعوة.', tr: 'Bu adres bir davet jetonu taşımıyor. Davetteki tam bağlantıyı açın.', in: 'Alamat ini tidak membawa token undangan. Buka tautan lengkap dari undangan.' }),
  invitedAs: pick({ zh: '登录标识', en: 'Sign-in identifier', 'zh-TW': '登入標識', ja: 'サインイン ID', ko: '로그인 식별자', pt: 'Identificador de acesso', es: 'Identificador de acceso', fr: 'Identifiant de connexion', de: 'Anmeldekennung', it: 'Identificativo di accesso', ru: 'Логин', pl: 'Identyfikator logowania', ar: 'معرّف الدخول', tr: 'Giriş kimliği', in: 'Pengenal masuk' }),
  displayName: pick({ zh: '显示名', en: 'Display name', 'zh-TW': '顯示名稱', ja: '表示名', ko: '표시 이름', pt: 'Nome de exibição', es: 'Nombre visible', fr: 'Nom affiché', de: 'Anzeigename', it: 'Nome visualizzato', ru: 'Отображаемое имя', pl: 'Nazwa wyświetlana', ar: 'الاسم المعروض', tr: 'Görünen ad', in: 'Nama tampilan' }),
  expiresAt: pick({ zh: '有效至', en: 'Valid until', 'zh-TW': '有效至', ja: '有効期限', ko: '유효 기한', pt: 'Válido até', es: 'Válido hasta', fr: 'Valable jusqu’au', de: 'Gültig bis', it: 'Valido fino al', ru: 'Действительно до', pl: 'Ważne do', ar: 'صالحة حتى', tr: 'Şu zamana kadar geçerli', in: 'Berlaku sampai' }),
  setPassword: pick({ zh: '设置你的口令', en: 'Choose your password', 'zh-TW': '設定你的口令', ja: 'パスワードを決める', ko: '비밀번호 정하기', pt: 'Escolha sua senha', es: 'Elige tu contraseña', fr: 'Choisissez votre mot de passe', de: 'Passwort festlegen', it: 'Scegli la tua password', ru: 'Задайте пароль', pl: 'Wybierz hasło', ar: 'اختر كلمة مرورك', tr: 'Parolanızı belirleyin', in: 'Pilih kata sandi Anda' }),
  password: pick({ zh: '口令', en: 'Password', 'zh-TW': '口令', ja: 'パスワード', ko: '비밀번호', pt: 'Senha', es: 'Contraseña', fr: 'Mot de passe', de: 'Passwort', it: 'Password', ru: 'Пароль', pl: 'Hasło', ar: 'كلمة المرور', tr: 'Parola', in: 'Kata sandi' }),
  again: pick({ zh: '再输入一次', en: 'Type it again', 'zh-TW': '再輸入一次', ja: 'もう一度入力', ko: '한 번 더 입력', pt: 'Digite novamente', es: 'Escríbela otra vez', fr: 'Saisissez-le à nouveau', de: 'Noch einmal eingeben', it: 'Digitala di nuovo', ru: 'Введите ещё раз', pl: 'Wpisz ponownie', ar: 'أدخلها مرة أخرى', tr: 'Yeniden yazın', in: 'Ketik sekali lagi' }),
  hint: pick({ zh: '至少 8 个字符,最多 200 个。', en: 'At least 8 characters, at most 200.', 'zh-TW': '至少 8 個字元,最多 200 個。', ja: '8文字以上、200文字以内。', ko: '8자 이상 200자 이하.', pt: 'No mínimo 8 caracteres, no máximo 200.', es: 'Al menos 8 caracteres, como máximo 200.', fr: 'Au moins 8 caractères, au plus 200.', de: 'Mindestens 8 Zeichen, höchstens 200.', it: 'Almeno 8 caratteri, al massimo 200.', ru: 'От 8 до 200 символов.', pl: 'Co najmniej 8 znaków, najwyżej 200.', ar: '8 أحرف على الأقل و200 كحد أقصى.', tr: 'En az 8, en çok 200 karakter.', in: 'Minimal 8 karakter, maksimal 200.' }),
  tooShort: pick({ zh: '口令至少要 8 个字符。', en: 'A password needs at least 8 characters.', 'zh-TW': '口令至少要 8 個字元。', ja: 'パスワードは8文字以上にしてください。', ko: '비밀번호는 8자 이상이어야 합니다.', pt: 'A senha precisa de pelo menos 8 caracteres.', es: 'La contraseña necesita al menos 8 caracteres.', fr: 'Le mot de passe doit compter au moins 8 caractères.', de: 'Ein Passwort braucht mindestens 8 Zeichen.', it: 'La password deve avere almeno 8 caratteri.', ru: 'В пароле должно быть не меньше 8 символов.', pl: 'Hasło musi mieć co najmniej 8 znaków.', ar: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.', tr: 'Parola en az 8 karakter olmalı.', in: 'Kata sandi memerlukan minimal 8 karakter.' }),
  mismatch: pick({ zh: '两次输入的口令不一致。', en: 'The two passwords do not match.', 'zh-TW': '兩次輸入的口令不一致。', ja: '2つのパスワードが一致しません。', ko: '두 비밀번호가 일치하지 않습니다.', pt: 'As duas senhas não coincidem.', es: 'Las dos contraseñas no coinciden.', fr: 'Les deux mots de passe ne correspondent pas.', de: 'Die beiden Passwörter stimmen nicht überein.', it: 'Le due password non coincidono.', ru: 'Пароли не совпадают.', pl: 'Oba hasła nie są takie same.', ar: 'كلمتا المرور غير متطابقتين.', tr: 'İki parola aynı değil.', in: 'Kedua kata sandi tidak sama.' }),
  accept: pick({ zh: '设置口令并接受邀请', en: 'Set the password and accept', 'zh-TW': '設定口令並接受邀請', ja: 'パスワードを設定して受ける', ko: '비밀번호 설정하고 수락', pt: 'Definir a senha e aceitar', es: 'Establecer la contraseña y aceptar', fr: 'Définir le mot de passe et accepter', de: 'Passwort setzen und annehmen', it: 'Imposta la password e accetta', ru: 'Задать пароль и принять', pl: 'Ustaw hasło i przyjmij', ar: 'تعيين كلمة المرور والقبول', tr: 'Parolayı belirle ve kabul et', in: 'Tetapkan kata sandi dan terima' }),
  doneTitle: pick({ zh: '口令已设置', en: 'Your password is set', 'zh-TW': '口令已設定', ja: 'パスワードを設定しました', ko: '비밀번호를 설정했습니다', pt: 'Sua senha foi definida', es: 'Tu contraseña está lista', fr: 'Votre mot de passe est défini', de: 'Ihr Passwort ist gesetzt', it: 'La tua password è impostata', ru: 'Пароль задан', pl: 'Hasło zostało ustawione', ar: 'تم تعيين كلمة مرورك', tr: 'Parolanız belirlendi', in: 'Kata sandi Anda sudah disetel' }),
  doneBody: pick({ zh: '现在用这个登录标识和刚设置的口令登录一次 —— 这是发现「记的和打的不一样」最好的时机。', en: 'Sign in now with that identifier and the password you just chose — this is the best moment to find out whether what you typed is what you remember.', 'zh-TW': '現在用這個登入標識和剛設定的口令登入一次 —— 這是發現「記的和打的不一樣」最好的時機。', ja: 'その ID といま決めたパスワードで一度サインインしてください。入力した内容と記憶が食い違っていないか確かめる、いちばん良い機会です。', ko: '방금 정한 비밀번호와 그 식별자로 지금 한 번 로그인해 보세요. 입력한 것과 기억이 다른지 확인하기 가장 좋은 순간입니다.', pt: 'Entre agora com esse identificador e a senha que acabou de escolher — este é o melhor momento para descobrir se o que você digitou é o que lembra.', es: 'Inicia sesión ahora con ese identificador y la contraseña que acabas de elegir: es el mejor momento para comprobar que lo que escribiste es lo que recuerdas.', fr: 'Connectez-vous maintenant avec cet identifiant et le mot de passe que vous venez de choisir — c’est le meilleur moment pour vérifier que ce que vous avez tapé est ce dont vous vous souvenez.', de: 'Melden Sie sich jetzt mit dieser Kennung und dem eben gewählten Passwort an — das ist der beste Moment, um zu merken, ob das Getippte dem Erinnerten entspricht.', it: 'Accedi ora con quell’identificativo e la password appena scelta: è il momento migliore per scoprire se quello che hai digitato è quello che ricordi.', ru: 'Войдите сейчас с этим логином и только что выбранным паролем — это лучший момент, чтобы заметить расхождение между набранным и запомненным.', pl: 'Zaloguj się teraz tym identyfikatorem i właśnie wybranym hasłem — to najlepszy moment, by sprawdzić, czy wpisane zgadza się z zapamiętanym.', ar: 'سجّل الدخول الآن بهذا المعرّف وكلمة المرور التي اخترتها للتو — هذه أفضل لحظة لاكتشاف أي فارق بين ما كتبته وما تتذكره.', tr: 'Şimdi bu kimlik ve az önce seçtiğiniz parolayla giriş yapın — yazdığınızla hatırladığınızın aynı olup olmadığını görmek için en iyi an.', in: 'Masuk sekarang dengan pengenal itu dan kata sandi yang baru Anda pilih — inilah saat terbaik untuk tahu apakah yang Anda ketik sama dengan yang Anda ingat.' }),
  goSignIn: pick({ zh: '去登录', en: 'Go to sign-in', 'zh-TW': '去登入', ja: 'サインインへ', ko: '로그인하러 가기', pt: 'Ir para o acesso', es: 'Ir al inicio de sesión', fr: 'Aller à la connexion', de: 'Zur Anmeldung', it: 'Vai all’accesso', ru: 'Перейти ко входу', pl: 'Przejdź do logowania', ar: 'الانتقال إلى تسجيل الدخول', tr: 'Girişe git', in: 'Ke halaman masuk' }),
};

function moment(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.DateTimeFormat(CONTRACT.locale || undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

/** 一整页只说一件事时的外框:居中、单栏、有产品名。 */
function Page({ product, children }: { product: string; children: ReactNode }) {
  return (
    <div data-accept-invite className="flex min-h-screen w-full flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <p className={MICRO_LABEL}>{product}</p>
        {children}
      </div>
    </div>
  );
}

export function AcceptInvitePage(): JSX.Element {
  const params = useParams<Record<string, string | undefined>>();
  const fromQuery = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('token');
  const token = String(params.token ?? fromQuery ?? '').trim();

  const peek = trpc.manusDomain.usersInvitePeek.useQuery({ token }, { enabled: token.length > 0, retry: false });
  const accept = trpc.manusDomain.usersInviteAccept.useMutation();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  const invite = peek.data ?? null;
  const product = invite?.product ?? CONTRACT.name;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < MIN_PASSWORD) { setProblem(COPY.tooShort); return; }
    if (password !== again) { setProblem(COPY.mismatch); return; }
    setProblem(null);
    accept.mutate({ token, password }, {
      onSuccess: () => { setPassword(''); setAgain(''); setAccepted(true); },
      onError: error => setProblem(error.message),
    });
  }

  if (token.length === 0) {
    return (
      <Page product={CONTRACT.name}>
        <h1 className={cn(TITLE_PAGE, 'mt-1')}>{COPY.invalidTitle}</h1>
        <p role="alert" data-accept-invite-state="missing" className={cn(BODY_MUTED, 'mt-2')}>{COPY.missingToken}</p>
      </Page>
    );
  }

  if (peek.isPending) {
    return (
      <Page product={product}>
        <h1 className={cn(TITLE_PAGE, 'mt-1')}>{COPY.title}</h1>
        <p aria-busy="true" className={cn(BODY_MUTED, 'mt-2')}>{COPY.checking}</p>
      </Page>
    );
  }

  if (!invite || invite.valid !== true) {
    return (
      <Page product={product}>
        <h1 className={cn(TITLE_PAGE, 'mt-1')}>{COPY.invalidTitle}</h1>
        <p role="alert" data-accept-invite-state="invalid" className={cn(BODY_MUTED, 'mt-2')}>
          <ShieldAlert className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{COPY.invalidBody}
        </p>
        <div className="mt-4">
          <Link href="/sign-in" className={SECONDARY_ACTION}>{COPY.goSignIn}</Link>
        </div>
      </Page>
    );
  }

  if (accepted) {
    return (
      <Page product={product}>
        <h1 className={cn(TITLE_PAGE, 'mt-1')}>{COPY.doneTitle}</h1>
        <p role="status" data-accept-invite-state="accepted" className={cn(BODY_MUTED, 'mt-2')}>
          <CheckCircle2 className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{COPY.doneBody}
        </p>
        <dl className={cn(SURFACE, 'mt-4 grid gap-1 p-4 text-sm')}>
          <div className="flex flex-wrap gap-2"><dt className={MICRO_LABEL}>{COPY.invitedAs}</dt><dd className="break-all font-medium">{invite.identifier}</dd></div>
        </dl>
        <div className="mt-4">
          <Link href="/sign-in" className={PRIMARY_ACTION} data-accept-invite-signin>{COPY.goSignIn}</Link>
        </div>
      </Page>
    );
  }

  return (
    <Page product={product}>
      <h1 className={cn(TITLE_PAGE, 'mt-1')}>{COPY.title}</h1>
      <dl data-accept-invite-state="valid" className={cn(SURFACE, 'mt-4 grid gap-2 p-4 text-sm')}>
        <div className="flex flex-wrap gap-2"><dt className={MICRO_LABEL}>{COPY.invitedAs}</dt><dd className="break-all font-medium">{invite.identifier}</dd></div>
        {invite.displayName && (
          <div className="flex flex-wrap gap-2"><dt className={MICRO_LABEL}>{COPY.displayName}</dt><dd>{invite.displayName}</dd></div>
        )}
        <div className="flex flex-wrap gap-2"><dt className={MICRO_LABEL}>{COPY.expiresAt}</dt><dd>{moment(invite.expiresAt)}</dd></div>
      </dl>

      <form onSubmit={submit} className="mt-4 space-y-3">
        <p className="font-medium">{COPY.setPassword}</p>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.password}</span>
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            maxLength={200}
            value={password}
            onChange={event => setPassword(event.target.value)}
            className={FIELD}
          />
          <span className={BODY_MUTED}>{COPY.hint}</span>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.again}</span>
          <input
            name="password-again"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            maxLength={200}
            value={again}
            onChange={event => setAgain(event.target.value)}
            className={FIELD}
          />
        </label>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        <button type="submit" data-accept-invite-submit className={PRIMARY_ACTION}>
          <KeyRound className="size-4" aria-hidden="true" />{COPY.accept}
        </button>
      </form>
    </Page>
  );
}
