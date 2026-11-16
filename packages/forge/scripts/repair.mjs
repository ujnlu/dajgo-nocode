// The half of `verify` that was missing.
//
// The browser pass finds real defects and then the run stops: "verify has no repair
// loop. It reports and stops" is the third entry in this README's own Known gaps.
// What made that odd is that the collector already does the hard part. It writes
// `.manus/browser-observation.json` with every failure, and `.manus/active-repair.json`
// with those failures already coded and batched. Nothing read either file.
//
// So this reads them and does the one thing they do not: says which file each defect
// is in. A flat list of twenty failures across two viewports is a list; the same
// twenty grouped into "these four are treatment-board.tsx" is a repair.
//
// It does not edit anything. The fix is the author's, the same as the page was, and
// `forge verify` is what closes the loop.

import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ROUNDS = '.manus/forge-repair-rounds.json';

// A round is one observation, fingerprinted by the set of failures in it. Two
// consecutive rounds with the same fingerprint mean the last set of edits changed
// nothing the browser could see, and a third attempt will not either.
//
// This is as much of the loop as forge can own. It cannot make the edits, so it
// cannot iterate; what it can do is refuse to let a run believe it is converging when
// it is not. The recorded failure in every repair flow in this corpus is the opposite:
// retrying between edits, each retry paying for a browser pass to re-report what the
// previous edit had not reached yet.
//
// There is no round budget, and a count is not evidence: a sixth round that closes
// four failures is a run finishing its job, and cutting it off there ships the defects
// the seventh would have fixed -- while reading, to the run, as a rule it has to obey.
// Both stops below measure the run's own progress instead: the same failures unchanged
// (`stalled`), or a failure count that has stopped falling however much the messages
// churn (`not-converging`). While the count keeps reaching new lows, rounds are
// unlimited.
export const STALL_LIMIT = 2;
const NO_PROGRESS_LIMIT = 3;
// A backstop, not a budget. The longest recorded loop that finished took thirteen
// rounds and closed every failure, so a limit anywhere near that ships the defects the
// next round would have fixed -- which is why the two stops above measure progress
// rather than count. This one exists for the case those cannot see: a loop that is
// still reporting movement and has been going long enough that nobody is watching. It
// sits far above anything measured, so a healthy run never reaches it.
export const RUNAWAY_LIMIT = 20;

function fingerprint(problems) {
  return createHash('sha256')
    .update([...problems].sort().join('\n'))
    .digest('hex')
    .slice(0, 12);
}

// The same defect, said twice, does not always produce the same bytes.
//
// The stall check below compares rounds by their exact messages, which is right about
// what it measures and wrong about what a round is. Three things move under an edit
// that fixed nothing: the `@ path:line:col` a finding now carries moves whenever any
// line above the control changes, a Playwright call log differs on every run, and the
// `QA-<Entity>-<epoch>` sentinels the create probe writes are new every pass. So a run
// that nudged an attribute got a fresh fingerprint, `repeated` reset to 1, and the stop
// never armed. Measured: 100 minutes, 25 browser passes, one `stalled` verdict.
//
// This is the same message with those three removed. What is left is the claim -- the
// viewport, the check, the view and the control it names -- which is what "the same
// failure" means to a reader.
export function failureShape(message) {
  return String(message ?? '')
    .split('\n')[0]
    .replace(/ @ \S+$/u, '')
    .replace(/\d{6,}/gu, '<n>')
    .trim();
}

// Exported because `verify` is where the observation is made, and a run that reads its
// findings there and edits from there never reaches this file. That is the shape of the
// recorded stall: seven browser passes, one `repair` call, so the ledger held one round and
// the two stops below never had two of anything to compare. Recording is keyed on the
// observation's mtime, so `verify` writing the round and `repair` reading the same
// observation afterwards is one round, not two.
// `via` is which command is looking. Both record the same round -- keyed on the
// observation's mtime, so `verify` writing it and `repair` reading it afterwards is one
// round -- but only one of them is the step that groups the failures by file, and
// `verify` needs to know whether that step has been taken before it opens another
// browser. A run that alternates edits with `verify` never takes it: measured at 25
// browser passes against 2 `repair` calls, the second of them at minute 51 of 149.
export async function recordRound(appRoot, messages, observedAt, { via = 'verify', browserMs = null } = {}) {
  const target = path.join(appRoot, ROUNDS);
  const ledger = await readFile(target, 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => ({ schemaVersion: 1, rounds: [] }));
  const digest = fingerprint(messages);
  const shapeDigest = fingerprint([...new Set(messages.map(failureShape))]);
  const previous = ledger.rounds.at(-1);
  // Keyed on when the browser pass ran, not on what it found.
  //
  // `forge repair` is cheap and a run may read the same observation twice without
  // editing in between; that is one round. But a *stall* -- edits made, verify rerun,
  // identical failures -- produces a new observation with the same fingerprint, and
  // deduping on the fingerprint would swallow exactly the case this ledger exists to
  // catch. The observation's mtime separates them: same file, or a new one.
  if (previous?.observedAt !== observedAt) {
    ledger.rounds.push({
      digest, shapeDigest, observedAt, problems: messages.length, messages,
      ...(Number.isFinite(browserMs) ? { browserMs } : {}),
      ...(via === 'repair' ? { repaired: true } : {}),
    });
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(ledger, null, 2)}\n`);
  } else if (via === 'repair' && previous.repaired !== true) {
    // The round is already on the ledger because `verify` wrote it. This marks that its
    // findings have now been grouped by file, which is the thing the gate waits for.
    previous.repaired = true;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(ledger, null, 2)}\n`);
  }
  const digests = ledger.rounds.map(round => round.digest);
  let repeated = 1;
  for (let index = digests.length - 2; index >= 0 && digests[index] === digest; index -= 1) repeated += 1;
  // Same count, one comparison coarser. Rounds written before this field existed hold
  // `undefined`, and two of those are not a match -- the loop stops rather than reading
  // a ledger from an older run as a stall.
  const shapeDigests = ledger.rounds.map(round => round.shapeDigest);
  let repeatedShape = 1;
  for (
    let index = shapeDigests.length - 2;
    index >= 0 && shapeDigests[index] && shapeDigests[index] === shapeDigest;
    index -= 1
  ) repeatedShape += 1;
  const before = ledger.rounds.at(-2)?.messages ?? [];
  // Rounds since the failure count last reached a new low. Churn -- one failure closed
  // and another opened by the same edit -- carries a fresh fingerprint every round, so
  // the stall check above never sees it; this does, and it is the only other thing that
  // distinguishes a loop that is finishing from one that is circling.
  const counts = ledger.rounds.map(round => round.problems);
  let lowest = Infinity;
  let lastGain = 0;
  counts.forEach((count, index) => {
    if (count < lowest) { lowest = count; lastGain = index; }
  });
  return {
    round: ledger.rounds.length,
    repeated,
    repeatedShape,
    repaired: ledger.rounds.at(-1)?.repaired === true,
    // The failure count of every round so far. One line, and it is the only thing in the
    // ledger that shows a reader whether the loop is going anywhere.
    curve: ledger.rounds.map(entry => entry.problems),
    // What the loop has cost so far. A run cannot decide to stop spending on something
    // it is not shown the price of, and neither can the person reading over its
    // shoulder: the recorded loop paid 60-125 seconds a round, 36 times, and no line in
    // any output ever said so.
    browserSeconds: Math.round(
      ledger.rounds.reduce((total, entry) => total + (entry.browserMs ?? 0), 0) / 1000,
    ),
    lowest,
    withoutProgress: counts.length - 1 - lastGain,
    resolved: before.filter(message => !messages.includes(message)),
    appeared: ledger.rounds.length > 1 ? messages.filter(message => !before.includes(message)) : [],
    carried: messages.filter(message => before.includes(message)),
  };
}

// What the checker looked for — not what to do about it.
//
// This was a table of instructions ("write a real form, then useCreateRecord..."), and
// instructions are the wrong shape for two reasons. They go stale: a table can only
// carry the failures somebody already hit, and a code with no entry got nothing at all.
// And they are frequently wrong about the cause, because the same message has several:
// `missing create form` fires on a page with no form and on a page whose form is
// perfect but unmarked, and the instruction that fits the first sends the author to
// rewrite the second. Measured, two of five repair rounds made zero net progress.
//
// So each entry states the probe — the thing QA actually ran — as a fact, and the
// evidence block below states what the file actually contains. The author is the one
// who decides what to change; nothing here does it for them.
const CHECKS = {
  'active-role': {
    match: 'missing-active-role-projection',
    probe: 'QA read data-active-role off the page and found nothing carrying it. RoleSwitcher '
      + 'from @/business projects it.',
    reads: 'The product cannot tell which persona is signed in, so nothing on the page adapts to the role.',
  },
  'role-switcher': {
    match: 'missing-role-switcher',
    probe: 'QA looked for a visible persona control: data-role-switcher="true" with a '
      + 'data-role-option per role, or a select whose aria-label names 角色 / 身份 / role.',
    reads: 'There is no way to switch persona, so only one view of the product can be reached at all.',
  },
  'role-nav': {
    match: 'role-navigation-mismatch',
    probe: 'QA compared the Views this role may reach against the visible data-view-target '
      + 'elements on this route. CONTRACT.navigation[].roles is the expected set; an entry with '
      + 'no roles is reachable by everyone.',
    reads: 'This role reaches a different set of pages than the request said it should.',
  },
  'role-update': {
    match: 'role-update-action-mismatch',
    probe: 'The View declares an update action this role holds, and QA found no visible control '
      + 'offering it on the route. A control bound to a selected record is invisible on a cold '
      + 'route, where nothing is selected yet.',
    reads: 'This role is allowed to edit records here and the page offers no way to do it.',
  },
  'role-create': {
    match: 'role-create-action-mismatch',
    probe: 'Same probe, for create: the role may create here and no visible control offered it.',
    reads: 'This role is allowed to add records here and the page offers no way to do it.',
  },
  'same-projection': {
    match: 'role-product-projection-did-not-change',
    probe: 'QA rendered the product once per persona and compared what each one got: the '
      + 'pages reachable, the records visible, the business controls offered, and whether '
      + 'create and update were on screen. Two personas produced byte-identical answers. The '
      + 'contract gives them different grants, so something the grants describe is not '
      + 'reaching the page.',
    reads: 'Two personas see exactly the same product, though the request described them as '
      + 'having different access.',
  },
  'create-form': {
    match: 'missing create form',
    probe: 'QA locates a form as [data-view="EntityForm"][data-mode="create"] holding a visible '
      + 'input and a visible button[type="submit"], present on the route before any interaction. '
      + 'It never looks at the <form> tag, so a working visible form without that pair reads the '
      + 'same as no form.',
    reads: 'There is no working way to add a record on this page.',
  },
  'create-form-overlay': {
    match: 'create-form-not-in-an-overlay',
    probe: 'QA clicked the create entry, the form appeared, and it read the form\'s ancestors: on '
      + 'a View that lists records the create form has to sit inside something carrying '
      + 'role="dialog" -- Dialog/DialogContent, Sheet/SheetContent or Drawer/DrawerContent from '
      + 'components/ui. It found none, so the form opened in the page and pushed the records down '
      + 'behind it. The markers and the probe are unchanged: keep data-view="EntityForm" and '
      + 'data-mode="create" on the form inside the overlay.',
    reads: 'The add-record form pushes the page around instead of opening over it.',
  },
  'update-form-overlay': {
    match: 'update-form-not-in-an-overlay',
    probe: 'QA clicked the row\'s edit control, the form appeared, and it read the form\'s '
      + 'ancestors -- the same read the create half makes. It found nothing carrying '
      + 'role="dialog", so the edit form opened in the page: the form for the row that was '
      + 'clicked renders below every remaining row. Keep data-view="EntityForm" and '
      + 'data-mode="update" on the form inside a Dialog/Sheet/Drawer, and leave the control on '
      + 'its row -- what moves is the form, not what opens it. An in-row editor, fields '
      + 'replacing that one row\'s cells, is the other correct answer and does not trip this.',
    reads: 'Clicking edit on a row opens the form somewhere below the table, so the click reads '
      + 'as doing nothing.',
  },
  'create-form-pinned': {
    match: 'create-form-pinned-over-its-own-list',
    probe: 'QA loaded the route and found a create-mode form already visible above the records. '
      + 'The entry control is what opens the form; a form that is open before anything is clicked '
      + 'makes a reading surface open as data entry.',
    reads: 'The add-record form covers the list it is adding to, so the result is not visible.',
  },
  'update-entry': {
    match: 'missing update entry',
    probe: 'Same probe with data-mode="update".',
    reads: 'There is no way to open an existing record for editing.',
  },
  'form-fields': {
    match: 'create fields:',
    probe: 'QA read the form\'s input/select/textarea `name` attributes and compared them to the '
      + 'entity\'s declared fields. Every declared field is expected, including relations, images '
      + 'and owners; only createdTime is the database\'s.',
    reads: 'The add-record form is missing fields the record needs, or offers ones it does not have.',
  },
  'update-fields': {
    match: 'update fields:',
    probe: 'Same probe, on the update form.',
    reads: 'The edit form is missing fields the record needs, or offers ones it does not have.',
  },
  'unexpected-fields': {
    match: 'has unexpected visible fields',
    probe: 'An EntityList is held to an exact field projection — the `cols:` list beside this View '
      + 'in the brief. QA collected the marked fields on the route (data-field-name, data-column, '
      + 'and bare `th`; never a form label) and these were outside it.',
    reads: 'This page shows columns the request never asked for.',
  },
  'no-signature': {
    match: 'has no domain result signature',
    probe: 'QA identifies a route by data-domain-signature on the same node as data-view-id. '
      + 'ViewRoot and viewProps attach it from the contract, so a root that is neither is the only '
      + 'way to reach this. It is not a data-binding failure.',
    reads: 'A command runs and the page shows nothing that says it worked.',
  },
  'no-facts': {
    match: 'has no observable domain result facts',
    probe: 'QA found no record-bearing element on the route — no data-record-id, no bound field, '
      + 'no marked empty state.',
    reads: 'A command reports success without showing what actually changed.',
  },
  'detail-outcome': {
    match: 'missing-detail-outcome',
    probe: 'QA snapshotted the visible [role="dialog"], [data-record-detail] and '
      + '[data-result-region] elements, clicked the record, and compared. Nothing new appeared, '
      + 'the URL did not change, and the record set was the same.',
    reads: 'Opening a record does not show the outcome of what was done to it.',
  },
  'record-entry': {
    match: 'not interactive',
    probe: 'QA looked for the control that opens this record: [data-action="select"], or a button '
      + 'inside [data-business-action="update"].',
    reads: 'Rows on this page look clickable and are not.',
  },
  'transitions': {
    match: 'state-transition',
    probe: 'The lifecycle declares transitions from this record\'s state and QA found no control '
      + 'taking them. useTransitions(entity, record) returns the legal ones with an `allowed` flag '
      + 'per this actor, and useRecordActions(entity, record) does the same for the declared '
      + 'commands — filtering CONTRACT.actions by entity instead draws a later step\'s command on '
      + 'a record standing at an earlier one.',
    reads: 'A status cannot be moved through the steps the request described.',
  },
  'house-style': {
    match: 'disagrees with itself about',
    probe: 'The browser pass measures four decisions on every rendered View surface — the face '
      + 'a page title is set in, the face body text is set in, the frame around a record '
      + '(radius, border, elevation) and the shape of a command (radius, letter case) — and '
      + 'reports whichever page disagrees with the majority of the others. There is no chosen '
      + 'comp to check against; the pages have to agree with each other, and this is what '
      + 'catches it when they drift.',
    reads: 'Two pages of this product look like two products.',
  },
  // The collector writes two different sentences for what looks, from the plan's
  // structured `category`/`message` shape, like one problem -- and only the second one
  // had an entry here. A 19-page product measured a live run against read the first
  // one, unmatched, on view after view ("workspace-dashboard did not render declared
  // field period", "contract-versions did not render declared field filename"), got no
  // `check`/`checks` entry for any of them, and spent 29 minutes reading
  // `browser-qa-collector.mjs`'s own source by hand instead -- the exact failure mode
  // `askable()` in `stages.mjs` exists to prevent for the static gates, recurring here
  // because this file's own inline explanation, not `forge explain`, is what `repair`'s
  // `how` field points a reader at first.
  'field-missing': {
    match: 'did not render declared field',
    probe: 'QA looked for the field\'s own name or label anywhere on the route -- a visible '
      + 'th/dt/label/[data-field-name] carrying it -- and found none at all. This fires before '
      + 'binding is ever checked: nothing on the page names this field, not even without a '
      + 'value beside it.',
    reads: 'A field the request named does not appear on this page at all -- not its label, not a value.',
  },
  'field-binding': {
    match: 'did not bind declared field',
    probe: 'QA counts a field rendered when a visible th/dt/label/[data-field-name] carries its '
      + 'name or label, and bound only when a visible value sits with it — dt→dd, th→a cell in '
      + 'that column, [data-field-name]→its own text, a nested [data-field-value], or a control. '
      + 'A photograph counts: an `<img src>`, a `<picture>`, a `<video>` or a background-image in '
      + 'that slot binds the field, so an `image` column is answered by rendering the picture and '
      + 'never by printing its URL beside it. What does not count is a marked element whose whole '
      + 'text is the field\'s own label — that is the header, not the value.',
    reads: 'The field\'s label is shown, but no value is bound beside it.',
  },
  'contract-vocabulary': {
    match: "the contract's field name",
    probe: 'The projection gate binds a field when a th carries its name OR its contract label, so '
      + 'printing the name passes every gate and ships the schema to the reader. Use the label the '
      + 'contract declares -- fieldContract(entity, field).label, or entityFields(entity) for the '
      + 'whole set -- and the binding is unchanged.',
    reads: 'This page names something differently from the rest of the product.',
  },
  'relation-id': {
    match: 'a stored record id',
    probe: 'A relation rendered as its stored id binds the field and tells the reader nothing. Read '
      + 'the related record and render its primary field: useRecord(relationEntity, id), or resolve '
      + 'it from the list you already loaded with useRecords(relationEntity).',
    reads: 'A linked record shows a raw id instead of its name.',
  },
  'nav-control': {
    match: 'has no reachable navigation control',
    probe: 'Every route needs a visible destination per reachable View. A navigation that collapses '
      + 'behind a menu is opened only through data-navigation-toggle="true" on the control that '
      + 'opens it.',
    reads: 'This page exists and nothing in the product links to it.',
  },
  'unverified-action': {
    match: 'unverifiedBusinessActionTargets',
    probe: 'First: is this a command at all? The classifier reads labels against a verb list '
      + 'that includes 查看/view and exempts anything inside [data-view-target], so a plain '
      + 'cross-page link reading 查看全部 lands here only for lacking that marker — spread '
      + 'viewTargetProps(viewId) onto it, or use ViewLink, and it is exempt. Deleting the link '
      + 'silences this too, and costs the product an entry it needed; a run that deleted 查看全部 '
      + 'and 打开完整编辑页 went green with less product than it started with. If it really is a '
      + 'command: QA clicked it and could not observe a result it could attribute to the '
      + 'declared action — no persisted change it could read back, no query, no navigation, no '
      + 'disclosure, no download. A form that rejected its own submit — a required field the '
      + 'pass could not fill — looks the same from outside as a command that does nothing. So '
      + 'does a handler that only opens a toast: `Acender vela` shipped announcing `Vela acesa '
      + 'com carinho` over no tribute, no count and no state, and reads as done from the page. '
      + '`forge verify`\'s `inert` gate names those before the browser opens, under '
      + '`announceOnly`.',
    reads: 'A button runs a command nothing can confirm is the right one.',
  },
  'unverified-label': {
    match: 'unverifiedBusinessActionLabels',
    probe: 'Same probe, reported by label rather than by target: this text reads as a declared '
      + 'business command and no observable result followed it. Check first whether it is a '
      + 'navigation link that needs data-view-target rather than a command that needs a result.',
    reads: 'A button label cannot be tied to any command the request asked for.',
  },
  'pointer-inert': {
    match: 'pointerInertControls',
    probe: 'QA found an element styled `cursor: pointer` that holds no control and contains '
      + 'none: it invites a click and cannot take one. A 通知中心 panel of bordered, '
      + 'hover-lit cards that did nothing when clicked is the shape this exists for — the '
      + 'labels were nouns, so no other check saw it.',
    reads: 'A control looks clickable and does nothing when clicked.',
  },
  'inert-action': {
    match: 'inertActionFailures',
    probe: 'A visible control read as a business command and produced no observable result. Text '
      + 'matching a declared action label is treated as that command, even inside a heading.',
    reads: 'A button is present and pressing it changes nothing.',
  },
};

// Matched against the category as well as the message, because some probes are
// identified by the bucket they arrive in rather than by any word in the text:
// `unverifiedBusinessActionTargets` messages read `<view>:create:<label>` and contain
// nothing to key on. `inertActionFailures` had the same shape and had been keyed on a
// string its messages never carry, so it never matched either.
function checkKeyFor(category, message) {
  const subject = `${category}::${message}`;
  for (const [code, entry] of Object.entries(CHECKS)) {
    if (subject.includes(entry.match)) return code;
  }
  return null;
}

// The View a failure is about, from the several shapes the collector writes it in:
// `<viewId>:detail`, `view=<viewId>:`, `<viewId> has no ...`, `...:view=<viewId>`.
//
// Matched by hand rather than by a built regex. View ids are kebab-case, so the only
// question is whether the characters either side of a hit are part of another id --
// `plan` must not match inside `plan-board`. Building a pattern per view means
// escaping user-supplied ids into a regex, which is a sharper edge than the check.
const ID_CHARS = /[a-z0-9-]/u;

export function viewIdOf(message, knownViews) {
  const text = String(message);
  // The collector states the View it searched as `view=<id>`, and since it also quotes the
  // buttons it found there, the scan below now reads attacker-free but author-written text:
  // a button labelled with another View's name would win the scan on length alone. An
  // explicit claim beats a scan whenever the message makes one.
  const claimed = text.match(/(?:^|:)view=([A-Za-z0-9_-]+)/u)?.[1];
  if (claimed && knownViews.includes(claimed)) return claimed;
  // Longest first: `treatment-plan-management` contains no other id, but a shorter id
  // that is a prefix of a longer one would win on a plain scan.
  for (const view of [...knownViews].sort((left, right) => right.length - left.length)) {
    let index = text.indexOf(view);
    while (index !== -1) {
      const before = index === 0 ? '' : text[index - 1];
      const after = text[index + view.length] ?? '';
      if (!ID_CHARS.test(before) && !ID_CHARS.test(after)) return view;
      index = text.indexOf(view, index + 1);
    }
  }
  return null;
}

// What the author's own file contains, against what the probe looked for.
//
// The half a rule table cannot have. `missing create form` is the same message whether
// the form is absent or merely unmarked, and only the file can say which — so the file
// is read and the facts are reported beside the failure, and the author draws the
// conclusion. It follows local imports one level, because a page that delegates its
// table and its forms to a shared component has none of these markers in it and the
// evidence would otherwise read as "you have nothing", which is both wrong and the
// most misleading thing this could say.
const SIGNALS = [
  ['ViewRoot or viewProps', /\bViewRoot\b|\bviewProps\b/u],
  ['<form>', /<form\b/u],
  ['submit button', /type=["']submit["']/u],
  ['data-view="EntityForm"', /data-view=["']EntityForm["']/u],
  ['data-mode create/update', /data-mode=/u],
  ['named form inputs', /\bname=\{?["'`]?\$?\{?(?:field\.name|[a-z][A-Za-z0-9]*)["'`]?\}?/u],
  ['data-record-id', /data-record-id/u],
  ['data-record-detail', /data-record-detail/u],
  ['data-action="select" or recordEntryProps', /recordEntryProps|data-action=["']select["']/u],
  ['field markers', /fieldProps|FieldPair|data-field-name/u],
  ['useRecords', /\buseRecords\b/u],
  ['useTransitions', /\buseTransitions\b/u],
  ['useRecordActions', /\buseRecordActions\b/u],
  ['RoleSwitcher', /\bRoleSwitcher\b/u],
  ['ViewNav or data-view-target', /\bViewNav\b|data-view-target|viewTargetProps/u],
];

const LOCAL_IMPORT = /from\s+['"](@\/[^'"]+|\.[^'"]+)['"]/gu;

async function readSource(appRoot, relative) {
  for (const candidate of [relative, `${relative}.tsx`, `${relative}.ts`, `${relative}/index.tsx`, `${relative}/index.ts`]) {
    const text = await readFile(path.join(appRoot, candidate), 'utf8').catch(() => null);
    if (text !== null) return { path: candidate, text };
  }
  return null;
}

async function fileEvidence(appRoot, relative) {
  const entry = await readSource(appRoot, relative);
  if (!entry) return null;
  const scanned = [entry.path];
  let source = entry.text;
  for (const match of entry.text.matchAll(LOCAL_IMPORT)) {
    const specifier = match[1];
    // The runtime is not the author's and its markers are not evidence about their
    // page; `@/components/ui` is 53 primitives that mention none of this anyway.
    if (specifier.startsWith('@/business') || specifier.startsWith('@/components/ui')
      || specifier.startsWith('@/contract') || specifier.startsWith('@/lib')) continue;
    const target = specifier.startsWith('@/')
      ? path.join('client/src', specifier.slice(2))
      : path.join(path.dirname(entry.path), specifier);
    const imported = await readSource(appRoot, target);
    if (!imported || scanned.includes(imported.path)) continue;
    scanned.push(imported.path);
    source += `\n${imported.text}`;
  }
  const has = SIGNALS.filter(([, pattern]) => pattern.test(source)).map(([label]) => label);
  return {
    ...(scanned.length > 1 ? { scanned } : {}),
    has,
    missing: SIGNALS.filter(([label]) => !has.includes(label)).map(([label]) => label),
  };
}

// The buckets that lead the plan, in the order a reader wants them.
const CATEGORIES = [
  'routeStateFailures', 'inertActionFailures', 'formProjectionFailures', 'identityFailures',
  'unverifiedBusinessActionTargets', 'unverifiedBusinessActionLabels',
  'searchBindingFailures', 'disclosureFailures', 'mapFailures', 'chartFailures',
  'controlLayoutFailures', 'pageHierarchyFailures', 'hiddenCriticalControls',
  'duplicateSemanticSections', 'periodFailures', 'unnamedInteractiveControls',
  'visibleInertControls', 'undersizedTouchTargets', 'serverErrors', 'consoleErrors',
];

// What is not a finding: successes, and the metadata beside them.
//
// The list above used to be the whole story, and it was missing two buckets the
// collector had been writing all along. A packaged run reported 10 distinct failures
// and this plan said 2 — the six `unverifiedBusinessActionTargets` and the
// `unverifiedBusinessActionLabels` beside them were dropped without a word, which
// reads as "you are nearly done" to anyone who trusts the plan over the raw output.
//
// So the sweep is inverted: anything array-shaped that is not a known success or a
// known measurement is a finding, whether or not this file has heard of it. An
// unfamiliar bucket arrives under its own name with no `check` — less useful than a
// probe, and incomparably more useful than silence.
const NOT_FINDINGS = /^(?:verified|primaryTaskFlows$|images$|viewport$|completed$|horizontalOverflow$)/u;

// The hand-off.
//
// `stalled` has always ended with "report the remaining failures rather than spending a
// fourth browser pass on them", and that sentence is addressed to the model. Nothing wrote
// anything down, no command in the CLI produces a delivery document, and whether the person
// who asked for the product ever heard about a defect depended on a run remembering to
// mention it after ninety-six minutes and six hundred tool calls. The measured run did not.
//
// So the sentence gets an artifact. Three rules hold it to being useful:
//
//   It says what a person will find, not what the checker looked for. `probe` above is the
//   author's half -- selectors, markers, DOM contracts -- and handing that to the person who
//   asked for an HR system is not disclosure, it is a different kind of silence. `reads` is
//   the same failure stated as a fact about the product.
//
//   It never invents. A failure whose check this file does not recognise is listed under its
//   own category with the View it landed on and nothing else. "Unrecognised" is a true thing
//   to say; a guessed sentence is not.
//
//   It does not release anything. This is a report, and the run still stops. What the person
//   does with it -- ship it, re-prompt for it, drop the feature -- is theirs, and a pipeline
//   that decided that for them by counting its own failed rounds would be lowering its bar
//   and calling it a policy.
const HANDOFF = '.manus/forge-handoff.md';

function personaOf(message) {
  return String(message).match(/^role-[a-z-]+-mismatch:([A-Za-z0-9_-]+)/u)?.[1] ?? null;
}

export function handoffItems(buckets, contract) {
  const titleOf = viewId => (contract?.app?.views ?? [])
    .find(view => view.id === viewId)?.title ?? viewId ?? null;
  const items = [];
  for (const bucket of buckets) {
    for (const problem of bucket.problems) {
      const check = problem.check ? CHECKS[problem.check] : null;
      const persona = personaOf(problem.message);
      items.push({
        page: titleOf(bucket.view),
        ...(persona ? { persona } : {}),
        reads: check?.reads ?? null,
        category: problem.category,
        file: bucket.file,
        evidence: problem.message,
      });
    }
  }
  return items;
}

function handoffMarkdown(items, { pack, rounds }) {
  const named = items.filter(item => item.reads);
  const unnamed = items.filter(item => !item.reads);
  const line = item => [
    `- **${item.page ?? item.file}**${item.persona ? ` — ${item.persona}` : ''}: ${item.reads}`,
    `  <sub>${item.file} · \`${item.evidence}\`</sub>`,
  ].join('\n');
  return [
    '# What this product does not do yet',
    '',
    `The browser pass reported the same ${items.length} finding(s) on ${rounds} consecutive `
      + 'runs. The edits between those runs did not move them, so they are written down here '
      + 'instead of being attempted again.',
    '',
    'Nothing has been released on the strength of this file. It exists so the decision — ship '
      + 'it as is, ask for it again in a follow-up, or drop the feature — is made by the person '
      + 'who asked for the product rather than by a failed round count.',
    '',
    ...(named.length > 0 ? ['## In the product', '', ...named.map(line), ''] : []),
    ...(unnamed.length > 0
      ? [
        '## Reported, not yet translated',
        '',
        'These have no plain-language statement in this pipeline yet. They are listed exactly '
          + 'as the checker wrote them rather than guessed at.',
        '',
        ...unnamed.map(item => `- ${item.page ?? item.file} · ${item.category}: \`${item.evidence}\``),
        '',
      ]
      : []),
    '## If you want any of these fixed',
    '',
    'Say what the product should do, not what the checker wants — "the recruiting manager '
      + 'should be able to add a candidate from the board" is actionable; the evidence strings '
      + 'above are for whoever picks the work up.',
    '',
    `<sub>pack: ${pack ?? 'unknown'}</sub>`,
    '',
  ].join('\n');
}

async function writeHandoff(appRoot, buckets, contract, rounds) {
  const items = handoffItems(buckets, contract);
  const file = path.join(appRoot, HANDOFF);
  const written = await mkdir(path.dirname(file), { recursive: true })
    .then(() => writeFile(file, handoffMarkdown(items, { pack: contract?.app?.packId ?? null, rounds })))
    .then(() => true, () => false);
  return {
    ...(written ? { file } : {}),
    findings: items.length,
    // Said here rather than only in the file, because the run reads this and the person
    // reads that, and the run is the one that has to not release.
    released: false,
    relay: 'Give the person who asked for the product the `In the product` section of that '
      + 'file, in the language they wrote the request in. It is written as what they will '
      + 'find when they use it; the evidence strings under each line are for whoever picks '
      + 'the work up and are not for them. Then stop — this is a report, not a release, and '
      + 'the decision to ship as is, to ask again for one of these, or to drop the feature '
      + 'is theirs.',
  };
}

// `via` defaults to the command. `verify` reads this same plan to get its convergence
// verdict, and that read must not count as the grouping step it is gating on.
export async function repairPlan(appRoot, { via = 'repair' } = {}) {
  const observationPath = path.join(appRoot, '.manus/browser-observation.json');
  const observation = await readFile(observationPath, 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!observation) {
    return {
      status: 'nothing-to-repair',
      detail: `no ${observationPath}. Run \`forge verify\` first — the browser pass writes it.`,
    };
  }

  const contract = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => ({}));
  const views = (contract.app?.views ?? []).map(view => view.id).filter(Boolean);
  // What the contract already makes unsatisfiable. Subtracted from the plan rather
  // than filed under a file, because filing it under `App.tsx` is what made two of
  // five measured rounds spend their edits on a thing no edit reaches.
  const { duplicateRoleProjections, unrepairableMessages } = await import('./contract-defects.mjs');
  const roleGroups = duplicateRoleProjections(contract);
  const unrepairable = unrepairableMessages(roleGroups);

  // One entry per distinct failure, with the viewports it appeared on. The same defect
  // is reported once per viewport, and a plan that lists it twice reads as two.
  const byMessage = new Map();
  for (const viewport of ['desktop', 'mobile']) {
    const buckets = Object.entries(observation[viewport] ?? {})
      .filter(([key, value]) => Array.isArray(value) && !NOT_FINDINGS.test(key))
      .map(([key]) => key)
      .sort((left, right) => {
        const rank = key => (CATEGORIES.indexOf(key) + 1 || CATEGORIES.length + 1);
        return rank(left) - rank(right) || left.localeCompare(right);
      });
    for (const category of buckets) {
      for (const message of observation[viewport]?.[category] ?? []) {
        const key = `${category}::${message}`;
        const entry = byMessage.get(key) ?? { category, message, viewports: [] };
        entry.viewports.push(viewport);
        byMessage.set(key, entry);
      }
    }
  }
  if (byMessage.size === 0) {
    await recordRound(appRoot, [], await stat(observationPath).then(info => info.mtimeMs, () => 0), { via });
    return { status: 'clean', detail: 'the browser pass reported no failures' };
  }

  const observedAt = await stat(observationPath).then(info => info.mtimeMs, () => 0);
  const history = await recordRound(
    appRoot, [...byMessage.values()].map(entry => entry.message), observedAt, { via },
  );
  const appeared = new Set(history.appeared);
  const used = new Set();
  const notYours = [];
  const files = new Map();
  for (const entry of byMessage.values()) {
    if (unrepairable.has(entry.message)) {
      notYours.push(entry.message);
      continue;
    }
    const view = viewIdOf(entry.message, views);
    const candidate = view ? `client/src/pages/views/${view}.tsx` : null;
    const file = candidate && await access(path.join(appRoot, candidate)).then(() => true, () => false)
      ? candidate
      // Not attributable to one View: a persona control, the navigation, a label that
      // collides with an action name. Those live in the shell or wherever the text is.
      : 'client/src/App.tsx (or wherever this surface is authored)';
    const bucket = files.get(file) ?? { file, view, problems: [] };
    const key = checkKeyFor(entry.category, entry.message);
    if (key) used.add(key);
    bucket.problems.push({
      category: entry.category,
      message: entry.message,
      viewports: entry.viewports.length === 2 ? 'both' : entry.viewports[0],
      ...(key ? { check: key } : {}),
      // The round-two arrivals, flagged. Everything unflagged survived the last round
      // of edits -- measured, 31 of 35 -- so marking the small set says the same thing
      // as marking the large one and costs a tenth as much. Without either, the plan
      // is a full reprint and nothing separates "still broken" from "broken by the fix".
      ...(appeared.has(entry.message) ? { new: true } : {}),
    });
    files.set(file, bucket);
  }

  // The collector's own coded batch, if it wrote one. Kept beside the grouping rather
  // than merged into it: it is the other pipeline's ordering of the same failures, and
  // two orderings of one list is more useful than a merge that loses both.
  const batch = await readFile(path.join(appRoot, '.manus/active-repair.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);

  const ordered = [...files.values()].sort((left, right) => right.problems.length - left.problems.length);
  // Read once per file, after grouping, so a file with six problems is scanned once.
  for (const bucket of ordered) {
    const relative = bucket.file.split(' (')[0];
    const evidence = await fileEvidence(appRoot, relative);
    if (!evidence) continue;
    bucket.evidence = evidence;
    if (bucket.view) {
      // The exact projection this View is held to, beside the fields the file marks.
      // Comparing the two is the whole of `has unexpected visible fields`, and neither
      // half is visible from the page alone.
      const declared = (contract.app?.views ?? []).find(view => view.id === bucket.view);
      const columns = [
        ...(Array.isArray(declared?.columns) ? declared.columns : []),
        ...(Array.isArray(declared?.cardFields) ? declared.cardFields : []),
      ].filter(Boolean);
      if (columns.length > 0) bucket.evidence.declaredColumns = columns;
    }
  }
  // Three verdicts, and only one of them is a clean "keep going". Neither of the other
  // two counts rounds: they read what the rounds did.
  // Byte-identical rounds, or rounds that are the same claims wearing different bytes
  // while the count refuses to fall. The second clause needs both halves: the same
  // shapes with a falling count is a run closing failures one at a time, which is a run
  // finishing its job and must never be stopped.
  const churning = history.repeatedShape > STALL_LIMIT && history.withoutProgress >= STALL_LIMIT;
  const stalledRounds = Math.max(history.repeated, churning ? history.repeatedShape : 1);
  const runaway = history.round >= RUNAWAY_LIMIT;
  const verdict = history.repeated > STALL_LIMIT || churning || runaway
    ? 'stalled'
    : history.withoutProgress >= NO_PROGRESS_LIMIT
      ? 'not-converging'
      : 'converging';
  return {
    status: verdict === 'converging' ? 'repair-required' : verdict,
    problems: byMessage.size - notYours.length,
    // Decoupled from the verdict on purpose.
    //
    // Refusing the browser pass is dangerous -- a stop a converging run cannot clear is
    // what shipped defects in a measured run -- so `stalled` stays strict: three rounds
    // of the same claims *and* a count that has stopped falling.
    //
    // Requiring the grouping step is not dangerous. `forge repair` reads the observation
    // already on disk, opens no browser, and costs one command. Two rounds reporting the
    // same claims is enough to know the run is guessing at which file to open, and that
    // is exactly the question the grouping answers. Recorded runs never asked it on their
    // own: 25 browser passes, 2 `repair` calls, the last 98 minutes before the end.
    groupingRequired: history.repeatedShape >= STALL_LIMIT && !history.repaired,
    progress: {
      round: history.round,
      ...(history.resolved.length > 0 ? { resolved: history.resolved.length } : {}),
      ...(history.carried.length > 0 ? { carried: history.carried.length } : {}),
      ...(history.appeared.length > 0 ? { appeared: history.appeared.length } : {}),
      ...(history.repeated > 1 ? { unchangedRounds: history.repeated } : {}),
      ...(history.repeatedShape > history.repeated
        ? { roundsReportingTheSameFailures: history.repeatedShape }
        : {}),
      ...(history.withoutProgress > 0 ? { roundsWithoutProgress: history.withoutProgress } : {}),
      // Always, not only when it is bad news. The count and the price are facts about
      // the round, and a reader deciding whether to keep going needs both.
      failureCurve: history.curve,
      ...(history.browserSeconds > 0 ? { browserSecondsSoFar: history.browserSeconds } : {}),
      repaired: history.repaired,
    },
    ...(verdict === 'stalled'
      ? {
        stop: runaway && history.repeated <= STALL_LIMIT && !churning
          ? `${history.round} rounds. The failures are still moving (${history.curve.join(' → ')}), `
            + `and this loop has spent ${history.browserSeconds}s of browser time, so nothing here `
            + 'says the next round would fail — it says nobody has looked at this in a long '
            + 'while. Report what is left and what was fixed, and let the person who asked '
            + 'decide whether to keep paying. `--force-browser` continues.'
          : `the same ${byMessage.size} failure(s) survived ${stalledRounds} rounds of `
          + 'edits'
          + (churning && history.repeated <= STALL_LIMIT
            ? ' — the wording moved (a line number, a call log, a QA sentinel) and the claims '
              + 'did not'
            : '')
          + '. Another pass at the same files will not move them: either the defect is '
          + 'upstream of what you can edit, or the repair is aimed at the wrong file. Report '
          + 'the remaining failures rather than spending a fourth browser pass on them.',
        handoff: await writeHandoff(appRoot, ordered, contract, stalledRounds),
      }
      : {}),
    ...(verdict === 'not-converging'
      ? {
        stop: `${history.withoutProgress} rounds without progress: the failure count has not gone `
          + `below ${history.lowest} since round ${history.round - history.withoutProgress}, though `
          + 'the messages keep changing. That is churn, not convergence -- the edits are opening '
          + 'about as much as they close. Change which files you edit rather than how, or report '
          + 'the remaining failures with what was fixed. This is a warning and not a stop: '
          + '`verify` still opens the browser under it, nothing here budgets rounds, and the '
          + 'verdict clears the moment the count falls again.',
      }
      : {}),
    files: ordered,
    ...(notYours.length > 0
      ? {
        notYours: {
          problems: notYours,
          cause: roleGroups.map(group => `${group.join(', ')} hold identical navigation and grants`),
          detail: 'Reported by the browser pass and unreachable from any page: two identical '
            + 'permission maps render the same product by definition. Do not spend a round on '
            + 'these. If the personas are meant to differ, the contract has to — `forge extend` '
            + 'can grant one of them something the others lack.',
        },
      }
      : {}),
    // One copy of each piece of advice this round refers to, keyed by the code the
    // problems above carry.
    ...(used.size > 0
      ? { checks: Object.fromEntries([...used].map(code => [code, CHECKS[code].probe])) }
      : {}),
    ...(batch?.issueBatch?.immediate?.length > 0
      ? { blockFirst: batch.issueBatch.immediate.map(issue => issue.message) }
      : {}),
    // Said explicitly because the recorded failure mode of every repair flow in this
    // corpus is retrying between edits: each retry costs a browser pass and the next
    // one re-reports what the previous edit had not reached yet.
    how: 'Each problem names the `check` that produced it; `checks` says what that check '
      + 'looked for, and `evidence` says what your file contains. Nothing here prescribes a '
      + 'fix — decide it from the two. Then fix every file in one pass and run `forge verify` '
      + 'once: the browser pass is the expensive stage, and re-verifying between edits '
      + 're-reports whatever the last edit had not reached yet.',
    // `stalled` is the one verdict that withholds it: the same failures, three times,
    // and a fourth browser pass buys the same list again. `not-converging` still names
    // the next step, because the run may have a fix the last three rounds did not try --
    // it is a warning that the count has flatlined, not a ceiling on how many defects a
    // run is allowed to close.
    ...(verdict === 'stalled' ? {} : { next: `forge verify ${appRoot}` }),
  };
}
