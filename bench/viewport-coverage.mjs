// Which viewports a browser pass actually exercised — as a decision, separate from
// the pictures a screenshot run happened to take at the same widths.
//
// The two are routinely confused because they name the same numbers. `bench/shots.mjs`
// runs its own browser and photographs 390/768/1440; forge's browser QA runs a
// different pass and audits `desktop`/`mobile` behaviour. A run can have all three
// screenshot widths and have exercised exactly one behaviour viewport, and the
// screenshots will not say so.
//
// Measured, run5-3 (`lane-prd-3-tob-content-studio`, 2026-08-28):
//
//   observation.desktop  completed:true   receipts 78   12 findings
//   observation.mobile   completed:false  receipts 0    scopeStatus 'pending-desktop-pass'
//   shots.json           390, 768, 1440 — 27 screenshots
//
// The rubric reported `visual: pass` with `widthsCovered: [390, 768, 1440]`, and no
// dimension recorded that the mobile behaviour pass never ran. Desktop had failed, so
// the collector deliberately skipped mobile ("mobile is collected once desktop is
// clean") — correct behaviour by the collector, and an absence the verdict swallowed.
// Had desktop merely been clean-but-truncated, the same shape reads `pass`.
//
// So: coverage is judged from the observation's own per-viewport receipts, never from
// screenshot widths. A viewport counts as exercised when it completed AND carries at
// least one `verified*` receipt — the same rule the rubric already applies globally,
// applied per viewport, because a viewport that walked no flow reports no findings for
// the same reason a viewport that walked every flow cleanly does.
import { viewportDeferred, MOBILE_PENDING_STATUS } from '../packages/shared/scripts/browser-qa-evidence.mjs';

// Desktop and mobile, because those are the two the collector writes and the two
// `viewportDeferred` arbitrates between. Screenshot widths are not in this list on
// purpose.
export const BEHAVIOUR_VIEWPORTS = ['desktop', 'mobile'];

// `verified*` keys only. Arrays are counted by length, objects (`verifiedRoutePathsByView`)
// by key count, numbers by value — the same three shapes the rubric's receipt reader
// handles, kept here so the coverage decision does not depend on the rubric having run.
export function viewportReceiptTotal(section) {
  if (!section || typeof section !== 'object') return 0;
  let total = 0;
  for (const [key, value] of Object.entries(section)) {
    if (!/^verified/u.test(key)) continue;
    if (Array.isArray(value)) total += value.length;
    else if (typeof value === 'number') total += value;
    else if (value && typeof value === 'object') total += Object.keys(value).length;
  }
  return total;
}

// One state per viewport. `collected` and `deferred` are the only two that do not hold
// a run back: the first has evidence, the second has a person's decision that this
// product does not need the audit (`viewportDeferred` requires both the status and a
// concrete reason, so it cannot be set by a round that merely skipped for speed).
function viewportState(observation, name) {
  const section = observation?.[name];
  const receipts = viewportReceiptTotal(section);
  if (!section || typeof section !== 'object') {
    return {
      state: 'absent',
      receipts,
      why: `the observation carries no \`${name}\` section at all`,
      repair: `rerun the browser pass so it collects ${name}; an observation missing the `
        + 'section is not an observation that found nothing there',
    };
  }
  if (viewportDeferred(observation, name)) {
    return {
      state: 'deferred',
      receipts,
      why: `${name} was deferred on purpose: ${String(section.scopeReason).trim()}`,
      repair: null,
    };
  }
  if (section.scopeStatus === MOBILE_PENDING_STATUS) {
    // Two shapes wear this status. `completed:false` is the stub written when the round
    // never collected the viewport; `completed:true` is an incremental round that
    // collected it over only the routes desktop reran. The collector marks both so the
    // observation can never be released on them, and neither is coverage.
    const partial = section.completed === true;
    return {
      state: partial ? 'partial' : 'pending',
      receipts,
      why: partial
        ? `${name} ran over only the routes this incremental round reran `
          + `(${String(section.scopeReason ?? MOBILE_PENDING_STATUS).trim()})`
        : `${name} was never collected: ${String(section.scopeReason ?? MOBILE_PENDING_STATUS).trim()}`,
      repair: `fix the desktop findings this run reports and rerun the browser pass — ${name} `
        + 'is collected on the round desktop comes back clean. Until then this run has no '
        + `${name} behaviour evidence, whatever its screenshots show at that width.`,
    };
  }
  if (section.completed !== true) {
    return {
      state: 'incomplete',
      receipts,
      why: `${name} did not complete and gives no scopeStatus explaining why`,
      repair: `rerun the browser pass and read ${name}.serverErrors — an unexplained `
        + 'incomplete viewport is a broken collection, not a deferral',
    };
  }
  if (receipts === 0) {
    return {
      state: 'empty',
      receipts,
      why: `${name} completed but carries no \`verified*\` receipts — it walked no flow`,
      repair: `give the browser plan ${name} flows to walk; a viewport that completed `
        + 'without walking anything reports the same empty findings as a clean one',
    };
  }
  return { state: 'collected', receipts, why: null, repair: null };
}

// The decision the rubric consumes. `missing` is what stops a green verdict; `covered`
// is the positive evidence the run may be judged on.
export function behaviourViewportCoverage(observation) {
  const viewports = {};
  for (const name of BEHAVIOUR_VIEWPORTS) viewports[name] = viewportState(observation, name);
  const covered = BEHAVIOUR_VIEWPORTS.filter(name => viewports[name].state === 'collected');
  const deferred = BEHAVIOUR_VIEWPORTS.filter(name => viewports[name].state === 'deferred');
  const missing = BEHAVIOUR_VIEWPORTS.filter(
    name => !['collected', 'deferred'].includes(viewports[name].state),
  );
  return {
    viewports,
    covered,
    deferred,
    missing,
    complete: missing.length === 0,
    reasons: missing.map(name => viewports[name].why),
    repair: missing.map(name => viewports[name].repair).filter(Boolean),
  };
}
