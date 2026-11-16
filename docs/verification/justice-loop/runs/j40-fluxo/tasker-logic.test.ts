import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fetchIp, fetchLastIp, isSameIp, proximaFase } from './tasker-logic';

const pagina = fs.readFileSync(path.join(import.meta.dirname, 'dashboard.tsx'), 'utf8');

describe('fetchIp', () => {
  it('returns the carrier address the endpoint reports', async () => {
    const resposta = await fetchIp(12, (async () => new Response(JSON.stringify({ ip: '187.65.103.58', offlineSeconds: 12 }), { status: 200 })) as unknown as typeof fetch);
    expect(resposta.ip).toBe('187.65.103.58');
  });
  it('refuses a 500 instead of reporting success', async () => {
    await expect(fetchIp(12, (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow('500');
  });
  it('refuses a 200 with no address in it', async () => {
    await expect(fetchIp(0, (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch)).rejects.toThrow('sem IP');
  });
});

describe('fetchLastIp', () => {
  it('reads the most recent address off the history', () => {
    expect(fetchLastIp([{ ipAtual: '200.140.7.90' }, { ipAtual: '191.35.60.12' }])).toBe('200.140.7.90');
  });
  it('falls back to the previous column when the newest row has not been checked yet', () => {
    expect(fetchLastIp([{ ipAnterior: '191.35.60.12' }, { ipAtual: '' }])).toBe('191.35.60.12');
  });
  it('is empty on a first run with no history', () => {
    expect(fetchLastIp([])).toBe('');
  });
});

describe('isSameIp', () => {
  it('is true only when both are present and equal', () => {
    expect(isSameIp('177.42.18.31', '177.42.18.31')).toBe(true);
    expect(isSameIp('177.42.18.31', '187.65.103.58')).toBe(false);
    expect(isSameIp('', '187.65.103.58')).toBe(false);
  });
});

describe('proximaFase', () => {
  it('sends an unchanged address back to airplane mode, and a changed one forward', () => {
    expect(proximaFase('verify_ip', true)).toBe('airplane_mode');
    expect(proximaFase('verify_ip', false)).toBe('ready');
  });
  it('walks idle → airplane_mode → verify_ip and ready → running → complete', () => {
    expect(proximaFase('idle', false)).toBe('airplane_mode');
    expect(proximaFase('airplane_mode', false)).toBe('verify_ip');
    expect(proximaFase('ready', false)).toBe('running');
    expect(proximaFase('running', false)).toBe('complete');
  });
});

describe('the old cycle logic is gone', () => {
  it('the task page opens no alert()', () => {
    expect(/\balert\s*\(/u.test(pagina)).toBe(false);
  });
  it('the task page holds no 20-second timeout', () => {
    expect(/setTimeout\([^)]*,\s*20000/u.test(pagina)).toBe(false);
    expect(/20000/u.test(pagina)).toBe(false);
  });
});
