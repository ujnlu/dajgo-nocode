import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const day = (m, d) => new Date(Date.UTC(2026, m - 1, d)).toISOString().slice(0, 10);
const iso = (m, d, h, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h, mi, 0)).toISOString();
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// Entreprises (6) : la première est l'espace de démonstration ; les autres sont d'autres locataires.
const companies = [
  ['Construction Tremblay & Fils', 'tremblay-fils', 'CTF', '1200 rue Saint-Denis, Montréal (QC) H2X 3J6', 'Marie Tremblay', 'admin@tremblay-fils.test, comptabilite@tremblay-fils.test', 'Dimanche', true],
  ['Rénovations Beaulieu', 'renovations-beaulieu', 'RB', '45 boul. des Laurentides, Laval (QC)', 'Pierre Beaulieu', 'pierre@beaulieu.test', 'Lundi', true],
  ['Toitures Lévesque', 'toitures-levesque', 'TL', '900 ch. Sainte-Foy, Québec (QC)', 'Nathalie Lévesque', 'nathalie@levesque.test', 'Dimanche', false],
  ['Excavation Roy inc.', 'excavation-roy', 'ER', '12 rue Principale, Gatineau (QC)', 'Marc Roy', 'marc@excavation-roy.test', 'Dimanche', true],
  ['Béton Sherbrooke', 'beton-sherbrooke', 'BS', '300 rue King O., Sherbrooke (QC)', 'Julie Pelletier', 'julie@beton-sherbrooke.test', 'Lundi', false],
  ['Menuiserie Longueuil', 'menuiserie-longueuil', 'ML', '77 rue Saint-Charles, Longueuil (QC)', 'Éric Lavoie', 'eric@menuiserie.test', 'Dimanche', true],
];
ed('Company', (r, i) => { const c = companies[i]; r.name = c[0]; r.slug = c[1]; r.abbreviation = c[2]; r.address = c[3]; r.ownerName = c[4]; r.adminRecipients = c[5]; r.weekStart = c[6]; r.betaBanner = c[7]; });

const subs = [
  ['Électro-Nord inc.', 'admin@electro-nord.test', '+15145550101', 'Électricité'], ['Plomberie Dufour', 'admin@plomberie-dufour.test', '+15145550102', 'Plomberie'], ['Charpentes Gauthier', 'admin@charpentes-gauthier.test', '+14505550103', 'Charpente'],
  ['Maçonnerie Bélanger', 'admin@maconnerie-belanger.test', '+14185550104', 'Maçonnerie'], ['Peintures Morin', 'admin@peintures-morin.test', '+18195550105', 'Peinture'], ['Excavation Côté', 'admin@excavation-cote.test', '+14505550106', 'Excavation'],
];
ed('Subcontractor', (r, i) => { const s = subs[i]; r.name = s[0]; r.adminEmail = s[1]; r.phone = s[2]; r.trade = s[3]; });

const clients = [['Ville de Laval', 'Laval', '1 place du Souvenir, Laval (QC)'], ['Groupe Immobilier Beaulieu', 'Montréal', '2000 av. McGill College, Montréal (QC)'], ['Hôpital du Sacré-Cœur', 'Montréal', '5400 boul. Gouin O., Montréal (QC)']];
ed('Client', (r, i) => { const c = clients[i]; r.name = c[0]; r.city = c[1]; r.address = c[2]; });

// Contacts (6) : client i%3 (positionnel) ; les trois premiers sont les contacts par défaut.
const contacts = [['Julie Côté', 'julie.cote@laval.test', '+14505550201'], ['Martin Lapointe', 'mlapointe@gib.test', '+15145550202'], ['Dre Anne Fortin', 'afortin@sacrecoeur.test', '+15145550203'], ['Louis Bergeron', 'lbergeron@laval.test', '+14505550204'], ['Sophie Nadeau', 'snadeau@gib.test', '+15145550205'], ['Karim Haddad', 'khaddad@sacrecoeur.test', '+15145550206']];
ed('Contact', (r, i) => { const c = contacts[i]; r.name = c[0]; r.email = c[1]; r.phone = c[2]; r.isDefault = i < 3; });

// Employés (6) : 0 owner, 1 manager, 2 employé (comptes d'évaluation) ; 3–4 chez Électro-Nord (4 invité) ; 5 inactif.
const employees = [
  ['Marie Tremblay', 'marie.tremblay@tremblay-fils.test', 'owner', 'Entreprise', '+15145550301', 'Actif'],
  ['Jean-François Gagnon', 'jf.gagnon@tremblay-fils.test', 'manager', 'Entreprise', '+15145550302', 'Actif'],
  ['Samuel Roy', 'samuel.roy@tremblay-fils.test', 'employee', 'Entreprise', '+15145550303', 'Actif'],
  ['Antoine Lemieux', 'antoine@electro-nord.test', 'employee', 'Sous-traitant', '+15145550304', 'Actif'],
  ['Mélanie Bouchard', 'melanie@electro-nord.test', 'employee', 'Sous-traitant', '+15145550305', 'Invité'],
  ['Hugo Dion', 'hugo.dion@tremblay-fils.test', 'employee', 'Entreprise', '+15145550306', 'Inactif'],
];
ed('Employee', (r, i, o) => { const e = employees[i]; r.fullName = e[0]; r.email = e[1]; r.role = e[2]; r.employer = e[3]; r.phone = e[4]; r.status = e[5];
  if (e[3] === 'Entreprise') delete o.pairing[i].subcontractor; else o.pairing[i].subcontractor = 'Électro-Nord inc.';
  if (e[5] === 'Invité') { r.inviteSentAt = iso(9, 4, 9); r.inviteExpiresAt = iso(9, 11, 9); r.inviteToken = 'INV7K2QX'; delete r.activatedAt; }
  else { delete r.inviteSentAt; delete r.inviteExpiresAt; delete r.inviteToken; r.activatedAt = iso(1 + i, 10, 8); } });

// Chantiers (10) : client i%3, contremaître = Jean-François (index 1) pour tous.
const jobs = [
  ['Réfection du trottoir – rue Cartier', 'planifié', day(8, 24), day(9, 25), true], ['Rénovation lobby tour McGill', 'planifié', day(8, 31), day(10, 30), true], ['Aile B – salles d\'examen', 'planifié', day(9, 7), day(12, 18), false],
  ['Parc Bernard – éclairage', 'terminé', day(6, 1), day(8, 14), false], ['Stationnement P2 – peinture', 'brouillon', day(9, 21), null, false], ['Urgence – génératrice', 'terminé', day(7, 6), day(7, 31), false],
  ['Aréna – toiture', 'annulé', day(8, 3), null, false], ['Bureaux 12e étage', 'planifié', day(9, 14), day(11, 6), true], ['Stationnement visiteurs', 'archivé', day(3, 2), day(5, 29), false], ['Bibliothèque – façade', 'brouillon', day(10, 5), null, false],
];
ed('Job', (r, i, o) => { const j = jobs[i]; r.name = j[0]; r.status = j[1]; r.startDate = j[2]; if (j[3]) r.endDate = j[3]; else delete r.endDate; r.autoTimesheets = j[4]; r.address = clients[i % 3][2];
  o.pairing[i].manager = 'Jean-François Gagnon';
  if (j[1] === 'annulé') r.cancelReason = 'Budget municipal reporté à 2027.'; else delete r.cancelReason;
  if (j[1] === 'terminé') r.closedAt = `${j[3]}T20:00:00.000Z`; else delete r.closedAt; });

// Feuilles de temps (12) : chantier i%10 ; semaines du dimanche.
const sheets = ['sent', 'signed', 'ready_to_sign', 'draft', 'sent', 'corrected', 'cancelled', 'draft', 'sent', 'ready_to_sign', 'draft', 'signed'];
ed('Timesheet', (r, i) => { const ws = addDays('2026-06-14', i * 7); r.weekStart = ws; r.weekEnd = addDays(ws, 6); r.status = sheets[i];
  const signed = ['signed', 'sent', 'corrected'].includes(sheets[i]);
  if (signed) { r.signerName = contacts[i % 3][0]; r.signerRole = 'Client'; r.signedAt = `${addDays(ws, 6)}T16:30:00.000Z`; } else { delete r.signerName; delete r.signerRole; delete r.signedAt; }
  if (sheets[i] === 'sent' || sheets[i] === 'corrected') { r.sentAt = `${addDays(ws, 7)}T08:05:00.000Z`; r.recipients = `${contacts[i % 3][0]} <${contacts[i % 3][1]}> (par défaut)\nAdmin <admin@tremblay-fils.test>\nAdmin <comptabilite@tremblay-fils.test>\nÉlectro-Nord inc. <admin@electro-nord.test>\n(Beta : destinataires affichés, aucun courriel réel envoyé)`; } else { delete r.sentAt; delete r.recipients; }
  if (sheets[i] === 'corrected') r.correctionNote = 'Heures du mardi corrigées (8 h au lieu de 10 h).'; else delete r.correctionNote; });

// Lignes travailleurs (6) : feuille i, employé i (positionnel).
ed('TimesheetWorker', (r, i) => { r.workerName = employees[i % employees.length][0]; r.bonuses = [0, 50, 25, 0, 40, 0][i]; });

// Saisies journalières (6) : ligne i ; date dans la semaine de la feuille i.
ed('DayEntry', (r, i) => { const ws = addDays('2026-06-14', i * 7); const date = addDays(ws, 1 + (i % 5)); r.label = `${employees[i % employees.length][0]} – ${date}`; r.workDate = date; r.workedHours = [8, 9, 7.5, 8, 10, 6][i]; r.transportHours = [1, 0.5, 1, 0, 1.5, 0.5][i]; });

// Tâches Kanban (8) : assigné i%6.
const tasks = [['Signature électronique du client', 'En cours', 'Haute'], ['Traduction anglaise de l\'interface', 'A faire', 'Normale'], ['Export PDF des feuilles de temps', 'Terminée', 'Haute'], ['Bannière Beta et bouton de retour', 'Terminée', 'Basse'], ['Invitation par courriel (Beta : popup)', 'Temporaire', 'Normale'], ['Tableau de bord mobile en grille', 'En cours', 'Normale'], ['Rappel de feuille non signée', 'A faire', 'Basse'], ['Script de déploiement PM2', 'Terminée', 'Normale']];
ed('Task', (r, i) => { const t = tasks[i]; r.title = t[0]; r.column = t[1]; r.priority = t[2]; r.description = `Carte Kanban : ${t[0].toLowerCase()}.`; if (t[1] === 'Terminée') r.doneAt = iso(8, 20 + i, 15); else delete r.doneAt; });

ed('Feedback', (r, i) => { r.subject = ['Le bouton Signer est difficile à trouver sur mobile', 'Ajouter le total des primes sur la feuille'][i]; r.message = ['Sur iPhone, il faut défiler pour trouver « Signer (client) ».', 'Le PDF devrait afficher la somme des primes par travailleur.'][i]; r.page = ['/timesheets', '/timesheets'][i]; r.status = i === 0 ? 'Nouveau' : 'Traité'; });
console.log('jobbr seeds merged');
