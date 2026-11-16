import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j26/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const S = (number, name, audience, tagline, description, duration) => ({ number, name, audience, tagline, description, calendlyUrl: `https://calendly.com/CALENDLY_LINK_${number}`, phone: 'PHONE_PLACEHOLDER', duration });
const records = [
  S(1, 'Consulenza IBCLC per l\'allattamento', 'Bambino', 'Per i primi 18 mesi: allattamento, biberon, coliche e piccoli dubbi quotidiani.', 'Una consulente IBCLC ti accompagna con calma: osserviamo insieme la poppata, il ritmo del bambino e i suoi segnali, e troviamo la soluzione più serena per voi due.', '60 minuti'),
  S(2, 'Sonno e allattamento dai 18 mesi', 'Bambino', 'Notti più tranquille e uno svezzamento dolce tra i 18 mesi e i 5 anni.', 'Costruiamo insieme una routine del sonno rispettosa e, se lo desideri, un percorso graduale di distacco dal seno, senza forzature.', '60 minuti'),
  S(3, 'Consulenza psicologica perinatale', 'Genitore', 'Uno spazio per te: in gravidanza, dopo il parto e in ogni fase della genitorialità.', 'Un colloquio riservato con una psicologa perinatale per dare voce a emozioni, paure e stanchezza. Nessun giudizio: solo ascolto e strumenti concreti.', '50 minuti'),
  S(4, 'Neurodivergenza: valutazione e sostegno', 'Bambino', 'Per bambini con caratteristiche neurodivergenti e per chi li accompagna.', 'Valutiamo insieme le caratteristiche del bambino e costruiamo strategie su misura per casa e scuola, con un linguaggio semplice e rispettoso.', '75 minuti'),
  S(5, 'Emozioni e comportamento del bambino', 'Bambino', 'Capricci, rabbia, paure: capire cosa dice il comportamento e come rispondere.', 'Un percorso breve per leggere le emozioni del bambino e trovare risposte che regolano invece di scontrarsi, con esercizi da fare a casa.', '50 minuti'),
  S(6, 'Difficoltà scolastiche dai 6 anni', 'Bambino', 'Compiti, attenzione, fatica a scuola: un sostegno che parte dal bambino.', 'Osserviamo come il bambino apprende e costruiamo con la famiglia e la scuola un piano realistico, senza etichette premature.', '60 minuti'),
  S(7, 'Hypnobirthing: preparazione al parto', 'Gravidanza', 'Respiro, rilassamento e fiducia per il giorno della nascita.', 'Un percorso di preparazione al parto basato sull\'hypnobirthing: tecniche di respirazione e rilassamento per arrivare alla nascita con serenità.', '90 minuti'),
  S(8, 'Consulenza familiare e di coppia', 'Famiglia', 'Quando in famiglia non ci si capisce sull\'educazione o sui ritmi.', 'Uno spazio per la coppia e la famiglia: ritrovare un linguaggio comune sull\'educazione e alleggerire le tensioni quotidiane.', '75 minuti'),
];
Object.assign(E('Service'), { identityField: 'name', stateField: null, expectedStates: [], mode: 'initial-data', records });
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', records.length);
