'use client';

import { useState, useSyncExternalStore, FormEvent } from 'react';
import { preload } from 'react-dom';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Loader2, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { apiPost } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';
import styles from './login.module.css';

const LOGIN_FONT_URL = '/fonts/inter/inter-latin-wght-normal.woff2';
const HERO_IMAGE_URL = '/images/auditflow-login-hero.webp';
const SUBTITLE = 'RECAFCO Internal ISO Audit System';

// Copyright year: the page is prerendered at build time, so a plain
// new Date() would freeze the build year into the HTML (and mismatch on
// hydration in a later year). The server snapshot is null on both sides, so
// hydration always matches; React then immediately re-renders with the
// browser's current year. No year is hardcoded or baked into the build.
const noSubscribe = () => () => {};
const currentYear = () => new Date().getFullYear();
const noYearOnServer = () => null;

export default function LoginPage() {
  const router   = useRouter();
  const { login } = useAuth();

  // Load the login-only font early to avoid a visible font swap.
  preload(LOGIN_FONT_URL, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });

  const [loginField, setLoginField] = useState('');
  const [password, setPassword]     = useState('');
  const [error, setError]           = useState('');
  const [loading, setLoading]       = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const year = useSyncExternalStore(noSubscribe, currentYear, noYearOnServer);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return; // prevent duplicate submissions
    if (!loginField.trim() || !password.trim()) {
      setError('Please enter your email/username and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const data = await apiPost<{ accessToken: string; user: AuthUser }>(
        '/auth/login',
        { login: loginField.trim(), password },
      );
      login(data.accessToken, data.user);
      // Forced password reset takes priority over dashboard routing.
      if (data.user.mustChangePassword) {
        router.replace('/change-password');
      } else if (data.user.dashboardExperience === 'EXECUTIVE') {
        router.replace('/executive-dashboard');
      } else {
        router.replace('/dashboard');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={styles.root}>
      {/* ── Left: photographic brand panel ─────────────────────────────── */}
      <div className={styles.heroCell}>
        <div className={styles.hero}>
          <Image
            src={HERO_IMAGE_URL}
            alt=""
            fill
            priority
            unoptimized
            sizes="(max-width: 900px) 100vw, 52vw"
            className={styles.heroImage}
          />
          <div className={styles.heroShade} aria-hidden="true" />
          <div className={styles.heroBrand}>
            <span className={styles.heroAccent} aria-hidden="true" />
            <p className={styles.heroTitle}>
              AuditFlow <span className={styles.heroTitleLight}>ISO</span>
            </p>
            <p className={styles.heroSubtitle}>{SUBTITLE}</p>
          </div>
        </div>
      </div>

      {/* ── Right: sign-in form ────────────────────────────────────────── */}
      <div className={styles.formCell}>
        <div className={styles.formInner}>
          {/* Text identity for small screens, where the photo panel's branding is hidden. */}
          <div className={styles.mobileBrand}>
            <p className={styles.mobileBrandTitle}>
              AuditFlow <span className={styles.heroTitleLight}>ISO</span>
            </p>
            <p className={styles.mobileBrandSubtitle}>{SUBTITLE}</p>
          </div>

          <h1 className={styles.heading}>Sign in</h1>
          <p className={styles.description}>
            Use the login details issued by your administrator.
          </p>

          <form onSubmit={handleSubmit} className={styles.form} noValidate>
            <div className={styles.field}>
              <label htmlFor="login" className={styles.label}>
                Email or username
              </label>
              <input
                id="login"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={loginField}
                onChange={(e) => setLoginField(e.target.value)}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'login-error' : undefined}
                className={styles.input}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="password" className={styles.label}>
                Password
              </label>
              <div className={styles.inputWrap}>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'login-error' : undefined}
                  className={`${styles.input} ${styles.inputWithToggle}`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className={styles.toggle}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  aria-controls="password"
                >
                  {showPassword ? (
                    <EyeOff size={24} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Eye size={24} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div id="login-error" className={styles.error} role="alert">
                <AlertCircle size={18} className={styles.errorIcon} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className={styles.submit}
            >
              {loading ? (
                <>
                  <Loader2 size={20} className={styles.spinner} aria-hidden="true" />
                  Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          <p className={styles.help}>
            Need access? <strong className={styles.helpStrong}>Contact your IT administrator</strong>
          </p>
        </div>

        <p className={styles.copyright}>{year === null ? '\u00a0' : `© ${year} RECAFCO`}</p>
      </div>
    </main>
  );
}
