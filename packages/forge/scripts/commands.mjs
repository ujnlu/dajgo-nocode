// The command list, stated once.
//
// It used to be written out three times -- the header comment in `forge.mjs`, the
// `USAGE` string `--help` prints, and the list the unknown-command error names -- and
// all three had drifted apart. Measured on the checkout that prompted this file: 19
// commands, and no surface carried all of them. `restore` was in the header comment
// and in neither of the two a run can actually reach, `drop` was in none of the three,
// and `data` was missing from the error list. A command a run cannot discover without
// reading `scripts/` is a command that does not exist, because SKILL.md forbids
// reading `scripts/`.
//
// So: one table, rendered into every surface, with `tests/forge.test.mjs` asserting it
// against the dispatch in `forge.mjs` itself. Adding a branch there without a row here
// now fails a test instead of quietly shipping an undiscoverable command.
export const COMMANDS = [
  {
    name: 'doctor',
    args: '[<app-root>]',
    summary: 'can this install run; with a root, did it build that',
  },
  {
    name: 'brief',
    args: '<root> --prompt-stdin',
    summary: 'match an industry pack, resolve entities, join knowledge',
  },
  {
    name: 'reconcile',
    args: '<root>',
    summary: 'business nouns the prompt named and the domain does not carry',
  },
  {
    name: 'derive',
    args: '<root> --stdin',
    summary: 'author the domain when no pack carries it',
  },
  {
    name: 'extend',
    args: '<root> --stdin',
    summary: 'add an entity, field, View or command the pack lacked',
  },
  {
    name: 'restore',
    args: '<root> <Entity...>',
    summary: 'give back the pack Views prompt-scope pruning removed',
  },
  {
    name: 'drop',
    args: '<root> <Entity...>',
    summary: 'remove an entity the product does not need (`reconcile` for candidates)',
  },
  {
    name: 'scaffold',
    args: '<root>',
    summary: 'database, domain API, contract, business layer, empty pages',
    // Which database the product gets is decided here and nowhere else. Asked directly:
    // "创建的APP默认都走sqlite存储吗?" -- and the answer used to be yes unconditionally, but
    // not for the reason a reader would guess. `resolveDatabaseTarget` refuses to default at
    // all, and `local-sqlite` separately demands an explicit local-only intent; both were
    // satisfied by `--runtime auto` resolving to `local`, and nothing ever read the request.
    // `database-request.mjs` supplies the missing half: the request now selects the target
    // and these flags override it. A request naming no database still takes the old path
    // byte for byte -- see `references/generated-shell.md`.
    notes: [
      'the request chooses: naming MySQL or Supabase scaffolds onto it, naming none is SQLite',
      '--database-tool execute_sql (MySQL) | supabase_execute_sql (Postgres, RLS-authorized)',
      '--runtime local|remote (default local): local is SQLite in generated-app/.data',
      'the database is fixed at scaffold — changing it later is DATABASE_TARGET_CONFLICT',
      '<root>/database-target.json records which provider, and out of which sentence',
    ],
  },
  {
    name: 'data',
    args: '<root> <zip|dir>',
    summary: 'profile an attachment: columns, types, sample rows',
    notes: [
      '--samples 3..5: rows per file shown (default 3)',
      ['<root> --apply', 'compile every row into the seed, none through context'],
    ],
  },
  {
    name: 'fixtures',
    args: '<root> [--apply]',
    summary: 'the records the product opens with',
  },
  {
    name: 'install',
    args: '<root>',
    summary: 'materialize the primitives the product imports',
  },
  {
    name: 'verify',
    args: '<root> [--static]',
    summary: 'static gates, then one browser QA pass',
    notes: ['--static: the static half only, for the edit/typecheck loop'],
  },
  {
    name: 'repair',
    args: '<root>',
    summary: "the browser pass's findings, grouped by file",
  },
  {
    name: 'menu',
    args: '',
    summary: 'the base primitives and structures',
  },
  {
    name: 'facts',
    args: '<root> [--section|--search]',
    summary: "the pack's rows the brief summarized away",
  },
  {
    name: 'payload',
    args: 'derive | extend',
    summary: 'the JSON shape that command reads from stdin, with an example',
  },
  {
    name: 'explain',
    args: '"<a message a gate printed>"',
    summary: 'the rule behind it, and what to change',
  },
  {
    name: 'cost',
    args: '<root>',
    summary: 'what this run put in context, and what it spent',
  },
  {
    name: 'precompute',
    args: '',
    summary: 'rebuild the offline projections (build step)',
  },
  {
    name: 'compare',
    args: '',
    summary: 'this pipeline against the compiler-led one',
  },
];

// Two columns, both measured from the table: the name, then what it takes. Kept as a
// computation rather than as spaces someone has to re-align after every rename.
function columns() {
  return {
    name: Math.max(...COMMANDS.map(entry => entry.name.length)) + 2,
    args: Math.max(
      ...COMMANDS.flatMap(entry => [
        entry.args.length,
        ...(entry.notes ?? []).map(note => (Array.isArray(note) ? note[0].length : 0)),
      ]),
    ) + 2,
  };
}

// The `--help` body. Printed, never thrown: `forge --help` once answered
// `Unknown command: --help` and then listed the commands inside the error, which is
// the information the reader asked for delivered as a failure.
export function usage() {
  const width = columns();
  const lines = [];
  const row = (name, args, summary) =>
    `  ${name.padEnd(width.name)}${args.padEnd(width.args)}${summary}`.trimEnd();
  for (const entry of COMMANDS) {
    lines.push(row(entry.name, entry.args, entry.summary));
    for (const note of entry.notes ?? []) {
      const [args, summary] = Array.isArray(note) ? note : ['', note];
      lines.push(row('', args, summary));
    }
  }
  return `forge — generate a business web application from a prompt.

${lines.join('\n')}

Read SKILL.md for the flow, and references/authoring-contract.md for what a page
must satisfy. Pass --input-tokens / --output-tokens on any command to record the
model's own usage alongside what the command emitted.
`;
}

// What an unknown command is answered with. The same names as `--help`, because the
// two lists disagreeing is how `restore` became unreachable.
export function unknownCommand(given) {
  return `Unknown command: ${given ?? '(none)'}. `
    + `Use ${COMMANDS.map(entry => entry.name).join(' | ')}. `
    + 'Run `forge --help` for what each one takes.';
}
