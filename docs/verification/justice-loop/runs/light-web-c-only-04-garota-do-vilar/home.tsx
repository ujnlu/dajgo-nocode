// Hand-authored landing for the `home` View. The generic ViewRenderer draws FotoGaleria as a
// list; the request asks for a one-page restaurant site (hero, story, differentials, Friday
// special, self-service, gallery, testimonials, contact with map, footer, floating WhatsApp).
// Records still come from the contract: the gallery reads FotoGaleria and the testimonials
// read Depoimento, both through the same hooks the generated pages use, so the editor's
// changes in "Gerir galeria" / "Gerir depoimentos" show up here.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { entityFields, useRecords } from '@/business/records';
import type { DomainRecord } from '@/business/types';
import { pick } from '@/components/structures/copy';
import { FieldValue } from '@/components/structures/field-render';
import { RecordThumb } from '@/components/structures/record-image';
import {
  ELEVATION_ON_HOVER, LANDING_BAND, PRIMARY_ACTION, SECONDARY_ACTION, SURFACE,
} from '@/components/structures/design-system';

const PHONE_DISPLAY = '(21) 97995-4701';
const WHATSAPP_URL = 'https://wa.me/5521979954701';
const ADDRESS = 'Av. Automóvel Clube, 1263, Vilar dos Teles, São João de Meriti – RJ, CEP 25565-171';
const MAPS_QUERY = encodeURIComponent('Av. Automóvel Clube, 1263, Vilar dos Teles, São João de Meriti - RJ, 25565-171');
const MAPS_EMBED = `https://www.google.com/maps?q=${MAPS_QUERY}&output=embed`;
const MAPS_DIRECTIONS = `https://www.google.com/maps/dir/?api=1&destination=${MAPS_QUERY}`;
const unsplash = (id: string, w = 1600) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=75`;
const HERO_PHOTO = unsplash('photo-1504674900247-0877df9cc836', 2000);
const KITCHEN_PHOTO = unsplash('photo-1556910103-1c02745aae4d', 1200);
const FEIJOADA_PHOTO = unsplash('photo-1529042410759-befb1204b468', 1600);

const COPY = {
  brand: { 'pt-BR': 'Garota do Vilar', en: 'Garota do Vilar' },
  logoAlt: { 'pt-BR': 'Logo do Garota do Vilar', en: 'Garota do Vilar logo' },
  heroSubtitle: { 'pt-BR': 'O verdadeiro sabor da comida caseira.', en: 'The true taste of home cooking.' },
  heroText: {
    'pt-BR': 'Todos os dias servimos refeições preparadas com ingredientes selecionados, tempero caseiro e aquele sabor que lembra almoço em família.',
    en: 'Every day we serve meals made with selected ingredients, home seasoning and the flavour that recalls a family lunch.',
  },
  heroAlt: { 'pt-BR': 'Mesa farta com arroz, feijão, carnes e saladas', en: 'Table laid with rice, beans, meats and salads' },
  seeMenu: { 'pt-BR': 'Ver Cardápio', en: 'See the menu' },
  directions: { 'pt-BR': 'Como Chegar', en: 'How to get here' },
  storyTitle: { 'pt-BR': 'Nossa História', en: 'Our story' },
  storyLead: {
    'pt-BR': 'O Garota do Vilar nasceu da paixão pela boa comida e pelo jeito simples de receber bem.',
    en: 'Garota do Vilar was born from a passion for good food and a simple way of welcoming people.',
  },
  storyText: {
    'pt-BR': 'Começamos com poucas mesas e uma cozinha pequena em Vilar dos Teles, servindo o almoço do jeito que se faz em casa: panela no fogo cedo, tempero feito na hora e comida sempre quente na hora de servir. A vizinhança adotou a casa, e hoje o Garota do Vilar é ponto de encontro de quem trabalha, estuda e mora no bairro.',
    en: 'We started with a few tables and a small kitchen in Vilar dos Teles, serving lunch the way it is made at home: pots on the stove early, seasoning done on the spot and food always hot when served. The neighbourhood adopted the house, and today Garota do Vilar is where people who work, study and live nearby meet.',
  },
  storyAlt: { 'pt-BR': 'Cozinha do restaurante durante o preparo do almoço', en: 'Restaurant kitchen while lunch is prepared' },
  diffTitle: { 'pt-BR': 'Diferenciais', en: 'What sets us apart' },
  diffLead: { 'pt-BR': 'Seis motivos para almoçar aqui todo dia.', en: 'Six reasons to have lunch here every day.' },
  specialTitle: { 'pt-BR': 'Especial', en: 'Special' },
  specialHeading: { 'pt-BR': 'Feijoada de sexta-feira', en: 'Friday feijoada' },
  specialText: {
    'pt-BR': 'Nossa tradicional feijoada já virou tradição no bairro. Preparada lentamente, com ingredientes selecionados e aquele sabor inesquecível que faz muitos clientes esperarem a semana inteira pela sexta-feira.',
    en: 'Our traditional feijoada has become a neighbourhood tradition. Slowly prepared, with selected ingredients and that unforgettable flavour that makes many customers wait all week for Friday.',
  },
  specialStamp: { 'pt-BR': 'Especial de Sexta-feira', en: 'Friday special' },
  specialAlt: { 'pt-BR': 'Feijoada fumegante com laranja, couve e torresmo', en: 'Steaming feijoada with orange, greens and crackling' },
  selfTitle: { 'pt-BR': 'Self-Service', en: 'Self-service' },
  selfHeading: { 'pt-BR': 'Sirva-se à vontade.', en: 'Help yourself.' },
  selfText: {
    'pt-BR': 'Nosso sistema é self-service sem balança. Você monta seu prato do jeito que preferir e paga um valor único. Mais praticidade. Mais liberdade. Mais sabor.',
    en: 'Our system is self-service without scales. You build your plate the way you prefer and pay a single price. More practical. More freedom. More flavour.',
  },
  ctaLunch: { 'pt-BR': 'Venha almoçar conosco', en: 'Come have lunch with us' },
  ctaWhatsApp: { 'pt-BR': 'Peça informações pelo WhatsApp', en: 'Ask for information on WhatsApp' },
  galleryTitle: { 'pt-BR': 'Galeria', en: 'Gallery' },
  galleryLead: { 'pt-BR': 'Um pouco do que sai da nossa cozinha todos os dias.', en: 'A little of what leaves our kitchen every day.' },
  galleryEmpty: { 'pt-BR': 'As fotos da galeria ainda estão sendo publicadas.', en: 'Gallery photos are still being published.' },
  galleryAll: { 'pt-BR': 'Ver toda a galeria', en: 'See the whole gallery' },
  testimonialsTitle: { 'pt-BR': 'Depoimentos', en: 'Testimonials' },
  testimonialsLead: { 'pt-BR': 'O que quem almoça aqui costuma dizer.', en: 'What our lunch regulars usually say.' },
  testimonialsEmpty: { 'pt-BR': 'Os depoimentos ainda estão sendo publicados.', en: 'Testimonials are still being published.' },
  stars: { 'pt-BR': 'estrelas', en: 'stars' },
  infoTitle: { 'pt-BR': 'Informações', en: 'Information' },
  infoLead: { 'pt-BR': 'Estamos na Avenida Automóvel Clube, em Vilar dos Teles.', en: 'We are on Avenida Automóvel Clube, in Vilar dos Teles.' },
  addressLabel: { 'pt-BR': 'Endereço', en: 'Address' },
  phoneLabel: { 'pt-BR': 'Telefone', en: 'Phone' },
  hoursLabel: { 'pt-BR': 'Horário', en: 'Hours' },
  hoursText: { 'pt-BR': 'Almoço todos os dias, das 11h às 15h.', en: 'Lunch every day, 11am to 3pm.' },
  openWhatsApp: { 'pt-BR': 'Falar pelo WhatsApp', en: 'Talk on WhatsApp' },
  mapTitle: { 'pt-BR': 'Mapa com a localização do Garota do Vilar', en: 'Map with the location of Garota do Vilar' },
  footerText: { 'pt-BR': 'Comida caseira feita com carinho, sabor e tradição.', en: 'Home cooking made with care, flavour and tradition.' },
  quickLinks: { 'pt-BR': 'Links rápidos', en: 'Quick links' },
  contact: { 'pt-BR': 'Contato', en: 'Contact' },
  mapLink: { 'pt-BR': 'Ver no mapa', en: 'See on the map' },
  rights: { 'pt-BR': 'Todos os direitos reservados.', en: 'All rights reserved.' },
  floatLabel: { 'pt-BR': 'Abrir conversa no WhatsApp', en: 'Open a WhatsApp conversation' },
  navHome: { 'pt-BR': 'Início', en: 'Home' },
  navStory: { 'pt-BR': 'Nossa História', en: 'Our story' },
  navSpecial: { 'pt-BR': 'Especial', en: 'Special' },
  navGallery: { 'pt-BR': 'Galeria', en: 'Gallery' },
  navTestimonials: { 'pt-BR': 'Depoimentos', en: 'Testimonials' },
  navInfo: { 'pt-BR': 'Informações', en: 'Information' },
  navContact: { 'pt-BR': 'Peça informações', en: 'Ask for information' },
} as const;

const DIFFERENTIALS = [
  { icon: '🍛', title: { 'pt-BR': 'Comida Caseira', en: 'Home cooking' }, text: { 'pt-BR': 'Receitas tradicionais, feitas frescas todos os dias.', en: 'Traditional recipes, made fresh every day.' } },
  { icon: '🥗', title: { 'pt-BR': 'Ingredientes Frescos', en: 'Fresh ingredients' }, text: { 'pt-BR': 'Ingredientes selecionados diariamente.', en: 'Ingredients selected daily.' } },
  { icon: '❤️', title: { 'pt-BR': 'Atendimento Humanizado', en: 'Warm service' }, text: { 'pt-BR': 'Recebemos cada cliente como família.', en: 'We welcome every guest like family.' } },
  { icon: '🍽', title: { 'pt-BR': 'Self-Service', en: 'Self-service' }, text: { 'pt-BR': 'Sirva-se à vontade, sem balança e com preço único.', en: 'Help yourself, no scales and a single price.' } },
  { icon: '🔥', title: { 'pt-BR': 'Comida Sempre Quente', en: 'Always hot' }, text: { 'pt-BR': 'Reposição contínua durante todo o horário de almoço.', en: 'Continuous replenishment through the whole lunch service.' } },
  { icon: '🏆', title: { 'pt-BR': 'Qualidade', en: 'Quality' }, text: { 'pt-BR': 'Um sabor que conquista a fidelidade dos clientes.', en: 'A flavour that earns our customers’ loyalty.' } },
] as const;

const SECTION_LINKS = [
  { href: '#inicio', label: COPY.navHome },
  { href: '#historia', label: COPY.navStory },
  { href: '#especial', label: COPY.navSpecial },
  { href: '#galeria', label: COPY.navGallery },
  { href: '#depoimentos', label: COPY.navTestimonials },
  { href: '#informacoes', label: COPY.navInfo },
] as const;

const GOLD = '#b8892e';
// The ink behind the hero photo. Declared as a colour, not left to the gradient alone:
// white type over a photo measures against whatever background *colour* is computed, and
// with none the cream page token wins and reads as 1.07:1 while the reader sees white on
// near-black. The photo covers it; the value is what the overlay resolves to.
const HERO_INK = '#1b120d';
// Two golds, because one cannot be both. `GOLD` is the stamp and the star fill — a
// decorative surface where the value carries the brand. Small type in that same value
// measures 2.94:1 on the cream page and 2.42:1 on the green band, under AA either way, so
// the kickers take a darkened version (4.99:1) and the green band a lightened one (5.03:1).
const GOLD_TEXT = '#8a6420';
const GOLD_ON_INK = '#e8cf9a';
const GREEN = '#2f5d3a';
const DISPLAY_FONT = { fontFamily: 'var(--business-font-display, "Playfair Display", Georgia, serif)' } as const;

// Fade-in on first scroll into view. Reduced-motion users get the final state at once.
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setShown(true); return undefined; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting)) { setShown(true); observer.disconnect(); }
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      data-revealed={shown ? 'true' : 'false'}
      style={{ transitionDelay: `${delay}ms` }}
      className={`transition-all duration-700 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${shown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'} ${className}`}
    >
      {children}
    </div>
  );
}

function BrandLogo({ size = 64, light = false }: { size?: number; light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3" aria-label={pick(COPY.logoAlt)} role="img">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="30" fill="var(--primary)" />
        <circle cx="32" cy="32" r="26" fill="none" stroke={GOLD} strokeWidth="1.5" />
        <path d="M22 18v12a5 5 0 0 0 10 0V18M27 18v28" stroke="#fff6ea" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        <path d="M40 18c-3 3-4 8-4 13 0 3 2 5 4 5v10" stroke="#fff6ea" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      </svg>
      <span className={`flex flex-col leading-tight ${light ? 'text-white' : ''}`} style={DISPLAY_FONT}>
        <span className="text-lg font-semibold">{pick(COPY.brand)}</span>
        <span className={`text-[0.7rem] uppercase tracking-[0.2em] ${light ? 'text-white/80' : 'text-muted-foreground'}`}>Comida caseira</span>
      </span>
    </span>
  );
}

function WhatsAppIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="currentColor">
      <path d="M16 3C9 3 3.3 8.6 3.3 15.6c0 2.4.7 4.7 1.9 6.7L3 29l6.9-2.1a12.8 12.8 0 0 0 6.1 1.5c7 0 12.7-5.6 12.7-12.6S23 3 16 3zm0 23a10.6 10.6 0 0 1-5.5-1.5l-.4-.2-4.1 1.2 1.3-3.9-.3-.4a10.3 10.3 0 0 1-1.7-5.6C5.3 9.8 10.1 5.1 16 5.1s10.7 4.7 10.7 10.5S21.9 26 16 26zm5.8-7.8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.6-.9-.8-1.6-1.8-1.8-2.1-.2-.3 0-.5.1-.6l.5-.6.3-.5c.1-.2 0-.4 0-.6l-1-2.3c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.1 1.1-1.1 2.7s1.2 3.1 1.3 3.3c.2.2 2.3 3.5 5.6 4.9 2.8 1.1 3.3.9 3.9.8.6-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4z" />
    </svg>
  );
}

function SectionHeading({ kicker, title, lead }: { kicker?: string; title: string; lead?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      {kicker ? <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em]" style={{ color: GOLD_TEXT }}>{kicker}</p> : null}
      <h2 className="text-3xl font-semibold sm:text-4xl" style={DISPLAY_FONT}>{title}</h2>
      {lead ? <p className="mt-3 text-base text-muted-foreground sm:text-lg">{lead}</p> : null}
    </div>
  );
}

function Stars({ count }: { count: number }) {
  const filled = Math.max(0, Math.min(5, Math.round(count)));
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${filled} ${pick(COPY.stars)}`}>
      {Array.from({ length: 5 }, (_, index) => (
        <span key={index} aria-hidden="true" className={index < filled ? '' : 'opacity-25'} style={{ color: GOLD }}>★</span>
      ))}
    </span>
  );
}

function Gallery() {
  const fields = entityFields('FotoGaleria');
  const fotoField = fields.find(field => field.name === 'foto') ?? null;
  const tituloField = fields.find(field => field.name === 'titulo') ?? null;
  const temaField = fields.find(field => field.name === 'tema') ?? null;
  const { data, isLoading } = useRecords('FotoGaleria');
  const records: readonly DomainRecord[] = data ?? [];
  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true">
        {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[4/3] animate-pulse rounded-2xl bg-muted" />)}
      </div>
    );
  }
  if (records.length === 0) {
    return <p data-empty-state="FotoGaleria" className="text-center text-muted-foreground">{pick(COPY.galleryEmpty)}</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4" data-record-list="FotoGaleria">
      {records.map((record, index) => (
        <li key={record.id} data-record-id={record.id}>
          <Reveal delay={Math.min(index, 7) * 60}>
            <figure className={`group relative overflow-hidden rounded-2xl bg-muted ${ELEVATION_ON_HOVER}`}>
              <div data-field-name="foto" className="aspect-[4/3] transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none">
                <RecordThumb value={record.foto} className="h-full w-full object-cover" label={String(record.titulo ?? '')} />
              </div>
              <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 text-white">
                <span data-field-name="titulo" className="block text-sm font-semibold">
                  {tituloField ? <FieldValue field={tituloField} value={record.titulo} /> : String(record.titulo ?? '')}
                </span>
                <span data-field-name="tema" className="block text-xs text-white/80">
                  {temaField ? <FieldValue field={temaField} value={record.tema} /> : String(record.tema ?? '')}
                </span>
              </figcaption>
              {fotoField ? null : null}
            </figure>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

function Testimonials() {
  const fields = entityFields('Depoimento');
  const textoField = fields.find(field => field.name === 'texto') ?? null;
  const clienteField = fields.find(field => field.name === 'cliente') ?? null;
  const { data, isLoading } = useRecords('Depoimento');
  const records = useMemo(() => {
    const rows: readonly DomainRecord[] = data ?? [];
    return [...rows]
      .sort((a, b) => (Number(b.estrelas ?? 0) - Number(a.estrelas ?? 0)) || (a.createdAt - b.createdAt))
      .slice(0, 4);
  }, [data]);
  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2" aria-busy="true">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-40 animate-pulse rounded-2xl bg-muted" />)}
      </div>
    );
  }
  if (records.length === 0) {
    return <p data-empty-state="Depoimento" className="text-center text-muted-foreground">{pick(COPY.testimonialsEmpty)}</p>;
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-record-list="Depoimento">
      {records.map((record, index) => (
        <li key={record.id} data-record-id={record.id}>
          <Reveal delay={index * 90} className="h-full">
            <blockquote className={`flex h-full flex-col gap-3 ${SURFACE} p-5 ${ELEVATION_ON_HOVER} hover:-translate-y-0.5 transition-transform motion-reduce:transform-none`}>
              <Stars count={Number(record.estrelas ?? 5)} />
              <p data-field-name="texto" className="text-base leading-relaxed" style={DISPLAY_FONT}>
                “{textoField ? <FieldValue field={textoField} value={record.texto} /> : String(record.texto ?? '')}”
              </p>
              <footer data-field-name="cliente" className="mt-auto text-sm font-semibold text-muted-foreground">
                — {clienteField ? <FieldValue field={clienteField} value={record.cliente} /> : String(record.cliente ?? '')}
              </footer>
            </blockquote>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

import { navigationRolesFor, ReadGate, useActor, viewReachableBy } from '@/business';
import { viewById } from '@/contract';
function HomeViewBody() {
  // The credentials button is pinned bottom-end too, but only for an actor that may manage
  // them — `actor.signedIn` alone is true for the anonymous visitor as well (it defaults to
  // true before the actor query answers), and raising the float on that read put it on top
  // of the hero's own「Como Chegar」on a 390px viewport. The condition here is the one that
  // actually renders the other button.
  const { signedIn, security } = useActor();
  const sharesTheCorner = signedIn && security.canManageCredentials;
  return (
    <div className="bg-background text-foreground" data-landing="garota-do-vilar" style={{ fontFamily: 'var(--business-font-body, Nunito, "Segoe UI", sans-serif)' }}>
      {/* Hero */}
      <section id="inicio" style={{ backgroundColor: HERO_INK }} className="relative flex min-h-[calc(100svh-4rem)] items-center overflow-hidden">
        <img src={HERO_PHOTO} alt={pick(COPY.heroAlt)} className="absolute inset-0 h-full w-full object-cover" loading="eager" fetchPriority="high" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/50 to-black/70" aria-hidden="true" />
        <div className={`${LANDING_BAND} relative w-full pt-20 pb-40 text-center text-white sm:pb-24`}>
          <Reveal>
            <div className="mb-8 flex justify-center"><BrandLogo size={88} light /></div>
            <h1 className="text-5xl font-bold leading-tight drop-shadow-md sm:text-6xl lg:text-7xl" style={DISPLAY_FONT}>{pick(COPY.brand)}</h1>
            <p className="mx-auto mt-4 max-w-2xl text-xl font-medium text-white/95 sm:text-2xl" style={DISPLAY_FONT}>{pick(COPY.heroSubtitle)}</p>
            <p className="mx-auto mt-4 max-w-2xl text-base text-white/85 sm:text-lg">{pick(COPY.heroText)}</p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <a href="#galeria" className={`${PRIMARY_ACTION} min-h-12 rounded-full px-6 text-base shadow-lg hover:-translate-y-0.5 transition-transform motion-reduce:transform-none`}>{pick(COPY.seeMenu)}</a>
              <a href={MAPS_DIRECTIONS} target="_blank" rel="noopener noreferrer" className={`${SECONDARY_ACTION} min-h-12 rounded-full border-white/70 bg-white/10 px-6 text-base text-white backdrop-blur hover:bg-white hover:text-foreground hover:-translate-y-0.5 transition-transform motion-reduce:transform-none`}>{pick(COPY.directions)}</a>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Nossa História */}
      <section id="historia" className={`${LANDING_BAND} grid items-center gap-10 py-20 sm:py-24 lg:grid-cols-2`}>
        <Reveal>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em]" style={{ color: GOLD_TEXT }}>{pick(COPY.storyTitle)}</p>
          <h2 className="text-3xl font-semibold sm:text-4xl" style={DISPLAY_FONT}>{pick(COPY.storyLead)}</h2>
          <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">{pick(COPY.storyText)}</p>
          <a href="#informacoes" className={`${SECONDARY_ACTION} mt-8 rounded-full px-6`}>{pick(COPY.ctaLunch)}</a>
        </Reveal>
        <Reveal delay={120}>
          <figure className={`overflow-hidden rounded-3xl ${ELEVATION_ON_HOVER}`}>
            <img src={KITCHEN_PHOTO} alt={pick(COPY.storyAlt)} className="aspect-[4/3] w-full object-cover transition-transform duration-700 hover:scale-[1.03] motion-reduce:transition-none" loading="lazy" />
          </figure>
        </Reveal>
      </section>

      {/* Diferenciais */}
      <section id="diferenciais" className="bg-muted/40 py-20 sm:py-24">
        <div className={LANDING_BAND}>
          <Reveal><SectionHeading title={pick(COPY.diffTitle)} lead={pick(COPY.diffLead)} /></Reveal>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {DIFFERENTIALS.map((item, index) => (
              <li key={item.icon}>
                <Reveal delay={index * 70} className="h-full">
                  <article className={`flex h-full flex-col gap-3 ${SURFACE} p-6 ${ELEVATION_ON_HOVER} hover:-translate-y-1 transition-transform motion-reduce:transform-none`}>
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-2xl" aria-hidden="true">{item.icon}</span>
                    <h3 className="text-xl font-semibold" style={DISPLAY_FONT}>{pick(item.title)}</h3>
                    <p className="text-muted-foreground">{pick(item.text)}</p>
                  </article>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Especial de sexta */}
      <section id="especial" className={`${LANDING_BAND} grid items-center gap-10 py-20 sm:py-24 lg:grid-cols-2`}>
        <Reveal className="order-2 lg:order-1">
          <figure className="relative overflow-hidden rounded-3xl">
            <img src={FEIJOADA_PHOTO} alt={pick(COPY.specialAlt)} className="aspect-[4/3] w-full object-cover" loading="lazy" />
            <span
              className="absolute right-4 top-4 flex h-28 w-28 rotate-[-8deg] items-center justify-center rounded-full border-4 border-dashed border-white/80 p-3 text-center text-sm font-bold uppercase leading-tight text-white shadow-lg sm:h-32 sm:w-32"
              style={{ background: GOLD_TEXT, ...DISPLAY_FONT }}
            >
              {pick(COPY.specialStamp)}
            </span>
          </figure>
        </Reveal>
        <Reveal delay={120} className="order-1 lg:order-2">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em]" style={{ color: GOLD_TEXT }}>{pick(COPY.specialTitle)}</p>
          <h2 className="text-3xl font-semibold sm:text-4xl" style={DISPLAY_FONT}>{pick(COPY.specialHeading)}</h2>
          <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">{pick(COPY.specialText)}</p>
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={`${SECONDARY_ACTION} mt-8 rounded-full px-6`}>
            <WhatsAppIcon className="h-5 w-5" />
            {pick(COPY.ctaWhatsApp)}
          </a>
        </Reveal>
      </section>

      {/* Self-service */}
      <section id="self-service" className="py-20 text-white sm:py-24" style={{ background: GREEN }}>
        <div className={`${LANDING_BAND} text-center`}>
          <Reveal>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em]" style={{ color: GOLD_ON_INK }}>{pick(COPY.selfTitle)}</p>
            <h2 className="text-4xl font-semibold sm:text-5xl" style={DISPLAY_FONT}>{pick(COPY.selfHeading)}</h2>
            <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-white/90">{pick(COPY.selfText)}</p>
            <a href="#informacoes" className={`${SECONDARY_ACTION} mt-8 rounded-full border-white/70 bg-white/10 px-6 text-base text-white backdrop-blur hover:bg-white hover:text-foreground`}>{pick(COPY.ctaLunch)}</a>
          </Reveal>
        </div>
      </section>

      {/* Galeria */}
      <section id="galeria" className={`${LANDING_BAND} py-20 sm:py-24`}>
        <Reveal><SectionHeading title={pick(COPY.galleryTitle)} lead={pick(COPY.galleryLead)} /></Reveal>
        <div className="mt-12"><Gallery /></div>
        <div className="mt-8 text-center">
          <a href="/galeria" className={`${SECONDARY_ACTION} rounded-full px-6`}>{pick(COPY.galleryAll)}</a>
        </div>
      </section>

      {/* Depoimentos */}
      <section id="depoimentos" className="bg-muted/40 py-20 sm:py-24">
        <div className={LANDING_BAND}>
          <Reveal><SectionHeading title={pick(COPY.testimonialsTitle)} lead={pick(COPY.testimonialsLead)} /></Reveal>
          <div className="mt-12"><Testimonials /></div>
        </div>
      </section>

      {/* Informações */}
      <section id="informacoes" className={`${LANDING_BAND} py-20 sm:py-24`}>
        <Reveal><SectionHeading title={pick(COPY.infoTitle)} lead={pick(COPY.infoLead)} /></Reveal>
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          <Reveal>
            <address className={`not-italic ${SURFACE} p-6 sm:p-8`}>
              <dl className="space-y-5">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pick(COPY.addressLabel)}</dt>
                  <dd className="mt-1 text-lg">{ADDRESS}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pick(COPY.phoneLabel)}</dt>
                  <dd className="mt-1 text-lg"><a href="tel:+5521979954701" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{PHONE_DISPLAY}</a></dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pick(COPY.hoursLabel)}</dt>
                  <dd className="mt-1 text-lg">{pick(COPY.hoursText)}</dd>
                </div>
              </dl>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={`${PRIMARY_ACTION} rounded-full px-6`}>
                  <WhatsAppIcon className="h-5 w-5" />
                  {pick(COPY.openWhatsApp)}
                </a>
                <a href={MAPS_DIRECTIONS} target="_blank" rel="noopener noreferrer" className={`${SECONDARY_ACTION} rounded-full px-6`}>{pick(COPY.directions)}</a>
              </div>
            </address>
          </Reveal>
          <Reveal delay={120}>
            <div className="overflow-hidden rounded-3xl border bg-muted">
              <iframe title={pick(COPY.mapTitle)} src={MAPS_EMBED} className="h-80 w-full lg:h-full lg:min-h-[22rem]" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
            </div>
          </Reveal>
        </div>
      </section>

      {/* Rodapé */}
      <footer className="border-t bg-card">
        <div className={`${LANDING_BAND} grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4`}>
          <div className="sm:col-span-2 lg:col-span-1">
            <BrandLogo size={56} />
            <p className="mt-4 text-muted-foreground">{pick(COPY.footerText)}</p>
          </div>
          <nav aria-label={pick(COPY.quickLinks)}>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pick(COPY.quickLinks)}</h3>
            <ul className="mt-4 space-y-2">
              {SECTION_LINKS.map(link => (
                <li key={link.href}><a href={link.href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{pick(link.label)}</a></li>
              ))}
              <li><a href="/contato" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{pick(COPY.navContact)}</a></li>
            </ul>
          </nav>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pick(COPY.contact)}</h3>
            <ul className="mt-4 space-y-2">
              <li><a href="tel:+5521979954701" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{PHONE_DISPLAY}</a></li>
              <li className="text-muted-foreground">{ADDRESS}</li>
              <li><a href={MAPS_DIRECTIONS} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{pick(COPY.mapLink)}</a></li>
              <li>
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                  <WhatsAppIcon className="h-4 w-4" />WhatsApp
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pick(COPY.navInfo)}</h3>
            <div className="mt-4 overflow-hidden rounded-2xl border">
              <iframe title={pick(COPY.mapTitle)} src={MAPS_EMBED} className="h-40 w-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
            </div>
          </div>
        </div>
        <div className="border-t">
          <p className={`${LANDING_BAND} py-5 text-center text-sm text-muted-foreground`}>© {new Date().getFullYear()} {pick(COPY.brand)}. {pick(COPY.rights)}</p>
        </div>
      </footer>

      {/* Botão flutuante do WhatsApp */}
      <a
        href={WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={pick(COPY.floatLabel)}
        data-whatsapp-float="true"
        className={`fixed ${sharesTheCorner ? 'bottom-20' : 'bottom-5'} right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl transition-transform hover:scale-110 motion-reduce:transform-none`}
        style={{ background: '#25D366' }}
      >
        <WhatsAppIcon className="h-7 w-7" />
      </a>
    </div>
  );
}


// Added by `nocode guard-pages`: the two gates a page outside `ViewRenderer` drops.
// `capabilities.unguarded` reports their absence; `references/changing-generated-code.md`
// is the argument for them.
export default function HomeView() {
  const view = viewById('home');
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy('home', role, navigationRolesFor('home'), visibleViewIds)) {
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
      <HomeViewBody />
    </ReadGate>
  );
}
