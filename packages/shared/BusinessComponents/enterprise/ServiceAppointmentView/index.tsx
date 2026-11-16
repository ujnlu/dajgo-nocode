import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  isValidScheduleCandidate,
  isValidServiceTimeRange,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ServiceAppointment {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly start: string;
  readonly end: string;
  readonly resourceId?: string;
  readonly resourceLabel?: string;
  readonly proposedStart?: string;
  readonly proposedEnd?: string;
  readonly targetResourceId?: string;
  readonly targetResourceLabel?: string;
}
export interface ServiceAppointmentViewActions {
  readonly reschedule: {
    readonly appointmentId: string;
    readonly expectedStatus: string;
    readonly expectedStart: string;
    readonly expectedEnd: string;
    readonly proposedStart: string;
    readonly proposedEnd: string;
    readonly resourceId?: string;
    readonly targetResourceId?: string;
  };
}
export type ServiceAppointmentViewVariant = "agenda" | "cards";
export interface ServiceAppointmentViewProps
  extends EnterpriseServiceBaseProps<
    ServiceAppointmentViewActions,
    ServiceAppointmentViewVariant
  > {
  readonly appointments: readonly ServiceAppointment[];
}

export function ServiceAppointmentView({
  appointments,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ServiceAppointmentViewProps) {
  const safeAppointments = snapshotReadyServiceFacts(
    state,
    appointments,
    [],
  );
  return (
    <BusinessSurface state={state} title={labels.title ?? "Appointments"}>
      <section
        data-view="ServiceAppointmentView"
        data-enterprise-task="service-appointment-schedule"
        data-layout={appearance?.variant ?? "agenda"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "agenda"),
          ),
        )}
      >
        <ol
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-3",
          )}
        >
          {safeAppointments.map((appointment) => {
            const hasValidSchedule = isValidServiceTimeRange(
              appointment.start,
              appointment.end,
            );
            const canReschedule =
              isValidScheduleCandidate(appointment) &&
              hasValidSchedule &&
              permissions.actions?.reschedule === true &&
              actions?.custom?.reschedule !== undefined;
            return (
              <li
                key={appointment.id}
                data-appointment-id={appointment.id}
                className={resolveServiceSlotClassName(
                  appearance,
                  "item",
                  "grid gap-2 rounded-md border p-3",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong
                    className={resolveServiceSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {appointment.title}
                  </strong>
                  <Badge
                    variant="outline"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {appointment.status}
                  </Badge>
                </div>
                {hasValidSchedule ? (
                  <span
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    <time dateTime={appointment.start}>
                      {appointment.start}
                    </time>
                    {" – "}
                    <time dateTime={appointment.end}>{appointment.end}</time>
                  </span>
                ) : (
                  <span
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {appointment.start} – {appointment.end}
                  </span>
                )}
                {appointment.resourceLabel ? (
                  <span>{appointment.resourceLabel}</span>
                ) : null}
                {canReschedule ? (
                  <Button
                    type="button"
                    data-action="reschedule"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.reschedule?.({
                        appointmentId: appointment.id,
                        expectedStatus: appointment.status,
                        expectedStart: appointment.start,
                        expectedEnd: appointment.end,
                        proposedStart: appointment.proposedStart,
                        proposedEnd: appointment.proposedEnd,
                        resourceId: appointment.resourceId,
                        targetResourceId: appointment.targetResourceId,
                      })
                    }
                  >
                    {labels.reschedule ?? "Reschedule"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const serviceAppointmentViewDescriptor =
  defineEnterpriseServiceDescriptor<ServiceAppointmentViewActions>({
    name: "ServiceAppointmentView",
    description:
      "Service appointments with validated supplied reschedule candidates.",
    capabilities: ["appointment-agenda", "resource-facts", "reschedule-intent"],
    actions: ["reschedule"],
    requiredInputs: ["appointments"],
    variants: ["agenda", "cards"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Supplied appointments and reschedule candidates need review.",
    avoidWhen: "A future time or resource would need to be inferred.",
  });
