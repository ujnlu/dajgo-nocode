import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface PaletteCommand {
  readonly id: string;
  readonly label: string;
  readonly shortcut?: string;
}
export interface CommandPaletteViewActions {
  readonly executeCommand: { readonly commandId: string };
}
export type CommandPaletteViewVariant = "dialog" | "docked";
export interface CommandPaletteViewProps
  extends EnterpriseWorkspaceBaseProps<
    CommandPaletteViewActions,
    CommandPaletteViewVariant
  > {
  readonly commands: readonly PaletteCommand[];
}
export function CommandPaletteView({
  commands,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: CommandPaletteViewProps) {
  const safeCommands = snapshotReadyWorkspaceFacts(state, commands, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Commands"}>
      <section
        data-view="CommandPaletteView"
        role="dialog"
        aria-modal={appearance?.variant === "dialog"}
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "docked"
            ? "grid border-l"
            : "grid max-w-xl shadow-xl",
        )}
      >
        <Command>
          <CommandList>
            <CommandEmpty>{labels.empty ?? "No commands available"}</CommandEmpty>
            <CommandGroup heading={labels.collection ?? "Commands"}>
              {safeCommands.map((command) => (
                <CommandItem
                  key={command.id}
                  data-command-id={command.id}
                  data-action-control
                  data-item
                  disabled={
                    !permissions.actions?.executeCommand ||
                    !actions?.custom?.executeCommand
                  }
                  onSelect={() =>
                    actions?.custom?.executeCommand?.({ commandId: command.id })
                  }
                  className={[
                    resolveWorkspaceSlotClassName(appearance, "item", ""),
                    resolveWorkspaceSlotClassName(appearance, "actions", ""),
                  ].filter(Boolean).join(" ")}
                >
                  <span>{command.label}</span>
                  {command.shortcut ? <Kbd className="ml-auto">{command.shortcut}</Kbd> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </section>
    </BusinessSurface>
  );
}
export type CommandPaletteViewAppearance =
  CommandPaletteViewProps["appearance"];
export const commandPaletteViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<CommandPaletteViewActions>({
    name: "CommandPaletteView",
    description: "Keyboard-oriented execution of supplied commands.",
    capabilities: ["command-execution"],
    actions: ["executeCommand"],
    requiredInputs: ["commands"],
    variants: ["dialog", "docked"],
    baseComponents: ["Command", "Kbd"],
    useWhen: "Known commands need fast keyboard-oriented discovery.",
    avoidWhen: "Commands need to bypass host authorization.",
  });
