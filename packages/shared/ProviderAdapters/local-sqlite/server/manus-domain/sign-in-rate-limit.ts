type Options = { limit?: number; windowMs?: number; now?: () => number };

export class SignInRateLimiter {
  private readonly failures = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor({ limit = 5, windowMs = 5 * 60_000, now = Date.now }: Options = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  private recent(key: string): number[] {
    const threshold = this.now() - this.windowMs;
    const recent = (this.failures.get(key) ?? []).filter(at => at > threshold);
    if (recent.length > 0) this.failures.set(key, recent);
    else this.failures.delete(key);
    return recent;
  }

  allowed(key: string): boolean {
    return this.recent(key).length < this.limit;
  }

  failed(key: string): void {
    this.failures.set(key, [...this.recent(key), this.now()]);
  }

  succeeded(key: string): void {
    this.failures.delete(key);
  }
}

export const signInRateLimiter = new SignInRateLimiter();

export function signInAttemptKey(
  identifier: string,
  remoteAddress = '',
): string {
  // Do not trust X-Forwarded-For here: unless Express has explicitly trusted and
  // normalized the proxy chain, that header is supplied by the caller and lets each
  // password guess mint a fresh rate-limit bucket.
  const origin = remoteAddress || 'unknown';
  return `${origin}:${identifier.trim().toLocaleLowerCase('en')}`;
}
