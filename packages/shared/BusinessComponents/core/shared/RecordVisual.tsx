import { useId, useState } from "react";
import { recordVisualSeed } from "./recordVisual";

export interface RecordVisualProps {
  readonly image?: string;
  readonly recordId: string;
  readonly alt: string;
  readonly className?: string;
}

const VALID_IMAGE_SOURCE = /^(?:data:image\/|https?:\/\/|\/)/u;

// A record with no photo -- or one whose declared URL fails to load -- gets a
// deterministic abstract visual seeded from its own id, so different records still
// look distinct instead of one flat placeholder repeated everywhere. `onError` is what
// keeps a broken remote URL from becoming a bare broken-image icon: SOURCES.md records
// a real incident where a pack's media host went down with no runtime fallback at all,
// and cost two repair rounds re-downloading images by hand.
export function RecordVisual({ image, recordId, alt, className }: RecordVisualProps) {
  const [broken, setBroken] = useState(false);
  const gradientId = useId();
  const validImage = !broken && typeof image === "string" && VALID_IMAGE_SOURCE.test(image)
    ? image
    : undefined;

  if (validImage) {
    return (
      <img
        src={validImage}
        alt={alt}
        className={className}
        data-record-visual="photo"
        onError={() => setBroken(true)}
      />
    );
  }

  const seed = recordVisualSeed(recordId);
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={alt}
      className={className}
      data-record-visual="generated"
    >
      <defs>
        <linearGradient id={gradientId} gradientTransform={`rotate(${seed.angle} 0.5 0.5)`}>
          <stop offset="0%" stopColor={seed.primary} />
          <stop offset="100%" stopColor={seed.secondary} />
        </linearGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${gradientId})`} />
      <circle cx={seed.accentX} cy={seed.accentY} r={seed.accentR} fill={seed.secondary} opacity={0.35} />
      <circle
        cx={100 - seed.accentX}
        cy={100 - seed.accentY}
        r={seed.accentR * 0.6}
        fill={seed.primary}
        opacity={0.25}
      />
    </svg>
  );
}
