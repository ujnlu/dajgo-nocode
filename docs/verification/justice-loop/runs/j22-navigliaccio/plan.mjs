import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j22/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, stateField, expectedStates, records) => Object.assign(E(n), { identityField, stateField, expectedStates, mode: 'initial-data', records });
const day = offset => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const url = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=60`;
const food = ['photo-1546833999-b9f581a1996d', 'photo-1558030006-450675393462', 'photo-1600891964092-4316c288032e', 'photo-1544025162-d76694265947', 'photo-1551183053-bf91a1d81141', 'photo-1567620905732-2d1ec7ab7445', 'photo-1504674900247-0877df9cc836', 'photo-1414235077428-338989a2e8c0', 'photo-1510812431401-41d2bd2722f3', 'photo-1470337458703-46ad1756a187', 'photo-1555396273-367ea4eb4db5', 'photo-1552566626-52f8b828add9', 'photo-1517248135467-4c7edcad34c4', 'photo-1559339352-11d035aa65de', 'photo-1578474846511-04ba529f0b88', 'photo-1490474418585-ba9bad8fd0ea'];
const dishes = [
  ['Antipasto Toscano', 'Antipasti', 'Salumi toscani, crostini misti e pecorino con miele.', true], ['Crostini Toscani', 'Antipasti', 'Pane toscano tostato con fegatini, lardo e pomodoro.', true], ['Salumi Toscani', 'Antipasti', 'Finocchiona, prosciutto di Cinta Senese e salame toscano.', true], ['Crostini ai Fegatini', 'Antipasti', 'La ricetta della nonna, con fegatini di pollo e vin santo.', false],
  ['Pici cacio e pepe', 'Primi', 'Pasta fresca tirata a mano, pecorino e pepe nero.', false], ['Pappardelle al cinghiale', 'Primi', 'Ragù di cinghiale cotto lentamente.', false], ['Ribollita', 'Primi', 'Zuppa di pane, cavolo nero e fagioli.', false],
  ['Fiorentina', 'Carni', 'Bistecca alla fiorentina di razza Chianina, cotta alla brace.', true], ['Tagliata con Lardo', 'Carni', 'Tagliata di manzo con lardo di Colonnata e rosmarino.', true], ['Stinco di Maiale', 'Carni', 'Stinco al forno con patate arrosto.', true], ['Grigliata mista', 'Carni', 'Selezione di carni alla brace.', false],
  ['Babà', 'Dolci', 'Babà al rum con crema chantilly.', true], ['Cantucci con Vin Santo', 'Dolci', 'Biscotti di Prato da intingere nel Vin Santo.', true], ['Tiramisù', 'Dolci', 'Il classico, fatto in casa.', false],
  ['Morellino di Scansano', 'Vini', 'Rosso DOCG della Maremma, sangiovese in purezza.', true], ['Chianti Classico Riserva', 'Vini', 'Sangiovese elegante, 24 mesi in legno.', false],
];
set('Dish', 'name', null, [], dishes.map(([name, category, description, featured], i) => ({ name, category, description, featured, photo: url(food[i % food.length]) })));
set('Highlight', 'title', null, [], [
  { title: 'Carni selezionate', description: 'Solo tagli di qualità superiore, cotti alla brace.', icon: '🥩' }, { title: 'Tradizione Toscana', description: 'Ricette autentiche, tramandate con passione.', icon: '🍷' }, { title: 'Cantina selezionata', description: 'Vini toscani accuratamente scelti.', icon: '🍇' },
]);
const gallery = [['Fiorentina alla brace', 'Carne'], ['Tagliata con lardo', 'Carne'], ['Crostini toscani', 'Piatti'], ['Pici cacio e pepe', 'Piatti'], ['La sala principale', 'Sala'], ['Tavoli con vista', 'Sala'], ['La cantina', 'Vini'], ['Morellino in calice', 'Vini'], ['Babà al rum', 'Dolci'], ['Cantucci e Vin Santo', 'Dolci'], ['Serata a lume di candela', 'Atmosfera'], ['Il dehors estivo', 'Atmosfera']];
set('GalleryPhoto', 'title', null, [], gallery.map(([title, category], i) => ({ title, category, photo: url(food[(i + 5) % food.length]) })));
set('Review', 'author', null, [], [
  ['Giulia R.', 5, 'Bellissima serata con amici, crostini super come la Fiorentina... perfetta!', 'Google', -12], ['Marco B.', 5, 'Locale top, carne buonissima, personale gentile.', 'Google', -20], ['Elena V.', 5, 'Ottima qualità, antipasto grandioso.', 'TripAdvisor', -33], ['Luca P.', 4, 'Tagliata con lardo eccezionale, ambiente caldo e curato.', 'Google', -41], ['Sara M.', 5, 'La miglior Fiorentina della zona, cantina selezionatissima.', 'TheFork', -57], ['Andrea C.', 4, 'Servizio attento, porzioni generose. Torneremo.', 'Google', -70],
].map(([author, rating, text, source, d]) => ({ author, rating, text, source, date: day(d) })));
set('Reservation', 'name', 'status', ['Richiesta', 'Confermata', 'Annullata'], [
  { name: 'Famiglia Rossi', phone: '+39 333 111 2233', date: day(2), time: '20:00', guests: 4, notes: 'Tavolo tranquillo, un seggiolone.', status: 'Confermata' }, { name: 'Paolo Bianchi', phone: '+39 347 222 3344', date: day(3), time: '20:30', guests: 2, notes: 'Anniversario.', status: 'Richiesta' }, { name: 'Chiara Conti', phone: '+39 366 333 4455', date: day(5), time: '13:00', guests: 6, notes: '', status: 'Richiesta' }, { name: 'Studio Ferri', phone: '+39 02 555 6677', date: day(-3), time: '21:00', guests: 8, notes: 'Cena aziendale.', status: 'Annullata' },
]);
const geo = JSON.stringify({ type: 'Point', coordinates: [9.1319, 45.3316] });
set('Venue', 'name', null, [], [
  { name: 'Il Navigliaccio · Sala principale', address: 'Via Giuseppe Garibaldi 5, 20082 Binasco (MI)', phone: '02 9009 6162', website: 'https://www.ilnavigliaccio.com', hours: 'Mar–Dom 12:30–14:30, 19:30–23:00 · Lunedì chiuso', priceRange: '40–50 € a persona', rating: 4.6, reviewCount: 390, geometry: geo, photo: url(food[4]) },
  { name: 'Il Navigliaccio · Dehors estivo', address: 'Via Giuseppe Garibaldi 5, 20082 Binasco (MI)', phone: '02 9009 6162', website: 'https://www.ilnavigliaccio.com', hours: 'Giu–Set, sere 19:30–23:00', priceRange: '40–50 € a persona', rating: 4.6, reviewCount: 390, geometry: JSON.stringify({ type: 'Point', coordinates: [9.1322, 45.3314] }), photo: url(food[11]) },
]);
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
