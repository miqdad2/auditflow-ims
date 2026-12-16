/**
 * Empty Documents tab illustration (Unit 71): RECAFCO-red folder holding document
 * sheets, with a circular upload badge. Inline SVG — no external image dependency.
 */
export function DocumentsEmptyIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 210" role="img" aria-label="Folder with documents and an upload arrow" className={className}>
      <defs>
        <pattern id="docs-empty-dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#D5D9E0" />
        </pattern>
        <radialGradient id="docs-empty-fade" cx="50%" cy="50%" r="50%">
          <stop offset="55%" stopColor="#fff" stopOpacity="1" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id="docs-empty-mask">
          <rect width="320" height="210" fill="url(#docs-empty-fade)" />
        </mask>
        <filter id="docs-empty-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#1B1E24" floodOpacity="0.14" />
        </filter>
      </defs>

      {/* dotted backdrop, faded at the edges */}
      <rect x="20" y="10" width="280" height="180" fill="url(#docs-empty-dots)" mask="url(#docs-empty-mask)" />

      {/* folder back + tab */}
      <path d="M86 56a9 9 0 0 1 9-9h34a9 9 0 0 1 7 3.4l7 8.6h65a9 9 0 0 1 9 9v96H86Z" fill="#C81F2B" />

      {/* document sheets */}
      <g filter="url(#docs-empty-shadow)">
        <rect x="132" y="22" width="82" height="100" rx="7" fill="#EEF1F5" transform="rotate(7 173 72)" />
        <rect x="116" y="18" width="84" height="104" rx="7" fill="#FFFFFF" stroke="#E3E6EB" transform="rotate(-6 158 70)" />
      </g>
      <g transform="rotate(-6 158 70)">
        <rect x="130" y="38" width="36" height="6" rx="3" fill="#8DA2CC" />
        <rect x="130" y="54" width="56" height="5" rx="2.5" fill="#C9D2E0" />
        <rect x="130" y="66" width="52" height="5" rx="2.5" fill="#C9D2E0" />
        <rect x="130" y="78" width="44" height="5" rx="2.5" fill="#C9D2E0" />
      </g>

      {/* folder front */}
      <g filter="url(#docs-empty-shadow)">
        <path d="M80 98a9 9 0 0 1 9-9h146a8 8 0 0 1 8 9l-8 66a9 9 0 0 1-9 8H95a9 9 0 0 1-9-8Z" fill="#E5323E" />
      </g>
      <rect x="100" y="104" width="34" height="6" rx="3" fill="#FFFFFF" opacity="0.6" />

      {/* upload badge */}
      <g filter="url(#docs-empty-shadow)">
        <circle cx="236" cy="158" r="26" fill="#FFFFFF" />
      </g>
      <circle cx="236" cy="158" r="26" fill="none" stroke="#F3D3D6" strokeWidth="1.5" />
      <path d="M236 171v-26M225 155l11-11 11 11" fill="none" stroke="#DA1D29" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
