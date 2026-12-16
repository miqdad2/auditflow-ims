/**
 * Segmented ring (doughnut) chart — shared by the Super Admin dashboard (Unit 67)
 * and the Workspace Overview Task summary (Unit 69). Pure SVG, no dependencies.
 * Segments must be mutually exclusive; `total` is shown in the centre and is the
 * denominator, so callers pass the exact sum of their segments.
 */
export interface RingSegment { key: string; label: string; value: number; color: string }

export function RingChart({
  segments, total, size = 164, stroke = 15, centerLabel, ariaLabelPrefix, centerSize = 'md', centerTitle, centerValue,
}: {
  segments: RingSegment[];
  total: number;
  size?: number;
  stroke?: number;
  centerLabel: string;
  ariaLabelPrefix: string;
  /** lg = Workspace Overview (Unit 69); md = dashboard. */
  centerSize?: 'sm' | 'md' | 'lg';
  /** Optional tooltip explaining what the centre total counts. */
  centerTitle?: string;
  /** Replaces the centre number (e.g. "90%" for a progress ring, Unit 70). */
  centerValue?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const nonZero = segments.filter((s) => s.value > 0);
  const gap = nonZero.length > 1 ? 3 : 0;
  let offset = 0;
  const label = `${ariaLabelPrefix}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}`;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {total === 0 ? (
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--chart-todo)" strokeWidth={stroke} />
          ) : (
            nonZero.map((s) => {
              const len = (s.value / total) * c;
              const el = (
                <circle
                  key={s.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${Math.max(len - gap, 0.01)} ${c}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })
          )}
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" title={centerTitle}>
        <span className={`${centerSize === 'lg' ? 'text-[40px]' : centerSize === 'sm' ? 'text-[27px]' : 'text-[34px]'} font-bold leading-none tracking-[-0.02em] text-[var(--dash-text)]`}>{centerValue ?? total}</span>
        <span className={`mt-[6px] ${centerSize === 'lg' ? 'text-[15px]' : centerSize === 'sm' ? 'mt-[3px] text-[12.5px]' : 'text-[13px]'} text-[var(--dash-text-secondary)]`}>{centerLabel}</span>
      </div>
    </div>
  );
}
