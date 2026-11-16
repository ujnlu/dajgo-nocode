import {
  cloneElement,
  isValidElement,
  type ReactNode,
  useId,
} from "react";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type BusinessDataState,
  defineBusinessClassNames,
} from "../contracts";
import { resolveBusinessAppearanceRecipe } from "../styles/recipes";
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  BusinessHeading,
  type BusinessHeadingLevel,
} from "./BusinessHeading";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessSurfaceSlot =
  | "root"
  | "header"
  | "toolbar"
  | "content"
  | "footer"
  | "title"
  | "description";
export type BusinessSurfaceVariant = "workspace" | "panel" | "inset";
export type BusinessSurfaceShell = "card" | "flat" | "unstyled";

export const defineBusinessSurfaceClassNames =
  defineBusinessClassNames<BusinessSurfaceSlot>();

export interface BusinessSurfaceProps {
  readonly state: BusinessDataState;
  readonly title: ReactNode;
  readonly headingLevel?: BusinessHeadingLevel;
  readonly description?: ReactNode;
  readonly toolbar?: ReactNode;
  readonly footer?: ReactNode;
  readonly shell?: BusinessSurfaceShell;
  readonly asChild?: boolean;
  readonly appearance?: SharedBusinessAppearance<
    BusinessSurfaceVariant,
    BusinessSurfaceSlot
  >;
  readonly children?: ReactNode;
}

export function BusinessSurface({
  state,
  title,
  headingLevel = 2,
  description,
  toolbar,
  footer,
  shell,
  asChild = false,
  appearance,
  children,
}: BusinessSurfaceProps) {
  const headingId = useId();
  const recipe = resolveBusinessAppearanceRecipe(appearance ?? {});
  const resolvedShell = asChild
    ? "as-child"
    : (shell ?? appearance?.shell ?? (appearance?.surface === "flat" ? "flat" : "card"));
  const rootClassName = businessSlotClassName(
    appearance,
    "root",
    [
      "w-full min-w-0 max-w-full self-stretch",
      recipe.root,
      recipe.image,
      recipe.detail,
      recipe.mobile,
      resolvedShell === "flat"
        ? "flex flex-col gap-[var(--business-space-stack)]"
        : undefined,
    ]
      .filter(Boolean)
      .join(" "),
  );
  const responsiveToolbarClassName =
    "min-w-0 max-w-full max-sm:col-start-1 max-sm:row-start-auto max-sm:row-span-1 max-sm:justify-self-stretch";

  const renderPlainContent = (content: ReactNode, unstyled: boolean) => (
    <>
      <div
        data-business-slot="header"
        className={businessSlotClassName(
          appearance,
          "header",
          unstyled
            ? "min-w-0 max-w-full"
            : "grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-2 max-sm:grid-cols-1",
        )}
      >
        <div
          data-business-slot="title"
          className={businessSlotClassName(appearance, "title")}
        >
          <BusinessHeading id={headingId} level={headingLevel}>
            {title}
          </BusinessHeading>
        </div>
        {description ? (
          <div
            data-business-slot="description"
            className={businessSlotClassName(
              appearance,
              "description",
              unstyled ? undefined : "text-sm text-muted-foreground",
            )}
          >
            {description}
          </div>
        ) : null}
        {toolbar ? (
          <div
            data-business-slot="toolbar"
            className={businessSlotClassName(
              appearance,
              "toolbar",
              unstyled ? undefined : responsiveToolbarClassName,
            )}
          >
            {toolbar}
          </div>
        ) : null}
      </div>
      <div
        data-business-slot="content"
        className={businessSlotClassName(
          appearance,
          "content",
          unstyled ? undefined : "min-w-0 max-w-full overflow-x-auto",
        )}
      >
        <DataState state={state}>{content}</DataState>
      </div>
      {footer ? (
        <div
          data-business-slot="footer"
          className={businessSlotClassName(appearance, "footer")}
        >
          {footer}
        </div>
      ) : null}
    </>
  );

  if (asChild) {
    if (
      !isValidElement<{
        readonly children?: ReactNode;
        readonly className?: string;
        readonly role?: string;
        readonly "aria-labelledby"?: string;
        readonly "data-business-component"?: string;
        readonly "data-shell"?: string;
        readonly "data-variant"?: string;
      }>(children)
    ) {
      throw new Error("BusinessSurface asChild requires one React element child");
    }

    return cloneElement(
      children,
      {
        role: "region",
        "aria-labelledby": headingId,
        "data-business-component": "surface",
        "data-shell": "as-child",
        "data-variant": appearance?.variant ?? "panel",
        className: [children.props.className, rootClassName]
          .filter(Boolean)
          .join(" "),
      },
      renderPlainContent(children.props.children, true),
    );
  }

  if (resolvedShell !== "card") {
    return (
      <section
        aria-labelledby={headingId}
        data-business-component="surface"
        data-shell={resolvedShell}
        data-variant={appearance?.variant ?? "panel"}
        className={rootClassName}
      >
        {renderPlainContent(children, resolvedShell === "unstyled")}
      </section>
    );
  }

  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      data-business-component="surface"
      data-shell="card"
      data-variant={appearance?.variant ?? "panel"}
      className={rootClassName}
    >
      <CardHeader
        className={businessSlotClassName(
          appearance,
          "header",
          "min-w-0 max-w-full max-sm:grid-cols-1",
        )}
      >
        <CardTitle className={businessSlotClassName(appearance, "title")}>
          <BusinessHeading id={headingId} level={headingLevel}>
            {title}
          </BusinessHeading>
        </CardTitle>
        {description ? (
          <CardDescription
            className={businessSlotClassName(appearance, "description")}
          >
            {description}
          </CardDescription>
        ) : null}
        {toolbar ? (
          <CardAction
            className={businessSlotClassName(
              appearance,
              "toolbar",
              responsiveToolbarClassName,
            )}
          >
            {toolbar}
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent
        className={businessSlotClassName(
          appearance,
          "content",
          "min-w-0 max-w-full overflow-x-auto",
        )}
      >
        <DataState state={state}>{children}</DataState>
      </CardContent>
      {footer ? (
        <CardFooter className={businessSlotClassName(appearance, "footer")}>
          {footer}
        </CardFooter>
      ) : null}
    </Card>
  );
}
