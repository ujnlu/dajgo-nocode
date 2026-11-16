// What `brief` found that the pack cannot hold, carried forward to the command that can
// still act on it.
//
// `forge brief` already computes two of these and prints them well:
//
//   `REQUEST_GAP`   -- terms in the request with no entity, field or view in this pack
//                      (`request-coverage.mjs`; needs two before it says anything)
//   `underCovers`   -- the pack names none of the request's entities, or covers under a
//                      quarter of its business nouns (`brief.mjs`)
//
// Both go to stdout and nowhere else, and `scaffold` runs in a separate process minutes
// later with no memory of them. Measured on a real pet-boarding run: brief reported
// `coverage 0.57` and `REQUEST_GAP: 照护服务、房间照片、照护说明、选择服务类型`, and its own
// `next` said "Decide the blocks above first: after scaffold, `derive` is no longer the
// cheap answer." The run went straight to scaffold. The product shipped with one entity
// -- the booking form -- and a landing page with nothing on it but that form's field
// names, because the two entities a visitor came to look at were among the four terms
// nobody read.
//
// ── Reported, not gated ────────────────────────────────────────────────────────────
//
// Two versions of this were built. The first refused the scaffold and offered two
// one-command ways out; it was removed after a ten-request calibration showed it firing on
// eight of them. `gapNote` at the foot of this file carries that table and the reason the
// false positives cannot be filtered out without taking the true ones with them.
//
// The threshold version — block under some coverage ratio — was never built, because
// `brief.mjs` had already gone down that road and written where it ends:
//
//   餐厅, 1 sentence          12 nouns   ratio 0.58   RIGHT pack
//   法拍, 5-line spec         45 nouns   ratio 0.18   wrong pack
//   宴策通, 785KB PRD       1051 nouns   ratio 0.11   wrong pack
//
// A low ratio has two opposite causes (the pack is wrong; the prompt is a long
// specification full of interface vocabulary no entity model covers) and no number tells
// them apart. That finding stands. This file adds no threshold, no score, and no guess
// about which cause is in play.
//
// What is left is the part that is pure gain: the finding stops being terminal scrollback.
// It lands in `forge/request-gap.json` and rides along in `scaffold`'s own result, so
// whoever decides the next step sees it at the moment they are deciding. That alone would
// have put 照护服务、房间照片、照护说明 in front of the pet-boarding run.
//
// The gap is recorded per run root and cleared by `derive` — which is the gap being
// answered — and by a later `brief` that no longer reports one. A run that never calls
// `brief` never writes one and is unaffected.
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const GAP_FILE = 'forge/request-gap.json';

function gapPath(root) {
  return path.join(root, GAP_FILE);
}

// forge prints one JSON document to stdout. Parsed defensively: a brief that changes
// shape, or a run whose stdout carries something else, must not break the pipeline —
// no gap recorded is exactly the old behaviour.
function parseBrief(stdout) {
  const text = String(stdout ?? '');
  const start = text.indexOf('{');
  if (start === -1) return null;
  try {
    return JSON.parse(text.slice(start));
  } catch {
    return null;
  }
}

export function gapFromBrief(brief) {
  if (!brief || typeof brief !== 'object') return null;
  const findings = [];
  // The string form forge emits: `REQUEST_GAP` is prose with the terms joined into it.
  // Kept verbatim rather than re-derived, so what `scaffold` shows and what `brief` said
  // are the same sentence.
  if (typeof brief.REQUEST_GAP === 'string' && brief.REQUEST_GAP.trim()) {
    findings.push({ signal: 'REQUEST_GAP', detail: brief.REQUEST_GAP.trim() });
  }
  if (brief.underCovers && typeof brief.underCovers === 'object') {
    findings.push({
      signal: 'underCovers',
      detail: String(brief.underCovers.reason ?? 'the pack under-covers this request'),
      // The reader needs these to tell the two causes apart, and they are exactly what
      // `brief.mjs` says to read: interface words mean a verbose prompt, business records
      // mean a wrong pack.
      candidates: Array.isArray(brief.underCovers.candidates)
        ? brief.underCovers.candidates.slice(0, 12)
        : undefined,
    });
  }
  if (findings.length === 0) return null;
  return {
    schemaVersion: 1,
    pack: Array.isArray(brief.packs) ? brief.packs[0] ?? null : null,
    coverage: brief.coverage?.ratio ?? null,
    findings,
  };
}

export async function recordRequestGap(root, stdout) {
  const gap = gapFromBrief(parseBrief(stdout));
  // A clean brief clears a stale file rather than leaving the previous run's finding to
  // block this one: `brief` is re-runnable, and re-running it after authoring a local
  // pack is one of the documented ways to close the gap.
  if (!gap) return clearRequestGap(root);
  await mkdir(path.dirname(gapPath(root)), { recursive: true });
  await writeFile(gapPath(root), `${JSON.stringify(gap, null, 2)}\n`);
  return gap;
}

export async function readRequestGap(root) {
  try {
    return JSON.parse(await readFile(gapPath(root), 'utf8'));
  } catch {
    return null;
  }
}

export async function clearRequestGap(root) {
  await rm(gapPath(root), { force: true });
  return null;
}

// What `scaffold` attaches to its own result. Not a refusal — that was built, measured
// and removed.
//
// ── The calibration that removed it ────────────────────────────────────────────────
//
// The gate refused a scaffold whose root carried an unanswered gap, with two one-command
// ways out (`derive`, or `--accept-gap`). It worked on the case it was written for. Then
// ten ordinary ToC requests were run through the real resolver, and **eight tripped it**:
//
//   pet         BLOCKED  toc-book-stay-pet-boarding  照护服务、房间照片、照护说明      TRUE
//   coffee      BLOCKED  saas-landing-page           门店信息、冲煮课程、席位          likely true
//   tutor       BLOCKED  professional-landing        教师资料、课程、试听              likely true
//   gym         BLOCKED  toc-fitness                 会员办卡、约课、教练排课          unclear
//   photo       BLOCKED  creative-portfolio          套餐价格、客户、拍摄预约          unclear
//   restaurant  BLOCKED  toc-restaurant              餐厅预订系统、顾客在线预订餐桌    FALSE
//   barber      BLOCKED  professional-landing        理发店预约网站、展示发型师        FALSE
//   laundry     BLOCKED  toc-storefront              类型、门店确认后上门取            FALSE
//   clinic      pass     healthcare-clinic
//   memorial    pass     digital-memorial-portal
//
// A gate that fires on 80% of ordinary traffic is not a gate: the escape flag gets typed
// every time, and what is left is friction with no signal in it.
//
// The three clear false positives share one cause — `requestTerms` (request-coverage.mjs)
// returns whole unsplit phrases: `顾客在线预订餐桌`, `门店确认后上门取`, `展示发型师`. A
// phrase like that can never appear in a pack's vocabulary, so it is an unmapped term by
// construction. Notably the same brief's `underCovers.candidates` splits the same sentence
// correctly (餐厅, 预订, 顾客, 餐桌), so the two paths through one prompt disagree about
// where the words are.
//
// Filtering them looked easy and is not. A length bound (drop terms over four characters)
// clears restaurant and laundry — and leaves coffee and barber blocked, which are the two
// where the pack may genuinely be wrong. Every rule that lowers the false positives lowers
// the true ones with them, which is the finding `brief.mjs` already recorded for the
// coverage ratio: the two causes are not separable by any property of the text. This file
// does not reopen it.
//
// So the finding travels instead of gating. It is on disk (`forge/request-gap.json`) and
// in `scaffold`'s own result, where a reader deciding what to do next will see it — rather
// than in the scrollback of a command two stages back, which is where the pet-boarding run
// left it.
export function gapNote(gap) {
  return {
    signals: gap.findings,
    note: '`brief` reported this and nothing has acted on it. Reported, not refused — '
      + 'the terms are as often incidental phrasing as a real domain gap, and no property '
      + 'of the text tells the two apart (see scripts/request-gap.mjs).',
    tell: 'Interface and process words, or whole unsplit phrases, are noise. Business '
      + 'records the product must hold — a room type, a care service, a menu item — are a '
      + 'domain this pack does not model, and the product does not have them.',
    ifReal: 'Author them with `nocode extend`. `derive` is no longer available on a '
      + 'scaffolded root, which is why this is worth reading now rather than later.',
  };
}
