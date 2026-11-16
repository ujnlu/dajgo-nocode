import { domainDatabase } from './database';

const result = domainDatabase.prepare('PRAGMA integrity_check').get() as Record<string, unknown>;
if (!Object.values(result).includes('ok')) throw new Error('SQLite integrity check failed');
console.log('Local SQLite schema is ready.');
