// The line between what the AI owns and what it may not move.
//
// The premise of this skill is that the AI controls the product completely. That is
// true of everything a reader would call design -- layout, hierarchy, composition,
// which primitive or none, copy, colour, density -- and of the routing shell around
// it. It is not true of two narrow things, and both are narrow for a reason that
// survived being tested.
//
// Business truth, because a product that renders a state field as free text and
// drops the transition is not a cheaper version of the application; it is a
// different, wrong one. The state machines and rules in the brief were derived
// offline from real applications and they are the asset.
//
// Observable markers, because the QA pass at the end reads them rather than looking
// at the page. `data-view-id` is how a View is found at all; without it a perfect
// page is unverifiable, which at delivery time is indistinguishable from broken.

export function authoringContract({ domain, knowledge }) {
  const stateful = Object.entries(knowledge.perEntity ?? {})
    .flatMap(([entity, facts]) =>
      (facts.stateMachines ?? [])
        .filter(machine => machine.lifecycle)
        .map(machine => `${entity}.${machine.field}`),
    );
  return {
    yoursCompletely: [
      'Page composition, layout, hierarchy, and responsive behaviour.',
      'The routing shell, the navigation and the chrome: `App.tsx` is a starting '
        + 'point, not a frozen surface.',
      'Which primitive carries a meaning and where native JSX carries it better. '
        + 'Nothing has to be used.',
      'Copy, tone, colour, density, and the visual identity of every surface.',
      'Information architecture: how the reference views and their regions merge, '
        + 'split, or disappear.',
    ],
    // The one thing the freedom above is not. A delivered ops product answered
    // "compose the pages however you like" with a single home-grown `OpsView` and
    // twenty-six one-line Views configuring it, so the dish catalogue carried the
    // waitlist's search box, header and empty state -- one page wearing thirty names,
    // and every gate passed. `page-authorship` refuses it now; this is what it refuses.
    sharedNotSubstituted:
      'Share primitives, styles and small parts freely. Do not share the page: a View '
      + 'whose whole body is `return <SomeRenderer viewId=... entity=... />` has not been '
      + 'composed, it has been configured, and a product built that way has one surface '
      + 'and many names for it. Each View gets its own composition, its own copy and its '
      + 'own empty state.',
    notYours: {
      businessTruth:
        'Entities, their fields, the state machines and their transitions, the '
        + 'actions, the roles and their entity permissions. Render them how you '
        + 'like; do not silently drop or invent them.',
      statefulFields: stateful,
      locale: domain.generationLocale?.locale ?? null,
      localeRule:
        'The knowledge base is largely Chinese. The product speaks the language of '
        + 'the user prompt. A half-translated page is a defect, not a partial win.',
    },
    observableMarkers: {
      'data-view-id': 'On the node that renders each View. QA cannot find a View without it.',
      'data-view-target': 'On every navigation destination.',
      'data-business-action': 'On every visible business command.',
      'data-role-switcher / data-role-option / data-active-role':
        'On the persona control of a multi-role product.',
      routing:
        'One distinct pathname per View. An in-page anchor never changes '
        + 'location.pathname and fails every destination check.',
    },
    everyCommandProducesAResult:
      'A visible business command must produce a persistent, query, navigation, '
      + 'disclosure, or download result bound to its declared action. A label, an '
      + 'active state, or a toast is not a result. Neither is a line of prose about the '
      + 'page: a delivered product answered this rule with a paragraph under every '
      + 'heading reading `当前工作面：菜品展示 · 以图文目录浏览今晚在售菜品`, which '
      + 'restates the title and the description directly beneath the title and the '
      + 'description. The result is what the command changed, rendered where the reader '
      + 'would look for it.',
    readAccessIsPartOfTheContractToo:
      'A View is not read-safe because its mutation buttons are. `permissions.canCreate`/'
      + '`canUpdate` (`usePermissions(entity)`, `@/business`) gate whether a button '
      + 'renders; `permissions.canRead` gates whether this role should see the entity at '
      + 'all, a separate question nothing asks by default. A delivered four-view back '
      + 'office checked `canRead` in none of its views and shipped every operational '
      + 'record, every draft and disabled entry, to any visitor who navigated there '
      + 'directly -- only the create/edit buttons were ever hidden. Wrap a View whose '
      + 'entity is not universally readable in `ReadGate` (`@/business`) once, near '
      + '`<ViewRoot>`, rather than trusting every render path inside it to check '
      + 'permissions individually.',
    progressIndicatorsShowRealProgressOrNotAtAll:
      'A stepper, a progress bar, a "step N of M" label -- anything that claims a '
      + 'position in a sequence -- has to be driven by state that actually gates the '
      + 'sequence. A delivered application form declared five steps and rendered a '
      + 'stepper where every item read `done` unconditionally, while all five sections '
      + "sat unconditionally expanded in one scrolling form with no per-step validation, "
      + 'no current-step state and no next/previous control -- a single-page form is a '
      + 'legitimate shape, a single-page form wearing a progress indicator that always '
      + 'reads "complete" is not, because it tells the reader something false about where '
      + 'they are. Build the steps for real (gate each on the one before it validating, '
      + "track which one is current) or drop the stepper and keep the numbered "
      + 'sections -- never ship the indicator without the state it claims to represent.',
  };
}
