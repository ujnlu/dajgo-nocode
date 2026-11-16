import type { DomainActor, DomainPlan, DomainTransition } from './types';
import { actionApprovalGates, approvalNamesRole, approvalPolicyFor } from './approval-policy';
import { actionStateTargets } from './state-move-authority';
import { transitionAllowedRoles } from './state-move-authority';

// The record-independent half of `recordActionAllowed`.
//
// The actor endpoint has to tell the client which named commands it may offer before a
// record is chosen. CRUD `update` is not that authority: a role can edit fields while
// being forbidden from running every workflow on the entity. Returning those commands
// merely because `canUpdate` is true draws controls whose only possible result is 403.
//
// A direct status action has the same second doorway as `recordActionAllowed`: a role
// granted the matching transition may use the named action that performs it. The caller
// supplies the already-resolved transition projection so approval-derived grants and
// wildcard roles stay identical to the transition buttons beside the command.
//
// What comes back is an UPPER BOUND, and the endpoint stays the authority. Everything
// `recordTransitionAllowed` decides without a record is decided here too -- the grant
// names and `allowedRoles`. The two rules it decides *from* a record -- `ownerOnly`, and
// a `read` scoped by expression -- are deliberately absent: a record-independent
// projection cannot evaluate them, and guessing an answer here would either hide a
// command the actor may run on some records or advertise one it may run on none. A
// command listed here may still be refused on a given record. That is correct.
export function actionPermissionsFor(
  plan: DomainPlan,
  entityName: string,
  actor: DomainActor,
  transitionPermissions: true | readonly string[],
): true | string[] {
  const role = plan.policies.find(
    candidate => candidate.kind === 'role' && candidate.id === actor.role,
  )?.definition;
  // Keep the wildcard spelling identical to `recordActionAllowed`. Treating an invented
  // truthy shorthand as admin here would advertise commands that the mutation endpoint
  // still refuses.
  if (role?.access === '*') return true;

  const entities = role?.entities;
  const entityPolicy = entities && typeof entities === 'object'
    ? (entities as Record<string, unknown>)[entityName]
    : null;
  if (!entityPolicy || typeof entityPolicy !== 'object') return [];
  const declared = (entityPolicy as Record<string, unknown>).actions;

  // Whether this role may drive one edge, decided without a record -- the same two
  // narrowings this file already applies to a direct status action, in one place now that
  // a workflow-bound command needs them too. `ownerOnly` and an expression-scoped `read`
  // stay absent for the reason the header gives: they are facts about a row.
  const mayDrive = (transition: DomainTransition) => {
    const edgeRoles = transitionAllowedRoles(transition);
    if (edgeRoles.length && !edgeRoles.includes(actor.role)) {
      return false;
    }
    if (transitionPermissions === true) return true;
    const names = [transition.id, transition.label, transition.action, transition.to]
      .filter((item): item is string => typeof item === 'string' && item.length > 0);
    return names.some(name => transitionPermissions.includes(name));
  };

  // Every edge a command would apply has to be one this role may drive, because
  // `applyStateMove` refuses the ones it may not. Blanket `actions: true` used to return
  // here unconditionally and so advertised commands the mutation endpoint now declines --
  // the projection drifting from the endpoint is the defect this whole file is about.
  //
  // Only edges the machine declares *from some state* are judged. A target with no machine
  // behind it, or one no edge reaches, is a contract defect `unreachableCommandTargets`
  // names and `applyStateMove` refuses out loud; withholding it here would hide it.
  const stateMovesPermitted = (actionId: string) =>
    actionStateTargets(plan, entityName, actionId).every(target => {
      const machine = (plan.stateMachines ?? []).find(candidate => candidate.entity === entityName
        && (target.field === undefined || candidate.field === target.field));
      if (!machine) return true;
      const edges = machine.transitions.filter(item => item.to === target.to);
      return edges.length === 0 || edges.some(mayDrive);
    });

  if (declared === true) {
    const entityActions = (plan.actions ?? []).filter(action => action.entity === entityName);
    const permitted = entityActions.filter(action => stateMovesPermitted(action.id));
    // `true` still means every command on the entity, and says so, when none is excluded.
    if (permitted.length === entityActions.length) return true;
    return permitted.map(action => action.id);
  }

  const allowed = new Set(
    Array.isArray(declared)
      ? declared
        .filter((item): item is string => typeof item === 'string')
        .filter(stateMovesPermitted)
      : [],
  );

  // A command whose approval gate names this role, listed for the same reason
  // `recordActionAllowed` admits it: the signature the policy asks this role for is
  // collected through that command and through nothing else, so a projection that omits it
  // leaves the named approver with no control to press. Without this the endpoint and the
  // projection answered differently about one policy — the endpoint admitting the doctor,
  // the actor payload never mentioning the command — which is the drift this file exists
  // to close, arriving from the other side.
  //
  // `approvalNamesRole`, so an empty `approverRoles` grants nothing; `stateMovesPermitted`,
  // so a command that would be refused halfway through is not advertised whole.
  for (const action of plan.actions ?? []) {
    if (action.entity !== entityName || allowed.has(action.id)) continue;
    const gates = actionApprovalGates(plan, entityName, action.id);
    if (gates.length === 0) continue;
    const named = gates.some(gate => {
      const approval = approvalPolicyFor(plan, entityName, gate.policyId);
      return approval ? approvalNamesRole(approval, actor.role) : false;
    });
    if (named && stateMovesPermitted(action.id)) allowed.add(action.id);
  }
  for (const action of plan.actions) {
    if (action.entity !== entityName) continue;
    const statusValue = action.definition.statusValue;
    if (typeof statusValue !== 'string') continue;
    // `=== undefined`, not `!statusField`. `recordActionAllowed` spells this same rule the
    // first way, and the two spellings disagree on exactly one input: with
    // `statusField: ''` this side matches any machine on the entity while the endpoint
    // matches only a machine whose field is the empty string -- that is, none. The
    // projection would offer the command and the endpoint would refuse it. No pack writes
    // an empty `statusField` today (7 status actions in the catalog, 7 non-empty); the
    // point is that one rule cannot be readable as two.
    const statusField = typeof action.definition.statusField === 'string'
      ? action.definition.statusField
      : undefined;
    const machine = plan.stateMachines.find(candidate =>
      candidate.entity === entityName
      && (statusField === undefined || candidate.field === statusField));
    if (!machine) continue;
    // `mayDrive` above is this rule, extracted: checked before the wildcard exactly as
    // `recordTransitionAllowed` does, so a transition that names its roles refuses even an
    // actor whose grant is `true`. 27 transitions across the 416-pack corpus declare
    // `allowedRoles`; on today's catalog every role holding the matching grant is also
    // listed, so this changes no current verdict and stops the next pack that separates
    // them from drawing a button that 403s.
    const granted = machine.transitions
      .filter(transition => transition.to === statusValue)
      .some(mayDrive);
    if (granted) allowed.add(action.id);
  }
  return [...allowed];
}
