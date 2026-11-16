// 用户管理 —— 管理员在「系统设置」里看到的那一节:账号列表、邀请、停用/启用、重置口令、改角色、
// 解除二次验证。数据全部走 `usersList` / `users*` 过程;非管理员(`usersStatus.administrator`
// 为 false)什么都不画。
//
// 一次性显示的两样东西 —— 邀请链接和临时口令 —— 只在这次答复里出现,刷新就没了;所以它们各占
// 一块醒目的面板,而不是塞进表格的一格。
import { useState, type FormEvent, type JSX } from 'react';
import { KeyRound, Mail, ShieldOff, UserPlus, UserX, UserCheck } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { FOCUS_RING, PRIMARY_ACTION, QUIET_ACTION, QUIET_DESTRUCTIVE, SECONDARY_ACTION, SURFACE_RADIUS, TITLE_SECTION, BODY_MUTED, STATUS_CHIP } from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;

const COPY = {
  title: pick({ zh: '用户管理', en: 'Users', 'zh-TW': '使用者管理', ja: 'ユーザー管理', ko: '사용자 관리', pt: 'Usuários', es: 'Usuarios', fr: 'Utilisateurs', de: 'Benutzer', it: 'Utenti', ru: 'Пользователи', pl: 'Użytkownicy', ar: 'المستخدمون', tr: 'Kullanıcılar', in: 'Pengguna' }),
  intro: pick({ zh: '邀请同事、停用账号、重置口令、调整角色。被停用的账号立刻无法登录,已登录的会话也会失效。', en: 'Invite colleagues, disable accounts, reset passwords and change roles. A disabled account cannot sign in and its open sessions end at once.', 'zh-TW': '邀請同事、停用帳號、重設口令、調整角色。被停用的帳號立刻無法登入,已登入的工作階段也會失效。', ja: '同僚を招待し、アカウントの停止、パスワードの再設定、ロールの変更を行います。停止したアカウントは直ちにサインインできなくなり、開いているセッションも終了します。', ko: '동료를 초대하고 계정을 비활성화하며 비밀번호를 재설정하고 역할을 바꿉니다. 비활성화된 계정은 즉시 로그인할 수 없고 열린 세션도 종료됩니다.', pt: 'Convide colegas, desative contas, redefina senhas e altere papéis. Uma conta desativada não entra mais e suas sessões abertas terminam na hora.', es: 'Invita a colegas, desactiva cuentas, restablece contraseñas y cambia roles. Una cuenta desactivada no puede entrar y sus sesiones abiertas terminan de inmediato.', fr: 'Invitez des collègues, désactivez des comptes, réinitialisez des mots de passe et changez les rôles. Un compte désactivé ne peut plus se connecter et ses sessions ouvertes prennent fin aussitôt.', de: 'Kollegen einladen, Konten deaktivieren, Passwörter zurücksetzen und Rollen ändern. Ein deaktiviertes Konto kann sich nicht mehr anmelden, offene Sitzungen enden sofort.', it: 'Invita colleghi, disattiva account, reimposta password e cambia ruoli. Un account disattivato non può accedere e le sue sessioni aperte terminano subito.', ru: 'Приглашайте коллег, отключайте учётные записи, сбрасывайте пароли и меняйте роли. Отключённая запись сразу теряет вход, открытые сессии завершаются.', pl: 'Zapraszaj współpracowników, wyłączaj konta, resetuj hasła i zmieniaj role. Wyłączone konto nie może się zalogować, a jego otwarte sesje natychmiast się kończą.', ar: 'ادعُ الزملاء وعطّل الحسابات وأعد تعيين كلمات المرور وغيّر الأدوار. الحساب المعطّل لا يستطيع تسجيل الدخول وتنتهي جلساته المفتوحة فورًا.', tr: 'Meslektaşları davet edin, hesapları devre dışı bırakın, parolaları sıfırlayın ve rolleri değiştirin. Devre dışı bir hesap giriş yapamaz ve açık oturumları hemen sona erer.', in: 'Undang rekan, nonaktifkan akun, atur ulang kata sandi, dan ubah peran. Akun yang dinonaktifkan tidak bisa masuk dan sesi yang terbuka langsung berakhir.' }),
  invite: pick({ zh: '邀请用户', en: 'Invite a user', 'zh-TW': '邀請使用者', ja: 'ユーザーを招待', ko: '사용자 초대', pt: 'Convidar usuário', es: 'Invitar usuario', fr: 'Inviter un utilisateur', de: 'Benutzer einladen', it: 'Invita utente', ru: 'Пригласить пользователя', pl: 'Zaproś użytkownika', ar: 'دعوة مستخدم', tr: 'Kullanıcı davet et', in: 'Undang pengguna' }),
  email: pick({ zh: '邮箱(登录标识)', en: 'Email (sign-in identifier)', 'zh-TW': '電子郵件(登入標識)', ja: 'メール(サインイン ID)', ko: '이메일(로그인 식별자)', pt: 'E-mail (identificador de acesso)', es: 'Correo (identificador de acceso)', fr: 'E-mail (identifiant de connexion)', de: 'E-Mail (Anmeldekennung)', it: 'E-mail (identificativo di accesso)', ru: 'Эл. почта (логин)', pl: 'E-mail (identyfikator logowania)', ar: 'البريد الإلكتروني (معرّف الدخول)', tr: 'E-posta (giriş kimliği)', in: 'Email (pengenal masuk)' }),
  displayName: pick({ zh: '显示名', en: 'Display name', 'zh-TW': '顯示名稱', ja: '表示名', ko: '표시 이름', pt: 'Nome de exibição', es: 'Nombre visible', fr: 'Nom affiché', de: 'Anzeigename', it: 'Nome visualizzato', ru: 'Отображаемое имя', pl: 'Nazwa wyświetlana', ar: 'الاسم المعروض', tr: 'Görünen ad', in: 'Nama tampilan' }),
  role: pick({ zh: '角色', en: 'Role', 'zh-TW': '角色', ja: 'ロール', ko: '역할', pt: 'Papel', es: 'Rol', fr: 'Rôle', de: 'Rolle', it: 'Ruolo', ru: 'Роль', pl: 'Rola', ar: 'الدور', tr: 'Rol', in: 'Peran' }),
  send: pick({ zh: '生成邀请', en: 'Create invitation', 'zh-TW': '產生邀請', ja: '招待を作成', ko: '초대 만들기', pt: 'Criar convite', es: 'Crear invitación', fr: 'Créer l’invitation', de: 'Einladung erstellen', it: 'Crea invito', ru: 'Создать приглашение', pl: 'Utwórz zaproszenie', ar: 'إنشاء دعوة', tr: 'Davet oluştur', in: 'Buat undangan' }),
  inviteReady: pick({ zh: '邀请链接(7 天内有效,只显示这一次):', en: 'Invitation link (valid for 7 days, shown once):', 'zh-TW': '邀請連結(7 天內有效,只顯示這一次):', ja: '招待リンク(7 日間有効、表示は今回のみ):', ko: '초대 링크(7일간 유효, 한 번만 표시):', pt: 'Link do convite (válido por 7 dias, exibido uma vez):', es: 'Enlace de invitación (válido 7 días, se muestra una vez):', fr: 'Lien d’invitation (valable 7 jours, affiché une seule fois) :', de: 'Einladungslink (7 Tage gültig, wird nur einmal angezeigt):', it: 'Link di invito (valido 7 giorni, mostrato una sola volta):', ru: 'Ссылка-приглашение (действует 7 дней, показывается один раз):', pl: 'Link zaproszenia (ważny 7 dni, pokazany tylko raz):', ar: 'رابط الدعوة (صالح 7 أيام، يُعرض مرة واحدة):', tr: 'Davet bağlantısı (7 gün geçerli, yalnızca bir kez gösterilir):', in: 'Tautan undangan (berlaku 7 hari, hanya ditampilkan sekali):' }),
  emailQueued: pick({ zh: '邮件已放入发件箱。', en: 'An email has been queued in the outbox.', 'zh-TW': '郵件已放入寄件匣。', ja: 'メールを送信トレイに入れました。', ko: '이메일이 발신함에 추가되었습니다.', pt: 'Um e-mail foi colocado na caixa de saída.', es: 'Se ha puesto un correo en la bandeja de salida.', fr: 'Un e-mail a été placé dans la boîte d’envoi.', de: 'Eine E-Mail liegt im Postausgang.', it: 'Un’e-mail è stata messa in uscita.', ru: 'Письмо поставлено в очередь отправки.', pl: 'E-mail trafił do skrzynki nadawczej.', ar: 'وُضعت رسالة في صندوق الصادر.', tr: 'Bir e-posta giden kutusuna alındı.', in: 'Email telah dimasukkan ke kotak keluar.' }),
  emailNotQueued: pick({ zh: '没有可用的邮箱地址,请把链接手动发给对方。', en: 'No email address is available; hand the link over yourself.', 'zh-TW': '沒有可用的電子郵件地址,請把連結手動發給對方。', ja: 'メールアドレスがないため、リンクを手動で渡してください。', ko: '사용할 이메일 주소가 없습니다. 링크를 직접 전달하세요.', pt: 'Não há endereço de e-mail; entregue o link você mesmo.', es: 'No hay dirección de correo; entrega el enlace tú mismo.', fr: 'Aucune adresse e-mail disponible ; transmettez le lien vous-même.', de: 'Keine E-Mail-Adresse vorhanden; geben Sie den Link selbst weiter.', it: 'Nessun indirizzo e-mail disponibile; consegna il link tu stesso.', ru: 'Адреса эл. почты нет — передайте ссылку сами.', pl: 'Brak adresu e-mail; przekaż link samodzielnie.', ar: 'لا يوجد عنوان بريد إلكتروني؛ سلّم الرابط بنفسك.', tr: 'E-posta adresi yok; bağlantıyı kendiniz iletin.', in: 'Tidak ada alamat email; sampaikan tautan secara manual.' }),
  copy: pick({ zh: '复制', en: 'Copy', 'zh-TW': '複製', ja: 'コピー', ko: '복사', pt: 'Copiar', es: 'Copiar', fr: 'Copier', de: 'Kopieren', it: 'Copia', ru: 'Копировать', pl: 'Kopiuj', ar: 'نسخ', tr: 'Kopyala', in: 'Salin' }),
  copied: pick({ zh: '已复制', en: 'Copied', 'zh-TW': '已複製', ja: 'コピーしました', ko: '복사됨', pt: 'Copiado', es: 'Copiado', fr: 'Copié', de: 'Kopiert', it: 'Copiato', ru: 'Скопировано', pl: 'Skopiowano', ar: 'تم النسخ', tr: 'Kopyalandı', in: 'Tersalin' }),
  identifier: pick({ zh: '登录标识', en: 'Identifier', 'zh-TW': '登入標識', ja: 'サインイン ID', ko: '로그인 식별자', pt: 'Identificador', es: 'Identificador', fr: 'Identifiant', de: 'Kennung', it: 'Identificativo', ru: 'Логин', pl: 'Identyfikator', ar: 'المعرّف', tr: 'Kimlik', in: 'Pengenal' }),
  status: pick({ zh: '状态', en: 'Status', 'zh-TW': '狀態', ja: '状態', ko: '상태', pt: 'Status', es: 'Estado', fr: 'Statut', de: 'Status', it: 'Stato', ru: 'Статус', pl: 'Status', ar: 'الحالة', tr: 'Durum', in: 'Status' }),
  source: pick({ zh: '来源', en: 'Source', 'zh-TW': '來源', ja: '由来', ko: '출처', pt: 'Origem', es: 'Origen', fr: 'Origine', de: 'Herkunft', it: 'Origine', ru: 'Источник', pl: 'Źródło', ar: 'المصدر', tr: 'Kaynak', in: 'Sumber' }),
  actions: pick({ zh: '操作', en: 'Actions', 'zh-TW': '操作', ja: '操作', ko: '작업', pt: 'Ações', es: 'Acciones', fr: 'Actions', de: 'Aktionen', it: 'Azioni', ru: 'Действия', pl: 'Działania', ar: 'الإجراءات', tr: 'İşlemler', in: 'Tindakan' }),
  active: pick({ zh: '启用', en: 'Active', 'zh-TW': '啟用', ja: '有効', ko: '활성', pt: 'Ativo', es: 'Activo', fr: 'Actif', de: 'Aktiv', it: 'Attivo', ru: 'Активен', pl: 'Aktywne', ar: 'نشط', tr: 'Etkin', in: 'Aktif' }),
  disabled: pick({ zh: '已停用', en: 'Disabled', 'zh-TW': '已停用', ja: '停止中', ko: '비활성', pt: 'Desativado', es: 'Desactivado', fr: 'Désactivé', de: 'Deaktiviert', it: 'Disattivato', ru: 'Отключён', pl: 'Wyłączone', ar: 'معطّل', tr: 'Devre dışı', in: 'Nonaktif' }),
  pendingInvite: pick({ zh: '待接受邀请', en: 'Invitation pending', 'zh-TW': '待接受邀請', ja: '招待待ち', ko: '초대 대기', pt: 'Convite pendente', es: 'Invitación pendiente', fr: 'Invitation en attente', de: 'Einladung offen', it: 'Invito in sospeso', ru: 'Приглашение ожидает', pl: 'Zaproszenie oczekuje', ar: 'الدعوة معلّقة', tr: 'Davet bekliyor', in: 'Undangan tertunda' }),
  sourceEval: pick({ zh: '评测账号', en: 'Evaluation account', 'zh-TW': '評測帳號', ja: '評価アカウント', ko: '평가 계정', pt: 'Conta de avaliação', es: 'Cuenta de evaluación', fr: 'Compte d’évaluation', de: 'Bewertungskonto', it: 'Account di valutazione', ru: 'Проверочная запись', pl: 'Konto oceniające', ar: 'حساب تقييم', tr: 'Değerlendirme hesabı', in: 'Akun evaluasi' }),
  sourceInvite: pick({ zh: '邀请', en: 'Invited', 'zh-TW': '邀請', ja: '招待', ko: '초대', pt: 'Convidado', es: 'Invitado', fr: 'Invité', de: 'Eingeladen', it: 'Invitato', ru: 'Приглашён', pl: 'Zaproszony', ar: 'مدعو', tr: 'Davetli', in: 'Diundang' }),
  sourceOidc: pick({ zh: 'SSO', en: 'SSO', 'zh-TW': 'SSO', ja: 'SSO', ko: 'SSO', pt: 'SSO', es: 'SSO', fr: 'SSO', de: 'SSO', it: 'SSO', ru: 'SSO', pl: 'SSO', ar: 'SSO', tr: 'SSO', in: 'SSO' }),
  disable: pick({ zh: '停用', en: 'Disable', 'zh-TW': '停用', ja: '停止', ko: '비활성화', pt: 'Desativar', es: 'Desactivar', fr: 'Désactiver', de: 'Deaktivieren', it: 'Disattiva', ru: 'Отключить', pl: 'Wyłącz', ar: 'تعطيل', tr: 'Devre dışı bırak', in: 'Nonaktifkan' }),
  enable: pick({ zh: '启用', en: 'Enable', 'zh-TW': '啟用', ja: '有効化', ko: '활성화', pt: 'Ativar', es: 'Activar', fr: 'Activer', de: 'Aktivieren', it: 'Attiva', ru: 'Включить', pl: 'Włącz', ar: 'تفعيل', tr: 'Etkinleştir', in: 'Aktifkan' }),
  resetPassword: pick({ zh: '重置口令', en: 'Reset password', 'zh-TW': '重設口令', ja: 'パスワードを再設定', ko: '비밀번호 재설정', pt: 'Redefinir senha', es: 'Restablecer contraseña', fr: 'Réinitialiser le mot de passe', de: 'Passwort zurücksetzen', it: 'Reimposta password', ru: 'Сбросить пароль', pl: 'Zresetuj hasło', ar: 'إعادة تعيين كلمة المرور', tr: 'Parolayı sıfırla', in: 'Atur ulang kata sandi' }),
  temporaryPassword: pick({ zh: '临时口令(只显示这一次,请转告本人并让其登录后修改):', en: 'Temporary password (shown once; pass it on and have them change it after signing in):', 'zh-TW': '臨時口令(只顯示這一次,請轉告本人並請其登入後修改):', ja: '仮パスワード(表示は今回のみ。本人に伝え、サインイン後に変更してもらってください):', ko: '임시 비밀번호(한 번만 표시됩니다. 본인에게 전달하고 로그인 후 변경하게 하세요):', pt: 'Senha temporária (exibida uma vez; repasse e peça para trocar após entrar):', es: 'Contraseña temporal (se muestra una vez; entrégala y pide que la cambie al entrar):', fr: 'Mot de passe temporaire (affiché une seule fois ; transmettez-le et demandez de le changer après connexion) :', de: 'Temporäres Passwort (wird nur einmal angezeigt; weitergeben und nach der Anmeldung ändern lassen):', it: 'Password temporanea (mostrata una sola volta; consegnala e fai cambiare dopo l’accesso):', ru: 'Временный пароль (показывается один раз; передайте и попросите сменить после входа):', pl: 'Hasło tymczasowe (pokazane raz; przekaż je i poproś o zmianę po zalogowaniu):', ar: 'كلمة مرور مؤقتة (تُعرض مرة واحدة؛ سلّمها واطلب تغييرها بعد الدخول):', tr: 'Geçici parola (yalnızca bir kez gösterilir; iletin ve giriş sonrası değiştirtin):', in: 'Kata sandi sementara (hanya ditampilkan sekali; sampaikan dan minta diganti setelah masuk):' }),
  totpOn: pick({ zh: '已开二次验证', en: '2FA on', 'zh-TW': '已開二次驗證', ja: '二段階認証あり', ko: '2단계 인증 켜짐', pt: '2FA ativa', es: '2FA activa', fr: '2FA activée', de: '2FA aktiv', it: '2FA attiva', ru: '2FA включена', pl: '2FA włączone', ar: 'التحقق بخطوتين مفعّل', tr: '2FA açık', in: '2FA aktif' }),
  totpRemove: pick({ zh: '解除二次验证', en: 'Remove 2FA', 'zh-TW': '解除二次驗證', ja: '二段階認証を解除', ko: '2단계 인증 해제', pt: 'Remover 2FA', es: 'Quitar 2FA', fr: 'Retirer la 2FA', de: '2FA entfernen', it: 'Rimuovi 2FA', ru: 'Снять 2FA', pl: 'Usuń 2FA', ar: 'إزالة التحقق بخطوتين', tr: '2FA kaldır', in: 'Hapus 2FA' }),
  empty: pick({ zh: '还没有账号。', en: 'No accounts yet.', 'zh-TW': '還沒有帳號。', ja: 'アカウントはまだありません。', ko: '아직 계정이 없습니다.', pt: 'Ainda não há contas.', es: 'Aún no hay cuentas.', fr: 'Aucun compte pour l’instant.', de: 'Noch keine Konten.', it: 'Nessun account ancora.', ru: 'Учётных записей пока нет.', pl: 'Brak kont.', ar: 'لا توجد حسابات بعد.', tr: 'Henüz hesap yok.', in: 'Belum ada akun.' }),
  seats: pick({ zh: '启用中的账号', en: 'Active accounts', 'zh-TW': '啟用中的帳號', ja: '有効なアカウント', ko: '활성 계정', pt: 'Contas ativas', es: 'Cuentas activas', fr: 'Comptes actifs', de: 'Aktive Konten', it: 'Account attivi', ru: 'Активные записи', pl: 'Aktywne konta', ar: 'الحسابات النشطة', tr: 'Etkin hesaplar', in: 'Akun aktif' }),
};

type AccountRow = {
  id: string; identifier: string; displayName: string; email: string; role: string; status: 'active' | 'disabled';
  source: 'invite' | 'eval' | 'oidc'; hasPassword: boolean; invitePendingUntil: number | null; totpEnabled: boolean;
};

function useCopyToClipboard(): [string | null, (value: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (value: string) => {
    const done = () => { setCopied(value); window.setTimeout(() => setCopied(current => (current === value ? null : current)), 2000); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(done, done);
    else done();
  };
  return [copied, copy];
}

function OneTimeReveal({ label, value, copied, onCopy }: { label: string; value: string; copied: string | null; onCopy: (value: string) => void }) {
  return (
    <div role="status" data-one-time-secret className={cn(SURFACE_RADIUS, 'border border-primary/40 bg-primary/5 p-3 text-sm')}>
      <p className="font-medium">{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md bg-background px-2 py-1.5 text-xs">{value}</code>
        <button type="button" className={SECONDARY_ACTION} onClick={() => onCopy(value)}>{copied === value ? COPY.copied : COPY.copy}</button>
      </div>
    </div>
  );
}

export function UsersAdminSection(): JSX.Element | null {
  const utils = trpc.useUtils();
  const status = trpc.manusDomain.usersStatus.useQuery(undefined, { staleTime: 30_000 });
  const administrator = status.data?.administrator === true;
  const list = trpc.manusDomain.usersList.useQuery(undefined, { enabled: administrator });
  const refresh = () => Promise.all([utils.manusDomain.usersList.invalidate(), utils.manusDomain.usersStatus.invalidate()]);
  const invite = trpc.manusDomain.usersInvite.useMutation({ onSuccess: () => { void refresh(); } });
  const setStatus = trpc.manusDomain.usersSetStatus.useMutation({ onSuccess: () => { void refresh(); } });
  const changeRole = trpc.manusDomain.usersSetRole.useMutation({ onSuccess: () => { void refresh(); } });
  const resetPassword = trpc.manusDomain.usersResetPassword.useMutation({ onSuccess: () => { void refresh(); } });
  const removeTotp = trpc.manusDomain.usersTotpDisable.useMutation({ onSuccess: () => { void refresh(); } });
  const [copied, copy] = useCopyToClipboard();
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  // 显式标注:特性路由的过程在客户端是 `any`(见 `users-router.ts` 的返回类型说明),
  // 不标注的话下面两处 `roles.map(option => …)` 是隐式 any,`noImplicitAny` 直接报错。
  const roles = (status.data?.roles ?? []) as readonly { id: string; label: string }[];
  const [role, setRole] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [temporary, setTemporary] = useState<{ identifier: string; password: string } | null>(null);

  if (!administrator) return null;
  const chosenRole = role || roles[0]?.id || '';

  function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!identifier.trim() || !chosenRole) return;
    setProblem(null);
    invite.mutate({ identifier: identifier.trim(), displayName: displayName.trim() || undefined, role: chosenRole }, {
      onSuccess: () => { setIdentifier(''); setDisplayName(''); },
      onError: error => setProblem(error.message),
    });
  }

  const rows = (list.data ?? []) as AccountRow[];
  const sourceLabel = (source: AccountRow['source']) => (source === 'eval' ? COPY.sourceEval : source === 'oidc' ? COPY.sourceOidc : COPY.sourceInvite);

  return (
    <section data-users-admin aria-labelledby="users-admin-title" className="space-y-4">
      <div>
        <h2 id="users-admin-title" className={TITLE_SECTION}>{COPY.title}</h2>
        <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.intro}</p>
        {typeof status.data?.count === 'number' && (
          <p className={cn(BODY_MUTED, 'mt-1')} data-users-count>{COPY.seats}: {status.data.count}</p>
        )}
      </div>

      <form onSubmit={submitInvite} data-users-invite className={cn(SURFACE_RADIUS, 'grid gap-3 border bg-card p-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end')}>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.email}</span>
          <input name="identifier" type="text" autoComplete="off" value={identifier} onChange={event => setIdentifier(event.target.value)} className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.displayName}</span>
          <input name="displayName" type="text" value={displayName} onChange={event => setDisplayName(event.target.value)} className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{COPY.role}</span>
          <select name="role" value={chosenRole} onChange={event => setRole(event.target.value)} className={FIELD}>
            {roles.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <button type="submit" className={PRIMARY_ACTION}><UserPlus className="size-4" aria-hidden="true" />{COPY.send}</button>
        {problem && <p role="alert" className="text-sm text-destructive sm:col-span-4">{problem}</p>}
        {invite.data && (
          <div className="grid gap-2 sm:col-span-4">
            <OneTimeReveal label={COPY.inviteReady} value={invite.data.link} copied={copied} onCopy={copy} />
            <p className={BODY_MUTED}><Mail className="me-1 inline size-4 align-text-bottom" aria-hidden="true" />{invite.data.emailQueued ? COPY.emailQueued : COPY.emailNotQueued}</p>
          </div>
        )}
      </form>

      {temporary && (
        <OneTimeReveal label={`${temporary.identifier} — ${COPY.temporaryPassword}`} value={temporary.password} copied={copied} onCopy={copy} />
      )}

      {rows.length === 0 ? (
        <p className={BODY_MUTED} data-empty-state>{COPY.empty}</p>
      ) : (
        <div className={cn(SURFACE_RADIUS, 'overflow-x-auto border bg-card')}>
          <table className="w-full text-sm" data-users-table>
            <thead>
              <tr className="bg-muted/50 text-start [&_th]:h-11 [&_th]:px-3 [&_th]:text-start [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted-foreground">
                <th>{COPY.identifier}</th>
                <th>{COPY.displayName}</th>
                <th>{COPY.role}</th>
                <th>{COPY.status}</th>
                <th>{COPY.source}</th>
                <th>{COPY.actions}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(account => (
                <tr key={account.id} data-account={account.identifier} data-account-status={account.status} className="border-t align-middle [&_td]:px-3 [&_td]:py-2">
                  <td className="break-all">{account.identifier}</td>
                  <td>{account.displayName}</td>
                  <td>
                    <select
                      name={`role-${account.id}`}
                      aria-label={COPY.role}
                      value={account.role}
                      onChange={event => changeRole.mutate({ id: account.id, role: event.target.value }, { onError: error => setProblem(error.message) })}
                      className={cn(FIELD, 'w-auto min-w-32')}
                    >
                      {roles.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                    </select>
                  </td>
                  <td>
                    <span className={cn(STATUS_CHIP, account.status === 'disabled' ? 'text-muted-foreground' : 'border-primary/40 text-primary')}>
                      {account.status === 'disabled' ? COPY.disabled : account.invitePendingUntil ? COPY.pendingInvite : COPY.active}
                    </span>
                    {account.totpEnabled && <span className={cn(STATUS_CHIP, 'ms-1')}>{COPY.totpOn}</span>}
                  </td>
                  <td>{sourceLabel(account.source)}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {account.status === 'disabled' ? (
                        <button type="button" className={QUIET_ACTION} onClick={() => setStatus.mutate({ id: account.id, status: 'active' }, { onError: error => setProblem(error.message) })}>
                          <UserCheck className="size-4" aria-hidden="true" />{COPY.enable}
                        </button>
                      ) : (
                        <button type="button" className={QUIET_DESTRUCTIVE} onClick={() => setStatus.mutate({ id: account.id, status: 'disabled' }, { onError: error => setProblem(error.message) })}>
                          <UserX className="size-4" aria-hidden="true" />{COPY.disable}
                        </button>
                      )}
                      <button type="button" className={QUIET_ACTION} onClick={() => resetPassword.mutate({ id: account.id }, {
                        onSuccess: result => setTemporary({ identifier: account.identifier, password: result.temporaryPassword }),
                        onError: error => setProblem(error.message),
                      })}>
                        <KeyRound className="size-4" aria-hidden="true" />{COPY.resetPassword}
                      </button>
                      {account.totpEnabled && (
                        <button type="button" className={QUIET_ACTION} onClick={() => removeTotp.mutate({ id: account.id }, { onError: error => setProblem(error.message) })}>
                          <ShieldOff className="size-4" aria-hidden="true" />{COPY.totpRemove}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
