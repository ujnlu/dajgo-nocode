export type AuthenticationMode = 'local' | 'oauth' | null;
export type SessionRecovery = {mode: AuthenticationMode; state: 'active' | 'locked' | 'expired' | 'unknown'};

/** A rejected password/PIN is a form error, not an expired business session. */
export function isSessionFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const data = (error as {data?: {code?: string; httpStatus?: number; path?: string}}).data;
  if (!data || data.code === 'FORBIDDEN' || data.httpStatus === 403) return false;
  if (data.code !== 'UNAUTHORIZED' && data.httpStatus !== 401) return false;
  return !/^manusDomain\.(?:eval|accountSignIn|signIn)/u.test(data.path ?? '');
}

/** Server recovery state and the last authenticated channel determine the login
 * destination. A procedure name never identifies the identity provider.
 */
export function loginRedirectForError(error: unknown, pathname: string, search: string, oauthLogin: () => string,
  recovery?: SessionRecovery, previousMode: AuthenticationMode = null): string | null {
  if (!isSessionFailure(error)) return null;
  if (['/sign-in', '/signin', '/login', '/log-in'].includes(pathname)) return null;
  if (!recovery || recovery.state === 'locked' || recovery.state === 'active') return null;
  const mode = recovery.mode ?? previousMode;
  if (mode === 'local') {
    const next = pathname.startsWith('/') && !pathname.startsWith('//') && !pathname.includes('\\') ? pathname + search : '/';
    return '/sign-in?reason=session-expired&next=' + encodeURIComponent(next);
  }
  return mode === 'oauth' ? oauthLogin() : null;
}
