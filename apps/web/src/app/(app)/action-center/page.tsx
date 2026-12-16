/**
 * Retired route (Action Center removal). The standalone Action Center no longer exists;
 * old bookmarks and previously shared links are redirected to the closest existing
 * destination. Each destination applies its own authorization, so the redirect never
 * grants access to anything.
 *
 *  - ?type=EXPIRY | EXPIRED_FILE | EXPIRING_FILE → File Expiry report (file-granular)
 *  - anything else                                → Dashboard (Requires Attention)
 */
import { redirect } from 'next/navigation';

const EXPIRY_TYPES = new Set(['EXPIRY', 'EXPIRED_FILE', 'EXPIRING_FILE']);

export default async function RetiredActionCenter({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const type = typeof sp.type === 'string' ? sp.type : '';
  redirect(EXPIRY_TYPES.has(type) ? '/reports/file-expiry' : '/dashboard');
}
