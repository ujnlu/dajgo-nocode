// JobbrLink — révision des 11 lots (produit fr-FR). Relations positionnelles : Client/Sous-traitant i → Entreprise i ; Contact i → Client i ;
// Employé i → Entreprise (i%4)+1, Sous-traitant (i%4)+1 ; Chantier i → Entreprise/Client (i%4)+1, Contremaître Employé (i%6)+1 ;
// Feuille i → Chantier (i%10)+1 ; Ligne travailleur i → Feuille i, Employé i ; Saisie i → Feuille i, Ligne i ; Envoi i → Feuille i.
// Usage : node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-jobbr/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');
const plusDays = (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const cycle = (arr, n) => Array.from({ length: n }, (_, i) => arr[i % arr.length]);

// ---- Company ×4 (No 1 = entreprise de l'évaluation)
const companies = read('Company');
const COMPANIES = [
  ['Constructions Belvédère inc.', 'CBI', 'belvedere', '1450 rue Notre-Dame Ouest, Montréal (QC) H3C 1K9', 'direction@belvedere.ca', 'direction@belvedere.ca, paie@belvedere.ca', 'Dimanche', 'Active', '2025-10-02'],
  ['Toitures Laurentides', 'TLR', 'toitures-laurentides', '88 boul. Labelle, Saint-Jérôme (QC) J7Z 5L2', 'marc.leblanc@toitureslaurentides.ca', 'info@toitureslaurentides.ca, paie@toitureslaurentides.ca', 'Lundi', 'Active', '2025-11-15'],
  ['Excavation Rive-Sud', 'ERS', 'excavation-rive-sud', '2200 ch. de Chambly, Longueuil (QC) J4L 1N1', 'bureau@excavationrs.ca', 'bureau@excavationrs.ca, compta@excavationrs.ca', 'Dimanche', 'Active', '2026-01-20'],
  ['Électro-Bâtiment Québec', 'EBQ', 'electro-batiment', '515 rue Saint-Joseph Est, Québec (QC) G1K 3B7', 'sophie.lapointe@ebq.ca', 'admin@ebq.ca, comptes@ebq.ca', 'Lundi', 'Archivée', '2026-03-03'],
];
companies.records = COMPANIES.map(([name, abbreviation, slug, address, ownerEmail, adminRecipients, weekStart, status, createdOn]) => ({ name, abbreviation, slug, address, ownerEmail, adminRecipients, weekStart, status, createdOn }));
write('Company', companies);

// ---- Client ×4 (Client i → Entreprise i)
const clients = read('Client');
const CLIENTS = [['Groupe Immobilier Sainte-Catherine', '1000 rue Sainte-Catherine Est, Montréal (QC)', 'Actif', '2026-01-08'], ['Ville de Saint-Jérôme', '10 rue Saint-Joseph, Saint-Jérôme (QC)', 'Actif', '2026-02-12'], ['Coopérative d\'habitation Le Fleuve', '300 rue Saint-Charles Ouest, Longueuil (QC)', 'Actif', '2026-03-05'], ['Hôpital régional de Québec', '2705 boul. Laurier, Québec (QC)', 'Archivé', '2026-03-28']];
clients.records = CLIENTS.map(([name, address, status, createdOn]) => ({ name, address, status, createdOn }));
write('Client', clients);

// ---- Contact ×4 (Contact i → Client i ; No 1 = eval.role5)
const contacts = read('Contact');
const CONTACTS = [['Marie-Ève Tremblay', 'me.tremblay@gisc.ca', '+1 514 555 0181', true, 'Actif', '2026-01-09'], ['Jean-François Gagnon', 'jf.gagnon@saint-jerome.ca', '+1 450 555 0122', true, 'Actif', '2026-02-13'], ['Nathalie Bouchard', 'n.bouchard@coopfleuve.org', '+1 450 555 0163', false, 'Actif', '2026-03-06'], ['Pierre Lavoie', 'p.lavoie@hrq.qc.ca', '+1 418 555 0144', true, 'Inactif', '2026-03-29']];
contacts.records = CONTACTS.map(([fullName, email, phone, isDefault, status, addedOn], i) => ({ fullName, email, password: `Cli#${2071 + i}`, role: 'client_contact', phone, isDefault, status, addedOn }));
write('Contact', contacts);

// ---- Subcontractor ×4 (→ Entreprise i ; No 1 = eval.role4)
const subs = read('Subcontractor');
const SUBS = [['Plomberie Dubois & Fils', 'admin@plomberiedubois.ca', '+1 514 555 0201', 'Plomberie', 'Actif', '2025-11-01'], ['Ferblanterie Côté', 'admin@ferblanteriecote.ca', '+1 450 555 0202', 'Ferblanterie', 'Actif', '2025-12-10'], ['Coffrages Lachance', 'admin@coffrageslachance.ca', '+1 450 555 0203', 'Coffrage', 'Actif', '2026-02-01'], ['Électricité Morin', 'admin@electricitemorin.ca', '+1 418 555 0204', 'Électricité', 'Archivé', '2026-03-15']];
subs.records = SUBS.map(([name, adminEmail, phone, specialty, status, createdOn], i) => ({ name, adminEmail, password: `Sub#${2081 + i}`, role: 'subcontractor_admin', phone, specialty, status, createdOn }));
write('Subcontractor', subs);

// ---- Employee ×6 (No 1 = manager eval, No 2 = employé standard eval)
const employees = read('Employee');
const EMPLOYEES = [['Luc Bergeron', 'luc.bergeron@belvedere.ca', 'manager', '+1 514 555 0301', 'Contremaître', 'Actif', '2025-10-05'], ['Amélie Roy', 'amelie.roy@belvedere.ca', 'employee', '+1 514 555 0302', 'Charpentière-menuisière', 'Actif', '2026-01-12'], ['Karim Benali', 'karim.benali@excavationrs.ca', 'employee', '+1 450 555 0303', 'Opérateur de pelle', 'Actif', '2026-02-01'], ['Sophie Lapointe', 'sophie.lapointe@ebq.ca', 'manager', '+1 418 555 0304', 'Chef électricienne', 'Invité', '2026-08-20'], ['Mathieu Côté', 'mathieu.cote@toitureslaurentides.ca', 'employee', '+1 450 555 0305', 'Couvreur', 'Actif', '2026-03-10'], ['Isabelle Fortin', 'isabelle.fortin@belvedere.ca', 'employee', '+1 514 555 0306', 'Journalière', 'Inactif', '2025-12-01']];
employees.records = EMPLOYEES.map(([fullName, email, role, phone, trade, status, hiredOn], i) => ({ fullName, email, password: `Emp#${2091 + i}`, role, phone, trade, status, hiredOn }));
write('Employee', employees);

// ---- Job ×10 (statuts : tous les 5 présents)
const jobs = read('Job');
const JOBS = [
  ['Rénovation lobby — Tour Sainte-Catherine', '1000 rue Sainte-Catherine Est, Montréal', '2026-08-31', '2026-10-30', 'planifié', true],
  ['Réfection toiture — Aréna municipal', '400 rue Melançon, Saint-Jérôme', '2026-09-07', '2026-10-16', 'planifié', true],
  ['Excavation stationnement souterrain', '300 rue Saint-Charles Ouest, Longueuil', '2026-07-06', '2026-08-28', 'terminé', false],
  ['Mise aux normes électrique — Aile B', '2705 boul. Laurier, Québec', '2026-09-14', '2026-12-18', 'brouillon', false],
  ['Balcons phase 2 — Tour Sainte-Catherine', '1000 rue Sainte-Catherine Est, Montréal', '2026-10-05', '2026-11-27', 'brouillon', false],
  ['Toiture — École primaire du Carrefour', '55 rue de la Gare, Saint-Jérôme', '2026-06-01', '2026-07-10', 'annulé', false],
  ['Drainage — Coopérative Le Fleuve', '300 rue Saint-Charles Ouest, Longueuil', '2026-05-04', '2026-06-12', 'archivé', false],
  ['Éclairage stationnement — Hôpital', '2705 boul. Laurier, Québec', '2026-04-06', '2026-05-15', 'archivé', false],
  ['Terrasse commerciale — Tour Sainte-Catherine', '1000 rue Sainte-Catherine Est, Montréal', '2026-08-17', '2026-09-25', 'planifié', true],
  ['Membrane élastomère — Entrepôt municipal', '900 boul. des Laurentides, Saint-Jérôme', '2026-09-21', '2026-10-09', 'planifié', true],
];
jobs.records = JOBS.map(([name, address, startDate, endDate, status, autoTimesheets]) => ({ name, address, startDate, endDate, status, autoTimesheets }));
write('Job', jobs);

// ---- Timesheet ×12 (Feuille i → Chantier (i%10)+1)
const sheets = read('Timesheet');
const SHEET_STATUS = ['ready_to_sign', 'draft', 'sent', 'draft', 'draft', 'cancelled', 'sent', 'sent', 'signed', 'draft', 'corrected', 'ready_to_sign'];
sheets.records = SHEET_STATUS.map((status, i) => {
  const weekStart = plusDays('2026-08-02', 7 * (i % 6));
  const rec = { number: `FT-${String(i + 1).padStart(4, '0')}`, weekStart, weekEnd: plusDays(weekStart, 6), status };
  if (['signed', 'sent', 'corrected'].includes(status)) {
    const contact = CONTACTS[i % 4]; rec.signedBy = contact[0]; rec.signerEmail = contact[1]; rec.signedAt = `${plusDays(weekStart, 7)}T16:30:00.000Z`;
    if (status === 'sent' || status === 'corrected') { rec.sentAt = `${plusDays(weekStart, 7)}T16:31:00.000Z`; rec.recipients = `Client · ${contact[0]} <${contact[1]}> (défaut)\nAdministrateur · ${COMPANIES[i % 4][5].split(',')[0].trim()}\nSous-traitant · ${SUBS[i % 4][0]} <${SUBS[i % 4][1]}>`; }
  }
  return rec;
});
write('Timesheet', sheets);

// ---- TimesheetWorker ×6 (Ligne i → Feuille i, Employé i)
const workers = read('TimesheetWorker');
workers.records = EMPLOYEES.slice(0, 6).map(([fullName], i) => ({ workerName: fullName, bonuses: [0, 45, 0, 0, 60, 0][i], notes: i === 1 ? 'Prime de déplacement hors région.' : undefined })).map(r => { if (r.notes === undefined) delete r.notes; return r; });
write('TimesheetWorker', workers);

// ---- TimesheetDay ×6 (Saisie i → Feuille i, Ligne i)
const days = read('TimesheetDay');
days.records = days.records.map((_, i) => ({ workDate: plusDays(sheets.records[i].weekStart, 1 + (i % 5)), workedHours: [8, 8.5, 9, 7.5, 8, 10][i], transportHours: [1, 0.5, 1.5, 1, 0.5, 2][i], task: ['Démolition lobby', 'Pose de bardeaux', 'Excavation zone A', 'Tirage de câbles', 'Coffrage balcons', 'Retrait ancienne membrane'][i] }));
write('TimesheetDay', days);

// ---- MailLog ×6 (Envoi i → Feuille i)
const mails = read('MailLog');
mails.records = mails.records.map((_, i) => { const s = sheets.records[i]; const contact = CONTACTS[i % 4]; return { subject: `Feuille de temps ${s.number} — ${JOBS[i % 10][0]} — semaine du ${s.weekStart}`, recipients: `Client · ${contact[0]} <${contact[1]}> (défaut)\nAdministrateur · ${COMPANIES[i % 4][5].split(',')[0].trim()}\nSous-traitant · ${SUBS[i % 4][0]} <${SUBS[i % 4][1]}>`, channel: 'Beta — affiché seulement', sentAt: `${plusDays(s.weekStart, 7)}T16:31:00.000Z` }; });
write('MailLog', mails);

// ---- DevTask ×8
const tasks = read('DevTask');
const TASKS = [['Bandeau Beta + bouton de rétroaction flottant', 'Frontend', 'Haute', 'Terminée'], ['Envoi courriel réel après signature (post-Beta)', 'Backend', 'Haute', 'A faire'], ['Génération automatique des feuilles par semaine couverte', 'Backend', 'Moyenne', 'En cours'], ['Export PDF de la feuille de temps', 'Frontend', 'Haute', 'Terminée'], ['Sélecteur de début de semaine par entreprise', 'Frontend', 'Basse', 'Temporaire'], ['Liste de vérification d\'accueil (checklist)', 'Produit', 'Moyenne', 'En cours'], ['Invitations : renvoi après expiration (7 jours)', 'Backend', 'Moyenne', 'A faire'], ['Traduction anglaise complète', 'Produit', 'Basse', 'A faire']];
tasks.records = TASKS.map(([title, assignee, priority, column], i) => ({ title, description: `${title} — suivi dans le Kanban de l'équipe.`, assignee, priority, column, createdOn: plusDays('2026-07-01', i * 5) }));
write('DevTask', tasks);
console.log('reviewed shards written');
