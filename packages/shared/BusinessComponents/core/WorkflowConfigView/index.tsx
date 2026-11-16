import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface WorkflowConfigTransition {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
}
export interface WorkflowConfigPayload {
  readonly transition: WorkflowConfigTransition;
}
export interface WorkflowConfigActionPayloads {
  readonly configure: WorkflowConfigPayload;
}
export type WorkflowConfigViewSlot =
  | "root"
  | "table"
  | "row"
  | "actions"
  | "footer";
export type WorkflowConfigViewAppearance = BusinessAppearance<
  "table" | "compact",
  WorkflowConfigViewSlot
>;
export interface WorkflowConfigViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly transitions: readonly WorkflowConfigTransition[];
  readonly draftTransition?: WorkflowConfigTransition;
  readonly permissions: BusinessPermissions<WorkflowConfigActionPayloads>;
  readonly actions?: BusinessActions<
    BusinessRecord,
    BusinessRecord["values"],
    { readonly recordId: string; readonly values: Partial<BusinessRecord["values"]> },
    WorkflowConfigActionPayloads
  >;
  readonly appearance?: WorkflowConfigViewAppearance;
}

export function WorkflowConfigView({
  state,
  labels,
  transitions,
  draftTransition,
  permissions,
  actions,
  appearance,
}: WorkflowConfigViewProps) {
  const canConfigure =
    permissions.actions?.configure &&
    actions?.custom?.configure &&
    draftTransition;
  const variant = appearance?.variant ?? "table";

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Workflow configuration"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
      footer={
        state.status === "ready" && canConfigure ? (
          <Button
            type="button"
            data-action="configure"
            onClick={() =>
              actions.custom?.configure?.({ transition: draftTransition })
            }
          >
            {labels.addTransition ?? "Add transition"}
          </Button>
        ) : null
      }
    >
      <div
        data-view="WorkflowConfigView"
        data-layout={variant}
        className={coreRecipes.scroll}
      >
        <Table
          className={[
            variant === "compact" ? "text-xs" : undefined,
            appearance?.classNames?.table,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <TableHeader>
            <TableRow>
              <TableHead>{labels.transition ?? "Transition"}</TableHead>
              <TableHead>{labels.from ?? "From"}</TableHead>
              <TableHead>{labels.to ?? "To"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transitions.map((transition) => (
              <TableRow key={transition.id} data-transition-id={transition.id}>
                <TableCell>{transition.label}</TableCell>
                <TableCell>{transition.from}</TableCell>
                <TableCell>{transition.to}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </BusinessSurface>
  );
}

export const workflowConfigViewDescriptor = defineCoreDescriptor({
  name: "WorkflowConfigView",
  category: "core",
  description: "Administrator transition inventory with authority-gated configuration.",
  capabilities: ["workflow-definition", "transition-inventory", "admin-config"],
  industryTags: ["cross-industry"],
  useWhen: ["Administrators define or inspect allowed state transitions."],
  avoidWhen: ["An operator only needs to execute a transition."],
  variants: ["table", "compact"],
  baseComponents: ["Table", "Button", "Card"],
  sharedComponents: ["BusinessSurface"],
  actions: ["configure"],
  states: coreDataStates,
  responsive: ["transition table scrolls horizontally"],
  copyRoot: "core/WorkflowConfigView",
  example: "examples/core/WorkflowConfigView.tsx",
});
