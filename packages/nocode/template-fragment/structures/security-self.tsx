// 本人的安全设置 —— 「系统设置」里每个登录者都看得到的那一节:我是谁登录进来的,二次验证开没开,
// 开或关的那条路。管理员那一侧(为别人解除二次验证)在 `users-admin.tsx`,这里只管自己。
//
// 不画二维码。画一张二维码要一个依赖或者一段手写的 QR 编码器,而 `otpauth://` 链接和手工密钥
// 两样任何验证器应用都收 —— 手机上长按链接就进,电脑上把 base32 密钥抄进去也进。多一个依赖换
// 一张图,换不来一条这两样办不到的路。
//
// 恢复码只显示这一次:服务端只存哈希,`securityTotpConfirm` 的答复是它们唯一一次以明文出现的
// 地方。所以它占一块醒目的面板,而不是一行灰字。
import { useState, type FormEvent, type JSX } from 'react';
import { KeyRound, ShieldCheck, ShieldOff, ShieldPlus } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { useActor } from '@/business';
import { cn } from '@/lib/utils';
import { CONTRACT } from './contract-i18n';
import { pick } from './copy';
import { BODY_MUTED, FOCUS_RING, MICRO_LABEL, PRIMARY_ACTION, QUIET_ACTION, QUIET_DESTRUCTIVE, SECONDARY_ACTION, STATUS_CHIP, SURFACE, SURFACE_RADIUS, TITLE_SECTION } from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;

const COPY = {
  title: pick({ zh: '安全设置', en: 'Security', 'zh-TW': '安全設定', ja: 'セキュリティ', ko: '보안', pt: 'Segurança', es: 'Seguridad', fr: 'Sécurité', de: 'Sicherheit', it: 'Sicurezza', ru: 'Безопасность', pl: 'Bezpieczeństwo', ar: 'الأمان', tr: 'Güvenlik', in: 'Keamanan' }),
  intro: pick({ zh: '这一节只管你自己的账号。二次验证开启后,每次登录在口令之后多问一枚验证器给出的 6 位码。', en: 'This section is about your own account. With two-factor authentication on, every sign-in asks for a six-digit code from your authenticator after your password.', 'zh-TW': '這一節只管你自己的帳號。二次驗證開啟後,每次登入在口令之後多問一枚驗證器給出的 6 位碼。', ja: 'このセクションはご自身のアカウントについてのものです。二段階認証を有効にすると、サインインのたびにパスワードのあとで認証アプリの6桁コードを求めます。', ko: '이 구역은 본인 계정에 대한 것입니다. 2단계 인증을 켜면 로그인할 때마다 비밀번호 다음에 인증 앱의 여섯 자리 코드를 묻습니다.', pt: 'Esta seção trata da sua própria conta. Com a autenticação em duas etapas ativada, cada acesso pede um código de seis dígitos do seu aplicativo autenticador depois da senha.', es: 'Esta sección trata de tu propia cuenta. Con la verificación en dos pasos activada, cada inicio de sesión pide un código de seis dígitos de tu autenticador después de la contraseña.', fr: 'Cette section concerne votre propre compte. Avec la double authentification activée, chaque connexion demande un code à six chiffres de votre application après le mot de passe.', de: 'Dieser Abschnitt betrifft Ihr eigenes Konto. Bei aktivierter Zwei-Faktor-Authentifizierung fragt jede Anmeldung nach dem Passwort einen sechsstelligen Code aus Ihrer Authenticator-App ab.', it: 'Questa sezione riguarda il tuo account. Con la verifica in due passaggi attiva, ogni accesso chiede un codice di sei cifre dalla tua app di autenticazione dopo la password.', ru: 'Этот раздел о вашей собственной учётной записи. При включённой двухфакторной проверке каждый вход после пароля запрашивает шестизначный код из приложения-аутентификатора.', pl: 'Ta sekcja dotyczy Twojego konta. Przy włączonym uwierzytelnianiu dwuskładnikowym każde logowanie prosi po haśle o sześciocyfrowy kod z aplikacji uwierzytelniającej.', ar: 'يخص هذا القسم حسابك أنت. عند تفعيل التحقق بخطوتين، يطلب كل تسجيل دخول رمزًا من ستة أرقام من تطبيق المصادقة بعد كلمة المرور.', tr: 'Bu bölüm kendi hesabınızla ilgilidir. İki adımlı doğrulama açıkken her girişte paroladan sonra doğrulama uygulamanızdaki altı haneli kod sorulur.', in: 'Bagian ini tentang akun Anda sendiri. Dengan verifikasi dua langkah aktif, setiap masuk meminta kode enam digit dari aplikasi autentikator setelah kata sandi.' }),
  signedInAs: pick({ zh: '当前登录标识', en: 'Signed in as', 'zh-TW': '目前登入標識', ja: '現在のサインイン ID', ko: '현재 로그인 식별자', pt: 'Conectado como', es: 'Sesión iniciada como', fr: 'Connecté en tant que', de: 'Angemeldet als', it: 'Connesso come', ru: 'Вход выполнен как', pl: 'Zalogowano jako', ar: 'تم الدخول باسم', tr: 'Şu kimlikle girildi', in: 'Masuk sebagai' }),
  noIdentifier: pick({ zh: '这次登录没有带口令标识(比如 OAuth 或演示身份)。', en: 'This sign-in carries no password identifier — OAuth or a demo persona, for instance.', 'zh-TW': '這次登入沒有帶口令標識(比如 OAuth 或示範身分)。', ja: 'このサインインにはパスワード識別子がありません（OAuth やデモ用の権限など）。', ko: '이번 로그인에는 비밀번호 식별자가 없습니다(예: OAuth 또는 데모 역할).', pt: 'Este acesso não traz um identificador de senha — OAuth ou um perfil de demonstração, por exemplo.', es: 'Este acceso no lleva identificador de contraseña: OAuth o un perfil de demostración, por ejemplo.', fr: 'Cette connexion ne porte pas d’identifiant de mot de passe — OAuth ou un profil de démonstration, par exemple.', de: 'Diese Anmeldung trägt keine Passwortkennung — etwa OAuth oder eine Demo-Rolle.', it: 'Questo accesso non porta un identificativo di password: OAuth o un profilo dimostrativo, per esempio.', ru: 'В этом входе нет парольного идентификатора — например, OAuth или демонстрационная роль.', pl: 'To logowanie nie niesie identyfikatora hasła — na przykład OAuth albo rola demonstracyjna.', ar: 'لا يحمل هذا الدخول معرّف كلمة مرور — مثل OAuth أو دور تجريبي.', tr: 'Bu giriş bir parola kimliği taşımıyor — örneğin OAuth ya da bir tanıtım rolü.', in: 'Masuk kali ini tidak membawa pengenal kata sandi — misalnya OAuth atau persona demo.' }),
  twoFactor: pick({ zh: '二次验证', en: 'Two-factor authentication', 'zh-TW': '二次驗證', ja: '二段階認証', ko: '2단계 인증', pt: 'Autenticação em duas etapas', es: 'Verificación en dos pasos', fr: 'Double authentification', de: 'Zwei-Faktor-Authentifizierung', it: 'Verifica in due passaggi', ru: 'Двухфакторная проверка', pl: 'Uwierzytelnianie dwuskładnikowe', ar: 'التحقق بخطوتين', tr: 'İki adımlı doğrulama', in: 'Verifikasi dua langkah' }),
  on: pick({ zh: '已启用', en: 'On', 'zh-TW': '已啟用', ja: '有効', ko: '켜짐', pt: 'Ativada', es: 'Activada', fr: 'Activée', de: 'Aktiv', it: 'Attiva', ru: 'Включена', pl: 'Włączone', ar: 'مفعّل', tr: 'Açık', in: 'Aktif' }),
  off: pick({ zh: '未启用', en: 'Off', 'zh-TW': '未啟用', ja: '無効', ko: '꺼짐', pt: 'Desativada', es: 'Desactivada', fr: 'Désactivée', de: 'Inaktiv', it: 'Non attiva', ru: 'Выключена', pl: 'Wyłączone', ar: 'غير مفعّل', tr: 'Kapalı', in: 'Nonaktif' }),
  enable: pick({ zh: '启用二次验证', en: 'Turn on two-factor authentication', 'zh-TW': '啟用二次驗證', ja: '二段階認証を有効にする', ko: '2단계 인증 켜기', pt: 'Ativar autenticação em duas etapas', es: 'Activar verificación en dos pasos', fr: 'Activer la double authentification', de: 'Zwei-Faktor-Authentifizierung aktivieren', it: 'Attiva la verifica in due passaggi', ru: 'Включить двухфакторную проверку', pl: 'Włącz uwierzytelnianie dwuskładnikowe', ar: 'تفعيل التحقق بخطوتين', tr: 'İki adımlı doğrulamayı aç', in: 'Aktifkan verifikasi dua langkah' }),
  unavailable: pick({ zh: '二次验证要一个带口令或 SSO 的登录标识。用当前这种方式登录的会话开不了。', en: 'Two-factor authentication needs a password or SSO identifier. A session signed in the way this one was cannot turn it on.', 'zh-TW': '二次驗證要一個帶口令或 SSO 的登入標識。用目前這種方式登入的工作階段開不了。', ja: '二段階認証にはパスワードまたは SSO の識別子が必要です。この方法でサインインしたセッションでは有効にできません。', ko: '2단계 인증에는 비밀번호나 SSO 식별자가 필요합니다. 이런 방식으로 로그인한 세션에서는 켤 수 없습니다.', pt: 'A autenticação em duas etapas precisa de um identificador de senha ou SSO. Uma sessão iniciada deste modo não pode ativá-la.', es: 'La verificación en dos pasos necesita un identificador de contraseña o SSO. Una sesión iniciada de este modo no puede activarla.', fr: 'La double authentification exige un identifiant par mot de passe ou SSO. Une session ouverte de cette façon ne peut pas l’activer.', de: 'Die Zwei-Faktor-Authentifizierung braucht eine Passwort- oder SSO-Kennung. Eine so angemeldete Sitzung kann sie nicht aktivieren.', it: 'La verifica in due passaggi richiede un identificativo con password o SSO. Una sessione avviata così non può attivarla.', ru: 'Двухфакторной проверке нужен парольный или SSO-идентификатор. Сессия, начатая таким способом, включить её не может.', pl: 'Uwierzytelnianie dwuskładnikowe wymaga identyfikatora z hasłem lub SSO. Sesja rozpoczęta w ten sposób nie może go włączyć.', ar: 'يحتاج التحقق بخطوتين إلى معرّف بكلمة مرور أو عبر SSO. الجلسة التي بدأت بهذه الطريقة لا تستطيع تفعيله.', tr: 'İki adımlı doğrulama parolalı ya da SSO bir kimlik ister. Bu şekilde açılmış bir oturum onu açamaz.', in: 'Verifikasi dua langkah memerlukan pengenal kata sandi atau SSO. Sesi yang masuk dengan cara ini tidak dapat mengaktifkannya.' }),
  stepKey: pick({ zh: '第一步:把密钥加进验证器', en: 'Step 1 — add the key to your authenticator', 'zh-TW': '第一步:把密鑰加進驗證器', ja: 'ステップ 1 — 認証アプリに鍵を追加', ko: '1단계 — 인증 앱에 키 추가', pt: 'Passo 1 — adicione a chave ao seu autenticador', es: 'Paso 1: añade la clave a tu autenticador', fr: 'Étape 1 — ajoutez la clé à votre application', de: 'Schritt 1 — Schlüssel in die Authenticator-App eintragen', it: 'Passo 1 — aggiungi la chiave alla tua app di autenticazione', ru: 'Шаг 1 — добавьте ключ в приложение-аутентификатор', pl: 'Krok 1 — dodaj klucz do aplikacji uwierzytelniającej', ar: 'الخطوة 1 — أضف المفتاح إلى تطبيق المصادقة', tr: 'Adım 1 — anahtarı doğrulama uygulamanıza ekleyin', in: 'Langkah 1 — tambahkan kunci ke aplikator autentikator Anda' }),
  manualKey: pick({ zh: '手工密钥', en: 'Manual key', 'zh-TW': '手工密鑰', ja: '手動入力キー', ko: '수동 입력 키', pt: 'Chave manual', es: 'Clave manual', fr: 'Clé manuelle', de: 'Manueller Schlüssel', it: 'Chiave manuale', ru: 'Ключ для ручного ввода', pl: 'Klucz ręczny', ar: 'المفتاح اليدوي', tr: 'Elle girilen anahtar', in: 'Kunci manual' }),
  otpauth: pick({ zh: '或者把这条链接粘进验证器', en: 'Or paste this link into your authenticator', 'zh-TW': '或者把這條連結貼進驗證器', ja: 'または、このリンクを認証アプリに貼り付けてください', ko: '또는 이 링크를 인증 앱에 붙여 넣으세요', pt: 'Ou cole este link no seu autenticador', es: 'O pega este enlace en tu autenticador', fr: 'Ou collez ce lien dans votre application', de: 'Oder fügen Sie diesen Link in Ihre Authenticator-App ein', it: 'Oppure incolla questo link nella tua app di autenticazione', ru: 'Или вставьте эту ссылку в приложение-аутентификатор', pl: 'Albo wklej ten link do aplikacji uwierzytelniającej', ar: 'أو الصق هذا الرابط في تطبيق المصادقة', tr: 'Ya da bu bağlantıyı doğrulama uygulamanıza yapıştırın', in: 'Atau tempel tautan ini ke aplikasi autentikator Anda' }),
  stepCode: pick({ zh: '第二步:输入验证器给出的 6 位码', en: 'Step 2 — enter the six-digit code it shows', 'zh-TW': '第二步:輸入驗證器給出的 6 位碼', ja: 'ステップ 2 — 表示された6桁のコードを入力', ko: '2단계 — 표시된 여섯 자리 코드 입력', pt: 'Passo 2 — digite o código de seis dígitos exibido', es: 'Paso 2: escribe el código de seis dígitos que muestra', fr: 'Étape 2 — saisissez le code à six chiffres affiché', de: 'Schritt 2 — den angezeigten sechsstelligen Code eingeben', it: 'Passo 2 — inserisci il codice di sei cifre mostrato', ru: 'Шаг 2 — введите показанный шестизначный код', pl: 'Krok 2 — wpisz pokazany sześciocyfrowy kod', ar: 'الخطوة 2 — أدخل الرمز المكوّن من ستة أرقام الظاهر', tr: 'Adım 2 — gösterilen altı haneli kodu girin', in: 'Langkah 2 — masukkan kode enam digit yang ditampilkan' }),
  code: pick({ zh: '验证码', en: 'Verification code', 'zh-TW': '驗證碼', ja: '確認コード', ko: '인증 코드', pt: 'Código de verificação', es: 'Código de verificación', fr: 'Code de vérification', de: 'Bestätigungscode', it: 'Codice di verifica', ru: 'Код подтверждения', pl: 'Kod weryfikacyjny', ar: 'رمز التحقق', tr: 'Doğrulama kodu', in: 'Kode verifikasi' }),
  confirm: pick({ zh: '确认启用', en: 'Confirm and turn on', 'zh-TW': '確認啟用', ja: '確認して有効にする', ko: '확인하고 켜기', pt: 'Confirmar e ativar', es: 'Confirmar y activar', fr: 'Confirmer et activer', de: 'Bestätigen und aktivieren', it: 'Conferma e attiva', ru: 'Подтвердить и включить', pl: 'Potwierdź i włącz', ar: 'التأكيد والتفعيل', tr: 'Onayla ve aç', in: 'Konfirmasi dan aktifkan' }),
  cancel: pick({ zh: '取消', en: 'Cancel', 'zh-TW': '取消', ja: 'キャンセル', ko: '취소', pt: 'Cancelar', es: 'Cancelar', fr: 'Annuler', de: 'Abbrechen', it: 'Annulla', ru: 'Отмена', pl: 'Anuluj', ar: 'إلغاء', tr: 'Vazgeç', in: 'Batal' }),
  copy: pick({ zh: '复制', en: 'Copy', 'zh-TW': '複製', ja: 'コピー', ko: '복사', pt: 'Copiar', es: 'Copiar', fr: 'Copier', de: 'Kopieren', it: 'Copia', ru: 'Копировать', pl: 'Kopiuj', ar: 'نسخ', tr: 'Kopyala', in: 'Salin' }),
  copied: pick({ zh: '已复制', en: 'Copied', 'zh-TW': '已複製', ja: 'コピーしました', ko: '복사됨', pt: 'Copiado', es: 'Copiado', fr: 'Copié', de: 'Kopiert', it: 'Copiato', ru: 'Скопировано', pl: 'Skopiowano', ar: 'تم النسخ', tr: 'Kopyalandı', in: 'Tersalin' }),
  recoveryTitle: pick({ zh: '恢复码(只显示这一次,请立刻保存)', en: 'Recovery codes — shown once, save them now', 'zh-TW': '恢復碼(只顯示這一次,請立刻保存)', ja: 'リカバリーコード — 表示は今回のみです。今すぐ保存してください', ko: '복구 코드 — 한 번만 표시됩니다. 지금 저장하세요', pt: 'Códigos de recuperação — exibidos uma vez, guarde-os agora', es: 'Códigos de recuperación: se muestran una vez, guárdalos ahora', fr: 'Codes de récupération — affichés une seule fois, enregistrez-les maintenant', de: 'Wiederherstellungscodes — nur einmal sichtbar, jetzt sichern', it: 'Codici di recupero — mostrati una sola volta, salvali ora', ru: 'Коды восстановления — показываются один раз, сохраните их сейчас', pl: 'Kody odzyskiwania — pokazane raz, zapisz je teraz', ar: 'رموز الاسترداد — تُعرض مرة واحدة، احفظها الآن', tr: 'Kurtarma kodları — yalnızca bir kez gösterilir, şimdi kaydedin', in: 'Kode pemulihan — hanya ditampilkan sekali, simpan sekarang' }),
  recoveryNote: pick({ zh: '手机丢了或者换了机器时,每个恢复码可以顶一次验证码,用过即作废。', en: 'If you lose the phone or change device, each recovery code stands in for a verification code once and is then spent.', 'zh-TW': '手機遺失或者換了機器時,每個恢復碼可以頂一次驗證碼,用過即作廢。', ja: '端末を紛失または変更したとき、各リカバリーコードは確認コードの代わりに一度だけ使え、使うと無効になります。', ko: '휴대폰을 잃어버리거나 기기를 바꿀 때 각 복구 코드는 인증 코드를 한 번 대신하고 그 뒤에는 소멸합니다.', pt: 'Se você perder o telefone ou trocar de aparelho, cada código de recuperação substitui um código de verificação uma vez e depois se esgota.', es: 'Si pierdes el teléfono o cambias de dispositivo, cada código de recuperación sustituye a un código de verificación una vez y luego se agota.', fr: 'Si vous perdez le téléphone ou changez d’appareil, chaque code de récupération remplace une fois un code de vérification puis est consommé.', de: 'Wenn Sie das Telefon verlieren oder das Gerät wechseln, ersetzt jeder Wiederherstellungscode einmal einen Bestätigungscode und ist danach verbraucht.', it: 'Se perdi il telefono o cambi dispositivo, ogni codice di recupero sostituisce una volta un codice di verifica e poi si consuma.', ru: 'Если телефон потерян или устройство сменилось, каждый код восстановления один раз заменяет код подтверждения и после этого расходуется.', pl: 'Jeśli zgubisz telefon albo zmienisz urządzenie, każdy kod odzyskiwania raz zastąpi kod weryfikacyjny i potem się zużywa.', ar: 'إذا فقدت الهاتف أو غيّرت الجهاز، ينوب كل رمز استرداد عن رمز تحقق مرة واحدة ثم يُستهلك.', tr: 'Telefonu kaybederseniz ya da cihaz değiştirirseniz her kurtarma kodu bir kez doğrulama kodunun yerine geçer ve sonra tükenir.', in: 'Jika Anda kehilangan ponsel atau berganti perangkat, tiap kode pemulihan menggantikan kode verifikasi satu kali lalu habis.' }),
  enabledAt: pick({ zh: '启用于', en: 'Turned on', 'zh-TW': '啟用於', ja: '有効化日時', ko: '켠 시각', pt: 'Ativada em', es: 'Activada el', fr: 'Activée le', de: 'Aktiviert am', it: 'Attivata il', ru: 'Включена', pl: 'Włączono', ar: 'فُعّل في', tr: 'Açılma zamanı', in: 'Diaktifkan pada' }),
  recoveryLeft: pick({ zh: '剩余恢复码', en: 'Recovery codes left', 'zh-TW': '剩餘恢復碼', ja: '残りのリカバリーコード', ko: '남은 복구 코드', pt: 'Códigos de recuperação restantes', es: 'Códigos de recuperación restantes', fr: 'Codes de récupération restants', de: 'Verbleibende Wiederherstellungscodes', it: 'Codici di recupero rimasti', ru: 'Осталось кодов восстановления', pl: 'Pozostałe kody odzyskiwania', ar: 'رموز الاسترداد المتبقية', tr: 'Kalan kurtarma kodu', in: 'Sisa kode pemulihan' }),
  disableTitle: pick({ zh: '停用二次验证', en: 'Turn two-factor authentication off', 'zh-TW': '停用二次驗證', ja: '二段階認証を無効にする', ko: '2단계 인증 끄기', pt: 'Desativar a autenticação em duas etapas', es: 'Desactivar la verificación en dos pasos', fr: 'Désactiver la double authentification', de: 'Zwei-Faktor-Authentifizierung ausschalten', it: 'Disattiva la verifica in due passaggi', ru: 'Выключить двухфакторную проверку', pl: 'Wyłącz uwierzytelnianie dwuskładnikowe', ar: 'إيقاف التحقق بخطوتين', tr: 'İki adımlı doğrulamayı kapat', in: 'Matikan verifikasi dua langkah' }),
  disableNote: pick({ zh: '要一枚当前有效的验证码,或者一个还没用过的恢复码。', en: 'This asks for a currently valid verification code, or one unspent recovery code.', 'zh-TW': '要一枚目前有效的驗證碼,或者一個還沒用過的恢復碼。', ja: '現在有効な確認コード、または未使用のリカバリーコードが必要です。', ko: '현재 유효한 인증 코드 또는 아직 쓰지 않은 복구 코드가 필요합니다.', pt: 'Isto pede um código de verificação válido agora, ou um código de recuperação ainda não usado.', es: 'Esto pide un código de verificación válido ahora, o un código de recuperación sin usar.', fr: 'Cela demande un code de vérification valide en cours, ou un code de récupération non utilisé.', de: 'Dafür wird ein aktuell gültiger Bestätigungscode oder ein unverbrauchter Wiederherstellungscode verlangt.', it: 'Serve un codice di verifica valido in questo momento, oppure un codice di recupero non ancora usato.', ru: 'Для этого нужен действующий сейчас код подтверждения либо неиспользованный код восстановления.', pl: 'Wymaga to aktualnie ważnego kodu weryfikacyjnego albo niewykorzystanego kodu odzyskiwania.', ar: 'يتطلب ذلك رمز تحقق صالحًا الآن، أو رمز استرداد لم يُستخدم بعد.', tr: 'Bunun için şu anda geçerli bir doğrulama kodu ya da kullanılmamış bir kurtarma kodu gerekir.', in: 'Ini meminta kode verifikasi yang berlaku sekarang, atau satu kode pemulihan yang belum terpakai.' }),
  codeOrRecovery: pick({ zh: '验证码或恢复码', en: 'Verification code or recovery code', 'zh-TW': '驗證碼或恢復碼', ja: '確認コードまたはリカバリーコード', ko: '인증 코드 또는 복구 코드', pt: 'Código de verificação ou de recuperação', es: 'Código de verificación o de recuperación', fr: 'Code de vérification ou de récupération', de: 'Bestätigungs- oder Wiederherstellungscode', it: 'Codice di verifica o di recupero', ru: 'Код подтверждения или восстановления', pl: 'Kod weryfikacyjny lub odzyskiwania', ar: 'رمز التحقق أو رمز الاسترداد', tr: 'Doğrulama ya da kurtarma kodu', in: 'Kode verifikasi atau kode pemulihan' }),
  disable: pick({ zh: '停用', en: 'Turn off', 'zh-TW': '停用', ja: '無効にする', ko: '끄기', pt: 'Desativar', es: 'Desactivar', fr: 'Désactiver', de: 'Ausschalten', it: 'Disattiva', ru: 'Выключить', pl: 'Wyłącz', ar: 'إيقاف', tr: 'Kapat', in: 'Matikan' }),
  turnedOff: pick({ zh: '二次验证已停用。', en: 'Two-factor authentication is off.', 'zh-TW': '二次驗證已停用。', ja: '二段階認証を無効にしました。', ko: '2단계 인증을 껐습니다.', pt: 'A autenticação em duas etapas está desativada.', es: 'La verificación en dos pasos está desactivada.', fr: 'La double authentification est désactivée.', de: 'Die Zwei-Faktor-Authentifizierung ist aus.', it: 'La verifica in due passaggi è disattivata.', ru: 'Двухфакторная проверка выключена.', pl: 'Uwierzytelnianie dwuskładnikowe jest wyłączone.', ar: 'التحقق بخطوتين متوقف الآن.', tr: 'İki adımlı doğrulama kapalı.', in: 'Verifikasi dua langkah nonaktif.' }),
};

type TotpStatus = { enabled: boolean; pending: boolean; recoveryRemaining: number; confirmedAt: number | null };

function moment(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.DateTimeFormat(CONTRACT.locale || undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

/** 一块只出现这一次的明文面板 —— 密钥、链接、恢复码共用它。 */
function Secret({ label, value, copied, onCopy }: { label: string; value: string; copied: string | null; onCopy: (value: string) => void }) {
  return (
    <div className={cn(SURFACE_RADIUS, 'border border-primary/40 bg-primary/5 p-3')}>
      <p className={MICRO_LABEL}>{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md bg-background px-2 py-1.5 text-xs">{value}</code>
        <button type="button" className={SECONDARY_ACTION} onClick={() => onCopy(value)}>{copied === value ? COPY.copied : COPY.copy}</button>
      </div>
    </div>
  );
}

export function SecuritySelfSection(): JSX.Element | null {
  const { signedIn, loading } = useActor();
  const utils = trpc.useUtils();
  const status = trpc.manusDomain.securityStatus.useQuery(undefined, { enabled: !loading && signedIn });
  const refresh = () => utils.manusDomain.securityStatus.invalidate();
  const begin = trpc.manusDomain.securityTotpBegin.useMutation();
  const confirm = trpc.manusDomain.securityTotpConfirm.useMutation({ onSuccess: () => { void refresh(); } });
  const disable = trpc.manusDomain.securityTotpDisable.useMutation({ onSuccess: () => { void refresh(); } });
  const [code, setCode] = useState('');
  const [releaseCode, setReleaseCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<readonly string[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [turnedOff, setTurnedOff] = useState(false);

  // 未登录什么都不画。判据是 `useActor()` 的 `signedIn`,不是「查询回没回来」—— 加载中就把
  // 「你还没登录」印出去,是这个仓库已经付过一次代价的那句假话。
  if (loading || !signedIn) return null;

  const copy = (value: string) => {
    const done = () => { setCopied(value); window.setTimeout(() => setCopied(current => (current === value ? null : current)), 2000); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(done, done);
    else done();
  };

  const totp: TotpStatus = status.data?.totp ?? { enabled: false, pending: false, recoveryRemaining: 0, confirmedAt: null };
  const identifier = status.data?.identifier ?? null;
  const canEnable = status.data?.canEnable === true;
  const enrolment = begin.data ?? null;

  function submitConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = code.trim();
    if (entered.length < 6) return;
    setProblem(null);
    confirm.mutate({ code: entered }, {
      onSuccess: result => { setCode(''); setRecovery(result.recoveryCodes); begin.reset(); },
      onError: error => setProblem(error.message),
    });
  }

  function submitDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = releaseCode.trim();
    if (entered.length < 6) return;
    setProblem(null);
    disable.mutate({ code: entered }, {
      onSuccess: () => { setReleaseCode(''); setRecovery(null); setTurnedOff(true); },
      onError: error => setProblem(error.message),
    });
  }

  return (
    <section data-security-self aria-labelledby="security-self-title" className="space-y-4">
      <div>
        <h2 id="security-self-title" className={TITLE_SECTION}>{COPY.title}</h2>
        <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.intro}</p>
      </div>

      <div className={cn(SURFACE, 'space-y-3 p-4')}>
        <p className="text-sm" data-security-identifier={identifier ?? ''}>
          <span className={MICRO_LABEL}>{COPY.signedInAs}</span>
          <span className="ms-2 break-all font-medium">{identifier ?? '—'}</span>
        </p>
        {identifier === null && <p className={BODY_MUTED}>{COPY.noIdentifier}</p>}

        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className={MICRO_LABEL}>{COPY.twoFactor}</span>
          <span data-security-totp={totp.enabled ? 'on' : 'off'} className={cn(STATUS_CHIP, totp.enabled ? 'border-primary/40 text-primary' : 'text-muted-foreground')}>
            {totp.enabled ? <ShieldCheck className="me-1 size-3.5" aria-hidden="true" /> : <ShieldOff className="me-1 size-3.5" aria-hidden="true" />}
            {totp.enabled ? COPY.on : COPY.off}
          </span>
        </p>

        {totp.enabled && (
          <dl className="grid gap-1 text-sm sm:grid-cols-2">
            <div className="flex gap-2"><dt className={MICRO_LABEL}>{COPY.enabledAt}</dt><dd>{moment(totp.confirmedAt)}</dd></div>
            <div className="flex gap-2"><dt className={MICRO_LABEL}>{COPY.recoveryLeft}</dt><dd data-security-recovery-left>{totp.recoveryRemaining}</dd></div>
          </dl>
        )}
      </div>

      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      {turnedOff && !totp.enabled && <p role="status" className={BODY_MUTED}>{COPY.turnedOff}</p>}

      {recovery && (
        <div role="status" data-security-recovery-codes className={cn(SURFACE_RADIUS, 'border border-primary/40 bg-primary/5 p-4')}>
          <p className="font-medium">{COPY.recoveryTitle}</p>
          <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.recoveryNote}</p>
          <ul className="mt-3 grid gap-1 sm:grid-cols-2">
            {recovery.map(value => (
              <li key={value}><code className="block break-all rounded-md bg-background px-2 py-1.5 text-xs">{value}</code></li>
            ))}
          </ul>
          <div className="mt-3">
            <button type="button" className={SECONDARY_ACTION} onClick={() => copy(recovery.join('\n'))}>
              {copied === recovery.join('\n') ? COPY.copied : COPY.copy}
            </button>
          </div>
        </div>
      )}

      {/* 开启那条路。控件该缺席就缺席:没有口令标识时这里只有一句说明,不是一个灰按钮。 */}
      {!totp.enabled && !canEnable && <p className={BODY_MUTED} data-security-enable="unavailable">{COPY.unavailable}</p>}

      {!totp.enabled && canEnable && enrolment === null && (
        <button type="button" data-security-totp-begin className={PRIMARY_ACTION} onClick={() => { setProblem(null); setRecovery(null); begin.mutate(undefined, { onError: error => setProblem(error.message) }); }}>
          <ShieldPlus className="size-4" aria-hidden="true" />{COPY.enable}
        </button>
      )}

      {!totp.enabled && enrolment !== null && (
        <form onSubmit={submitConfirm} data-security-totp-enrol className={cn(SURFACE, 'space-y-3 p-4')}>
          <p className="font-medium">{COPY.stepKey}</p>
          <Secret label={COPY.manualKey} value={enrolment.secret} copied={copied} onCopy={copy} />
          <Secret label={COPY.otpauth} value={enrolment.otpauth} copied={copied} onCopy={copy} />
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.stepCode}</span>
            <input
              name="totp-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              aria-label={COPY.code}
              value={code}
              onChange={event => setCode(event.target.value)}
              className={cn(FIELD, 'max-w-40 tracking-widest')}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" data-security-totp-confirm className={PRIMARY_ACTION}>
              <ShieldCheck className="size-4" aria-hidden="true" />{COPY.confirm}
            </button>
            <button type="button" className={QUIET_ACTION} onClick={() => { begin.reset(); setCode(''); setProblem(null); }}>{COPY.cancel}</button>
          </div>
        </form>
      )}

      {totp.enabled && (
        <form onSubmit={submitDisable} data-security-totp-disable className={cn(SURFACE, 'space-y-3 p-4')}>
          <p className="font-medium">{COPY.disableTitle}</p>
          <p className={BODY_MUTED}>{COPY.disableNote}</p>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.codeOrRecovery}</span>
            <input
              name="totp-release"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              maxLength={12}
              value={releaseCode}
              onChange={event => setReleaseCode(event.target.value)}
              className={cn(FIELD, 'max-w-60 tracking-widest')}
            />
          </label>
          <button type="submit" className={QUIET_DESTRUCTIVE}>
            <KeyRound className="size-4" aria-hidden="true" />{COPY.disable}
          </button>
        </form>
      )}
    </section>
  );
}
