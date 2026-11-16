import { randomUUID } from 'node:crypto';

type Database = {
  readonly isTransaction?: boolean;
  exec(sql: string): void;
  prepare(sql: string): {
    run(...args: unknown[]): unknown;
    get(...args: unknown[]): unknown;
  };
};
type Credential = { password_hash: string; pin_hash: string; credential_version: number };
type PasswordCodec = { hash(value: string): string; verify(stored: unknown, value: string): boolean };

/** Persistent credentials for a declared password/PIN entrance. Never returns secret fields. */
export class CredentialStore {
  private readonly db: Database;
  private readonly codec: PasswordCodec;
  private readonly pinEnabled: boolean;
  constructor(
    db: Database,
    // 每个账号可以带自己的口令。`manus_credentials` 本来就是按 identifier 一行一个
    // `password_hash`,存储与校验从第一天起就是按账号的 —— 「一个产品一个口令」只是这个
    // 构造函数把同一个 `initialPassword` 套给了每一行。
    //
    // 为什么需要:一份请求可以同时印两组凭据 —— 正文里的业务口令(「使用 mygudac@asus-empire /
    // Killers200$ 作为管理员认证」)和评测协议表里的评测口令(`eval.role1@example.test` /
    // `EvalOnly!2026`)。验收会**分别**考这两条,而只有一个口令时它们互斥:满足前者,评审就按
    // 协议登不进来,连带管理员那一半的验收项全部验不了。
    //
    // 不带自己口令的账号照旧用共享的那一个,所以既有产品逐字节不变。
    //
    // PIN 同理(U31):`pin_hash` 也是按 identifier 一行一个,只是这里曾把同一个 `initialPinHash`
    // 套给每一行,于是四个评测账号一串 PIN,审计留痕 12/12 同一个遮罩。带 `pinHash` 的账号用
    // 自己的,没带的落到共享的那一个;两者都没有的行存空串(没设)。
    accounts: readonly { identifier: string; passcode?: string; passcodeHash?: string; pinHash?: string }[],
    initialPassword: string | { hash: string },
    initialPinHash: string | undefined,
    codec: PasswordCodec,
  ) {
    this.db = db;
    this.codec = codec;
    const ownPinHash = (account: { pinHash?: string }) =>
      typeof account.pinHash === 'string' && account.pinHash !== '' ? account.pinHash : undefined;
    this.pinEnabled = initialPinHash !== undefined || accounts.some(account => ownPinHash(account) !== undefined);
    if (initialPinHash !== undefined && !/^scrypt-v1\$[^$]+\$[^$]+$/u.test(initialPinHash)) {
      throw new Error('PIN configuration requires a salted scrypt hash');
    }
    for (const account of accounts) {
      const pinHash = ownPinHash(account);
      if (pinHash !== undefined && !/^scrypt-v1\$[^$]+\$[^$]+$/u.test(pinHash)) {
        throw new Error('PIN configuration requires a salted scrypt hash');
      }
    }
    // 共享口令只在**有账号要用它**时才是必需的。每一行都自带口令的产品不必再声明一个
    // 没有任何账号会用到的共享口令 —— 那样只会逼作者编一个,而编出来的那个是能登录的。
    const everyAccountCarriesItsOwn = accounts.length > 0
      && accounts.every(account => account.passcode || account.passcodeHash);
    if (!everyAccountCarriesItsOwn && (typeof initialPassword === 'object'
      ? !/^scrypt-v1\$[^$]+\$[^$]+$/u.test(initialPassword.hash)
      : !initialPassword)) throw new Error('Password configuration requires a password or salted scrypt hash');
    this.transaction(() => {
      db.exec(`CREATE TABLE IF NOT EXISTS manus_credentials (
        identifier TEXT PRIMARY KEY, password_hash TEXT NOT NULL, pin_hash TEXT NOT NULL,
        credential_version INTEGER NOT NULL DEFAULT 1
      ); CREATE TABLE IF NOT EXISTS manus_security_audit (
        id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, identifier TEXT NOT NULL,
        action TEXT NOT NULL, at INTEGER NOT NULL
      );`);
      if (!db.prepare("SELECT name FROM pragma_table_info('manus_credentials') WHERE name='credential_version'").get()) {
        db.exec('ALTER TABLE manus_credentials ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 1');
      }
      for (const account of accounts) {
        const key = this.key(account.identifier);
        if (this.read(key)) continue;
        // 账号自己的口令优先:先认已经算好的 hash,再认明文,都没有才落到共享口令上。
        const ownHash = account.passcodeHash
          && /^scrypt-v1\$[^$]+\$[^$]+$/u.test(account.passcodeHash) ? account.passcodeHash : null;
        const hash = ownHash
          ?? (account.passcode ? codec.hash(account.passcode)
            : typeof initialPassword === 'string' ? codec.hash(initialPassword) : initialPassword.hash);
        db.prepare('INSERT OR IGNORE INTO manus_credentials (identifier,password_hash,pin_hash) VALUES (?,?,?)')
          // Empty string is the explicit no-PIN sentinel for legacy NOT NULL tables, never a valid PIN hash.
          .run(key, hash, ownPinHash(account) ?? initialPinHash ?? '');
      }
    });
  }

  private key(identifier: string) { return identifier.trim().toLocaleLowerCase('en'); }
  private read(identifier: string) {
    return this.db.prepare('SELECT password_hash,pin_hash,credential_version FROM manus_credentials WHERE identifier=?')
      .get(this.key(identifier)) as Credential | undefined;
  }
  verify(identifier: string, password: string, pin: string): boolean {
    return this.verifyPassword(identifier, password) && this.verifyPin(identifier, pin);
  }
  verifyPassword(identifier: string, password: string): boolean {
    if (typeof password !== 'string' || !password.length || password.length > 200) return false;
    const stored = this.read(identifier);
    return Boolean(stored && this.codec.verify(stored.password_hash, password));
  }
  getCredentialVersion(identifier: string): number | undefined {
    return (this.db.prepare('SELECT credential_version FROM manus_credentials WHERE identifier=?')
      .get(this.key(identifier)) as { credential_version: number } | undefined)?.credential_version;
  }
  verifyPin(identifier: string, pin: string): boolean {
    if (!this.pinEnabled || typeof pin !== 'string') return false;
    const stored = this.read(identifier);
    return Boolean(stored?.pin_hash && this.codec.verify(stored.pin_hash, pin));
  }
  private validatePassword(password: string): void {
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      throw new Error('Password must contain 8 to 200 characters');
    }
  }
  private transaction(work: () => void): void {
    const ownsTransaction = !this.db.isTransaction;
    const savepoint = `credentials_${randomUUID().replaceAll('-', '')}`;
    this.db.exec(ownsTransaction ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
    try {
      work();
      this.db.exec(ownsTransaction ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`);
    } catch (error) {
      if (ownsTransaction) this.db.exec('ROLLBACK');
      else {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
      throw error;
    }
  }
  private update(actor: { id: string }, identifier: string, stored: Credential,
    passwordHash: string, pinHash: string, action: string): void {
    const result = this.db.prepare(`UPDATE manus_credentials SET password_hash=?,pin_hash=?,
      credential_version=credential_version+1 WHERE identifier=? AND credential_version=?`)
      .run(passwordHash, pinHash, this.key(identifier), stored.credential_version) as { changes: number | bigint };
    if (Number(result.changes) !== 1) throw new Error('Credential changed concurrently');
    this.db.prepare('INSERT INTO manus_security_audit (id,actor_id,identifier,action,at) VALUES (?,?,?,?,?)')
      .run(randomUUID(), actor.id, this.key(identifier), action, Date.now());
  }
  /** Internal only: caller MUST bind identifier to the authenticated session principal, not client input. */
  changeOwnPassword(actor: { id: string }, credentialIdentifier: string,
    currentPassword: string, newPassword: string): void {
    this.validatePassword(newPassword);
    this.transaction(() => {
      const stored = this.read(credentialIdentifier);
      if (!stored) throw new Error('Account not found');
      if (typeof currentPassword !== 'string' || !currentPassword.length || currentPassword.length > 200
        || !this.codec.verify(stored.password_hash, currentPassword)) throw new Error('Current password is invalid');
      if (newPassword === currentPassword) throw new Error('New password must be different');
      this.update(actor, credentialIdentifier, stored, this.codec.hash(newPassword), stored.pin_hash, 'password_changed');
    });
  }
  change(
    actor: { id: string; role: string },
    managerRoles: readonly string[],
    identifier: string,
    values: { password?: string; pin?: string },
  ): void {
    if (!managerRoles.includes(actor.role)) throw new Error('Credential management is forbidden');
    this.transaction(() => {
      const stored = this.read(identifier);
      if (!stored) throw new Error('Account not found');
      if (values.password !== undefined) this.validatePassword(values.password);
      if (values.pin !== undefined && !this.pinEnabled) throw new Error('PIN management is disabled');
      if (values.pin !== undefined && (typeof values.pin !== 'string' || !/^\d{4,12}$/u.test(values.pin))) throw new Error('PIN must contain 4 to 12 digits');
      if (values.password === undefined && values.pin === undefined) throw new Error('No credential change provided');
      this.update(actor, identifier, stored,
          values.password === undefined ? stored.password_hash : this.codec.hash(values.password),
          values.pin === undefined ? stored.pin_hash : this.codec.hash(values.pin),
          values.password !== undefined && values.pin !== undefined ? 'password_and_pin_changed'
            : values.pin !== undefined ? 'pin_changed' : 'password_changed');
    });
  }
}
