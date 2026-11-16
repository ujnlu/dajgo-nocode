import { type ReactNode, useId } from "react";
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
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  BusinessHeading,
  type BusinessHeadingLevel,
} from "./BusinessHeading";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessDetailSlot =
  | "root"
  | "header"
  | "toolbar"
  | "content"
  | "detail"
  | "footer"
  | "title"
  | "description";
export type BusinessDetailVariant = "inline" | "sheet" | "page";

export const defineBusinessDetailClassNames =
  defineBusinessClassNames<BusinessDetailSlot>();

export interface BusinessDetailProps {
  readonly state: BusinessDataState;
  readonly title: ReactNode;
  readonly headingLevel?: BusinessHeadingLevel;
  readonly description?: ReactNode;
  readonly toolbar?: ReactNode;
  readonly footer?: ReactNode;
  readonly appearance?: SharedBusinessAppearance<
    BusinessDetailVariant,
    BusinessDetailSlot
  >;
  readonly children?: ReactNode;
}

export function BusinessDetail({
  state,
  title,
  headingLevel = 2,
  description,
  toolbar,
  footer,
  appearance,
  children,
}: BusinessDetailProps) {
  const headingId = useId();

  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      data-business-component="detail"
      data-variant={appearance?.variant ?? "inline"}
      className={businessSlotClassName(
        appearance,
        "root",
        businessSlotClassName(appearance, "detail"),
      )}
    >
      <CardHeader className={businessSlotClassName(appearance, "header")}>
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
          <CardAction className={businessSlotClassName(appearance, "toolbar")}>
            {toolbar}
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className={businessSlotClassName(appearance, "content")}>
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
