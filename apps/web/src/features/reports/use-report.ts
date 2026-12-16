'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiGet, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { apiQuery, parseScope, rememberScope, scopeKey, scopeQuery, type ReportOptions, type ReportScope } from './report-scope';

/** Applied scope lives in the URL (refresh / share / back to Report Center keep it). */
export function useReportScope(basePath: string): [ReportScope, (s: ReportScope) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const scope = parseScope(sp);
  const set = useCallback((s: ReportScope) => { rememberScope(s); router.replace(`${basePath}${scopeQuery(s)}`); }, [router, basePath]);
  return [scope, set];
}

let optionsCache: { token: string; promise: Promise<ReportOptions> } | null = null;
export function useReportOptions(): ReportOptions | null {
  const { token } = useAuth();
  const [opts, setOpts] = useState<ReportOptions | null>(null);
  useEffect(() => {
    if (!token) return;
    if (!optionsCache || optionsCache.token !== token) optionsCache = { token, promise: apiGet<ReportOptions>('/reports/options', token) };
    let live = true;
    optionsCache.promise.then((o) => { if (live) setOpts(o); }).catch(() => { optionsCache = null; if (live) setOpts({ departments: [], workspaces: [], hasUnlinkedWorkspaces: false }); });
    return () => { live = false; };
  }, [token]);
  return opts;
}

export type ReportLoad<T> = { data: T | null; state: 'loading' | 'ready' | 'error' | 'forbidden'; error: string; retry: () => void };

/** Fetches one report for the applied scope; stale responses (scope changed meanwhile) are dropped. */
export function useReportData<T>(endpoint: string, scope: ReportScope, extra: Record<string, string> = {}): ReportLoad<T> {
  const { token } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [state, setState] = useState<ReportLoad<T>['state']>('loading');
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  // Stable key: apiQuery() embeds "now" for to-date presets, so it is built only when the
  // request is sent — keying on it would refetch on every render.
  const key = `${endpoint}|${scopeKey(scope)}|${new URLSearchParams(extra).toString()}`;
  const latest = useRef({ endpoint, scope, extra });
  useEffect(() => { latest.current = { endpoint, scope, extra }; });
  useEffect(() => {
    if (!token) return;
    const mine = ++seq.current;
    const { endpoint: ep, scope: sc, extra: ex } = latest.current;
    apiGet<T>(`${ep}?${apiQuery(sc, ex)}`, token)
      .then((d) => { if (mine === seq.current) { setData(d); setState('ready'); setError(''); } })
      .catch((e) => {
        if (mine !== seq.current) return;
        setState(e instanceof ApiError && e.statusCode === 403 ? 'forbidden' : 'error');
        setError(e instanceof Error ? e.message : 'The report could not be loaded.');
      });
  // `key` captures endpoint + scope + extra; nonce = retry
  }, [key, token, nonce]);
  const retry = useCallback(() => { setState('loading'); setNonce((n) => n + 1); }, []);
  // Scope changed → show loading until the matching response arrives.
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) { setLastKey(key); setState('loading'); }
  return { data, state, error, retry };
}
