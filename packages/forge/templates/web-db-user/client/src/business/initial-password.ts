export const INITIAL_PASSWORD_EVENT = 'manus:initial-password';

export function publishInitialPassword(password: string): void {
  if (!password || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(INITIAL_PASSWORD_EVENT, { detail: { password } }));
}
