/** Empty-inbox illustration (Notifications redesign): local inline SVG, no external assets. */
export function EmptyInboxIllustration({ className = '' }: { className?: string }) {
  const dots: Array<[number, number]> = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) { dots.push([24 + c * 20, 70 + r * 20]); dots.push([300 + c * 20, 70 + r * 20]); }
  return (
    <svg viewBox="0 0 380 260" role="img" aria-label="Empty notification inbox" className={className}>
      <defs>
        <linearGradient id="nb-bell" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F2545B" /><stop offset="1" stopColor="#C8141F" />
        </linearGradient>
        <linearGradient id="nb-tray" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F4F6F9" /><stop offset="1" stopColor="#E2E6EC" />
        </linearGradient>
        <filter id="nb-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor="#1C2430" floodOpacity="0.10" />
        </filter>
      </defs>
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.6" fill="#CBD2DC" />)}
      {/* decorative crosses and dots */}
      <path d="M93 108h16M101 100v16" stroke="#B9C3D1" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M287 52h14M294 45v14" stroke="#B9C3D1" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="104" cy="66" r="4" fill="#F4A3A8" /><circle cx="306" cy="160" r="5" fill="#F4B5B9" />
      {/* back sheet */}
      <g filter="url(#nb-shadow)">
        <rect x="160" y="52" width="104" height="132" rx="10" transform="rotate(8 212 118)" fill="#F7F8FA" stroke="#DCE1E8" />
        {/* front sheet */}
        <rect x="128" y="40" width="112" height="140" rx="11" transform="rotate(-6 184 110)" fill="#FFFFFF" stroke="#DCE1E8" />
        <path d="M150 64l38-4M151 80l60-6" stroke="#C9D0DA" strokeWidth="6" strokeLinecap="round" transform="rotate(-6 184 110)" />
      </g>
      {/* bell */}
      <g transform="translate(0 -26) rotate(-8 198 118)">
        <circle cx="198" cy="66" r="9" fill="#D4161F" />
        <path d="M198 72c-26 0-38 20-38 44v20c0 6-6 10-12 14h100c-6-4-12-8-12-14v-20c0-24-12-44-38-44z" fill="url(#nb-bell)" />
        <path d="M176 104c2-12 9-20 19-23" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="6" strokeLinecap="round" fill="none" />
        <rect x="144" y="148" width="108" height="10" rx="5" fill="#B5121B" />
        <circle cx="198" cy="166" r="11" fill="#C8141F" />
      </g>
      {/* tray */}
      <g filter="url(#nb-shadow)">
        <path d="M126 130l-12 30h36l10 22h76l10-22h36l-12-30" fill="#D9DEE6" />
        <path d="M108 160h46l8 20h72l8-20h46v52c0 8-6 14-14 14H122c-8 0-14-6-14-14z" fill="url(#nb-tray)" stroke="#D3D9E1" />
        <path d="M154 160l8 20h72l8-20" fill="none" stroke="#C7CED8" strokeWidth="2" />
        <rect x="182" y="200" width="32" height="5" rx="2.5" fill="#B9C2CF" />
      </g>
    </svg>
  );
}
