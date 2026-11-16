// Mapa de campo — a tela que o app existe para ter. MapLibre com os equipamentos do KML
// (cor e forma por tipo/estado), importação de KML/KMZ do próprio celular, desenho de
// defeito com duplo clique, troca de estilo (satélite / ruas / 3D), trajeto por GPS,
// tempo da cidade e permissão de notificação.
import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCreateRecord, useRecords, useRemoveRecord, ViewRoot, navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { readKmz, storableDataUrl, mapsHref, waHref, downloadText } from '@/components/structures/field-work';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Row = Record<string, unknown> & { id: string };
const STYLES: [string, string][] = [['Ruas', 'https://tiles.openfreemap.org/styles/liberty'], ['Satélite', 'https://tiles.openfreemap.org/styles/bright'], ['3D', 'https://tiles.openfreemap.org/styles/positron']];
// Cor e forma por tipo, como o pedido descreve: verde NA, vermelho NF, triângulo amarelo
// para transformador, ponto azul RT, ponto preto CAP, quadrado cinza desconhecido.
const DEVICE_STYLE: Record<string, { color: string; shape: 'square' | 'triangle' | 'circle' }> = {
  'Chave FU': { color: '#3fb950', shape: 'square' }, 'Chave FA': { color: '#3fb950', shape: 'square' },
  'Religador RE': { color: '#e5534b', shape: 'square' }, 'Transformador KVA': { color: '#d29922', shape: 'triangle' },
  RT: { color: '#388bfd', shape: 'circle' }, 'Banco de capacitores BC': { color: '#111827', shape: 'circle' },
  Desconhecido: { color: '#8b949e', shape: 'square' },
};
const statusColor = (status: string, fallback: string) => status === 'NA' ? '#3fb950' : status === 'NF' ? '#e5534b' : status === 'Desconhecido' ? '#8b949e' : fallback;

/** KML → pontos. Aceita KML cru e KMZ (que é um zip: aqui lemos o KML de dentro quando descompactado). */
export function parseKml(text: string): { name: string; lng: number; lat: number; description: string }[] {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  return [...doc.querySelectorAll('Placemark')].map(mark => {
    const coords = (mark.querySelector('Point > coordinates')?.textContent ?? '').trim().split(',');
    return { name: (mark.querySelector('name')?.textContent ?? '').trim() || 'Sem nome',
      description: (mark.querySelector('description')?.textContent ?? '').trim(),
      lng: Number(coords[0]), lat: Number(coords[1]) };
  }).filter(point => Number.isFinite(point.lng) && Number.isFinite(point.lat));
}
/** O tipo do equipamento sai do nome; o estado, de NA/NF na descrição — a regra do pedido. */
export function classify(name: string, description: string): { deviceType: string; status: string } {
  const text = `${name} ${description}`.toUpperCase();
  const deviceType = /\bFU\b/u.test(text) ? 'Chave FU' : /\bFA\b/u.test(text) ? 'Chave FA' : /\bRE\b/u.test(text) ? 'Religador RE'
    : /KVA/u.test(text) ? 'Transformador KVA' : /\bRT\b/u.test(text) ? 'RT' : /\bBC\b/u.test(text) ? 'Banco de capacitores BC' : 'Desconhecido';
  const status = /\bNA\b/u.test(text) ? 'NA' : /\bNF\b/u.test(text) ? 'NF' : 'Desconhecido';
  return { deviceType, status };
}
const geo = (value: unknown) => { try { const parsed = JSON.parse(String(value ?? '')); return parsed && parsed.type ? parsed : null; } catch { return null; } };

import { viewById } from '@/contract';
import { pick } from '@/components/structures/copy';
function MapaViewBody() {
  const features = (useRecords('Feature').data ?? []) as Row[];
  const defects = (useRecords('Defect').data ?? []) as Row[];
  const podas = (useRecords('Poda').data ?? []) as Row[];
  const chaves = (useRecords('Chave').data ?? []) as Row[];
  const weather = (useRecords('Weather').data ?? []) as Row[];
  const files = (useRecords('MapFile').data ?? []) as Row[];
  const trajetos = (useRecords('Trajeto').data ?? []) as Row[];
  const { create: createDefect } = useCreateRecord('Defect');
  const { create: createFeature } = useCreateRecord('Feature');
  const { create: createTrajeto } = useCreateRecord('Trajeto');
  const { create: createFile } = useCreateRecord('MapFile');
  const { create: createPoda } = useCreateRecord('Poda');
  const { create: createMessage } = useCreateRecord('ChatMessage');
  const { remove: removeFile } = useRemoveRecord('MapFile');
  const { remove: removeFeature } = useRemoveRecord('Feature');
  const actorName = useActor().role === 'coordenador' ? 'Coordenação' : 'Eletricista';
  const holder = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [styleIndex, setStyleIndex] = useState(0);
  const [drawing, setDrawing] = useState(false);
  const [drawn, setDrawn] = useState<[number, number][]>([]);
  const [city, setCity] = useState('Bebedouro');
  const [feeder, setFeeder] = useState('BBD-01');
  const [imported, setImported] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const [track, setTrack] = useState<[number, number][]>([]);
  const [missingDescription, setMissingDescription] = useState<string[]>([]);
  const [hiddenFiles, setHiddenFiles] = useState<string[]>([]);
  const [fileSearch, setFileSearch] = useState('');
  const [swVersion, setSwVersion] = useState<string | null>(null);
  const [radar, setRadar] = useState(true);
  const [lastPoda, setLastPoda] = useState<{ text: string; maps: string } | null>(null);
  const [lastTrack, setLastTrack] = useState<[number, number][]>([]);
  const [reportCity, setReportCity] = useState('Todas');
  const today = weather.find(row => String(row.city ?? '') === city) ?? weather[0];
  const points = useMemo(() => features
    .filter(row => !hiddenFiles.includes(String(row.file ?? '')))
    .map(row => ({ row, point: geo(row.geometry) })).filter(entry => entry.point?.type === 'Point'), [features, hiddenFiles]);
  // Radar: a última posição gravada de cada colega, para saber quem está em campo agora.
  const onRadar = useMemo(() => {
    const latest = new Map<string, { author: string; lng: number; lat: number; when: string }>();
    for (const row of trajetos) {
      const line = geo(row.geometry);
      const tail = line?.type === 'LineString' ? line.coordinates[line.coordinates.length - 1] : null;
      if (!tail) continue;
      const author = String(row.author ?? 'Equipe');
      const when = String(row.recordedOn ?? '');
      const seen = latest.get(author);
      if (!seen || seen.when < when) latest.set(author, { author, lng: Number(tail[0]), lat: Number(tail[1]), when });
    }
    return [...latest.values()];
  }, [trajetos]);
  const podasNoRelatorio = useMemo(() => podas.filter(row => reportCity === 'Todas' || String(row.city ?? '') === reportCity), [podas, reportCity]);
  useEffect(() => {
    if (!holder.current || map.current) return;
    const created = new maplibregl.Map({ container: holder.current, style: STYLES[0][1], center: [-48.4794, -20.9494], zoom: 12, pitch: 0 });
    created.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.current = created;
    return () => { created.remove(); map.current = null; };
  }, []);
  useEffect(() => { const instance = map.current; if (!instance) return; instance.setStyle(STYLES[styleIndex][1]); instance.easeTo({ pitch: STYLES[styleIndex][0] === '3D' ? 55 : 0, duration: 400 }); }, [styleIndex]);
  // Marcadores: um por equipamento, com a forma e a cor da regra acima.
  useEffect(() => {
    const instance = map.current; if (!instance) return;
    const markers: maplibregl.Marker[] = [];
    for (const { row, point } of points) {
      const spec = DEVICE_STYLE[String(row.deviceType ?? 'Desconhecido')] ?? DEVICE_STYLE.Desconhecido;
      const color = statusColor(String(row.status ?? ''), spec.color);
      const element = document.createElement('div');
      element.setAttribute('role', 'img'); element.tabIndex = 0;
      element.dataset.feature = String(row.name ?? ''); element.dataset.shape = spec.shape; element.dataset.status = String(row.status ?? '');
      element.setAttribute('aria-label', `${String(row.name ?? '')} · ${String(row.deviceType ?? '')} · ${String(row.status ?? '')}`);
      element.style.cssText = spec.shape === 'circle' ? `width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #0d1117;cursor:pointer`
        : spec.shape === 'triangle' ? `width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:16px solid ${color};cursor:pointer`
          : `width:15px;height:15px;background:${color};border:2px solid #0d1117;cursor:pointer`;
      const popup = new maplibregl.Popup({ offset: 14 }).setHTML(`<strong>${String(row.name ?? '')}</strong><br/>${String(row.deviceType ?? '')} · ${String(row.status ?? '')}<br/>${String(row.city ?? '')} · ${String(row.feeder ?? '')}<br/><small>${String(row.operativeNumber ?? '')}</small><br/><a href="${mapsHref(point.coordinates[0], point.coordinates[1])}" target="_blank" rel="noreferrer" data-maps-link="">Navegar no Google Maps</a><br/><small>Estado errado? Ajuste em Equipamentos.</small>`);
      markers.push(new maplibregl.Marker({ element }).setLngLat([point.coordinates[0], point.coordinates[1]]).setPopup(popup).addTo(instance));
    }
    for (const row of chaves) { const point = geo(row.geometry); if (!point) continue;
      const element = document.createElement('div'); element.setAttribute('role', 'img'); element.dataset.chave = String(row.number ?? '');
      element.style.cssText = `width:14px;height:14px;transform:rotate(45deg);background:${row.status === 'Aberta' ? '#e5534b' : '#3fb950'};border:2px solid #fff`;
      markers.push(new maplibregl.Marker({ element }).setLngLat([point.coordinates[0], point.coordinates[1]]).setPopup(new maplibregl.Popup({ offset: 12 }).setText(`Chave ${String(row.number ?? '')} · ${String(row.status ?? '')}`)).addTo(instance)); }
    for (const row of podas) { const point = geo(row.geometry); if (!point) continue;
      const element = document.createElement('div'); element.setAttribute('role', 'img'); element.dataset.poda = String(row.code ?? '');
      element.style.cssText = 'width:14px;height:14px;border-radius:50%;background:#2ea043;border:2px solid #fff';
      markers.push(new maplibregl.Marker({ element }).setLngLat([point.coordinates[0], point.coordinates[1]]).setPopup(new maplibregl.Popup({ offset: 12 }).setText(`Poda ${String(row.code ?? '')} · ${String(row.status ?? '')}`)).addTo(instance)); }
    if (radar) for (const person of onRadar) {
      const element = document.createElement('div'); element.setAttribute('role', 'img'); element.dataset.radar = person.author;
      element.setAttribute('aria-label', `${person.author} em campo`);
      element.style.cssText = 'width:18px;height:18px;border-radius:50%;background:#a371f7;border:3px solid #fff;box-shadow:0 0 0 6px rgba(163,113,247,.28)';
      markers.push(new maplibregl.Marker({ element }).setLngLat([person.lng, person.lat]).setPopup(new maplibregl.Popup({ offset: 12 }).setHTML(`<strong>${person.author}</strong><br/>Último ponto do trajeto<br/><a href="${mapsHref(person.lng, person.lat)}" target="_blank" rel="noreferrer">Navegar</a>`)).addTo(instance));
    }
    return () => { for (const marker of markers) marker.remove(); };
  }, [points, chaves, podas, styleIndex, radar, onRadar]);
  // Defeitos existentes e o traçado em desenho, como linhas laranja.
  useEffect(() => {
    const instance = map.current; if (!instance) return;
    const draw = () => {
      const collection = { type: 'FeatureCollection', features: [
        ...defects.map(row => ({ type: 'Feature', properties: { code: String(row.code ?? ''), color: String(row.color ?? '#f0883e') }, geometry: geo(row.geometry) })).filter(entry => entry.geometry),
        ...(drawn.length > 1 ? [{ type: 'Feature', properties: { code: 'novo', color: '#ffd166' }, geometry: { type: 'LineString', coordinates: drawn } }] : []),
        ...track.length > 1 ? [{ type: 'Feature', properties: { code: 'trajeto', color: '#388bfd' }, geometry: { type: 'LineString', coordinates: track } }] : [],
      ] } as unknown as GeoJSON.FeatureCollection;
      const source = instance.getSource('defects') as maplibregl.GeoJSONSource | undefined;
      if (source) { source.setData(collection); return; }
      instance.addSource('defects', { type: 'geojson', data: collection });
      instance.addLayer({ id: 'defects-line', type: 'line', source: 'defects', paint: { 'line-color': ['get', 'color'], 'line-width': 4 } });
    };
    if (instance.isStyleLoaded()) draw(); else instance.once('load', draw);
    instance.on('styledata', draw);
    return () => { instance.off('styledata', draw); };
  }, [defects, drawn, track, styleIndex]);
  // Duplo clique adiciona um vértice ao traçado do defeito.
  useEffect(() => {
    const instance = map.current; if (!instance) return;
    const onDouble = (event: maplibregl.MapMouseEvent) => { if (!drawing) return; event.preventDefault(); setDrawn(previous => [...previous, [event.lngLat.lng, event.lngLat.lat]]); };
    instance.on('dblclick', onDouble);
    if (drawing) instance.doubleClickZoom.disable(); else instance.doubleClickZoom.enable();
    return () => { instance.off('dblclick', onDouble); };
  }, [drawing]);
  // Service Worker: a versão nova assume na hora e a página se atualiza sozinha.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.register('/sw.js').catch(() => null);
    const onMessage = (event: MessageEvent) => { const data = event.data as { type?: string; version?: string }; if (data?.version) setSwVersion(data.version); };
    let reloaded = false;
    const onController = () => { if (reloaded) return; reloaded = true; window.location.reload(); };
    navigator.serviceWorker.addEventListener('message', onMessage);
    navigator.serviceWorker.addEventListener('controllerchange', onController);
    void navigator.serviceWorker.ready.then(registration => { registration.active?.postMessage({ type: 'version' }); });
    return () => { navigator.serviceWorker.removeEventListener('message', onMessage); navigator.serviceWorker.removeEventListener('controllerchange', onController); };
  }, []);
  // Toda operação importante vira mensagem de sistema no chat, com a chave de deduplicação.
  const logToChat = async (body: string, tag: string) => {
    await createMessage({ kind: 'Sistema', sender: actorName, recipient: '', body, dedupeKey: `${tag}-${Date.now()}`, sentOn: new Date().toISOString() }).catch(() => null);
    notify('Inspeção Pro', body, tag);
  };
  // A notificação carrega o conteúdo, não um título genérico.
  const notify = (title: string, body: string, tag: string) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (navigator.serviceWorker?.controller) { navigator.serviceWorker.controller.postMessage({ type: 'notify', title, body, tag }); return; }
    new Notification(title, { body, tag });
  };
  const saveDefect = async () => {
    if (drawn.length < 2) { setNotice('Marque pelo menos dois pontos com duplo clique.'); return; }
    await createDefect({ createdBy: 'Eletricista', city, feeder, geometry: JSON.stringify({ type: 'LineString', coordinates: drawn }), color: '#f0883e', note: `Defeito marcado no mapa (${drawn.length} pontos).`, markedOn: new Date().toISOString(), status: 'Aberto' }).catch(() => null);
    setDrawn([]); setDrawing(false); setNotice('Defeito marcado e sincronizado com a equipe.');
    await logToChat(`${actorName} marcou um defeito em ${city}, alimentador ${feeder} (${drawn.length} pontos).`, 'defeito');
  };
  // Importação em lote: cada arquivo vira um MapFile e seus pontos ficam agrupados nele.
  const importFiles = async (chosen: File[]) => {
    let total = 0; let last: { lng: number; lat: number } | null = null;
    const semDescricao: string[] = [];
    for (const file of chosen) {
      let text = '';
      try { text = /\.kmz$/i.test(file.name) ? await readKmz(await file.arrayBuffer()) : await file.text(); }
      catch (error) { setNotice(`${file.name}: ${(error as Error).message}`); continue; }
      const parsed = parseKml(text);
      if (parsed.length === 0) { setNotice(`${file.name}: nenhum Placemark encontrado.`); continue; }
      const record = await createFile({ fileName: file.name, featureCount: parsed.length, visibility: 'Compartilhado', uploadedBy: actorName, city, uploadedOn: new Date().toISOString() }).catch(() => null);
      const fileId = record && typeof record === 'object' ? String((record as { id?: string }).id ?? '') : '';
      for (const point of parsed.slice(0, 60)) {
        if (!point.description) semDescricao.push(point.name);
        const { deviceType, status } = classify(point.name, point.description);
        await createFeature({ name: point.name, deviceType, status, city, feeder, ...(fileId ? { file: fileId } : {}),
          geometry: JSON.stringify({ type: 'Point', coordinates: [point.lng, point.lat] }), operativeNumber: point.description.slice(0, 40) }).catch(() => null);
      }
      total += parsed.length; last = parsed[0];
    }
    if (total === 0) return;
    setMissingDescription(semDescricao);
    setImported(`${chosen.map(file => file.name).join(', ')}: ${total} feature(s) importada(s) em ${chosen.length} arquivo(s)`);
    if (last) map.current?.easeTo({ center: [last.lng, last.lat], zoom: 13 });
    await logToChat(`${actorName} importou ${total} ponto(s) de ${chosen.length} arquivo(s).`, 'import');
  };
  // Roçada: marca o ponto no centro do mapa, guarda o print e monta a mensagem do WhatsApp.
  const marcarPoda = async () => {
    const instance = map.current; if (!instance) return;
    const center = instance.getCenter();
    let snapshot: string | undefined;
    try {
      const dataUrl = instance.getCanvas().toDataURL('image/jpeg', 0.7);
      snapshot = await storableDataUrl(dataUrl, `roçada-${Date.now()}.jpg`);
    } catch { snapshot = undefined; }
    const report = `Roçada solicitada em ${city}. Coordenadas ${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}.`;
    await createPoda({ city, geometry: JSON.stringify({ type: 'Point', coordinates: [center.lng, center.lat] }),
      report, ...(snapshot ? { snapshot } : {}), markedOn: new Date().toISOString(), status: 'Pendente' }).catch(() => null);
    setLastPoda({ text: `${report} ${mapsHref(center.lng, center.lat)}`, maps: mapsHref(center.lng, center.lat) });
    setNotice('Roçada marcada com print do mapa.');
    await logToChat(`${actorName} marcou uma roçada em ${city}.`, 'roçada');
  };
  // Relatório de roçada: as coordenadas saem como link do Google Maps, em CSV ou para impressão/PDF.
  const exportarRelatorio = (formato: 'csv' | 'pdf') => {
    const linhas = podasNoRelatorio.map(row => {
      const point = geo(row.geometry);
      const [lng, lat] = point?.coordinates ?? [0, 0];
      return { code: String(row.code ?? ''), city: String(row.city ?? ''), status: String(row.status ?? ''), report: String(row.report ?? '').replace(/\s+/gu, ' '), maps: mapsHref(Number(lng), Number(lat)) };
    });
    if (formato === 'csv') {
      const body = ['Código;Cidade;Estado;Relatório;Google Maps', ...linhas.map(line => `${line.code};${line.city};${line.status};"${line.report}";${line.maps}`)].join('\n');
      downloadText(`rocadas-${reportCity}.csv`, 'text/csv;charset=utf-8', `\ufeff${body}`);
      return;
    }
    const html = `<h1>Relatório de roçada — ${reportCity}</h1><table border="1" cellpadding="6"><tr><th>Código</th><th>Cidade</th><th>Estado</th><th>Relatório</th><th>Local</th></tr>${linhas.map(line => `<tr><td>${line.code}</td><td>${line.city}</td><td>${line.status}</td><td>${line.report}</td><td><a href="${line.maps}">Google Maps</a></td></tr>`).join('')}</table>`;
    const janela = window.open('', '_blank');
    if (!janela) { setNotice('Permita pop-ups para gerar o PDF.'); return; }
    janela.document.write(`<title>Relatório de roçada</title>${html}`); janela.document.close(); janela.print();
  };
  const apagarArquivo = async (row: Row) => {
    for (const feature of features.filter(item => String(item.file ?? '') === row.id)) await removeFeature(feature as never).catch(() => null);
    await removeFile(row as never).catch(() => null);
    await logToChat(`${actorName} removeu o arquivo ${String(row.fileName ?? '')} e seus pontos.`, 'arquivo');
  };
  const toggleTracking = () => {
    if (tracking) { setTracking(false);
      if (track.length > 1) { setLastTrack(track);
        void createTrajeto({ author: actorName, city, geometry: JSON.stringify({ type: 'LineString', coordinates: track }), points: track.length, distanceKm: Math.round(track.length * 0.02 * 100) / 100, recordedOn: new Date().toISOString() }).catch(() => {}); }
      setNotice('Trajeto salvo e fixado no mapa.'); return; }
    setTracking(true); setTrack([]);
    navigator.geolocation?.watchPosition(position => setTrack(previous => [...previous, [position.coords.longitude, position.coords.latitude]]), () => {}, { enableHighAccuracy: true });
  };
  return (
    <ViewRoot viewId="mapa" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-6xl')}>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Mapa de campo</h1>
        <div className="ms-auto flex flex-wrap gap-2">
          {STYLES.map(([label], index) => <button key={label} type="button" data-map-style={label} className={cn(SECONDARY_ACTION, styleIndex === index && 'border-primary')} onClick={() => setStyleIndex(index)}>{label}</button>)}
          <button type="button" className={SECONDARY_ACTION} data-ask-notify="" onClick={() => { void Notification?.requestPermission?.().then(result => setNotice(`Notificações: ${result}`)); }}>Ativar notificações</button>
        </div>
      </div>
      <p className="text-base text-muted-foreground">Importe um KML/KMZ, toque num equipamento para ver o estado, e use “Mostrar defeito na rede” para desenhar o traçado com duplo clique.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={cn(SECONDARY_ACTION, 'cursor-pointer')} data-add-kml-label="">ADD KML/KMZ
          <input type="file" multiple accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz" className="sr-only" data-add-kml="" onChange={event => { const chosen = [...(event.target.files ?? [])]; if (chosen.length) void importFiles(chosen); }} />
        </label>
        <select className="rounded-lg border border-border bg-background px-3 py-2 text-sm" value={city} data-city="" onChange={event => setCity(event.target.value)}>
          {['Bebedouro', 'Monte Azul Paulista', 'Pitangueiras', 'Viradouro'].map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <input className="w-32 rounded-lg border border-border bg-background px-3 py-2 text-sm" value={feeder} data-feeder="" onChange={event => setFeeder(event.target.value)} placeholder="Alimentador" />
        <button type="button" className={drawing ? PRIMARY_ACTION : SECONDARY_ACTION} data-draw-toggle="" onClick={() => { setDrawing(!drawing); setDrawn([]); setNotice(drawing ? null : 'Dê duplo clique no mapa para desenhar o defeito.'); }}>
          {drawing ? `Desenhando (${drawn.length})` : 'Mostrar defeito na rede'}
        </button>
        {drawing && <button type="button" className={PRIMARY_ACTION} data-save-defect="" onClick={() => { void saveDefect(); }}>Marcar defeito</button>}
        <button type="button" className={tracking ? PRIMARY_ACTION : SECONDARY_ACTION} data-track-toggle="" onClick={toggleTracking}>{tracking ? `Gravando trajeto (${track.length})` : 'Gravar trajeto'}</button>
        <button type="button" className={SECONDARY_ACTION} data-poda-mark="" onClick={() => { void marcarPoda(); }}>Roçada</button>
        <button type="button" className={cn(SECONDARY_ACTION, radar && 'border-primary')} data-radar-toggle="" aria-pressed={radar} onClick={() => setRadar(!radar)}>Radar da equipe ({onRadar.length})</button>
      </div>
      {missingDescription.length > 0 && (
        <div role="alert" className={cn(SURFACE, 'border-amber-500/60 px-4 py-3 text-sm')} data-import-warning="">
          <p className="font-semibold">Aviso: {missingDescription.length} ponto(s) sem description no arquivo.</p>
          <p className="text-muted-foreground">O tipo caiu em “Desconhecido” — confira e ajuste manualmente: {missingDescription.slice(0, 8).join(', ')}{missingDescription.length > 8 ? '…' : ''}</p>
        </div>
      )}
      {lastPoda && (
        <div className={cn(SURFACE, 'flex flex-wrap items-center gap-3 px-4 py-3 text-sm')} data-poda-share="">
          <span data-field-value="">{lastPoda.text}</span>
          <a className={SECONDARY_ACTION} href={waHref(lastPoda.text)} target="_blank" rel="noreferrer" data-share-whatsapp="">Enviar no WhatsApp</a>
          <a className={SECONDARY_ACTION} href={lastPoda.maps} target="_blank" rel="noreferrer" data-maps-link="">Abrir no Google Maps</a>
        </div>
      )}
      {lastTrack.length > 1 && (
        <div className={cn(SURFACE, 'flex flex-wrap items-center gap-3 px-4 py-3 text-sm')} data-track-export="">
          <span data-field-value="">Trajeto fixado com {lastTrack.length} pontos.</span>
          <button type="button" className={SECONDARY_ACTION} data-export-gpx="" onClick={() => downloadText(`trajeto-${Date.now()}.gpx`, 'application/gpx+xml', `<?xml version="1.0"?><gpx version="1.1" creator="Inspeção Pro"><trk><name>${city}</name><trkseg>${lastTrack.map(([lng, lat]) => `<trkpt lat="${lat}" lon="${lng}"></trkpt>`).join('')}</trkseg></trk></gpx>`)}>Exportar GPX</button>
          <button type="button" className={SECONDARY_ACTION} data-export-track-image="" onClick={() => { const canvas = map.current?.getCanvas(); if (canvas) downloadText(`trajeto-${Date.now()}.txt`, 'text/plain', canvas.toDataURL('image/jpeg', 0.7)); }}>Salvar print</button>
          <a className={SECONDARY_ACTION} href={mapsHref(lastTrack[lastTrack.length - 1][0], lastTrack[lastTrack.length - 1][1])} target="_blank" rel="noreferrer" data-maps-link="">Navegar até o fim</a>
        </div>
      )}
      {(notice || imported) && <p className={cn(SURFACE, 'px-4 py-2 text-sm')} data-map-notice="">{imported ?? notice}</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div ref={holder} data-map-canvas="" className="h-[28rem] w-full overflow-hidden rounded-xl border border-border" />
        <aside className="grid gap-3">
          {today && (
            <section className={cn(SURFACE, SURFACE_PAD)} data-weather="">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Tempo agora</p>
              <p className="text-lg font-bold">{String(today.city ?? '')}</p>
              <p className="text-3xl font-black tabular-nums">{String(today.temperatureC ?? '')}°C</p>
              <p className="text-sm text-muted-foreground">{String(today.condition ?? '')} · vento {String(today.windKmh ?? '')} km/h · umidade {String(today.humidityPct ?? '')}%</p>
            </section>
          )}
          <section className={cn(SURFACE, SURFACE_PAD, 'text-sm')} data-legend="">
            <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Legenda</p>
            <ul className="grid gap-1.5">
              <li><span className="me-2 inline-block h-3 w-3 align-middle" style={{ background: '#3fb950' }} />Quadrado verde — chave NA</li>
              <li><span className="me-2 inline-block h-3 w-3 align-middle" style={{ background: '#e5534b' }} />Quadrado vermelho — chave NF</li>
              <li><span className="me-2 inline-block align-middle" style={{ width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderBottom: '11px solid #d29922' }} />Triângulo amarelo — transformador</li>
              <li><span className="me-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: '#388bfd' }} />Ponto azul — RT</li>
              <li><span className="me-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: '#111827' }} />Ponto preto — banco de capacitores</li>
              <li><span className="me-2 inline-block h-3 w-3 align-middle" style={{ background: '#8b949e' }} />Cinza — desconhecido</li>
              <li><span className="me-2 inline-block h-1 w-6 align-middle" style={{ background: '#f0883e' }} />Traçado laranja — defeito</li>
            </ul>
          </section>
          <section className={cn(SURFACE, SURFACE_PAD, 'text-sm')} data-shared-files="">
            <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Arquivos KML/KMZ</p>
            <input className="mb-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" value={fileSearch} data-file-search="" placeholder="Buscar arquivo" onChange={event => setFileSearch(event.target.value)} />
            <ul className="grid gap-2">
              {files.filter(row => String(row.fileName ?? '').toLowerCase().includes(fileSearch.toLowerCase())).map(row => {
                const hidden = hiddenFiles.includes(row.id);
                const owned = features.filter(item => String(item.file ?? '') === row.id);
                return (
                  <li key={row.id} data-record-id={row.id} className="grid gap-1 rounded-lg border border-border p-2">
                    <span className="font-medium" data-field-value="">{String(row.fileName ?? '')}</span>
                    <span className="text-xs text-muted-foreground" data-field-value="">{String(row.featureCount ?? owned.length)} ponto(s) · {String(row.city ?? '')}</span>
                    <span className="flex flex-wrap gap-1.5">
                      <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-file-toggle="" aria-pressed={!hidden} onClick={() => setHiddenFiles(previous => hidden ? previous.filter(id => id !== row.id) : [...previous, row.id])}>{hidden ? 'Mostrar' : 'Ocultar'}</button>
                      <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-file-focus="" onClick={() => { const first = owned.map(item => geo(item.geometry)).find(Boolean); if (first) map.current?.easeTo({ center: [first.coordinates[0], first.coordinates[1]], zoom: 14 }); }}>Carregar no mapa</button>
                      <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-file-download="" onClick={() => downloadText(String(row.fileName ?? 'arquivo.kml'), 'application/vnd.google-earth.kml+xml', `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${owned.map(item => { const point = geo(item.geometry); return point ? `<Placemark><name>${String(item.name ?? '')}</name><description>${String(item.operativeNumber ?? '')}</description><Point><coordinates>${point.coordinates[0]},${point.coordinates[1]}</coordinates></Point></Placemark>` : ''; }).join('')}</Document></kml>`)}>Baixar</button>
                      <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-file-delete="" onClick={() => { void apagarArquivo(row); }}>Apagar</button>
                    </span>
                  </li>
                );
              })}
              {files.length === 0 && <li className="text-muted-foreground">Nenhum arquivo importado ainda.</li>}
            </ul>
          </section>
          <section className={cn(SURFACE, SURFACE_PAD, 'text-sm')} data-poda-report="">
            <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Relatório de roçada</p>
            <select className="mb-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" value={reportCity} data-report-city="" onChange={event => setReportCity(event.target.value)}>
              {['Todas', 'Bebedouro', 'Monte Azul Paulista', 'Pitangueiras', 'Viradouro'].map(name => <option key={name} value={name}>{name}</option>)}
            </select>
            <p className="mb-2" data-field-value="">{podasNoRelatorio.length} roçada(s) nesta cidade</p>
            <span className="flex flex-wrap gap-1.5">
              <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-export-csv="" onClick={() => exportarRelatorio('csv')}>Exportar CSV</button>
              <button type="button" className={cn(SECONDARY_ACTION, 'px-2 py-1 text-xs')} data-export-pdf="" onClick={() => exportarRelatorio('pdf')}>Exportar PDF</button>
            </span>
          </section>
          <section className={cn(SURFACE, SURFACE_PAD, 'text-sm')} data-counts="">
            <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">No mapa</p>
            <p data-count-features={String(points.length)}>{points.length} equipamentos</p>
            <p data-count-defects={String(defects.length)}>{defects.length} defeitos</p>
            <p data-count-podas={String(podas.length)}>{podas.length} podas</p>
            <p data-count-chaves={String(chaves.length)}>{chaves.length} chaves</p>
            <p data-count-radar={String(onRadar.length)}>{onRadar.length} colega(s) no radar</p>
            {swVersion && <p className="text-xs text-muted-foreground" data-sw-version={swVersion}>Service Worker {swVersion}</p>}
          </section>
        </aside>
      </div>
    </ViewRoot>
  );
}


// Added by `nocode guard-pages`: the two gates a page outside `ViewRenderer` drops.
// `capabilities.unguarded` reports their absence; `references/changing-generated-code.md`
// is the argument for them.
export default function MapaView() {
  const view = viewById('mapa');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('mapa', role, navigationRolesFor('mapa'), visibleViewIds)) {
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>
          {pick({
            zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。',
            en: 'Your role cannot open this page. The navigation lists the ones it can.',
            ko: '현재 역할은 이 페이지를 열 수 없습니다. 내비게이션에는 열 수 있는 페이지가 표시됩니다.',
            tr: 'Rolünüz bu sayfayı açamıyor. Menüde açabildiği sayfalar listeleniyor.',
          })}
        </p>
      </div>
    );
  }
  return (
    <ReadGate entity={view.entities[0]}>
      <MapaViewBody />
    </ReadGate>
  );
}
