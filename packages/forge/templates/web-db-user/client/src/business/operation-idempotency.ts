export class ClientOperationKeys {
  private readonly active = new Map<string, string>();
  private readonly createKey: () => string;

  constructor(createKey: () => string = () => crypto.randomUUID()) {
    this.createKey = createKey;
  }

  for(fingerprint: string): string {
    const existing = this.active.get(fingerprint);
    if (existing) return existing;
    const key = this.createKey();
    this.active.set(fingerprint, key);
    return key;
  }

  settle(fingerprint: string, definitive: boolean): void {
    if (definitive) this.active.delete(fingerprint);
  }
}

export function definitiveOperationFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const data = (error as { data?: { code?: unknown } }).data;
  return typeof data?.code === 'string' && data.code.length > 0;
}

export const businessOperationKeys = new ClientOperationKeys();
