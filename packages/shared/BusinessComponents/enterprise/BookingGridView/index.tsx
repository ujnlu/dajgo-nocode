import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  isValidWorkspaceTimeRange,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface BookingGridSlot {
  readonly id: string;
  readonly resourceId: string;
  readonly resourceLabel: string;
  readonly start: string;
  readonly end: string;
  readonly available: boolean;
  readonly revision: number;
}
export interface BookingGridViewActions {
  readonly bookSlot: {
    readonly slotId: string;
    readonly resourceId: string;
    readonly start: string;
    readonly end: string;
    readonly expectedAvailable: true;
    readonly expectedRevision: number;
  };
}
export type BookingGridViewVariant = "grid" | "agenda";
export interface BookingGridViewProps
  extends EnterpriseWorkspaceBaseProps<
    BookingGridViewActions,
    BookingGridViewVariant
  > {
  readonly slots: readonly BookingGridSlot[];
}
export function BookingGridView({
  slots,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: BookingGridViewProps) {
  const safeSlots = snapshotReadyWorkspaceFacts(state, slots, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Booking grid"}>
      <section
        data-view="BookingGridView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "agenda"
            ? "grid divide-y"
            : "grid sm:grid-cols-2 lg:grid-cols-4",
        )}
      >
        {safeSlots.map((slot) => {
          const validTime = isValidWorkspaceTimeRange(slot.start, slot.end);
          const validRevision =
            Number.isInteger(slot.revision) && slot.revision >= 0;
          const available = Object.hasOwn(slot, "available") && slot.available === true;
          return (
            <article
              key={slot.id}
              data-slot-id={slot.id}
              data-item
              className={resolveWorkspaceSlotClassName(
                appearance,
                "item",
                "",
              )}
            >
              <h3>{slot.resourceLabel}</h3>
              {validTime ? (
                <span>
                  <time dateTime={slot.start}>{slot.start}</time>
                  {" – "}
                  <time dateTime={slot.end}>{slot.end}</time>
                </span>
              ) : (
                <span>{labels.invalidTime ?? "Invalid time"}</span>
              )}
              {available &&
              validTime &&
              validRevision &&
              isNonEmptyWorkspaceString(slot.resourceId) &&
              permissions.actions?.bookSlot &&
              actions?.custom?.bookSlot ? (
                <Button
                  type="button"
                  data-action="book-slot"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.bookSlot?.({
                      slotId: slot.id,
                      resourceId: slot.resourceId,
                      start: slot.start,
                      end: slot.end,
                      expectedAvailable: true,
                      expectedRevision: slot.revision,
                    })
                  }
                >
                  {labels.book ?? "Book"}
                </Button>
              ) : null}
            </article>
          );
        })}
      </section>
    </BusinessSurface>
  );
}
export type BookingGridViewAppearance = BookingGridViewProps["appearance"];
export const bookingGridViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<BookingGridViewActions>({
    name: "BookingGridView",
    description: "Available supplied slots with strict valid time ranges.",
    capabilities: ["resource-booking"],
    actions: ["bookSlot"],
    requiredInputs: ["slots"],
    variants: ["grid", "agenda"],
    baseComponents: ["Button"],
    useWhen: "Availability and resource time facts are supplied.",
    avoidWhen: "Availability would need calculation.",
  });
