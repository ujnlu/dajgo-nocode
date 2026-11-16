/** KMZ é um zip: aqui lemos os cabeçalhos locais e inflamos com DecompressionStream, sem biblioteca.
 *  Arquivos mal formados (tamanho comprimido zerado, entrada guardada sem compressão) continuam abrindo. */
export async function readKmz(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  for (let offset = 0; offset + 30 <= bytes.length; offset += 1) {
    if (view.getUint32(offset, true) !== 0x04034b50) continue;
    const method = view.getUint16(offset + 8, true);
    const compressed = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const start = offset + 30 + nameLength + extraLength;
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    if (!/\.kml$/i.test(name)) { offset = start + (compressed || 0) - 1; continue; }
    const end = compressed > 0 ? start + compressed : bytes.length;
    const payload = bytes.subarray(start, end);
    if (method === 0) return new TextDecoder().decode(payload);
    const stream = new Response(payload).body?.pipeThrough(new DecompressionStream('deflate-raw'));
    if (!stream) throw new Error('DecompressionStream indisponível neste navegador.');
    return await new Response(stream).text();
  }
  throw new Error('Nenhum .kml encontrado dentro do KMZ.');
}
/** Uma data URL só entra no domínio com nome e sha256 — as três partes que o armazenamento exige. */
export async function storableDataUrl(dataUrl: string, fileName: string): Promise<string> {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer as ArrayBuffer);
  const sha = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const header = dataUrl.slice(0, dataUrl.indexOf(';base64'));
  return `${header};name=${encodeURIComponent(fileName)};sha256=${sha};base64,${base64}`;
}
export const mapsHref = (lng: number, lat: number) => `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
export const waHref = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export const weekLabel = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Sem data';
  const monday = new Date(date); monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `Semana de ${monday.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
};
export function downloadText(fileName: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = fileName; document.body.appendChild(anchor); anchor.click();
  anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
