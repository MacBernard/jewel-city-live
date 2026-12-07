import React from "react";

interface JewelDiamondLogoProps {
  className?: string;
  /** Render inside the official Jewel City maroon rounded badge (default true). */
  withBadge?: boolean;
}

/**
 * Official Jewel City Live Diamond Logo Mark.
 * Brand palette: Maroon (#6E1220), Gold (#C9A24D), Cream (#F7F4EB).
 * Allowed to carry official brand colour even inside neutral dark/light app chrome.
 */
export const JewelDiamondLogo: React.FC<JewelDiamondLogoProps> = ({
  className = "h-7 w-7",
  withBadge = true,
}) => {
  const uid = React.useId().replace(/:/g, "");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-label="Jewel City Live Diamond Logo"
    >
      <defs>
        <linearGradient id={`jcl-crown-${uid}`} x1="64" y1="22" x2="64" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F7F4EB" />
          <stop offset="100%" stopColor="#E6DCC4" />
        </linearGradient>
        <linearGradient id={`jcl-pav-${uid}`} x1="64" y1="49" x2="64" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8E1C2D" />
          <stop offset="55%" stopColor="#6E1220" />
          <stop offset="100%" stopColor="#460A13" />
        </linearGradient>
        <linearGradient id={`jcl-gold-${uid}`} x1="14" y1="18" x2="114" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E6C97A" />
          <stop offset="50%" stopColor="#C9A24D" />
          <stop offset="100%" stopColor="#9C7628" />
        </linearGradient>
      </defs>

      {withBadge && (
        <rect
          x="4"
          y="4"
          width="120"
          height="120"
          rx="26"
          fill="#6E1220"
          stroke={`url(#jcl-gold-${uid})`}
          strokeWidth="4"
        />
      )}

      {/* Crown Facets */}
      <polygon points="34,26 16,49 44,49" fill="#8E1C2D" />
      <polygon points="34,26 64,26 44,49" fill="#EBE2CA" />
      <polygon points="64,26 84,49 44,49" fill={`url(#jcl-crown-${uid})`} />
      <polygon points="64,26 94,26 84,49" fill="#DFCE9F" />
      <polygon points="94,26 112,49 84,49" fill="#5A0E1A" />

      {/* Pavilion Facets */}
      <polygon points="16,49 44,49 64,106" fill="#5A0E1A" />
      <polygon points="44,49 84,49 64,106" fill={`url(#jcl-pav-${uid})`} />
      <polygon points="84,49 112,49 64,106" fill="#3B0810" />
      <polygon points="44,49 64,49 64,106" fill="#F7F4EB" opacity="0.16" />

      {/* Crisp Gold Wireframe & Bevel */}
      <polygon
        points="34,26 94,26 112,49 64,106 16,49"
        fill="none"
        stroke={`url(#jcl-gold-${uid})`}
        strokeWidth="3.8"
        strokeLinejoin="round"
      />
      <line x1="16" y1="49" x2="112" y2="49" stroke="#C9A24D" strokeWidth="2.8" />
      <polyline
        points="34,26 44,49 64,106"
        fill="none"
        stroke="#C9A24D"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <polyline
        points="94,26 84,49 64,106"
        fill="none"
        stroke="#C9A24D"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <polyline
        points="44,49 64,26 84,49"
        fill="none"
        stroke="#C9A24D"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
};
