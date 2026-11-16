import type { ReactNode } from "react";

export type BusinessHeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface BusinessHeadingProps {
  readonly id: string;
  readonly level: BusinessHeadingLevel;
  readonly children: ReactNode;
}

export function BusinessHeading({
  id,
  level,
  children,
}: BusinessHeadingProps) {
  switch (level) {
    case 1:
      return <h1 id={id}>{children}</h1>;
    case 2:
      return <h2 id={id}>{children}</h2>;
    case 3:
      return <h3 id={id}>{children}</h3>;
    case 4:
      return <h4 id={id}>{children}</h4>;
    case 5:
      return <h5 id={id}>{children}</h5>;
    case 6:
      return <h6 id={id}>{children}</h6>;
  }
}
