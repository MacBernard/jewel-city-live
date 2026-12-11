import React from "react";

interface JewelDiamondLogoProps {
  className?: string;
  /** Kept for call-site compatibility; the supplied artwork is used exactly as-is. */
  withBadge?: boolean;
}

/**
 * Official Jewel City Presenter logo.
 * Benedict's supplied artwork (blue faceted diamond with the cross in the
 * facet lines), used exactly as provided: no recolour, no reshaping.
 */
export const JewelDiamondLogo: React.FC<JewelDiamondLogoProps> = ({
  className = "h-7 w-7",
  withBadge = true,
}) => {
  const img = (
    <img
      src="/jewel-city-presenter-logo.png"
      alt="Jewel City Presenter logo"
      className={`object-contain ${className}`}
      draggable={false}
    />
  );
  if (!withBadge) return img;
  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-transparent ${className}`}>
      <img
        src="/jewel-city-presenter-logo.png"
        alt="Jewel City Presenter logo"
        className="h-full w-full object-contain"
        draggable={false}
      />
    </span>
  );
};
