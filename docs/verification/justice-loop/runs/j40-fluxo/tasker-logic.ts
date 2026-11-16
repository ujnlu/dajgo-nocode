// The three functions the request asks to keep by name, plus the phase table the page
// draws from. They are pure and live here so a test can assert on business results
// rather than on "the handler was called".
//
// What the old page did and this one does not: `startCycle` opened an `alert()` and then
// waited on a fixed 20-second `setTimeout` before pretending the cycle had run. Neither
// exists any more — the wait is the 10-second airplane-mode countdown, and the cycle's
// end is a state move the server records. `tasker-logic.test.ts` holds both absences.
export type Fase = 'idle' | 'airplane_mode' | 'verify_ip' | 'ready' | 'running' | 'complete';
export type IpResposta = { ip: string; offlineSeconds?: number };

/** GET /tasks/my-ip — the carrier address for this connection. */
export async function fetchIp(offlineSegundos: number, buscar: typeof fetch = fetch): Promise<IpResposta> {
  const resposta = await buscar(`/tasks/my-ip?offline=${offlineSegundos}`, { headers: { accept: 'application/json' } });
  if (!resposta.ok) throw new Error(`Erro tecnico ${resposta.status} em /tasks/my-ip.`);
  const corpo = await resposta.json() as IpResposta | null;
  if (!corpo || typeof corpo.ip !== 'string' || corpo.ip === '') throw new Error('Resposta sem IP em /tasks/my-ip.');
  return corpo;
}

/** The last address this device is known to have held, read off the connection history. */
export function fetchLastIp(historico: readonly Record<string, unknown>[]): string {
  for (const linha of historico) {
    const ip = typeof linha.ipAtual === 'string' ? linha.ipAtual : '';
    if (ip) return ip;
  }
  for (const linha of historico) {
    const ip = typeof linha.ipAnterior === 'string' ? linha.ipAnterior : '';
    if (ip) return ip;
  }
  return '';
}

/** Unchanged address ⇒ the airplane-mode window did not earn a new one. */
export function isSameIp(anterior: string, atual: string): boolean {
  return anterior !== '' && atual !== '' && anterior === atual;
}

export function proximaFase(fase: Fase, mesmoIp: boolean): Fase {
  if (fase === 'idle') return 'airplane_mode';
  if (fase === 'airplane_mode') return 'verify_ip';
  if (fase === 'verify_ip') return mesmoIp ? 'airplane_mode' : 'ready';
  if (fase === 'ready') return 'running';
  return 'complete';
}
