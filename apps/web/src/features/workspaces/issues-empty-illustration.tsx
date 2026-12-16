/**
 * Issues & Actions empty state (Unit 73) — inline SVG, no external assets:
 * red clipboard with a checklist sheet, a magnifying glass showing a red
 * warning triangle, on a subtle dotted background.
 */
export function IssuesEmptyIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 230" className={className} role="img" aria-label="Clipboard checklist inspected with a magnifying glass showing a warning sign">
      <defs>
        <pattern id="iss-dots" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#D4D8DE" />
        </pattern>
        <radialGradient id="iss-fade" cx="50%" cy="50%" r="50%">
          <stop offset="55%" stopColor="#fff" stopOpacity="1" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id="iss-mask"><rect width="360" height="230" fill="url(#iss-fade)" /></mask>
        <filter id="iss-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="8" stdDeviation="8" floodColor="#101828" floodOpacity="0.14" />
        </filter>
      </defs>

      <rect x="20" y="20" width="320" height="170" fill="url(#iss-dots)" mask="url(#iss-mask)" />
      <ellipse cx="178" cy="212" rx="92" ry="9" fill="#101828" opacity="0.06" />

      {/* Clipboard */}
      <g transform="rotate(-9 168 118)" filter="url(#iss-shadow)">
        <rect x="104" y="36" width="134" height="168" rx="14" fill="#D9232F" />
        <rect x="104" y="36" width="134" height="168" rx="14" fill="#E5323E" opacity="0.6" />
        <rect x="116" y="54" width="110" height="138" rx="7" fill="#FFFFFF" />
        <rect x="116" y="54" width="110" height="138" rx="7" fill="#F4F6F8" opacity="0.35" />
        {/* Clip */}
        <rect x="142" y="26" width="58" height="22" rx="6" fill="#4A505C" />
        <rect x="150" y="40" width="42" height="12" rx="4" fill="#5E6571" />
        <circle cx="171" cy="27" r="7" fill="#4A505C" />
        <circle cx="171" cy="27" r="3" fill="#C9CED6" />
        {/* Lines + checks */}
        <rect x="132" y="72" width="66" height="7" rx="3.5" fill="#5E6571" />
        <rect x="132" y="98" width="14" height="14" rx="3.5" fill="#FDEBEC" stroke="#E5323E" strokeWidth="1.2" />
        <path d="M135.5 105.2l3 3 5.2-6" fill="none" stroke="#D9232F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="154" y="101" width="56" height="7" rx="3.5" fill="#B9C0CB" />
        <rect x="132" y="124" width="14" height="14" rx="3.5" fill="#FDEBEC" stroke="#E5323E" strokeWidth="1.2" />
        <path d="M135.5 131.2l3 3 5.2-6" fill="none" stroke="#D9232F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="154" y="127" width="48" height="7" rx="3.5" fill="#C9CED6" />
        <rect x="132" y="150" width="14" height="14" rx="3.5" fill="#FFFFFF" stroke="#C9CED6" strokeWidth="1.4" />
        <rect x="154" y="153" width="40" height="7" rx="3.5" fill="#D7DBE2" />
      </g>

      {/* Magnifying glass */}
      <g filter="url(#iss-shadow)">
        <path d="M247 150l26 27" stroke="#4A505C" strokeWidth="13" strokeLinecap="round" />
        <path d="M247 150l26 27" stroke="#5E6571" strokeWidth="7" strokeLinecap="round" opacity="0.6" />
        <circle cx="222" cy="124" r="37" fill="#5E6571" />
        <circle cx="222" cy="124" r="30" fill="#FFFFFF" />
        <circle cx="222" cy="124" r="30" fill="#EEF1F4" opacity="0.45" />
        <path d="M222 104l19 33h-38z" fill="none" stroke="#D9232F" strokeWidth="4.5" strokeLinejoin="round" />
        <path d="M222 115v11" stroke="#D9232F" strokeWidth="4" strokeLinecap="round" />
        <circle cx="222" cy="131.5" r="2.5" fill="#D9232F" />
      </g>
    </svg>
  );
}
