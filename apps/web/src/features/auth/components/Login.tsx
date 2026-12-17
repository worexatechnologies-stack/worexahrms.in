'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth, useTheme } from '@/App';
import { API_BASE_URL } from '@/lib/api/client';
import { useLoginMutation } from '@/hooks/api';
import { notificationService } from '@/features/notifications/services/notificationService';
import { unlockAudio } from '@/utils/audioHelper';
import LoginCharacters from './LoginCharacters';
import ForgotPasswordFlow from './ForgotPasswordFlow';

const logoIcon = '/logo-icon.png';

export default function Login() {
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem('hrms_remember_email') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(localStorage.getItem('hrms_remember_email'));
    } catch {
      return false;
    }
  });
  const [error, setError] = useState('');
  const [capsLockActive, setCapsLockActive] = useState(false);
  const [focusTarget, setFocusTarget] = useState<'none' | 'email' | 'password'>('none');
  const [resetPassVisible, setResetPassVisible] = useState(false);

  const [showForgotFlow, setShowForgotFlow] = useState(false);

  const { login } = useAuth();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const router = useRouter();
  const [loginApi, { isLoading: loading }] = useLoginMutation();
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  // Check expired session or Google OAuth error on mount
  useEffect(() => {
    try {
      if (localStorage.getItem('hrms_session_expired') === 'true') {
        localStorage.removeItem('hrms_session_expired');
        setError('Your session has expired. Please sign in again.');
        notificationService.notifyError('Your session has expired. Please login again.', {
          eventId: 'auth:session-expired',
          forceSpeak: true,
        });
      }

      const params = new URLSearchParams(window.location.search);
      const oauthErr = params.get('oauth_error');
      if (oauthErr) {
        const oauthMessages: Record<string, string> = {
          cancelled: 'Google sign-in was cancelled.',
          invalid_state: 'Security verification failed during Google sign-in. Please try again.',
          unverified_email: 'Your Google account email is not verified.',
          no_account:
            'No active Worexa HRMS account matches this Google email. Please contact HR.',
          inactive: 'Your Worexa HRMS account has been deactivated. Please contact HR.',
          multiple_tenants:
            'This Google email is linked to multiple workspaces. Please sign in with your company workspace and password.',
          oauth_timeout: 'Google sign-in timed out while contacting Google. Please try again.',
          oauth_failed: 'Unable to complete Google sign-in. Please try again.',
        };
        setError(oauthMessages[oauthErr] || oauthMessages.oauth_failed);
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {}
  }, []);

  const handleKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.getModifierState) {
      setCapsLockActive(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    if (!email || !password) {
      setError('Please fill in both your work email and password.');
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    unlockAudio().catch(() => {});

    try {
      if (rememberMe) {
        localStorage.setItem('hrms_remember_email', email.trim());
      } else {
        localStorage.removeItem('hrms_remember_email');
      }
    } catch {}

    const sessionId =
      'login_sess_' + Math.random().toString(36).substring(2, 15) + '_' + Date.now();

    let geoPayload: Record<string, number> = {};
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      try {
        let isGranted = false;
        if (navigator.permissions && navigator.permissions.query) {
          const perm = await navigator.permissions
            .query({ name: 'geolocation' as PermissionName })
            .catch(() => null);
          if (perm && perm.state === 'granted') {
            isGranted = true;
          }
        }
        if (isGranted) {
          const position = await new Promise<GeolocationPosition | null>((resolve) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => resolve(pos),
              () => resolve(null),
              { enableHighAccuracy: false, timeout: 2000, maximumAge: 60000 },
            );
          });
          if (position?.coords) {
            geoPayload = {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              accuracy: position.coords.accuracy,
            };
          }
        }
      } catch {
        // Location is optional - ignore errors and continue login
      }
    }

    try {
      const res = await loginApi({
        email: email.trim(),
        password,
        session_id: sessionId,
        ...geoPayload,
      }).unwrap();
      sessionStorage.removeItem('emp_voice_welcomed');
      login(res.data.user);
      notificationService.notifySuccess('Login successful. Welcome back.', {
        eventId: `auth:login-success:${res.data.user.id || email}`,
        forceSpeak: false,
      });
      router.push(res.data.user?.role === 'ceo' ? '/ceo-dashboard' : '/');
    } catch (err: any) {
      const payload = err?.data || {};
      const status = err?.status;
      const msg = payload.message || '';
      const lc = msg.toLowerCase();

      let finalError = '';
      if (status === 429 || lc.includes('too many') || lc.includes('rate limit')) {
        finalError =
          msg ||
          'Too many attempts. For your security, please wait 15 minutes before retrying.';
      } else if (lc.includes('pdo') || lc.includes('not enabled')) {
        finalError = msg;
      } else if (status === 503) {
        finalError = msg || 'Server temporarily busy. Please try again in a moment.';
      } else if (lc.includes('connection')) {
        finalError = msg || 'Database connection error. Please try again shortly.';
      } else {
        finalError = msg || 'Invalid email or password. Please verify your credentials.';
      }
      setError(finalError);
      notificationService.notifyError(finalError, {
        eventId: `auth:login-failed:${email}:${Date.now()}`,
        forceSpeak: true,
      });
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <main
      className={`min-h-screen w-full flex items-center justify-center p-4 sm:p-8 font-sans transition-colors duration-300 selection:bg-blue-500/20 ${
        isDark ? 'bg-[#0b0f19]' : 'bg-[#edf2f7]'
      }`}
    >
      {/* Main Outer Rounded Frame (Worexa Cool Slate Stage + Crisp White Sign-In Panel) */}
      <div
        className={`w-full max-w-[980px] rounded-[24px] p-3 sm:p-3.5 transition-shadow duration-300 ${
          isDark
            ? 'bg-[#e9eef5] shadow-[0_32px_90px_rgba(0,0,0,0.65)] ring-1 ring-white/10'
            : 'bg-[#e2e8f0] shadow-[0_24px_60px_rgba(15,23,42,0.12)] ring-1 ring-slate-300/60'
        }`}
      >
        <div className="grid grid-cols-1 md:grid-cols-[1.18fr_1fr] items-stretch">
          {/* Left Stage: Worexa Header Strip + Mouse-Tracking Characters */}
          <div className="flex flex-col justify-between px-4 sm:px-6 py-4 sm:py-6 min-h-[290px] md:min-h-[600px]">
            {/* Top Status & Brand Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-xs text-slate-900">
                  WOREXA
                </span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider bg-orange-500/15 text-orange-600 border border-orange-500/25">
                  HRMS
                </span>
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/80 border border-emerald-500/25 text-[10.5px] font-semibold text-emerald-700 shadow-2xs">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <span>System Operational</span>
              </div>
            </div>

            {/* Interactive Mouse-Tracking Characters */}
            <div className="flex-1 flex items-center justify-center py-2">
              <LoginCharacters
                focusTarget={focusTarget}
                isPasswordVisible={showPassword || resetPassVisible}
              />
            </div>

            {/* Bottom Stage Caption */}
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 px-1">
              <span>Workforce Management OS</span>
              <span className="hidden sm:inline">Attendance · Payroll · Leave &amp; WFH</span>
            </div>
          </div>

          {/* Right Panel: Crisp White Worexa HRMS Sign-In Card */}
          <div className="rounded-[18px] bg-white px-7 sm:px-11 py-8 sm:py-9 flex flex-col justify-between min-h-[540px] md:min-h-[600px] text-[#0f172a] relative shadow-xs">
            {showForgotFlow ? (
              <ForgotPasswordFlow
                initialEmail={email}
                onFocusTargetChange={setFocusTarget}
                onPasswordVisibilityChange={setResetPassVisible}
                onBackToLogin={(prefillEmail) => {
                  if (prefillEmail) setEmail(prefillEmail);
                  setResetPassVisible(false);
                  setFocusTarget('none');
                  setError('');
                  setShowForgotFlow(false);
                }}
              />
            ) : (
            <div className="w-full max-w-[320px] mx-auto flex-1 flex flex-col justify-center">
              {/* Top Worexa Logo Emblem */}
              <div className="flex justify-center mb-5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0f172a] border border-slate-800 p-2.5 shadow-sm">
                  <img
                    src={logoIcon}
                    alt="Worexa HRMS"
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>

              {/* Heading & Subtitle */}
              <div className="text-center mb-8">
                <h1 className="text-[25px] sm:text-[27px] font-bold tracking-[-0.025em] text-[#0f172a] leading-tight">
                  Welcome back!
                </h1>
                <p className="mt-1.5 text-[12.5px] font-normal text-slate-500">
                  Sign in to your Worexa HRMS workspace
                </p>
              </div>

              {/* Error Banner */}
              {error && (
                <div className="mb-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11.5px] text-rose-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                  <span className="flex-1 leading-snug font-medium">{error}</span>
                  <button
                    type="button"
                    onClick={() => setError('')}
                    className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    aria-label="Dismiss error"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Form */}
              <form className="flex flex-col" onSubmit={handleSubmit} noValidate>
                {/* Work Email Underline Input */}
                <div className="mb-5">
                  <label
                    htmlFor="email"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Work Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    aria-label="Work Email"
                    placeholder="name@worexa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setFocusTarget('email')}
                    onBlur={() => setFocusTarget('none')}
                    disabled={submitting || loading}
                    autoComplete={rememberMe ? 'email' : 'off'}
                    autoCapitalize="none"
                    spellCheck={false}
                    className="char-login-input w-full py-2 pr-2 text-[14px] font-medium placeholder:text-slate-400 placeholder:font-normal transition-colors"
                  />
                </div>

                {/* Password Underline Input */}
                <div className="mb-4">
                  <label
                    htmlFor="password"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Password
                  </label>
                  <div className="relative flex items-center">
                    <input
                      ref={passwordInputRef}
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      aria-label="Password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={handleKeyEvent}
                      onKeyUp={handleKeyEvent}
                      onFocus={() => setFocusTarget('password')}
                      onBlur={() => setFocusTarget('none')}
                      disabled={submitting || loading}
                      autoComplete={rememberMe ? 'current-password' : 'off'}
                      className="char-login-input w-full py-2 pr-8 text-[14px] font-medium placeholder:text-slate-400 placeholder:font-normal transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      disabled={submitting || loading}
                      tabIndex={-1}
                      className="absolute right-0.5 p-1 text-slate-500 hover:text-[#0f172a] transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-[15px] w-[15px]" strokeWidth={1.9} />
                      ) : (
                        <Eye className="h-[15px] w-[15px]" strokeWidth={1.9} />
                      )}
                    </button>
                  </div>

                  {capsLockActive && (
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-amber-600">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span>Caps Lock is currently enabled</span>
                    </div>
                  )}
                </div>

                {/* Remember & Forgot Password */}
                <div className="flex items-center justify-between gap-2 mb-7">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-[11.5px] font-medium text-slate-600 hover:text-[#0f172a]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      disabled={submitting || loading}
                      className="char-login-checkbox h-3.5 w-3.5 rounded-[3px] border border-slate-300 accent-[#2563eb] cursor-pointer"
                    />
                    <span>Remember my email</span>
                  </label>

                  <button
                    type="button"
                    disabled={submitting || loading}
                    onClick={() => {
                      setError('');
                      setShowForgotFlow(true);
                    }}
                    className="text-[11.5px] font-semibold text-[#2563eb] hover:text-[#1d4ed8] transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                {/* Primary CTA: Sign In to Workspace */}
                <button
                  type="submit"
                  disabled={submitting || loading}
                  className="w-full h-[44px] rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] active:scale-[0.99] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 transition-all disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer mb-3"
                >
                  {submitting || loading ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      <span>Authenticating...</span>
                    </>
                  ) : (
                    <>
                      <span>Sign In to Workspace</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>

                {/* Secondary Action: Continue with Google */}
                <button
                  type="button"
                  disabled={submitting || loading}
                  onClick={() => {
                    setError('');
                    window.location.href = `${API_BASE_URL}/auth/google`;
                  }}
                  className="w-full h-[42px] rounded-full bg-slate-100 hover:bg-slate-200/80 active:scale-[0.99] text-[#0f172a] text-[13px] font-semibold flex items-center justify-center gap-2.5 transition-all disabled:opacity-70 cursor-pointer"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>
              </form>
            </div>
            )}

            {/* Bottom Security & Compliance Footer */}
            <div className="pt-6 border-t border-slate-100 mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[10.5px] font-medium text-slate-500">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 text-blue-600" />
                Multi-Tenant Isolation
              </span>
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3 text-emerald-600" />
                256-Bit TLS Encrypted
              </span>
              <span className="text-slate-400">
                © {new Date().getFullYear()} Worexa Technologies
              </span>
            </div>
          </div>
        </div>
      </div>

    </main>
  );
}
