'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export const HEADER_SLOT_LEFT_ID = 'app-header-slot-left';
export const HEADER_SLOT_RIGHT_ID = 'app-header-slot-right';
/** Replaces the plain page title (Unit 69 — workspace breadcrumb/identity). */
export const HEADER_SLOT_TITLE_ID = 'app-header-slot-title';

/**
 * Renders page-specific controls into the shared AppHeader (Unit 67).
 * A portal keeps the page's state and handlers local to the page while the
 * markup appears in the header; nothing renders until the header is mounted.
 */
export function HeaderSlot({ side, children }: { side: 'left' | 'right' | 'title'; children: React.ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // Locating a DOM node that only exists after commit is exactly what effects
    // are for; this runs once per mount and cannot cascade.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(document.getElementById(side === 'left' ? HEADER_SLOT_LEFT_ID : side === 'title' ? HEADER_SLOT_TITLE_ID : HEADER_SLOT_RIGHT_ID));
  }, [side]);
  return target ? createPortal(children, target) : null;
}
