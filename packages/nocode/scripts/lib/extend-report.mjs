// What `nocode extend` says about routes, after this layer has re-rendered.
//
// forge's `extend` stops after regenerating `@/contract` and reports `addTheseRoutes` with a
// `note` saying to add them to `client/src/App.tsx` by hand — true in forge's own flow, where
// a person authors the page next. Here `renderApp` rewrites `App.tsx` from the contract, so
// every one of those routes is already in it by the time this result is printed. Measured on
// an HR delivery: the run read the note, grepped `App.tsx`, found both routes, and spent a
// turn deciding which of the two statements to believe. Say the true one.
export function routedByRender(extended) {
  if (!extended || typeof extended !== 'object') return extended;
  const { addTheseRoutes, note, ...rest } = extended;
  if (!Array.isArray(addTheseRoutes) || addTheseRoutes.length === 0) return extended;
  return {
    ...rest,
    routed: {
      count: addTheseRoutes.length,
      routes: addTheseRoutes,
      note: 'Already written into client/src/App.tsx by the re-render that follows forge\'s '
        + 'extend — nothing to add by hand. (forge\'s own note says otherwise because in its '
        + 'flow a person authors the page next; there is no such step here.)',
    },
  };
}
