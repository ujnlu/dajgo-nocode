// The visual system a derived pack ships, resolved offline.
//
// A request that matches no catalogue pack gets its palette, type and structure
// from here. There is no model call, no network fetch and no pack lookup: the
// same contract compiles to the same theme on every machine, forever, because a
// rebuild that silently restyles a shipped app is worse than a plain one.
//
// What this keys on is deliberately narrow. Measured across the 416 hand-authored
// packs in `assets/manus-web-dev/IndustryPacks`, audience is the only contract
// field that separates the visual axes at all:
//
//   density   Cramer's V 0.59 against audience (p=0.0002 under a 5000-shuffle
//             permutation test); tob is 215/218 compact, toc splits 92/106.
//   radius    V 0.35; tob is small|sharp almost exclusively (180|36, medium 2,
//             soft 0), toc spreads across all four (123|28|35|12).
//   hue       tob accents are 59% cool (140-280 degrees), toc 29%.
//
// Two things were tried and rejected on the evidence, and are named here so they
// are not re-attempted:
//
//   An industry register inferred from the payload text (a 636-term bilingual
//   lexicon over 21 registers, abstaining when unsure) reaches 60.7% accuracy on
//   the packs it decides -- but predicting warm-vs-cool from (audience, inferred
//   register) scores 59.6% against 64.4% for audience alone. Of the 104 packs the
//   register moves, 42 move toward the truth and 62 away. It makes the answer
//   worse, so the register is not consulted.
//
//   Contract shape (entity count, view count, field count, how many views are
//   tabular) predicts nothing about density once audience is held fixed: within
//   toc every feature scores AUC 0.47-0.52, which is chance. toc's near-even
//   split is an authorial coin-flip, not a property of the contract.

// ---------------------------------------------------------------- measurement

const rgb = hex => {
  const v = Number.parseInt(String(hex).slice(1), 16);
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
};
const channel = c => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = hex => {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
// WCAG 2.1 contrast ratio.
export const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// `color-mix(in srgb, A p%, B)` -- what `compile-theme.mjs` emits for `--muted`,
// `--muted-foreground` and `--secondary` -- and Tailwind's `bg-x/p` are the same
// arithmetic in sRGB. Both appear in the rendered stack, so both are audited with
// this one function.
export const mixColors = (a, p, b) => {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const t = p / 100;
  const ch = (x, y) => Math.round(x * t + y * (1 - t)).toString(16).padStart(2, '0');
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`;
};

const hex2 = n => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export function hslToHex(h, s, l) {
  const H = ((h % 360) + 360) % 360;
  const S = s / 100;
  const L = l / 100;
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const x = c * (1 - Math.abs(((H / 60) % 2) - 1));
  const m = L - c / 2;
  const [r, g, b] = H < 60 ? [c, x, 0] : H < 120 ? [x, c, 0] : H < 180 ? [0, c, x]
    : H < 240 ? [0, x, c] : H < 300 ? [x, 0, c] : [c, 0, x];
  return `#${hex2((r + m) * 255)}${hex2((g + m) * 255)}${hex2((b + m) * 255)}`;
}

// Bisect for the lightness at which `ok` first holds, testing the rounded hex
// rather than the float, so what is returned is what was measured. `hi` is the
// end the predicate is false at; `lo` the end it is true at.
function solveLightness(at, ok, hi, lo, steps = 24) {
  if (ok(at(hi))) return at(hi);
  if (!ok(at(lo))) return null;
  let a = hi;
  let b = lo;
  for (let i = 0; i < steps; i += 1) {
    const mid = (a + b) / 2;
    if (ok(at(mid))) b = mid; else a = mid;
  }
  return at(b);
}

// ---------------------------------------------------------------- seed

// FNV-1a over the contract's own stable identifiers. Not a random draw: the same
// app must resolve to the same theme on every rebuild and every machine.
export function seedOf(parts) {
  let h = 0x811c9dc5;
  for (const ch of parts.filter(Boolean).join(' ')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}
// One salted draw per axis, so adding a font pairing later cannot silently
// repaint every app's accent. The `>>> 0` matters: the xor can go negative and
// `-3 % 15` is `-3` in JavaScript, which indexes `undefined`.
const pick = (arr, seed, salt) => arr[((seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0) % arr.length];

// ---------------------------------------------------------------- hue

// Proportioned to the corpus's own warm/cool split per audience -- tob 9 cool of
// 15 against a measured 59%, toc 4 of 15 against 29% -- but spread evenly inside
// each family rather than clustered on the corpus's mode. 76 of the 198 toc packs
// sit in the single band 0-29 degrees; reproducing that would make two fifths of
// generated consumer apps the same red, which is the sameness this is supposed to
// avoid. The claim being carried is "a toB tool leans cool, a toC product leans
// warm", which the corpus supports; "a toC product is specifically red", which it
// would also support, is a claim about 198 authors' habits, not about the reader.
//
// 60-90 degrees is absent on purpose: yellow cannot reach 4.5:1 against white at
// any saturation that still reads as yellow, so the solve below would drag it to
// an olive-brown that no longer resembles the hue it was picked for.
export const HUE_RAMPS = Object.freeze({
  tob: Object.freeze([146, 160, 174, 184, 196, 208, 222, 236, 252, 4, 16, 28, 38, 50, 344]),
  toc: Object.freeze([158, 186, 204, 226, 132, 288, 302, 320, 336, 352, 4, 14, 24, 34, 44]),
});

// ---------------------------------------------------------------- stated direction

// The one thing above that a request is allowed to overrule.
//
// The header rejects an *inferred* industry register, and that finding stands: guessing
// "this is a coffee roastery, so it should be brown" scored worse than not guessing. It
// is a claim about what an unstated preference probably is. This is the other case --
// the request said which family it wanted, in words, and the resolver never read them.
// Measured on a generated consumer product whose brief opens with 温暖的大地色系: the
// seeded draw landed on hue 226 and shipped a blue-chromed page over brown photographs.
// Nothing in the pipeline disagreed, because nothing in the pipeline had the vocabulary.
//
// Deliberately three families and one axis of intensity, not a colour parser. A brief
// that names a specific hex already has a path (`visual-directives.mjs` writes it
// through), and one that names no family at all must leave every number below exactly
// as it was -- `paletteDirection` returns null far more often than not, and the
// resolver's behaviour on null is bit-identical to having no direction at all.

// Each family is an arc, and the ramp entries inside it are the candidates. Warm is
// reds through yellows plus the true-red tail; cool is the greens through violets. These
// are the reader's families, not the corpus's 140-280 cool split -- that number exists
// to describe how 416 authors distributed themselves, and it files 132 (green) and 302
// (purple) as warm, which is not what anybody means by the word.
//
// The warm tail stops at 345 rather than 330. The ToC ramp carries 336, and 336 solved
// against this file's own saturation is #ad4b72 -- rose. Handing that to a brief which
// asked for 温暖的大地色系 reproduces the exact complaint this whole section exists to
// answer, one family over: a stated direction, and a page that does not look like it.
//
// And `earth` is its own arc, not a shade of warm. Every earth word in the lexicon below
// names browns, clays and ochres -- a band, not a temperature -- so a brief saying 大地色
// that drew hue 4 would be as wrong as one that drew 226, and 4 is inside `warm`. This is
// the same evidence the muted axis already reads; it constrains the hue as well as the
// amount of it, which is what the words actually mean.
const FAMILY_ARCS = Object.freeze({
  warm: Object.freeze([[0, 60], [345, 360]]),
  earth: Object.freeze([[20, 50]]),
  cool: Object.freeze([[150, 280]]),
});

// Full chroma stays 1 so an absent direction multiplies through unchanged.
const FAMILY_CHROMA = Object.freeze({ muted: 0.62, neutral: 0.12 });

// Every pattern requires a colour anchor in the phrase itself. 温暖 on its own is far
// more often about service than about paint -- "温暖的服务", "warm welcome" -- and a
// palette that flipped on those would be the inference this file already rejected,
// arriving through a regex instead of a lexicon.
const WARM_PATTERN = /暖色|暖调|温暖[的之]?(?:色|配色|色系|色调|色彩)|大地色|泥土色|土色系|焦糖色|陶土色|赭石|warm[\s-]?(?:tone|palette|colou?r)|earth[\s-]?(?:tone|colou?r)|earthy|terracotta|ochre/iu;
const COOL_PATTERN = /冷色|冷调|清冷[的之]?(?:色|配色|色系|色调)|蓝色|cool[\s-]?(?:tone|palette|colou?r)|icy[\s-]?palette|blue[\s-]?(?:tone|palette|colou?r)/iu;
const NEUTRAL_PATTERN = /黑白灰|中性色|无彩色|极简黑白|monochrome|greyscale|grayscale|achromatic|neutral[\s-]?(?:tone|palette|colou?r)/iu;
// Earth tones are not merely warm. 大地色系 at the corpus's 64% saturation is a traffic
// cone, not clay, so these lower the chroma -- and the earth half of them narrows the hue
// as well, through `EARTH_PATTERN` below. 莫兰迪 and 低饱和 do not: those name an amount
// of colour and leave the choice of it alone, which is why the two lists differ.
const MUTED_PATTERN = /大地色|泥土色|土色系|莫兰迪|低饱和|高级灰|muted[\s-]?(?:tone|palette|colou?r)|desaturated|dusty[\s-]?(?:tone|palette|colou?r)|earth[\s-]?(?:tone|colou?r)|earthy/iu;
const EARTH_PATTERN = /大地色|泥土色|土色系|焦糖色|陶土色|赭石|earth[\s-]?(?:tone|colou?r)|earthy|terracotta|ochre/iu;


// The four family words with nothing attached. A brief normally has to say which *kind* of
// thing is blue -- a blue palette, blue tones -- because "a cool app for teens" is a tone of
// voice and "keep it warm" is a tone of service, and reading either as paint would repaint a
// product over a figure of speech. One sentence lifts that doubt: a brief that has just
// rejected a colour family is talking about colour, and it names the replacement in a single
// word. "Avoid a warm palette; use blue." So these are read only in that company, never on
// their own. `earth` appears in the warm list as well, because the contradiction check below
// runs on warm and every word that reaches earth has to have passed through it.
const BARE_WARM_PATTERN = /\bwarm\b|\bearth\b/iu;
const BARE_COOL_PATTERN = /\bcool\b|\bblue\b/iu;
const BARE_NEUTRAL_PATTERN = /\bneutral\b/iu;
const BARE_EARTH_PATTERN = /\bearth\b/iu;

// A brief can state a direction by ruling one out. 不要使用暖色调，改用克制蓝色 names cool
// twice -- once by exclusion, once by choice -- and reading the sentence as a bag of words
// returned warm, the exact opposite of what it asked for. 不要大地色，要冷色 was worse: it
// matched both families and fell back to the seed, so the one direction the brief did state
// was the one thing thrown away.
//
// So the text is read in clauses, and a clause carrying a negation states no direction. The
// list is deliberately short and unambiguous -- every entry negates the thing it precedes,
// which is why 少用 (an amount) and \bno\b (which "no-code" contains) are not in it. Bare
// \bnot\b is: "not an earthy palette" carries no auxiliary for `do not` to catch, and
// reading it as a request for earth returned the exact opposite of the sentence. The word
// boundaries keep it off "cannot" and "notes".
const NEGATION_PATTERN = /不要|不用|不能用|不宜|别用|别搞|避免|忌用|拒绝|摒弃|而非|而不是|不是|禁用|\bnot\b|don'?t|\bavoid\b|\bnever\b|no\s+longer|instead\s+of|rather\s+than/iu;
// Clause boundaries, not sentence boundaries: 不要大地色，要冷色 is one sentence holding two
// claims, and splitting only on 。 would read the whole line as negated. English states the
// same turn across a full stop or a dash rather than a comma -- "Do not use warm tones. Use
// an earth palette." -- so those divide too. The full stop must be followed by space or end
// of input, or `app.tsx` and `v1.2` would each become two clauses.
const CLAUSE_SPLIT = /[。；;！!？?，,、\n\r]+|\.(?=\s|$)|\s+(?:--|—|–)\s*/u;

// Every way this file knows of naming a colour, for asking whether a clause is about one.
const COLOUR_PATTERNS = [NEUTRAL_PATTERN, WARM_PATTERN, COOL_PATTERN, EARTH_PATTERN, MUTED_PATTERN];
const BARE_PATTERNS = [BARE_NEUTRAL_PATTERN, BARE_WARM_PATTERN, BARE_COOL_PATTERN, BARE_EARTH_PATTERN];

// Where a clause first says something about colour, or -1. Both vocabularies, because a
// rejection is as likely to name the family in one word as the replacement is.
function firstColour(clause) {
  const hits = [...COLOUR_PATTERNS, ...BARE_PATTERNS]
    .map(pattern => pattern.exec(clause))
    .filter(Boolean)
    .map(match => match.index);
  return hits.length === 0 ? -1 : Math.min(...hits);
}

// The verbs that begin an instruction. Punctuation is the usual thing between a refusal and
// its replacement, but it is not the only thing: "Avoid a warm palette and use blue" joins
// them with a conjunction and "not earthy go cool" with nothing at all.
const REPLACEMENT_LEAD = /\b(?:use|go|keep|make|prefer|switch|choose|pick|opt|try|stick)\b|[用要改换选]/iu;

// A sequencer states the next instruction without any punctuation to mark it: "Use blue then
// no blue finally warm" is three instructions on one line, and read as one clause its three
// events collapse into whichever the first regex happened to find. The split keeps the word
// at the head of the instruction it introduces rather than dropping it -- it is then the
// thing standing in front of that instruction's colour, and a bare family word needs
// something standing in front of it to count at all.
//
// "next" is the one of these that is also an ordinary word in front of a noun -- the Next
// button, the next screen -- so it sequences only where a directive verb follows it and it
// is really introducing an instruction. The others are adverbs and do not premodify a noun
// this way, so they stay unconditional.
const SEQUENCER = new RegExp([
  '(?=\\b(?:then|finally|afterwards|later)\\b)',
  `(?=\\bnext\\b[\\s,]+(?:(?:do\\s+)?not\\s+|don'?t\\s+|never\\s+|no\\s+)?(?:${REPLACEMENT_LEAD.source}))`,
  '(?=然后|接着|最后)',
].join('|'), 'iu');

// The words that join claims without being part of either one. A brief may hang its
// replacement off the refusal ("Avoid warm and use blue") or list two refusals together
// ("Avoid warm and cool"), and in both the connective is scaffolding: it belongs to the
// boundary, not to the claim on either side of it, and a refusal still counts as one with
// the connective removed. Both places below drop it for that reason.
const CONNECTIVE = /\b(?:and|or|but|then|also|plus|instead|rather)\b|[并而且]|然后|以及|还有/giu;
const TRAILING_CONNECTIVE = /(?:\b(?:and|or|but|then|also|plus|instead|rather)\b|[并而且，、]|然后|以及|还有)[\s,;:，、]*$/iu;

// Where each negation in the clause sits. A cut is a boundary between two claims, so it may
// neither land inside one of these nor step over one: "and do not use blue" gives up its
// "not" to the refusal behind it if the cut lands on that `use`, and 不要用冷色 gives up its
// 要 -- there the negation and the instruction verb share a character -- and either way the
// refusal keeps a negation that was never about it while the replacement loses the one that
// was, which is exactly how a rejected colour comes back as the chosen one.
function negationSpans(clause) {
  const scan = new RegExp(NEGATION_PATTERN.source, 'giu');
  const spans = [];
  for (let match; (match = scan.exec(clause)); ) {
    spans.push([match.index, match.index + match[0].length]);
  }
  return spans;
}

// One clause in, one or two out. A refusal ends where the next instruction begins -- but
// only a *later* instruction counts, which is the whole of the rule. "Do not use warm tones"
// carries `use` inside the refusal itself, and splitting there would hand the brief the one
// family it rejected; searching only after the colour word cannot reach it. The same test
// keeps a list a list: "Avoid warm and earthy tones" names a second family after the first
// with no verb between them, so it stays one refusal and rules out both.
function splitTurn(clause) {
  if (!NEGATION_PATTERN.test(clause)) return [clause];
  const colour = firstColour(clause);
  if (colour < 0) return [clause];
  const spans = negationSpans(clause);
  const scan = new RegExp(REPLACEMENT_LEAD.source, 'giu');
  scan.lastIndex = colour;
  let at = -1;
  for (let match; (match = scan.exec(clause)); ) {
    // A verb that is itself part of a negation is not the start of an instruction.
    if (spans.some(([from, to]) => match.index >= from && match.index < to)) continue;
    at = match.index;
    break;
  }
  if (at < 0) return [clause];
  // A negation that opens between the colour and that verb governs the verb, so it belongs
  // to the half in front and the cut goes before it: "Do not use warm tones and do not use
  // blue tones" is two refusals, and cutting at the second `use` would read the second as a
  // replacement and choose the blue it rejects.
  const opened = spans.find(([from]) => from > colour && from < at);
  const cut = opened ? opened[0] : at;
  if (cut <= 0) return [clause];
  // The connective that introduced the replacement is not part of the refusal. Left on it,
  // "Avoid warm and use blue" keeps a dangling "and" -- and a refusal only counts as one
  // about colour when nothing but the colour is left in it, so the brief read as silence.
  // What follows the cut may be another turn in its turn -- "do not use warm and do not use
  // blue but use neutral" is two refusals in front of one instruction -- so it is split
  // again rather than handed on whole. Each pass consumes at least one character.
  return [clause.slice(0, cut).replace(TRAILING_CONNECTIVE, ''), ...splitTurn(clause.slice(cut))];
}

// Everything a refusal of a colour is allowed to consist of besides the colour: the refusal
// itself, the articles, and the nouns that mean "colour". What is left decides whether the
// clause was about paint at all.
const COLOUR_FILLER = /\b(?:a|an|the|any|all|it|too|so|very|using|use|be|is|feel|look)\b|[\s,;:.!?、，。；：一个的]|palettes?|colou?rs?|tones?|schemes?|色调|色系|配色|颜色/giu;

// The brief cut into the smallest instructions it states: on punctuation, on a sequencer,
// and on the turn from a refusal to its replacement. Each carries whether it is a refusal,
// because a refusal is not a gap in the stream -- it is an event in it, and dropping those
// lost the only record that a colour had been taken back after being asked for.
function readClauses(text) {
  return text.split(CLAUSE_SPLIT)
    .flatMap(clause => clause.split(SEQUENCER))
    .flatMap(splitTurn)
    .filter(clause => clause.trim() !== '')
    .map(clause => ({ clause, refusal: NEGATION_PATTERN.test(clause) }));
}

const inArc = (hue, arcs) => arcs.some(([lo, hi]) => hue >= lo && hue <= hi);

// The stated palette direction, or null when the request states none.
// Not every negation is a clause-level one. `NEGATION_PATTERN` deliberately leaves out a
// bare "no", because a brief that mentions no-code must not read as refusing everything
// after it -- so these are weighed inside the clause instead. "nothing but blue" is not
// here: that idiom means *only* blue and asks for the colour it looks like it refuses,
// where "anything but blue" excludes it. A bare "but" is absent for the same reason -- it
// contrasts as often as it excludes, and "a warm but muted palette" wants the muted.
const LOCAL_NEGATOR = /\bno\b(?!-)|\bwithout\b|\bexcept\b|\b(?:any|every)thing\s+but\b|\bfree\s+of\b|\bdevoid\s+of\b/iu;

// How far a local negation reaches: forward, to the next instruction, or to the end of the
// clause. Counting words instead was wrong in both directions -- "no hint of a blue palette"
// puts three words between the refusal and the colour it refuses, and no fixed window is
// both wide enough for that and narrow enough to stay off the next instruction. The verb
// that ends a refusal is the same verb that ends this, which is the only boundary either
// rule needs.
function negatedAt(clause, index) {
  const scan = new RegExp(LOCAL_NEGATOR.source, 'giu');
  for (let match; (match = scan.exec(clause)); ) {
    if (match.index >= index) return false;
    if (!REPLACEMENT_LEAD.test(clause.slice(match.index + match[0].length, index))) return true;
  }
  return false;
}

// The first thing `pattern` names in this clause that nothing has taken back. Reading only
// the very first match was the other half of the same mistake: "Use no blue palette. Then
// use a blue palette." names blue twice, and stopping at the refused one threw away the
// instruction that followed it.
// What may stand behind a bare family word and still leave it the last thing the clause
// said. Anything else -- a noun, most of all -- means the word was doing another job.
const BARE_TAIL = /\b(?:instead|throughout|only|please|now|everywhere|too)\b|[\s,;:.!?、，。；：的了]/giu;

// Whether what follows a colour word is still talk about colour, or has moved on to the
// product: strike out every way of naming a colour, the words that join them and the words
// that mean "colour", and see what is left standing. "but muted palette" leaves nothing;
// "meals", "answers" and "personal" do, and each of those is a sentence about the business.
function onlyColourLeft(tail) {
  const bare = [...COLOUR_PATTERNS, ...BARE_PATTERNS]
    .reduce((text, pattern) => text.replace(new RegExp(pattern.source, 'giu'), ' '), tail);
  return bare.replace(CONNECTIVE, ' ').replace(COLOUR_FILLER, ' ').replace(BARE_TAIL, ' ').trim() === '';
}

// What may stand immediately behind a bare family word for it to be naming paint: an
// instruction verb, a refusal, or a sequencer, with nothing between them but a determiner.
// This is the whole of the short-instruction form -- use/go/choose/keep + family -- and it
// is deliberately narrower than "a verb appears somewhere earlier in the clause", which let
// "customers pick neutral answers" and "keep the service warm and personal" through as
// colour instructions. \bno\b stops short of the hyphen so a no-code brief keeps its word.
// Some of those verbs do not take the colour directly: you switch *to* one, opt *for* one,
// stick *with* or *to* one, go *with* one. The particle belongs to the verb, so each verb
// brings its own -- "verb + any preposition" would read "ask for blue" as an instruction,
// and would open a second, unguarded door onto the same `for` that PURPOSE_TAIL keeps narrow.
const BARE_PARTICLE = /\b(?:switch\s+to|opt\s+for|stick\s+(?:with|to)|go\s+with)\b/iu;

const BARE_LEAD = new RegExp(
  `(?:${BARE_PARTICLE.source}` +
  `|\\b(?:use|go|choose|keep|make|prefer|switch|pick|opt|try|stick|avoid|never|not)\\b` +
  `|\\bno\\b(?!-)|\\b(?:then|finally|next|afterwards|later)\\b|[用要改换选])` +
  `(?:\\s+(?:a|an|the|it|its|our|their|any|all|some|more|only|just))*[\\s-]*$`,
  'iu');

// The nouns that mean "colour". A family word standing immediately in front of one is naming
// paint whatever else the sentence is doing -- "blue accents", "warm theme" -- and needs no
// verb behind it to prove that.
const COLOUR_CONTEXT = /^[\s-]*(?:palettes?|colou?rs?|tones?|themes?|accents?|schemes?|shades?|hues?|色调|色系|配色|颜色|主题)(?![a-z])/iu;

// The things a palette can actually be applied to. A stated purpose only proves a family
// word is paint if the purpose is somewhere paint goes: "blue for primary buttons" gives
// the colour a job, "cool for teens" and "warm for customers" name an audience, and "neutral
// for compliance" names a reason. Any `for` at all admitted all three, and an audience is
// the single most likely thing to follow a figure of speech.
const UI_TARGET = /\b(?:buttons?|links?|navigation|nav|menus?|tabs?|surfaces?|backgrounds?|headings?|headlines?|titles?|labels?|text|type|borders?|dividers?|icons?|cards?|panels?|badges?|chips?|banners?|charts?|graphs?|accents?|highlights?|ctas?|headers?|footers?|sidebars?|forms?|inputs?|controls?|alerts?|tags?|calls?\s+to\s+action)\b/iu;

// A stated purpose is the other way a family word proves it is paint: "blue for primary
// buttons", "keep blue for links". It has to follow the colour immediately -- "warm and
// personal for our customers" names a manner and then a beneficiary, not a colour and the
// job it does -- and it runs to the end of the instruction, so nothing behind it is read.
const PURPOSE_TAIL = new RegExp(
  `^[\\s,]*for\\s+(?:(?:the|a|an|all|every|our|its|their|main|primary|secondary|body|display|key|top|nav|page|app|screen|next|previous)\\s+)*(?:${UI_TARGET.source})`,
  'iu');

// Whether a bare family word is naming paint here, and on what evidence. Colour context and
// a stated purpose stand on their own. The short-instruction form does not: "Keep it warm."
// is a colour instruction in a brief that has just refused a colour and a figure of speech
// in one that refused a feature, so `paletteDirection` admits it only in the first case.
// An exclusive lead is as explicit as either of those: "nothing but blue" and "only blue"
// assert the colour and rule out every other one in the same breath. It stands with them
// rather than with the short instruction, so that "Use nothing but blue." answers the same
// as "Use nothing but a blue palette." -- which has always read as cool, because a full
// pattern carries its own noun and never needed the brief to have refused anything first.
const EXCLUSIVE_LEAD = /\b(?:nothing|none)\s+but[\s,]*$|\bonly[\s,]*$/iu;

function bareTier(clause, match) {
  const tail = clause.slice(match.index + match[0].length);
  const head = clause.slice(0, match.index);
  if (COLOUR_CONTEXT.test(tail) && onlyColourLeft(tail.replace(COLOUR_CONTEXT, ' '))) return 'context';
  if (PURPOSE_TAIL.test(tail)) return 'context';
  // The exclusive leads still have to be naming a colour and nothing else: "only warm
  // meals" is the same construction over a noun the palette has no say in.
  if (EXCLUSIVE_LEAD.test(head) && onlyColourLeft(tail)) return 'context';
  if (!BARE_LEAD.test(head)) return null;
  return onlyColourLeft(tail) ? 'instruction' : null;
}

// Everything this clause says about colour, in the order it says it. Folding per clause
// instead read "Use blue then no blue" as a single claim about blue and kept whichever
// match the regex reached first; the events are what make the later one able to answer the
// earlier. A full pattern always counts -- it carries the colour noun itself. A bare word
// counts only through the grammar above, and a bare word that fails it is silence: it
// states nothing, and it revokes nothing either, because it is not evidence about paint.
function clauseEvents(clause, refusal, armed) {
  const events = [];
  for (const [key, full, bare] of FAMILY_READERS) {
    const spans = [];
    const scanFull = new RegExp(full.source, 'giu');
    for (let match; (match = scanFull.exec(clause)); ) {
      spans.push([match.index, match.index + match[0].length]);
      events.push({ key, index: match.index, match, set: !refusal && !negatedAt(clause, match.index) });
    }
    if (!bare) continue;
    const scanBare = new RegExp(bare.source, 'giu');
    for (let match; (match = scanBare.exec(clause)); ) {
      // A word already read in full is not a second event about the same paint.
      if (spans.some(([from, to]) => match.index >= from && match.index < to)) continue;
      const negated = refusal || negatedAt(clause, match.index);
      const tier = bareTier(clause, match);
      if (negated) {
        // A colour the brief takes back needs nothing standing in front of it: the refusal
        // is the thing that makes it an instruction, and "anything but blue", "without
        // blue", "no hint of blue" and "any trace of warm" all put words where the grammar
        // wants a verb. It still has to be *colour* being taken back, and the tail is what
        // says so -- "any trace of warm." ends there, "warm and personal" does not. Reading
        // the tier first dropped these as failed requests and left the colour standing,
        // which is the one direction this file must never get wrong by accident.
        if (!tier && !onlyColourLeft(clause.slice(match.index + match[0].length))) continue;
      } else if (!tier || (tier === 'instruction' && !armed)) {
        continue;
      }
      events.push({ key, index: match.index, match, set: !negated });
    }
  }
  return events.sort((a, b) => a.index - b.index);
}

// Every way the brief may name a family, and the one-word form of each where it has one.
const FAMILY_READERS = [
  ['neutral', NEUTRAL_PATTERN, BARE_NEUTRAL_PATTERN],
  ['warm', WARM_PATTERN, BARE_WARM_PATTERN],
  ['cool', COOL_PATTERN, BARE_COOL_PATTERN],
  ['earth', EARTH_PATTERN, BARE_EARTH_PATTERN],
  ['muted', MUTED_PATTERN, null],
];

export function paletteDirection(brief) {
  const raw = String(brief ?? '');
  if (raw.trim() === '') return null;
  const clauses = readClauses(raw);
  // Whether the brief has rejected a colour anywhere, by any means -- a refusal clause, or a
  // local "no blue" inside one. Only that arms the short-instruction form, which is the one
  // reading that cannot tell itself apart from a figure of speech: "Avoid a slow checkout.
  // Keep it warm." refused a feature, so its second clause is still about hospitality.
  // Nothing gates the other two tiers, because "blue accents" is not ambiguous.
  const rejectedColour = clauses
    .some(({ clause, refusal }) => clauseEvents(clause, refusal, true).some(event => !event.set));
  // The brief is a stream of events about colour, read in the order it was written -- by
  // match index inside a clause and by clause across the brief. A clause asks for a family,
  // takes one back, or says nothing about it, and the last event on each axis is the one
  // that stands. Reading only what was asked for cannot answer "Use a blue palette. Then use
  // no blue palette." -- the second clause is not silence about blue.
  const latest = { neutral: null, warm: null, cool: null, earth: null, muted: null };
  for (const { clause, refusal } of clauses) {
    for (const event of clauseEvents(clause, refusal, rejectedColour)) {
      latest[event.key] = event.set ? event.match : null;
    }
  }
  const { neutral, warm, cool, muted } = latest;
  // Two families still standing at the end is a brief that has not decided, and the seeded
  // draw beats picking whichever regex ran first. This is not the same as a revision:
  // 先用冷色调，后来又想要暖色调 asks for both and settles nothing, where "Use blue tones.
  // Then use no blue. Finally use a warm palette." withdrew the first before adding the
  // second and has decided perfectly well.
  if (warm && cool) return null;
  // Earth outranks warm because it is the narrower claim, and every word that reaches it
  // is already inside `WARM_PATTERN` -- so the contradiction check above has run on it.
  const earth = neutral ? null : latest.earth;
  const family = neutral ? 'neutral' : earth ? 'earth' : warm ? 'warm' : cool ? 'cool' : null;
  // Earth carries its own chroma. `MUTED_PATTERN` and `EARTH_PATTERN` overlap but are not
  // the same list -- 焦糖色, 陶土色, terracotta and ochre name a clay without naming an
  // amount of it -- and reading only the first left caramel at full 64% saturation, which
  // is the traffic cone the comment above is about. A clay is quiet by definition.
  const quiet = muted ?? (family === 'earth' ? earth : null);
  // Amount without family is a direction too. 莫兰迪色系 and 低饱和 name how much colour
  // the product should carry and leave which colour to the seed, and reading them as
  // silence threw away the only half the brief had stated -- the same defect as the one
  // above, one axis over. `narrowHues` is a no-op on an absent family, so this desaturates
  // the drawn hue instead of replacing it.
  if (!family && !quiet) return null;
  const chroma = family === 'neutral' ? FAMILY_CHROMA.neutral : quiet ? FAMILY_CHROMA.muted : 1;
  return {
    ...(family ? { family } : {}),
    chroma,
    // What in the request decided this. Carried into the pack so a surprising palette
    // can be traced to the sentence that asked for it rather than argued about.
    evidence: (neutral ?? warm ?? cool ?? quiet)[0],
    ...(quiet && family !== 'neutral' ? { mutedEvidence: quiet[0] } : {}),
  };
}

// Neutral names a saturation, not a hue, so it narrows nothing -- a near-grey page still
// has an undertone and the seed still chooses it. An arc that catches no ramp entry
// falls back to the whole ramp rather than to an empty draw.
export function narrowHues(ramp, family) {
  const arcs = FAMILY_ARCS[family];
  if (!arcs) return ramp;
  const kept = ramp.filter(hue => inArc(hue, arcs));
  return kept.length > 0 ? kept : ramp;
}

// ---------------------------------------------------------------- palette

// Every colour is solved against the ratio it will actually be read at, not
// picked from a table and hoped for. The pairs below are the ones the nocode
// renderer and the vendored primitives really compose; auditing the corpus on
// them found 249 of 416 packs failing `muted-foreground` on the page background
// and 216 failing the table head row, which is what a chosen-and-hoped palette
// costs.
// `chroma` scales every saturation this function uses, together: the accent, the canvas
// tint, the text's undertone and the border's. One number rather than four arguments
// because they have to move as a set -- a 40%-saturated accent over a 20%-saturated
// canvas is the same mismatch as a warm headline over a cool page, one level down. It
// defaults to 1, where every product of it is the integer that was there before, so a
// caller that passes nothing measures identically to one that could not pass anything.
// How far `--muted-foreground` is mixed from the text colour toward the surface.
// One constant because two files have to agree on it: this solver picks a text colour
// that works at this mix, and `compile-theme.mjs` emits the `color-mix()` that realises
// it. They were both the literal `66` and drifting them apart would solve for one token
// and ship another.
export const MUTED_FOREGROUND_MIX = 66;

export function solvePalette(audience, hue, chroma = 1) {
  const tob = audience !== 'toc';
  const surface = '#ffffff';
  const canvas = hslToHex(hue, (tob ? 14 : 20) * chroma, 96.5);
  const saturation = (tob ? 55 : 64) * chroma;      // corpus medians: tob 55, toc 64

  // The accent is read three ways at once: as a background under surface-coloured
  // button text (`bg-primary` with `--primary-foreground` mapped to the surface
  // token), as foreground text on surface (`text-primary`, every link), and as
  // foreground on its OWN 10% wash -- `--accent` and `--secondary` both map to
  // that wash, and the shipped chips, badges and selected rows pair it with
  // `text-primary`. The first two are the same number, because contrast is
  // symmetric. The third is not, and is stricter: a colour read against a ground
  // tinted 10% toward itself has to be darker than one read against the untinted
  // surface. It was missed until a browser measured a real chip on a real page at
  // 4.03:1 with the first two satisfied. All three improve as the accent darkens,
  // so one solve still serves them. 4.55 rather than 4.5 leaves a margin for the
  // hex rounding.
  const accent = solveLightness(
    l => hslToHex(hue, saturation, l),
    c => contrastRatio(surface, c) >= 4.55
      && contrastRatio(c, mixColors(c, 10, surface)) >= 4.55,
    62, 12,
  ) ?? hslToHex(hue, saturation, 30);

  // The border decides the ground, and the text is solved against it -- in that order,
  // which is the whole repair. It has two jobs that pull against each other: separate a
  // card from its surface (>= 1.45:1, or the table rules disappear) and feed `--muted`,
  // the ground under every chip, hovered row and table head. Solving downward from
  // invisible takes the lightest border that still separates, which is also the palest
  // ground the text then has to be legible on.
  //
  // It used to be solved *after* the text and made to carry `muted-foreground` itself, and
  // that ordering is why the chip shipped unreadable. Only the 50% head wash was ever
  // constrained; `bg-muted` at full strength -- the record count above every list, a
  // badge, a hovered row -- was nobody's. Swept over 960 generated palettes (2 audiences x
  // 120 hues x 4 chromas) it landed at 4.23-4.35:1 on **every single one**: 100% below AA,
  // on every list page of every product, while a browser measured 4.27:1 on a real page
  // and every gate stayed green.
  //
  // Two repairs were measured and rejected before this one. Keeping the order and adding
  // the full-strength pair to the border's own predicate has **no solution on 100%** of
  // those palettes -- a border cannot be dark enough to rule a table and pale enough to
  // be that ground. Lightening `--muted` from 30% to 18% does clear AA everywhere, but
  // pays in the thing the wash exists for: its tint against the surface drops
  // 1.133 -> 1.074 and the head row's 1.063 -> 1.035. Reordering costs 1.133 -> 1.108 on
  // the tint, holds the separation at its 1.45 floor, and leaves the body-to-secondary
  // hierarchy at 3.06 where it already was.
  const border = solveLightness(
    l => hslToHex(hue, 14 * chroma, l),
    b => contrastRatio(b, surface) >= 1.45,
    92, 40,
  ) ?? hslToHex(hue, 14 * chroma, 78);
  const mutedGround = mixColors(border, 30, surface);
  const headRow = mixColors(mutedGround, 50, surface);

  // Text carries seven rendered pairs, five of them through `--muted-foreground`
  // (`color-mix(text 66%, surface)`): body text on canvas, card text on surface, muted on
  // each of those two, muted on the full-strength `--muted` ground, muted on the 50% head
  // wash, and the secondary button's label on a 10% accent wash. Solve on all seven at
  // once rather than on the easiest.
  const secondaryBackground = mixColors(accent, 10, surface);
  const text = solveLightness(
    l => hslToHex(hue, 12 * chroma, l),
    t => {
      const muted = mixColors(t, MUTED_FOREGROUND_MIX, surface);
      return contrastRatio(t, canvas) >= 4.6
        && contrastRatio(t, surface) >= 4.6
        && contrastRatio(muted, surface) >= 4.6
        && contrastRatio(muted, canvas) >= 4.6
        && contrastRatio(muted, mutedGround) >= 4.6
        && contrastRatio(muted, headRow) >= 4.6
        && contrastRatio(t, secondaryBackground) >= 4.6;
    },
    46, 4,
  ) ?? hslToHex(hue, 12 * chroma, 18);

  return { canvas, surface, text, accent, border };
}

// ---------------------------------------------------------------- typography

// Only families `compile-theme.mjs` will actually request from Google Fonts, each
// behind a real system tail so a blocked or slow font request degrades to a
// chosen fallback rather than to the browser's default serif.
//
// The corpus's own type cannot be copied here. Its four most-used display faces
// are DIN Condensed (54 packs), DIN 2014 (22), Avenir Next Condensed (21) and
// Charter (18) -- macOS and Adobe fonts that silently fall back everywhere else,
// so 332 of the 416 packs name a display face most visitors never see.
const SANS_TAIL = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const SERIF_TAIL = 'Georgia, "Times New Roman", serif';
const MONO_TAIL = 'ui-monospace, Menlo, Consolas, monospace';

export const PAIRINGS = Object.freeze({
  // A workday tool speaks in one voice.
  //
  // This used to be eight display/body *pairs* -- `League Spartan`/`Work Sans`,
  // `Archivo Narrow`/`Public Sans`, `Roboto Slab`/`Source Sans 3` and five more --
  // drawn by the same seed that picks the hue. A console page then rendered its
  // page title in one typeface and everything under it (the rail, the toolbar, the
  // table, the buttons) in another, because `TITLE_*` in `design-system.ts` reads
  // `--business-font-display` and the compiled `body {}` rule sets the rest to
  // `--business-font-body`.
  //
  // Reported on a delivered Turkish dealer console that drew `League Spartan`: on a
  // list page the only word set in the display face was the page's own heading, and
  // a wide geometric grotesque over a neutral text sans reads as a logotype that
  // wandered onto the page rather than as its title. That is not a bad draw out of
  // eight -- it is what all eight do, because a list page has exactly one display
  // string on it and no second one to make the pairing legible as a pairing.
  //
  // A display/body split earns its keep on a landing page, where a hero, section
  // openers and pull quotes give the display face enough surface to read as a
  // choice. `toc` below still has one. An operator's console has one heading per
  // route, so the pairing here is the family with itself and the hierarchy is
  // carried by size, weight and tracking -- which is how every console worth
  // copying does it, checked against the reference product this was measured on
  // (`Geist, Arial, sans-serif` on `body`, one family for all of it, headings
  // separated by size and a -0.5px tracking only).
  //
  // Geist itself: a neutral grotesque with a variable 100-900 range on Google
  // Fonts, tabular figures, and a mono sibling that shares its skeleton -- so
  // `--business-font-utility` is the same voice as the text beside it rather than a
  // fourth unrelated face in a money column. Verified against the live API that
  // both serve every weight `FONT_ROLE_WEIGHTS` requests, which is the trap
  // `FONT_FAMILY_WEIGHTS` in `compile-theme.mjs` exists for.
  //
  // One entry, not a seeded draw. Typeface is not where a console should differ
  // from the next console; the fifteen accent hues are, and they are untouched.
  tob: Object.freeze([
    { display: 'Geist', body: 'Geist', mono: 'Geist Mono' },
  ]),
  // A product somebody chose to visit. More voice in the display face, because
  // here the first screen has to persuade rather than only inform.
  toc: Object.freeze([
    { display: 'Fraunces', body: 'Nunito Sans', displaySerif: true },
    { display: 'Playfair Display', body: 'Source Sans 3', displaySerif: true },
    { display: 'Outfit', body: 'DM Sans' },
    { display: 'Sora', body: 'Manrope' },
    { display: 'Libre Baskerville', body: 'Libre Franklin', displaySerif: true },
    { display: 'Newsreader', body: 'Work Sans', displaySerif: true },
    { display: 'Space Grotesk', body: 'Open Sans' },
    { display: 'Lora', body: 'Nunito Sans', displaySerif: true },
  ]),
});
const MONOS = Object.freeze(['IBM Plex Mono', 'JetBrains Mono', 'Roboto Mono', 'Space Mono']);

// A CJK locale needs a CJK companion in the same stack, and it has to match the
// role: a serif display paired with a sans CJK companion renders half a headline
// in the wrong voice the moment a Han character appears. This is the asymmetry
// `warnOnLopsidedCjkPairing` exists to catch, so do not emit it in the first
// place.
const CJK = Object.freeze({ sans: 'Noto Sans SC', serif: 'Noto Serif SC', mono: 'Noto Sans Mono' });
const needsCjk = locale => /^(zh|ja|ko)\b|^(zh|ja|ko)-/iu.test(String(locale ?? ''));

const stack = (family, companion, tail) => [`"${family}"`, ...(companion ? [`"${companion}"`] : []), tail].join(', ');

// ---------------------------------------------------------------- resolver

// The seed is the product's identity — its name and who it is for — and deliberately
// NOT its schema. Entity names and view ids were in here first, on the reasoning that
// more input is more entropy; sorting them made a reorder safe. But a reorder is not
// what a contract does. Measured over the 416 real contracts in the corpus, adding one
// entity moved the theme of 100% of them and the accent hue of 93%: a user who added an
// `Attachment` entity got a different-coloured product back. Dropping the schema from
// the seed costs nothing measurable — all 15 hues and all 8 pairings still reachable,
// chi2 14.4/18.7 against a uniform 14 (was 19.5/15.9), same-accent collisions 6.7%/6.8%
// (was 6.8%/6.7%) — and takes the churn under `add entity` / `rename view` /
// `drop entity` from 100%/98%/99% to zero. A theme that repaints on every schema edit
// is not a theme.
//
// `brief` is the request's own words -- the prompt the product was asked for in. It is
// read for one thing only (see `paletteDirection`) and is not part of the seed: two
// products with the same name and audience that both asked for warm still resolve to
// the same theme, and a brief that asks for nothing resolves to exactly what it did
// before this parameter existed.
export function resolveVisualSystem({ name, audience, locale, brief } = {}) {
  const aud = audience === 'toc' ? 'toc' : 'tob';
  const seed = seedOf([name, aud]);
  const direction = paletteDirection(brief);

  const density = aud === 'tob' ? 'compact' : 'spacious';
  // Weighted to the corpus: tob is small|sharp only, toc spreads.
  const radius = pick(aud === 'tob'
    ? ['small', 'small', 'small', 'small', 'sharp']
    : ['small', 'small', 'small', 'medium', 'medium', 'soft'], seed, 0x51ed);

  // The seeded draw still chooses, inside whatever the request narrowed it to. Warm
  // leaves seven of the fifteen toc hues standing, so two warm products are still two
  // different products -- the direction removes the hues that contradict the brief, it
  // does not name the one hue that satisfies it.
  const hue = pick(narrowHues(HUE_RAMPS[aud], direction?.family), seed, 0xc0107);
  const { canvas, surface, text, accent, border } = solvePalette(aud, hue, direction?.chroma ?? 1);

  const cjk = needsCjk(locale);
  const pairing = pick(PAIRINGS[aud], seed, 0x7ea3);
  // A pairing may name the mono that belongs to its own family (Geist Mono shares
  // Geist's skeleton and metrics); anything that does not falls back to the draw.
  const mono = pairing.mono ?? pick(MONOS, seed, 0x3110);

  return {
    colorTokens: [
      { token: 'canvas', value: canvas, purpose: 'Page background.' },
      { token: 'surface', value: surface, purpose: 'Content regions and task surfaces.' },
      { token: 'text', value: text, purpose: 'Readable content and hierarchy.' },
      { token: 'accent', value: accent, purpose: 'Primary commands and active state.' },
      { token: 'border', value: border, purpose: 'Separation between regions.' },
    ],
    typography: [
      {
        role: 'display',
        family: stack(pairing.display, cjk ? (pairing.displaySerif ? CJK.serif : CJK.sans) : null, pairing.displaySerif ? SERIF_TAIL : SANS_TAIL),
        rule: 'Titles and high-priority states.',
      },
      {
        role: 'body',
        family: stack(pairing.body, cjk ? CJK.sans : null, SANS_TAIL),
        rule: 'Record content.',
      },
      {
        role: 'utility',
        family: stack(mono, cjk ? CJK.mono : null, MONO_TAIL),
        rule: 'Identifiers and counts.',
      },
    ],
    density,
    radius,
    ...(direction ? { paletteDirection: direction } : {}),
  };
}
