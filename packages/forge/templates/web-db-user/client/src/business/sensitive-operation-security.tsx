import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from './localized-contract';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import type { ActionContract, StateMachineContract } from './types';

type Policy = { readonly stateMachines: readonly StateMachineContract[]; readonly actions: readonly ActionContract[] };
export function transitionNeedsPassword(contract: Policy, entity: string, to: string): boolean {
  // Match the server's conservative target policy, including auxiliary lifecycles.
  return contract.stateMachines.some(machine => machine.entity === entity
    && machine.transitions.some(edge => edge.to === to && edge.reauth?.kind === 'password'));
}
export function actionNeedsPassword(contract: Policy, entity: string, actionId: string): boolean {
  const action = contract.actions.find(item => item.entity === entity && item.id === actionId);
  return action?.reauth?.kind === 'password' || Boolean(action?.stateEffects?.some(effect =>
    contract.stateMachines.some(machine => machine.entity === entity && machine.field === effect.field
      && machine.transitions.some(edge => edge.to === effect.to && edge.reauth?.kind === 'password'))));
}

// Locale-base fallback matches the existing account controls.
const copy: Record<string, readonly string[]> = {
  en: ['Confirm sensitive operation', 'Enter your current account password to continue.', 'Current password', 'Confirm operation', 'Verifying…', 'Cancel', 'Enter 1–200 characters.', 'Could not complete the operation. Check your password and try again.', 'Operation cancelled', 'Sign in with a password account to continue.'],
  zh: ['确认敏感操作', '输入当前账号的密码以继续。', '当前密码', '确认操作', '正在验证…', '取消', '请输入 1–200 个字符。', '无法完成操作。请检查密码后重试。', '操作已取消', '请使用密码账号登录后继续。'],
  tr: ['Hassas işlemi doğrula', 'Devam etmek için mevcut hesabınızın parolasını girin.', 'Mevcut parola', 'İşlemi doğrula', 'Doğrulanıyor…', 'İptal', '1–200 karakter girin.', 'İşlem tamamlanamadı. Parolanızı kontrol edip tekrar deneyin.', 'İşlem iptal edildi', 'Devam etmek için parolalı bir hesapla giriş yapın.'],
  ar: ['تأكيد العملية الحساسة', 'أدخل كلمة مرور حسابك الحالي للمتابعة.', 'كلمة المرور الحالية', 'تأكيد العملية', 'جارٍ التحقق…', 'إلغاء', 'أدخل من 1 إلى 200 حرف.', 'تعذر إتمام العملية. تحقق من كلمة المرور وحاول مجدداً.', 'أُلغيت العملية', 'سجّل الدخول بحساب بكلمة مرور للمتابعة.'],
  de: ['Sensible Aktion bestätigen', 'Geben Sie das Passwort Ihres aktuellen Kontos ein.', 'Aktuelles Passwort', 'Aktion bestätigen', 'Wird geprüft…', 'Abbrechen', 'Geben Sie 1–200 Zeichen ein.', 'Aktion nicht abgeschlossen. Prüfen Sie Ihr Passwort und versuchen Sie es erneut.', 'Aktion abgebrochen', 'Melden Sie sich mit einem Passwortkonto an.'],
  es: ['Confirmar operación sensible', 'Introduce la contraseña de tu cuenta actual para continuar.', 'Contraseña actual', 'Confirmar operación', 'Verificando…', 'Cancelar', 'Introduce de 1 a 200 caracteres.', 'No se pudo completar la operación. Comprueba tu contraseña e inténtalo de nuevo.', 'Operación cancelada', 'Inicia sesión con una cuenta con contraseña para continuar.'],
  fr: ['Confirmer l’opération sensible', 'Saisissez le mot de passe de votre compte actuel pour continuer.', 'Mot de passe actuel', 'Confirmer l’opération', 'Vérification…', 'Annuler', 'Saisissez 1 à 200 caractères.', 'Impossible de terminer l’opération. Vérifiez votre mot de passe et réessayez.', 'Opération annulée', 'Connectez-vous avec un compte protégé par mot de passe.'],
  it: ['Conferma operazione sensibile', 'Inserisci la password del tuo account attuale per continuare.', 'Password attuale', 'Conferma operazione', 'Verifica in corso…', 'Annulla', 'Inserisci 1–200 caratteri.', 'Impossibile completare l’operazione. Controlla la password e riprova.', 'Operazione annullata', 'Accedi con un account con password per continuare.'],
  pt: ['Confirmar operação sensível', 'Digite a senha da sua conta atual para continuar.', 'Senha atual', 'Confirmar operação', 'Verificando…', 'Cancelar', 'Digite de 1 a 200 caracteres.', 'Não foi possível concluir a operação. Verifique sua senha e tente novamente.', 'Operação cancelada', 'Entre com uma conta com senha para continuar.'],
  ja: ['重要な操作を確認', '続行するには現在のアカウントのパスワードを入力してください。', '現在のパスワード', '操作を確認', '確認中…', 'キャンセル', '1～200文字を入力してください。', '操作を完了できませんでした。パスワードを確認して再試行してください。', '操作をキャンセルしました', 'パスワード付きのアカウントでログインしてください。'],
  ko: ['민감한 작업 확인', '계속하려면 현재 계정의 비밀번호를 입력하세요.', '현재 비밀번호', '작업 확인', '확인 중…', '취소', '1~200자를 입력하세요.', '작업을 완료하지 못했습니다. 비밀번호를 확인하고 다시 시도하세요.', '작업이 취소되었습니다', '비밀번호가 있는 계정으로 로그인하세요.'],
  ru: ['Подтвердить важную операцию', 'Введите пароль текущего аккаунта, чтобы продолжить.', 'Текущий пароль', 'Подтвердить операцию', 'Проверка…', 'Отмена', 'Введите от 1 до 200 символов.', 'Не удалось выполнить операцию. Проверьте пароль и повторите попытку.', 'Операция отменена', 'Войдите в аккаунт с паролем, чтобы продолжить.'],
};
const text = copy[String(CONTRACT.locale ?? 'en').split(/[-_]/u)[0].toLowerCase()] ?? copy.en;
function safeFailure(failure: unknown): Error {
  if ((failure as Error)?.name === 'AbortError') return cancelled();
  const neutral: Record<string, string> = {
    en: 'Could not complete the operation. Check your access and the required information.',
    zh: '无法完成操作。请检查操作权限和所需信息。',
    tr: 'İşlem tamamlanamadı. Yetkilerinizi ve gerekli bilgileri kontrol edin.',
    ar: 'تعذر إتمام العملية. تحقق من الصلاحيات والمعلومات المطلوبة.',
    de: 'Aktion nicht abgeschlossen. Prüfen Sie Berechtigungen und erforderliche Angaben.',
    es: 'No se pudo completar la operación. Comprueba los permisos y la información requerida.',
    fr: 'Impossible de terminer l’opération. Vérifiez les autorisations et les informations requises.',
    it: 'Impossibile completare l’operazione. Controlla i permessi e le informazioni richieste.',
    pt: 'Não foi possível concluir a operação. Verifique as permissões e as informações obrigatórias.',
    ja: '操作を完了できませんでした。権限と必須情報を確認してください。',
    ko: '작업을 완료하지 못했습니다. 권한과 필수 정보를 확인하세요.',
    ru: 'Не удалось выполнить операцию. Проверьте права и необходимые сведения.',
  };
  const code = (failure as { data?: { code?: string } })?.data?.code;
  const error = new Error(code === 'UNAUTHORIZED' ? text[9] : neutral[String(CONTRACT.locale ?? 'en').split(/[-_]/u)[0].toLowerCase()] ?? neutral.en);
  if (code && ['FORBIDDEN', 'UNAUTHORIZED', 'BAD_REQUEST', 'CONFLICT', 'NOT_FOUND'].includes(code)) {
    Object.assign(error, { data: { code } });
  }
  return error;
}
function cancelled() { return Object.assign(new Error(text[8]), { name: 'AbortError' }); }
type ConfirmationOptions = { signal?: AbortSignal; description?: string };
type Confirmation = {
  execute: <T>(work: (password: string) => Promise<T>, options?: ConfirmationOptions) => Promise<T>;
  getSessionGeneration: () => number;
};
const SensitiveContext = createContext<Confirmation | null>(null);
export function useSensitiveOperation(): Confirmation {
  const context = useContext(SensitiveContext);
  return context ?? { execute: async () => { throw new Error(text[9]); }, getSessionGeneration: () => -1 };
}
type Pending = {
  work: (password: string) => Promise<unknown>; resolve: (value: unknown) => void;
  reject: (error: Error) => void; generation: number; accountKey: string; busy: boolean;
  detach: () => void;
};

export function SensitiveOperationSecurity({ children, accountKey, allowed, getSessionGeneration }: {
  children: ReactNode; accountKey: string; allowed: boolean; getSessionGeneration: () => number;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [description, setDescription] = useState('');
  const secret = useRef('');
  const pending = useRef<Pending | null>(null);
  const identity = useRef({ accountKey, allowed });
  identity.current = { accountKey, allowed };
  function clearSecret() { secret.current = ''; setPassword(''); }
  function cancel() {
    const request = pending.current;
    pending.current = null;
    request?.detach();
    clearSecret(); setOpen(false); setBusy(false); setError(''); setDescription('');
    request?.reject(cancelled());
  }
  useEffect(() => { cancel(); return cancel; }, [accountKey, allowed]);
  function current(request: Pending) {
    return pending.current === request && identity.current.allowed
      && request.accountKey === identity.current.accountKey
      && request.generation === getSessionGeneration();
  }
  const value: Confirmation = {
    getSessionGeneration,
    execute: <T,>(work: (password: string) => Promise<T>, options?: ConfirmationOptions) => {
      if (!identity.current.allowed) return Promise.reject(new Error(text[9]));
      if (options?.signal?.aborted) return Promise.reject(cancelled());
      if (pending.current) return Promise.reject(cancelled());
      clearSecret(); setError(''); setBusy(false); setDescription(options?.description ?? ''); setOpen(true);
      return new Promise<T>((resolve, reject) => {
        const request: Pending = { work, resolve: value => resolve(value as T), reject,
          generation: getSessionGeneration(), accountKey: identity.current.accountKey, busy: false,
          detach: () => options?.signal?.removeEventListener('abort', abort) };
        const abort = () => { if (pending.current === request) cancel(); };
        pending.current = request;
        options?.signal?.addEventListener('abort', abort, { once: true });
      });
    },
  };
  return <SensitiveContext.Provider value={value}>{children}
    <Dialog open={open} onOpenChange={next => { if (!next) cancel(); }}>
      <DialogContent><DialogHeader><DialogTitle>{text[0]}</DialogTitle><DialogDescription>{text[1]}</DialogDescription></DialogHeader>
        {description && <p className="text-sm font-medium" data-sensitive-operation-target>{description}</p>}
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          const request = pending.current;
          if (!request || request.busy) return;
          if (!current(request)) { cancel(); return; }
          if (secret.current.length < 1 || secret.current.length > 200) { setError(text[6]); return; }
          request.busy = true; setBusy(true); setError('');
          try {
            // No password is returned to callers or stored in mutation variables.
            const response = request.work(secret.current);
            clearSecret();
            const result = await response;
            if (!current(request)) { if (pending.current === request) cancel(); return; }
            request.detach(); pending.current = null; setOpen(false); setBusy(false); setDescription('');
            request.resolve(result);
          } catch (failure) {
            if (!current(request)) { if (pending.current === request) cancel(); return; }
            request.detach(); pending.current = null; setOpen(false); setBusy(false); setDescription('');
            request.reject(safeFailure(failure));
          } finally {
            // An old response must never clear the new account's input.
            if (!pending.current || pending.current === request) clearSecret();
          }
        }}>
          <Label htmlFor="sensitive-operation-password">{text[2]}</Label>
          <Input id="sensitive-operation-password" type="password" autoComplete="current-password" required minLength={1} maxLength={200} disabled={busy} value={password}
            onChange={event => { secret.current = event.target.value; setPassword(event.target.value); }} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={cancel}>{text[5]}</Button>
            <Button type="submit" disabled={busy}>{busy ? text[4] : text[3]}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </SensitiveContext.Provider>;
}

// Local state mirrors mutation feedback without putting the password in React Query.
export function useSensitiveMutation() {
  const confirmation = useSensitiveOperation();
  const [state, setState] = useState<{ isPending: boolean; error: Error | null }>({ isPending: false, error: null });
  const flight = useRef(false);
  const mounted = useRef(true);
  const active = useRef<AbortController | null>(null);
  const generation = confirmation.getSessionGeneration();
  useEffect(() => { mounted.current = true; flight.current = false; setState({ isPending: false, error: null }); return () => { mounted.current = false; active.current?.abort(); }; }, [generation]);
  return {
    ...state,
    reset: () => { if (!flight.current) setState({ isPending: false, error: null }); },
    run: async <T,>(work: (password: string) => Promise<T>, onSuccess: (result: T) => Promise<void>, description?: string) => {
      if (!mounted.current || generation !== confirmation.getSessionGeneration()) throw cancelled();
      if (flight.current) throw cancelled();
      flight.current = true; setState({ isPending: true, error: null });
      const controller = new AbortController();
      active.current = controller;
      const current = () => mounted.current && generation === confirmation.getSessionGeneration();
      try {
        const result = await confirmation.execute(password => {
          if (!current() || controller.signal.aborted) throw cancelled();
          return work(password);
        }, { signal: controller.signal, description });
        if (!current()) throw cancelled();
        await onSuccess(result);
        if (!current()) throw cancelled();
        return result;
      } catch (failure) {
        const error = safeFailure(failure);
        if (current()) setState({ isPending: false, error });
        throw error;
      } finally {
        if (active.current === controller) active.current = null;
        if (current()) { flight.current = false; setState(previous => ({ ...previous, isPending: false })); }
      }
    },
  };
}
