'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { authAPI } from '@/lib/api/client';
import { notificationService } from '@/features/notifications/services/notificationService';

type ResetStep = 'email' | 'otp' | 'new_password' | 'success';

interface ForgotPasswordFlowProps {
  initialEmail?: string;
  onBackToLogin: (prefillEmail?: string) => void;
  onFocusTargetChange?: (target: 'none' | 'email' | 'password') => void;
  onPasswordVisibilityChange?: (visible: boolean) => void;
}

const STEP_META: Array<{ key: ResetStep; label: string }> = [
  { key: 'email', label: 'Email' },
  { key: 'otp', label: 'Verify OTP' },
  { key: 'new_password', label: 'New Password' },
];

export default function ForgotPasswordFlow({
  initialEmail = '',
  onBackToLogin,
  onFocusTargetChange,
  onPasswordVisibilityChange,
}: ForgotPasswordFlowProps) {
  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState(initialEmail);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  useEffect(() => {
    if (step === 'otp') {
      const t = window.setTimeout(() => otpRefs.current[0]?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [step]);

  useEffect(() => {
    onPasswordVisibilityChange?.(showNewPass || showConfirmPass);
  }, [showNewPass, showConfirmPass, onPasswordVisibilityChange]);

  const activeStepIndex =
    step === 'email' ? 0 : step === 'otp' ? 1 : step === 'new_password' ? 2 : 3;

  const extractApiError = (err: any, fallback: string) =>
    err?.response?.data?.message || err?.message || fallback;

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = email.trim();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError('Please enter a valid registered email address.');
      return;
    }

    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await authAPI.requestPasswordResetOtp(cleaned);
      const data = res?.data?.data || {};
      const cooldown = Number(data.resend_after_seconds || 45);
      setResendSeconds(cooldown);
      setOtpDigits(['', '', '', '', '', '']);
      setStep('otp');
      setNotice(
        res?.data?.message ||
          'A 6-digit verification code has been sent to your registered email.',
      );
    } catch (err: any) {
      setError(extractApiError(err, 'Unable to send verification code. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '');
    if (!digitsOnly) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    if (digitsOnly.length > 1) {
      const next = [...otpDigits];
      for (let i = 0; i < 6 && i < digitsOnly.length; i++) {
        next[i] = digitsOnly[i];
      }
      setOtpDigits(next);
      const nextFocus = Math.min(5, digitsOnly.length);
      otpRefs.current[nextFocus]?.focus();
      return;
    }

    const next = [...otpDigits];
    next[index] = digitsOnly;
    setOtpDigits(next);
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setOtpDigits(next);
    otpRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    if (!/^\d{6}$/.test(code)) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await authAPI.verifyPasswordResetOtp(email.trim(), code);
      const token = res?.data?.data?.reset_token;
      if (!token) {
        throw new Error('Verification failed. Please request a new code.');
      }
      setResetToken(token);
      setStep('new_password');
    } catch (err: any) {
      setError(extractApiError(err, 'Invalid or expired verification code.'));
    } finally {
      setLoading(false);
    }
  };

  const hasMinLength = newPassword.length >= 8;
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasMinLength) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (!passwordsMatch) {
      setError('Passwords do not match. Please verify and try again.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await authAPI.resetPasswordWithToken({
        email: email.trim(),
        reset_token: resetToken,
        new_password: newPassword,
      });
      setStep('success');
      notificationService.notifySuccess('Password updated successfully. Please sign in.', {
        eventId: `auth:password-reset:${Date.now()}`,
        forceSpeak: false,
      });
    } catch (err: any) {
      setError(extractApiError(err, 'Could not update password. Please restart recovery.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[320px] mx-auto flex-1 flex flex-col justify-center animate-fade-in">
      {/* Top Return Link + Step Progress */}
      <div className="mb-6">
        <button
          type="button"
          onClick={() => onBackToLogin(email.trim() || undefined)}
          className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-500 hover:text-[#0f172a] transition-colors cursor-pointer mb-4"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Sign In</span>
        </button>

        {/* Systematic 3-step Progress Indicator */}
        {step !== 'success' && (
          <div className="grid grid-cols-3 gap-2">
            {STEP_META.map((item, idx) => {
              const isDone = idx < activeStepIndex;
              const isActive = idx === activeStepIndex;
              return (
                <div key={item.key} className="flex flex-col gap-1">
                  <div
                    className={`h-1 rounded-full transition-all duration-300 ${
                      isDone
                        ? 'bg-emerald-500'
                        : isActive
                          ? 'bg-[#2563eb]'
                          : 'bg-slate-200'
                    }`}
                  />
                  <span
                    className={`text-[10px] font-semibold tracking-tight ${
                      isActive
                        ? 'text-[#2563eb]'
                        : isDone
                          ? 'text-emerald-600'
                          : 'text-slate-400'
                    }`}
                  >
                    {idx + 1}. {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Error / Info Alerts */}
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11.5px] text-rose-700 animate-fade-in">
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

      {notice && !error && step === 'otp' && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2.5 text-[11px] text-blue-700 animate-fade-in">
          <MailCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span className="flex-1 leading-snug font-medium">{notice}</span>
        </div>
      )}

      {/* STEP 1: Registered Email */}
      {step === 'email' && (
        <form onSubmit={handleRequestOtp} className="animate-fade-in" noValidate>
          <div className="flex justify-center mb-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 border border-blue-200/80">
              <KeyRound className="h-5 w-5" />
            </div>
          </div>

          <div className="text-center mb-7">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a]">
              Reset your password
            </h1>
            <p className="mt-1.5 text-[12px] text-slate-500 leading-relaxed">
              Enter your registered work email to receive a 6-digit OTP verification code.
            </p>
          </div>

          <div className="mb-6">
            <label
              htmlFor="reset-email"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
            >
              Registered Work Email
            </label>
            <input
              id="reset-email"
              type="email"
              required
              autoFocus
              placeholder="name@worexa.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onFocus={() => onFocusTargetChange?.('email')}
              onBlur={() => onFocusTargetChange?.('none')}
              disabled={loading}
              autoCapitalize="none"
              spellCheck={false}
              className="char-login-input w-full py-2 text-[14px] font-medium placeholder:text-slate-400 placeholder:font-normal transition-colors"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-[44px] rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] active:scale-[0.99] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 transition-all disabled:opacity-70 cursor-pointer"
          >
            {loading ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Sending OTP...</span>
              </>
            ) : (
              <>
                <span>Send OTP Code</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      )}

      {/* STEP 2: 6-Digit OTP Verification */}
      {step === 'otp' && (
        <form onSubmit={handleVerifyOtp} className="animate-fade-in" noValidate>
          <div className="flex justify-center mb-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 border border-blue-200/80">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>

          <div className="text-center mb-6">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a]">
              Enter OTP Code
            </h1>
            <p className="mt-1.5 text-[12px] text-slate-500 leading-relaxed">
              Enter the 6-digit code sent to{' '}
              <strong className="font-semibold text-[#0f172a]">{email.trim()}</strong>
            </p>
          </div>

          {/* 6 OTP Digit Boxes */}
          <div className="flex items-center justify-between gap-2 mb-5">
            {otpDigits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  otpRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                aria-label={`OTP digit ${idx + 1}`}
                value={digit}
                onChange={(e) => handleOtpChange(idx, e.target.value)}
                onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                onPaste={handleOtpPaste}
                onFocus={() => onFocusTargetChange?.('email')}
                onBlur={() => onFocusTargetChange?.('none')}
                disabled={loading}
                className="char-otp-input w-11 h-12 text-center text-[18px] font-bold text-[#0f172a] bg-slate-50 border border-slate-300 rounded-xl transition-all outline-none"
              />
            ))}
          </div>

          <div className="flex items-center justify-between text-[11.5px] mb-6">
            <button
              type="button"
              onClick={() => {
                setError('');
                setNotice('');
                setStep('email');
              }}
              className="font-medium text-slate-500 hover:text-[#0f172a] cursor-pointer"
            >
              Change email
            </button>

            {resendSeconds > 0 ? (
              <span className="text-slate-400 font-medium">
                Resend in {resendSeconds}s
              </span>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => handleRequestOtp()}
                className="inline-flex items-center gap-1 font-semibold text-[#2563eb] hover:text-[#1d4ed8] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Resend OTP</span>
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-[44px] rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] active:scale-[0.99] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 transition-all disabled:opacity-70 cursor-pointer"
          >
            {loading ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <span>Verify &amp; Continue</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      )}

      {/* STEP 3: Create New Password */}
      {step === 'new_password' && (
        <form onSubmit={handleResetPassword} className="animate-fade-in" noValidate>
          <div className="text-center mb-6">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a]">
              Create new password
            </h1>
            <p className="mt-1.5 text-[12px] text-slate-500">
              Choose a strong password for{' '}
              <strong className="font-semibold text-[#0f172a]">{email.trim()}</strong>
            </p>
          </div>

          <div className="mb-4">
            <label
              htmlFor="new-password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
            >
              New Password
            </label>
            <div className="relative flex items-center">
              <input
                id="new-password"
                type={showNewPass ? 'text' : 'password'}
                autoFocus
                placeholder="Minimum 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                onFocus={() => onFocusTargetChange?.('password')}
                onBlur={() => onFocusTargetChange?.('none')}
                disabled={loading}
                autoComplete="new-password"
                className="char-login-input w-full py-2 pr-8 text-[14px] font-medium placeholder:text-slate-400 placeholder:font-normal transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowNewPass((v) => !v)}
                aria-label={showNewPass ? 'Hide password' : 'Show password'}
                tabIndex={-1}
                className="absolute right-0.5 p-1 text-slate-500 hover:text-[#0f172a] cursor-pointer"
              >
                {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="mb-4">
            <label
              htmlFor="confirm-password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
            >
              Confirm Password
            </label>
            <div className="relative flex items-center">
              <input
                id="confirm-password"
                type={showConfirmPass ? 'text' : 'password'}
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                onFocus={() => onFocusTargetChange?.('password')}
                onBlur={() => onFocusTargetChange?.('none')}
                disabled={loading}
                autoComplete="new-password"
                className="char-login-input w-full py-2 pr-8 text-[14px] font-medium placeholder:text-slate-400 placeholder:font-normal transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPass((v) => !v)}
                aria-label={showConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                tabIndex={-1}
                className="absolute right-0.5 p-1 text-slate-500 hover:text-[#0f172a] cursor-pointer"
              >
                {showConfirmPass ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Live Validation Rules */}
          <div className="mb-6 flex flex-col gap-1.5 text-[11px] font-medium">
            <div
              className={`flex items-center gap-1.5 ${
                hasMinLength ? 'text-emerald-600' : 'text-slate-400'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              <span>At least 8 characters</span>
            </div>
            <div
              className={`flex items-center gap-1.5 ${
                passwordsMatch ? 'text-emerald-600' : 'text-slate-400'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Passwords match</span>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !hasMinLength || !passwordsMatch}
            className="w-full h-[44px] rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] active:scale-[0.99] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Updating Password...</span>
              </>
            ) : (
              <>
                <span>Update Password</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      )}

      {/* STEP 4: Success */}
      {step === 'success' && (
        <div className="text-center py-4 animate-fade-in">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 mb-4">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#0f172a] mb-2">
            Password updated!
          </h2>
          <p className="text-[12.5px] text-slate-500 leading-relaxed mb-7">
            Your Worexa HRMS password for{' '}
            <strong className="font-semibold text-[#0f172a]">{email.trim()}</strong> has been
            reset. You can now sign in with your new password.
          </p>
          <button
            type="button"
            onClick={() => onBackToLogin(email.trim())}
            className="w-full h-[44px] rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 transition-all cursor-pointer"
          >
            <span>Return to Sign In</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
