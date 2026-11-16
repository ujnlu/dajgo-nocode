import { useEffect, useState } from 'react';
import { INITIAL_PASSWORD_EVENT } from '@/business/initial-password';
import { PRIMARY_ACTION, QUIET_ACTION } from './design-system';

export function InitialPasswordReceipt() {
  const [password, setPassword] = useState('');
  useEffect(() => {
    const receive = (event: Event) => {
      const value = (event as CustomEvent<{ password?: unknown }>).detail?.password;
      if (typeof value === 'string' && value) setPassword(value);
    };
    window.addEventListener(INITIAL_PASSWORD_EVENT, receive);
    return () => window.removeEventListener(INITIAL_PASSWORD_EVENT, receive);
  }, []);
  if (!password) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="初始密码" className="fixed inset-0 z-[100] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-background p-6 shadow-xl">
        <h2 className="text-lg font-semibold">初始密码</h2>
        <p className="mt-2 text-sm text-muted-foreground">该密码只显示一次，请立即复制并安全交给账号本人。</p>
        <code className="mt-4 block select-all rounded-md bg-muted p-3 text-base">{password}</code>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            data-business-utility="copy-initial-password"
            onClick={() => void navigator.clipboard.writeText(password)}
            className={QUIET_ACTION}
          >
            复制密码
          </button>
          <button
            type="button"
            data-business-utility="close-initial-password"
            onClick={() => setPassword('')}
            className={PRIMARY_ACTION}
          >
            我已保存
          </button>
        </div>
      </div>
    </div>
  );
}
