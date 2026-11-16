const CATEGORY_BINDINGS = {
  core: ['records', 'fields', 'actions', 'permissions', 'state', 'labels'],
  enterprise: ['state', 'labels', 'permissions', 'actions'],
  operations: ['state', 'labels', 'permissions', 'actions'],
  presentation: ['state', 'labels', 'permissions'],
};
const SHARED_INPUTS = CATEGORY_BINDINGS.core;

function unique(values) {
  return [...new Set(values)];
}

export function createComponentApiManifest(
  componentNames,
  catalog,
  candidates = [],
  requiredInputsByComponent = {},
  bindingShapes = {},
) {
  const byName = new Map((catalog ?? []).map(entry => [entry.name, entry]));
  const candidatesByName = new Map(candidates.map(candidate => [candidate.name, candidate]));
  const sharedBindingShapes = bindingShapes.shared ?? {};
  const appearanceShape = bindingShapes.appearance ?? {};
  const overridesByComponent = bindingShapes.overrides ?? {};
  // One command, every leased component, and the shared bases they extend. The
  // per-component grep it replaces produced one search per card -- and stopped at
  // `interface CommentsViewProps extends BatchBContentProps`, whose members live in
  // a file that grep never opened.
  const contractSearch =
    'rg -n -A 48 "export (interface|type) ((' +
    componentNames.join('|') +
    ')Props|[A-Za-z]+(ContentProps|BaseProps))" client/src/manus-business-components';
  return {
    schemaVersion: 1,
    // Binding names alone are ambiguous across components: `fields` is an object
    // keyed by role on everything that inherits BusinessComponentProps and an array
    // of field definitions on EntityForm. A recorded run passed [] to both and the
    // browser threw `fields.map is not a function`, past every pre-browser gate.
    sharedBindingShapes,
    // Every card's `appearance` entry names only what that component narrows -- its
    // variant union and its slot names. The knobs below are the same on all of them
    // and cost 526 characters to expand, so a per-card expansion was dropped by the
    // shape size cap and shipped an opaque `BusinessAppearance<...>`. A batch reading
    // that has no closed value set to write against: one run answered with
    // `radius: "soft"` (the theme flag's vocabulary, not this one) and
    // `elevation: "raised"`, and both failed typecheck.
    appearanceShape,
    appearanceUsage:
      'appearance takes these knobs on every business component, and only these values -- they are a closed set, not a style vocabulary to invent in. `variant` and `classNames` are per component: take them from that component\'s own appearance entry. The theme flags (propose-visual --radius sharp|small|medium|soft, --density compact|spacious|airy) are a different vocabulary and none of their values are legal here.',
    bindingShapeUsage:
      'sharedBindingShapes gives the type of each inherited binding. A component whose integration.bindingShapes names the same prop overrides it -- use the component entry, not the shared one. integration.bindingShapes resolves what the component inherits from a shared base as well as what it declares itself, so between the two every prop the component accepts has a type here.',
    contractSearch,
    sourceReadPolicy: {
      reuse:
        'Use this API card first. If a prop is still unclear after both shape maps, run the single manifest-level contractSearch once -- it covers every leased component and the bases they extend. Never search component by component.',
      adapt: 'Read only the selected component source before changing its implementation.',
    },
    components: componentNames.map(name => {
      const entry = byName.get(name);
      if (!entry) throw new Error(`Unknown business component: ${name}`);
      const importPath = `@/manus-business-components/${entry.copyRoot}`;
      const sharedBindings = entry.apiBindings ?? CATEGORY_BINDINGS[entry.category] ?? SHARED_INPUTS;
      // The category's shared bindings are the floor, not the contract: a card that
      // omits a required prop reads as complete and renders as a runtime crash
      // (recorded run: EntityDetail without fieldDefinitions).
      const componentInputs = unique([
        ...(entry.requiredInputs ?? []),
        ...(requiredInputsByComponent[name] ?? []),
      ]);
      const knownBindings = unique([...sharedBindings, ...componentInputs]);
      const componentShapes = overridesByComponent[name] ?? {};
      return {
        name,
        exportName: name,
        importPath,
        suggestedSurfaces: candidatesByName.get(name)?.suggestedSurfaces ?? [],
        copyRoot: entry.copyRoot,
        category: entry.category ?? null,
        description: entry.description ?? null,
        capabilities: entry.capabilities ?? [],
        useWhen: entry.useWhen ?? [],
        avoidWhen: entry.avoidWhen ?? [],
        variants: entry.variants ?? [],
        baseComponents: entry.baseComponents ?? [],
        inputs: {
          shared: sharedBindings,
          component: componentInputs,
        },
        actions: entry.actions ?? [],
        integration: {
          importStatement: `import { ${name} } from "${importPath}";`,
          knownBindings,
          bindingShapes: componentShapes,
          starterJsx: entry.starterJsx
            ?? `<${name} ${knownBindings.map(input => `${input}={${input}}`).join(' ')} />`,
          contractSearch,
          guidance:
            'Start with this component as the page region. The starter JSX names the bindings; take each binding\'s type from integration.bindingShapes first and sharedBindingShapes otherwise, and pass that shape rather than inferring one from the name. bindingShapes includes the props inherited from a shared base, so a binding missing from it is one this component does not narrow, not one to go looking for. contractSearch is the same command on every card: run it at most once for the whole batch. Compose base primitives around it only for uncovered page-specific behavior.',
        },
      };
    }),
  };
}

