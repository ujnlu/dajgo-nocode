import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j24/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, records) => Object.assign(E(n), { identityField, stateField: null, expectedStates: [], mode: 'initial-data', records });
const url = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=60`;
const food = ['photo-1546833999-b9f581a1996d', 'photo-1558030006-450675393462', 'photo-1600891964092-4316c288032e', 'photo-1544025162-d76694265947', 'photo-1551183053-bf91a1d81141', 'photo-1567620905732-2d1ec7ab7445', 'photo-1504674900247-0877df9cc836', 'photo-1414235077428-338989a2e8c0', 'photo-1510812431401-41d2bd2722f3', 'photo-1470337458703-46ad1756a187', 'photo-1555396273-367ea4eb4db5', 'photo-1552566626-52f8b828add9', 'photo-1517248135467-4c7edcad34c4', 'photo-1559339352-11d035aa65de', 'photo-1578474846511-04ba529f0b88', 'photo-1490474418585-ba9bad8fd0ea', 'photo-1565299624946-b28f40a0ae38', 'photo-1512621776951-a57141f2eefd', 'photo-1476224203421-9ac39bcb3327', 'photo-1498837167922-ddd27525d352'];
set('Dish', 'name', [
  ['Feijoada completa', 'Feijoada', 'Feijão preto, carnes selecionadas, couve, farofa e laranja. Às sextas.', false], ['Churrasco na brasa', 'Churrasco', 'Cortes bovinos e linguiça, assados na hora.', true], ['Frango assado', 'Carnes', 'Frango dourado, temperado com ervas.', true], ['Bife acebolado', 'Carnes', 'Bife macio com cebolas douradas.', true],
  ['Carne de panela', 'Carnes', 'Cozida lentamente, no ponto.', true], ['Peixe grelhado', 'Peixe', 'Filé de peixe grelhado com limão.', true], ['Macarrão ao molho', 'Massas', 'Macarrão com molho de tomate caseiro.', true], ['Saladas frescas', 'Saladas', 'Folhas, tomate, cenoura e beterraba do dia.', true],
  ['Arroz e feijão', 'Acompanhamentos', 'A base de todo almoço em família.', true], ['Farofa da casa', 'Acompanhamentos', 'Farofa crocante com bacon.', true], ['Sobremesas do dia', 'Sobremesas', 'Pudim, doce de leite e frutas.', true], ['Suco natural', 'Bebidas', 'Laranja, maracujá, abacaxi com hortelã.', true],
].map(([name, category, description, daily], i) => ({ name, category, description, daily, photo: url(food[i % food.length]) })));
set('Special', 'title', [
  { title: 'Feijoada de sexta-feira', badge: 'Especial de Sexta-feira', weekday: 'Sexta-feira', text: 'Nossa tradicional feijoada já virou tradição no bairro. Preparada lentamente, com ingredientes selecionados e aquele sabor inesquecível que faz muitos clientes esperarem a semana inteira pela sexta-feira.', photo: url(food[0]) },
  { title: 'Churrasco de sábado', badge: 'Especial de Sábado', weekday: 'Sábado', text: 'Aos sábados, cortes selecionados na brasa o dia inteiro, com farofa, vinagrete e pão de alho.', photo: url(food[1]) },
]);
set('Differential', 'title', [
  { title: 'Comida Caseira', icon: '🍛', description: 'Receitas tradicionais, preparadas fresquinhas todos os dias.' }, { title: 'Ingredientes Frescos', icon: '🥗', description: 'Seleção diária de ingredientes frescos.' }, { title: 'Atendimento Humanizado', icon: '❤️', description: 'Recebemos cada cliente como família.' },
  { title: 'Self-Service', icon: '🍽', description: 'Sirva-se à vontade, sem balança, com preço único.' }, { title: 'Comida Sempre Quente', icon: '🔥', description: 'Reposição contínua durante todo o horário de atendimento.' }, { title: 'Qualidade', icon: '🏆', description: 'Sabor que conquista e fideliza clientes.' },
]);
set('Section', 'title', [
  { title: 'Nossa História', kind: 'Nossa História', body: 'O Garota do Vilar nasceu da paixão pela boa comida e do desejo de servir, todos os dias, o almoço que lembra a casa da família: panela no fogo desde cedo, tempero caseiro e a mesa farta que reúne o bairro de Vilar dos Teles.', photo: url(food[17]) },
  { title: 'Sirva-se à vontade.', kind: 'Self-Service', body: 'Nosso sistema é self-service sem balança. Você monta seu prato do jeito que preferir e paga um valor único. Mais praticidade. Mais liberdade. Mais sabor.', photo: url(food[14]) },
  { title: 'Venha almoçar conosco', kind: 'Convite', body: 'Peça informações pelo WhatsApp e venha sentir o verdadeiro sabor da comida caseira.', photo: url(food[16]) },
]);
const THEMES = ['Feijoada', 'Churrasco', 'Frango assado', 'Bife acebolado', 'Carne de panela', 'Peixe', 'Macarrão', 'Saladas', 'Arroz', 'Feijão', 'Farofa', 'Sobremesas', 'Suco natural', 'Ambiente', 'Buffet', 'Pratos montados'];
const TITLES = ['Feijoada completa na panela', 'Churrasco saindo da brasa', 'Frango assado dourado', 'Bife acebolado no ponto', 'Carne de panela com batatas', 'Peixe grelhado com limão', 'Macarrão ao molho caseiro', 'Saladas frescas do dia', 'Arroz soltinho', 'Feijão temperado', 'Farofa crocante da casa', 'Pudim e doces da vovó', 'Sucos naturais da fruta', 'Nosso salão', 'Buffet sempre quente', 'Prato montado do almoço'];
set('GalleryPhoto', 'title', THEMES.map((theme, i) => ({ title: TITLES[i], theme, photo: url(food[(i + 2) % food.length]) })));
set('Testimonial', 'author', [
  { author: 'Ana Paula R.', rating: 5, text: 'A melhor comida caseira da região.' }, { author: 'Carlos Eduardo M.', rating: 5, text: 'Temperatura perfeita, comida deliciosa e atendimento excelente.' }, { author: 'Juliana S.', rating: 5, text: 'A feijoada de sexta é simplesmente sensacional.' }, { author: 'Roberto L.', rating: 5, text: 'Ambiente limpo, organizado e comida muito saborosa.' },
]);
set('Venue', 'name', [
  { name: 'Garota do Vilar', address: 'Av. Automóvel Clube, 1263, Vilar dos Teles, São João de Meriti – RJ, CEP 25565-171', phone: '(21) 97995-4701', whatsapp: 'https://wa.me/5521979954701?text=Ol%C3%A1%2C%20quero%20informa%C3%A7%C3%B5es', maps: 'https://www.google.com/maps/search/?api=1&query=Av.+Autom%C3%B3vel+Clube+1263+Vilar+dos+Teles+S%C3%A3o+Jo%C3%A3o+de+Meriti', hours: 'Todos os dias, 11h às 15h', tagline: 'Comida caseira feita com carinho, sabor e tradição.', geometry: JSON.stringify({ type: 'Point', coordinates: [-43.3712, -22.7982] }), photo: url(food[13]) },
  { name: 'Estacionamento e entrada', address: 'Av. Automóvel Clube, 1263 – entrada lateral, Vilar dos Teles', phone: '(21) 97995-4701', whatsapp: 'https://wa.me/5521979954701', maps: 'https://www.google.com/maps/search/?api=1&query=-22.7982,-43.3712', hours: 'Todos os dias, 11h às 15h', tagline: 'Vagas na lateral do restaurante.', geometry: JSON.stringify({ type: 'Point', coordinates: [-43.3716, -22.7985] }), photo: url(food[18]) },
]);
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
