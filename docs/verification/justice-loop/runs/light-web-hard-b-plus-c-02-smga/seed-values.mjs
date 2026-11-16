import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const iso = (m, d, h, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h, mi, 0)).toISOString();

// Communes de la haute Garonne (périmètre SMGA). La première porte la fusion demandée.
const communes = [
  ['Saint-Béat-Lez', '31471', 'Saint-Béat ; Saint-Béat Lez', 'Observatoire des crues'],
  ['Marignac', '31316', '', 'Observatoire des crues'],
  ['Cierp-Gaud', '31148', '', 'Import historique'],
  ['Fos', '31187', '', 'Observatoire des crues'],
  ['Bagnères-de-Luchon', '31042', 'Luchon', 'Import historique'],
  ['Montréjeau', '31390', '', 'Saisie visiteur'],
];
ed('Commune', (r, i) => { const c = communes[i % communes.length]; r.name = c[0]; r.insee = c[1]; if (c[2]) r.aliases = c[2]; else delete r.aliases; r.source = c[3]; });

const watercourses = [
  ['La Garonne', "Cours d'eau", 'Observatoire des crues'],
  ["La Pique", "Cours d'eau", "Saisie visiteur"],
  ['Haute vallée — secteur amont', 'Secteur', 'Secteur prédéfini'],
];
ed('Watercourse', (r, i) => { const w = watercourses[i % watercourses.length]; r.name = w[0]; r.kind = w[1]; r.source = w[2]; });

const years = [['2013', 'Crue de juin 2013', 'Observatoire des crues'], ['2018', 'Crue de juin 2018', 'Observatoire des crues'], ['1977', 'Crue historique de 1977', 'Import historique']];
ed('FloodYear', (r, i) => { const y = years[i % years.length]; r.label = y[0]; r.eventName = y[1]; r.source = y[2]; });

// Périmètre + sous-bassins (polygones simplifiés autour de la haute Garonne).
const poly = (cx, cy, s) => JSON.stringify({ type: 'Polygon', coordinates: [[[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s], [cx - s, cy - s]]] });
const boundaries = [
  ['Périmètre SMGA — Garonne amont', poly(0.66, 42.93, 0.22), 'Périmètre du syndicat', 'Contour simplifié du périmètre syndical, affiché par défaut sur la carte.'],
  ['Sous-bassin de la Pique', poly(0.6, 42.83, 0.08), 'Sous-bassin', 'Sous-bassin amont, autour de Bagnères-de-Luchon.'],
  ['Sous-bassin Saint-Béat / Marignac', poly(0.73, 42.94, 0.07), 'Sous-bassin', 'Secteur des gorges, communes fusionnées incluses.'],
];
ed('Boundary', (r, i) => { const b = boundaries[i % boundaries.length]; r.name = b[0]; r.geometry = b[1]; r.kind = b[2]; r.note = b[3]; });

// Observations : 3 grappes proches (agrégation) + une saisie visiteur anonyme.
const observations = [
  [0.6947, 42.9163, 'Pont submergé, embâcle de bois en amont du bourg.', 'Publiée', 'Import historique', 'Jean-Marc Cazaux', false],
  [0.6951, 42.9166, 'Berges emportées sur 40 m, route coupée deux jours.', 'Publiée', 'Import historique', 'Sylvie Duprat', false],
  [0.6955, 42.9169, 'Cave inondée, laisse de crue à 1,20 m.', 'Publiée', 'Import historique', '', true],
  [0.6392, 42.9558, "Débordement de la Garonne dans la zone artisanale.", 'Publiée', 'Import historique', 'Mairie de Marignac', false],
  [0.5893, 42.7912, 'La Pique en crue, passerelle piétonne arrachée.', 'Publiée', 'Import historique', 'Club de kayak', false],
  [0.7014, 42.9201, 'Photo prise depuis le pont ; niveau au-dessus du repère 2013.', 'À vérifier', 'Saisie visiteur', '', true],
  [0.5741, 43.0862, 'Champs inondés en rive gauche après deux jours de pluie.', 'Rejetée', 'Saisie visiteur', 'Paul Estèbe', false],
];
ed('Observation', (r, i, o) => { const b = observations[i % observations.length];
  r.longitude = b[0]; r.latitude = b[1]; r.description = b[2]; r.status = b[3]; r.origin = b[4];
  r.anonymous = b[6]; r.observerName = b[6] ? 'Anonyme' : b[5];
  r.submittedAt = iso(b[4] === 'Saisie visiteur' ? 9 : 6, 3 + (i % 20), 9 + (i % 8), (i * 13) % 60);
  if (b[3] === 'Publiée') r.publishedAt = iso(b[4] === 'Saisie visiteur' ? 9 : 6, 4 + (i % 20), 11, (i * 7) % 60); else delete r.publishedAt;
  if (b[3] === 'Rejetée') r.moderationNote = 'Hors périmètre SMGA : la parcelle se situe en aval du syndicat.'; else delete r.moderationNote;
  r.photo = `crue-${String(b[3] === 'Publiée' ? 'pub' : 'att')}-${String(i + 1).padStart(2, '0')}.jpg`; });

// Imports de formulaires (12).
ed('ImportBatch', (r, i) => { r.sourceName = ['Formulaire papier 2013', 'Formulaire papier 2018', 'Archives départementales 1977', 'Enquête riverains 2021'][i % 4] + ` — lot ${i + 1}`;
  r.rowsDeclared = 12 + i * 7; r.importedBy = ['Cellule SIG SMGA', 'Service rivière', 'Stagiaire hydrologie'][i % 3]; r.importedAt = iso(4 + (i % 5), 6 + i, 10, (i * 11) % 60);
  r.status = i % 5 === 4 ? 'Échoué' : i === 11 ? 'En cours' : 'Terminé';
  if (r.status === 'Terminé') { r.finishedAt = iso(4 + (i % 5), 6 + i, 12, (i * 5) % 60); r.report = `${12 + i * 7} lignes reprises, communes et cours d'eau rattachés.`; }
  else if (r.status === 'Échoué') { delete r.finishedAt; r.report = 'Colonne « commune » absente sur 3 lignes ; lot à refaire.'; }
  else { delete r.finishedAt; delete r.report; } });
console.log('smga seeds merged');
