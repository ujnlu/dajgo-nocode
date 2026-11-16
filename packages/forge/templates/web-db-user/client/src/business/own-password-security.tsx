import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from './localized-contract';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

// Same locale-base fallback as the account controls, with every supported locale.
const copy: Record<string, readonly string[]> = {
  en: ['Change my password', 'Use 8–200 characters for your new password. Changing your password signs out all your sessions. Sign in again with your new password.', 'Current password', 'New password', 'Confirm new password', 'Change password', 'Changing…', 'Enter your current password (up to 200 characters) and a new password of 8–200 characters.', 'Choose a password different from your current password.', 'The new passwords do not match.', 'Could not change your password. Check your current password and try again.'],
  zh: ['修改我的密码', '新密码须为 8–200 个字符。修改后将退出此账号的所有会话，请使用新密码重新登录。', '当前密码', '新密码', '确认新密码', '修改密码', '正在修改…', '请填写当前密码（不超过 200 个字符），新密码须为 8–200 个字符。', '新密码不能与当前密码相同。', '两次新密码不一致。', '无法修改密码。请检查当前密码后重试。'],
  tr: ['Parolamı değiştir', 'Yeni parolanız 8–200 karakter olmalıdır. Parola değişikliği tüm oturumlarınızı kapatır. Yeni parolanızla tekrar giriş yapın.', 'Mevcut parola', 'Yeni parola', 'Yeni parolayı doğrula', 'Parolayı değiştir', 'Değiştiriliyor…', 'Mevcut parolanızı (en fazla 200 karakter) ve 8–200 karakterlik yeni parolanızı girin.', 'Mevcut parolanızdan farklı bir parola seçin.', 'Yeni parolalar eşleşmiyor.', 'Parola değiştirilemedi. Mevcut parolanızı kontrol edip tekrar deneyin.'],
  ar: ['تغيير كلمة مروري', 'يجب أن تتكون كلمة المرور الجديدة من 8 إلى 200 حرف. سيؤدي التغيير إلى إنهاء جميع جلساتك. سجّل الدخول مجدداً بكلمة المرور الجديدة.', 'كلمة المرور الحالية', 'كلمة المرور الجديدة', 'تأكيد كلمة المرور الجديدة', 'تغيير كلمة المرور', 'جارٍ التغيير…', 'أدخل كلمة المرور الحالية (حتى 200 حرف) وكلمة مرور جديدة من 8 إلى 200 حرف.', 'اختر كلمة مرور تختلف عن الحالية.', 'كلمتا المرور الجديدتان غير متطابقتين.', 'تعذر تغيير كلمة المرور. تحقق من كلمة المرور الحالية وحاول مجدداً.'],
  de: ['Mein Passwort ändern', 'Das neue Passwort muss 8–200 Zeichen enthalten. Die Änderung beendet alle Ihre Sitzungen. Melden Sie sich mit dem neuen Passwort an.', 'Aktuelles Passwort', 'Neues Passwort', 'Neues Passwort bestätigen', 'Passwort ändern', 'Wird geändert…', 'Geben Sie das aktuelle Passwort (höchstens 200 Zeichen) und ein neues Passwort mit 8–200 Zeichen ein.', 'Wählen Sie ein anderes Passwort als Ihr aktuelles.', 'Die neuen Passwörter stimmen nicht überein.', 'Passwort konnte nicht geändert werden. Prüfen Sie Ihr aktuelles Passwort und versuchen Sie es erneut.'],
  es: ['Cambiar mi contraseña', 'La nueva contraseña debe tener entre 8 y 200 caracteres. El cambio cerrará todas tus sesiones. Vuelve a iniciar sesión con la nueva contraseña.', 'Contraseña actual', 'Nueva contraseña', 'Confirmar nueva contraseña', 'Cambiar contraseña', 'Cambiando…', 'Introduce la contraseña actual (hasta 200 caracteres) y una nueva de 8 a 200 caracteres.', 'Elige una contraseña distinta de la actual.', 'Las nuevas contraseñas no coinciden.', 'No se pudo cambiar la contraseña. Comprueba la actual e inténtalo de nuevo.'],
  fr: ['Modifier mon mot de passe', 'Le nouveau mot de passe doit contenir 8 à 200 caractères. La modification ferme toutes vos sessions. Reconnectez-vous avec le nouveau mot de passe.', 'Mot de passe actuel', 'Nouveau mot de passe', 'Confirmer le nouveau mot de passe', 'Modifier le mot de passe', 'Modification…', 'Saisissez le mot de passe actuel (200 caractères maximum) et un nouveau mot de passe de 8 à 200 caractères.', 'Choisissez un mot de passe différent du mot de passe actuel.', 'Les nouveaux mots de passe ne correspondent pas.', 'Impossible de modifier le mot de passe. Vérifiez le mot de passe actuel et réessayez.'],
  it: ['Cambia la mia password', 'La nuova password deve contenere 8–200 caratteri. La modifica chiude tutte le tue sessioni. Accedi di nuovo con la nuova password.', 'Password attuale', 'Nuova password', 'Conferma nuova password', 'Cambia password', 'Modifica in corso…', 'Inserisci la password attuale (massimo 200 caratteri) e una nuova password di 8–200 caratteri.', 'Scegli una password diversa da quella attuale.', 'Le nuove password non corrispondono.', 'Impossibile cambiare la password. Controlla quella attuale e riprova.'],
  pt: ['Alterar minha senha', 'A nova senha deve ter de 8 a 200 caracteres. A alteração encerra todas as suas sessões. Entre novamente com a nova senha.', 'Senha atual', 'Nova senha', 'Confirmar nova senha', 'Alterar senha', 'Alterando…', 'Digite a senha atual (até 200 caracteres) e uma nova senha de 8 a 200 caracteres.', 'Escolha uma senha diferente da atual.', 'As novas senhas não coincidem.', 'Não foi possível alterar a senha. Verifique a senha atual e tente novamente.'],
  ja: ['自分のパスワードを変更', '新しいパスワードは8～200文字にしてください。変更するとすべてのセッションからログアウトします。新しいパスワードで再ログインしてください。', '現在のパスワード', '新しいパスワード', '新しいパスワードを確認', 'パスワードを変更', '変更中…', '現在のパスワード（200文字以内）と新しいパスワード（8～200文字）を入力してください。', '現在とは異なるパスワードを指定してください。', '新しいパスワードが一致しません。', 'パスワードを変更できませんでした。現在のパスワードを確認して再試行してください。'],
  ko: ['내 비밀번호 변경', '새 비밀번호는 8~200자로 입력하세요. 변경하면 모든 세션에서 로그아웃됩니다. 새 비밀번호로 다시 로그인하세요.', '현재 비밀번호', '새 비밀번호', '새 비밀번호 확인', '비밀번호 변경', '변경 중…', '현재 비밀번호(최대 200자)와 새 비밀번호(8~200자)를 입력하세요.', '현재와 다른 비밀번호를 선택하세요.', '새 비밀번호가 일치하지 않습니다.', '비밀번호를 변경하지 못했습니다. 현재 비밀번호를 확인하고 다시 시도하세요.'],
  ru: ['Изменить мой пароль', 'Новый пароль должен содержать от 8 до 200 символов. Изменение завершит все ваши сеансы. Войдите снова с новым паролем.', 'Текущий пароль', 'Новый пароль', 'Подтвердите новый пароль', 'Изменить пароль', 'Изменение…', 'Введите текущий пароль (до 200 символов) и новый пароль длиной от 8 до 200 символов.', 'Выберите пароль, отличный от текущего.', 'Новые пароли не совпадают.', 'Не удалось изменить пароль. Проверьте текущий пароль и повторите попытку.'],
};

export function OwnPasswordSecurity({ signedIn, canChangeOwnPassword, accountKey, signOut, elevated = false }: {
  signedIn: boolean; canChangeOwnPassword?: boolean; accountKey: string; signOut: () => Promise<void>; elevated?: boolean;
}) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const text = copy[String(CONTRACT.locale ?? 'en').split(/[-_]/u)[0].toLowerCase()] ?? copy.en;
  const allowed = signedIn && canChangeOwnPassword === true;
  // Where the trigger lives. A shell that draws an account rail marks a slot for it
  // (`[data-own-account-slot]`), and the button is rendered *there*, in flow, next to the
  // role switcher. Without a slot it falls back to the fixed corner button — which is what
  // it always was, and which a measured church console showed sitting over the last row's
  // 「Registrar batismo」 control whenever a list happened to end at the bottom of the
  // viewport: a fixed widget has no lane of its own on a page it did not lay out.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.querySelector<HTMLElement>('[data-own-account-slot]'));
  }, [accountKey, allowed]);
  function clear() { setCurrentPassword(''); setNewPassword(''); setConfirmation(''); }
  useEffect(() => {
    generation.current++;
    clear(); setError(''); setOpen(false);
    return () => { generation.current++; };
  }, [accountKey, allowed]);

  if (!allowed) return null;
  const trigger = <Button type="button" variant="outline" data-own-password-trigger="true"
    className={slot ? 'w-full justify-start' : `fixed ${elevated ? 'bottom-16' : 'bottom-4'} end-4 z-40 shadow-sm`}
    onClick={() => { setError(''); setOpen(true); }}>{text[0]}</Button>;
  return <>
    {slot ? createPortal(trigger, slot) : trigger}
    <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) { clear(); setError(''); } }}>
      <DialogContent><DialogHeader><DialogTitle>{text[0]}</DialogTitle><DialogDescription>{text[1]}</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (inFlight.current || !allowed) return;
          const invalidLength = currentPassword.length < 1 || currentPassword.length > 200
            || [newPassword, confirmation].some(value => value.length < 8 || value.length > 200);
          const validation = invalidLength ? text[7] : currentPassword === newPassword ? text[8] : newPassword !== confirmation ? text[9] : '';
          if (validation) { setError(validation); return; }
          inFlight.current = true; setBusy(true); setError('');
          const requestGeneration = generation.current;
          // Direct transport avoids retaining plaintext in React Query mutation.variables.
          try {
            const request = utils.client.manusDomain.changeOwnPassword.mutate({ currentPassword, newPassword });
            clear();
            await request;
            if (requestGeneration === generation.current) { setOpen(false); await signOut(); }
          } catch (failure) {
            if (requestGeneration === generation.current) {
              setError(text[10]);
              if ((failure as { data?: { code?: string } })?.data?.code === 'UNAUTHORIZED') await signOut();
            }
          } finally {
            inFlight.current = false; setBusy(false); clear();
          }
        }}>
          <Label htmlFor="own-current-password">{text[2]}</Label>
          <Input id="own-current-password" type="password" autoComplete="current-password" required minLength={1} maxLength={200} disabled={busy} value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} />
          <Label htmlFor="own-new-password">{text[3]}</Label>
          <Input id="own-new-password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} disabled={busy} value={newPassword} onChange={event => setNewPassword(event.target.value)} />
          <Label htmlFor="own-confirm-password">{text[4]}</Label>
          <Input id="own-confirm-password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} disabled={busy} value={confirmation} onChange={event => setConfirmation(event.target.value)} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy}>{busy ? text[6] : text[5]}</Button>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
