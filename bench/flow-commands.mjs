// Commands the benchmark can actually click.
//
// LifecycleStepper deliberately renders denied transitions disabled so a role can see
// the workflow it cannot drive. They are visible business facts, not flow candidates:
// Playwright waits for a disabled button to become enabled and eventually reports an
// 8-second click timeout. Keep this decision outside the browser callback so it is a
// pure, directly tested part of flow planning rather than a selector-shaped assertion.
export function clickableCommands(commands) {
  return commands.filter(command => command.visible
    && command.disabled !== true
    && command.ariaDisabled !== 'true');
}
