'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  Briefcase,
  Building2,
  CalendarDays,
  Camera,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  GraduationCap,
  KeyRound,
  Landmark,
  Loader2,
  Mail,
  MapPin,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { authAPI, onboardingAPI } from '@/lib/api/client';
import { useAuth } from '@/contexts/AppContext';

type FileFieldKey =
  | 'profile_photo'
  | 'aadhaar_photo'
  | 'pan_photo'
  | 'certificates'
  | 'relieving_experience_letter';

interface UploadSlotDef {
  key: FileFieldKey;
  label: string;
  hint: string;
  required: boolean;
  accept: string;
}

function SectionHeader({
  icon,
  title,
  badgeText,
  badgeTone = 'neutral',
}: {
  icon: React.ReactNode;
  title: string;
  badgeText?: string;
  badgeTone?: 'blue' | 'required' | 'neutral';
}) {
  const toneClass =
    badgeTone === 'blue'
      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70'
      : badgeTone === 'required'
        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-slate-200 dark:border-slate-800">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
          {icon}
        </span>
        <h2 className="text-xs sm:text-[13px] font-extrabold tracking-wide uppercase text-slate-800 dark:text-slate-100 m-0 leading-tight">
          {title}
        </h2>
      </div>
      {badgeText && (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 ${toneClass}`}
        >
          {badgeText}
        </span>
      )}
    </div>
  );
}

function SetPasswordInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { login } = useAuth();
  const token = searchParams.get('token') || '';
  const invite = searchParams.get('invite') || '';
  const isOpenInvite = Boolean(invite);

  const [loadingToken, setLoadingToken] = useState(true);
  const [tokenError, setTokenError] = useState('');
  const [inviteInfo, setInviteInfo] = useState<any>(null);

  const [regForm, setRegForm] = useState({
    employment_type: 'full_time' as 'full_time' | 'intern',
    name: '',
    work_email: '',
    personal_email: '',
    phone: '',
    department: 'Engineering',
    designation: '',
    joining_date: new Date().toISOString().slice(0, 10),
    date_of_birth: '',
    gender: '',
    nationality: 'Indian',
    marital_status: '',
    blood_group: '',
    emergency_contact_name: '',
    emergency_contact_relationship: '',
    emergency_contact_phone: '',
    present_address_line_1: '',
    present_city: '',
    present_state: '',
    present_postal_code: '',
    present_country: 'India',
    same_as_present: false,
    permanent_address_line_1: '',
    permanent_city: '',
    permanent_state: '',
    permanent_postal_code: '',
    permanent_country: 'India',
    aadhaar_number: '',
    pan_number: '',
    bank_account_name: '',
    bank_name: '',
    bank_account: '',
    bank_ifsc: '',
    uan: '',
    pf_nominee_name: '',
  });

  const [files, setFiles] = useState<Partial<Record<FileFieldKey, File>>>({});
  const [previews, setPreviews] = useState<Partial<Record<FileFieldKey, string>>>({});
  const [policyAck, setPolicyAck] = useState(true);
  const [declarationAck, setDeclarationAck] = useState(true);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [unlockedCreds, setUnlockedCreds] = useState<Record<string, boolean>>({});
  const unlockCred = (key: string) =>
    setUnlockedCreds((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [completedInfo, setCompletedInfo] = useState<{
    employee_code?: string;
    email: string;
  } | null>(null);

  const isIntern = regForm.employment_type === 'intern';

  const uploadSlots: UploadSlotDef[] = useMemo(() => {
    const base: UploadSlotDef[] = [
      {
        key: 'profile_photo',
        label: 'Profile Photo',
        hint: 'Clear passport-style headshot (PNG / JPG / WEBP, max 2 MB)',
        required: true,
        accept: 'image/png,image/jpeg,image/webp',
      },
      {
        key: 'aadhaar_photo',
        label: 'Aadhaar Photo',
        hint: 'Front & back scan or e-Aadhaar PDF (PNG / JPG / PDF, max 2 MB)',
        required: true,
        accept: 'image/png,image/jpeg,image/webp,application/pdf',
      },
      {
        key: 'pan_photo',
        label: 'PAN Photo',
        hint: 'Clear PAN card photo or PDF (PNG / JPG / PDF, max 2 MB)',
        required: true,
        accept: 'image/png,image/jpeg,image/webp,application/pdf',
      },
    ];

    if (isIntern) {
      base.push({
        key: 'certificates',
        label: 'Certificates',
        hint: 'Academic, internship, or skill certificates (Optional, max 2 MB)',
        required: false,
        accept: 'image/png,image/jpeg,image/webp,application/pdf',
      });
    } else {
      base.push({
        key: 'relieving_experience_letter',
        label: 'Relieving & Experience Letter',
        hint: 'Previous employer relieving & experience letter (Compulsory, max 2 MB)',
        required: true,
        accept: 'image/png,image/jpeg,image/webp,application/pdf',
      });
    }

    return base;
  }, [isIntern]);

  useEffect(() => {
    let cancelled = false;
    if (!token && !invite) {
      setTokenError('Missing onboarding invitation link. Please use the link provided by HR.');
      setLoadingToken(false);
      return;
    }

    if (invite) {
      onboardingAPI
        .validateInviteToken(invite)
        .then((res) => {
          if (!cancelled) {
            const info = res.data?.data || {};
            setInviteInfo(info);
            setRegForm((prev) => ({
              ...prev,
              work_email: info.recipient_email || prev.work_email,
              department: info.departments?.[0] || prev.department,
            }));
            setLoadingToken(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setTokenError(
              err?.response?.data?.message ||
                'This onboarding invite link is invalid, expired, or has already been claimed.',
            );
            setLoadingToken(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }

    onboardingAPI
      .validateSetupToken(token)
      .then((res) => {
        if (!cancelled) {
          setInviteInfo(res.data?.data || null);
          setLoadingToken(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setTokenError(
            err?.response?.data?.message ||
              'This onboarding link is invalid or has expired. Ask HR to resend your welcome email.',
          );
          setLoadingToken(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, invite]);

  useEffect(() => {
    return () => {
      Object.values(previews).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [previews]);

  const handleFileChange = (key: FileFieldKey, file: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setSubmitError(`${key.replace(/_/g, ' ')}: File must be 2 MB or smaller.`);
      return;
    }
    setSubmitError('');
    setFiles((prev) => ({ ...prev, [key]: file }));
    if (file.type.startsWith('image/')) {
      const objectUrl = URL.createObjectURL(file);
      setPreviews((prev) => {
        if (prev[key]) URL.revokeObjectURL(prev[key]!);
        return { ...prev, [key]: objectUrl };
      });
    } else {
      setPreviews((prev) => {
        if (prev[key]) URL.revokeObjectURL(prev[key]!);
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const removeFile = (key: FileFieldKey) => {
    setFiles((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setPreviews((prev) => {
      if (prev[key]) URL.revokeObjectURL(prev[key]!);
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (password.length < 8) {
      setSubmitError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }

    if (isOpenInvite) {
      if (!regForm.name.trim() || !regForm.phone.trim() || !regForm.designation.trim()) {
        setSubmitError('Please fill in your full name, mobile number, and designation.');
        return;
      }
      if (!regForm.work_email.trim() || !regForm.personal_email.trim()) {
        setSubmitError('Please fill in both your Work Email ID and Personal Email ID.');
        return;
      }
      if (!regForm.aadhaar_number.trim() || !regForm.pan_number.trim()) {
        setSubmitError('Please enter both your Aadhaar Number and PAN Number.');
        return;
      }
      const presentAddr = regForm.present_address_line_1.trim();
      const permanentAddr = regForm.same_as_present
        ? presentAddr
        : regForm.permanent_address_line_1.trim();
      if (!presentAddr || !permanentAddr) {
        setSubmitError('Please complete both your Present Address and Permanent Address.');
        return;
      }
      if (!isIntern) {
        if (
          !regForm.bank_account_name.trim() ||
          !regForm.bank_name.trim() ||
          !regForm.bank_account.trim() ||
          !regForm.bank_ifsc.trim()
        ) {
          setSubmitError(
            'Bank details (Account Holder, Bank Name, Account Number, and IFSC Code) are compulsory for Permanent Employees.',
          );
          return;
        }
        if (!regForm.uan.trim() || !regForm.pf_nominee_name.trim()) {
          setSubmitError(
            'PF UAN Number and PF Nominee Name are compulsory for Permanent Employees.',
          );
          return;
        }
      }

      const missingUploads = uploadSlots
        .filter((slot) => slot.required && !files[slot.key])
        .map((slot) => slot.label);
      if (missingUploads.length > 0) {
        setSubmitError(
          `Please upload all required photos/documents: ${missingUploads.join(', ')}.`,
        );
        return;
      }
      if (!policyAck || !declarationAck) {
        setSubmitError('Please accept both declarations before submitting.');
        return;
      }
    }

    setSubmitting(true);
    try {
      let loginEmail = '';
      let assignedCode = '';
      if (isOpenInvite) {
        const payload = {
          token: invite,
          employment_type: regForm.employment_type,
          name: regForm.name.trim(),
          work_email: regForm.work_email.trim().toLowerCase(),
          personal_email: regForm.personal_email.trim().toLowerCase(),
          phone: regForm.phone.trim(),
          department: regForm.department,
          designation: regForm.designation.trim(),
          joining_date: regForm.joining_date,
          password,
          policy_acknowledged: policyAck,
          declaration_accepted: declarationAck,
          personal_info: {
            preferred_name: regForm.name.trim(),
            date_of_birth: regForm.date_of_birth,
            gender: regForm.gender,
            nationality: regForm.nationality.trim() || 'Indian',
            marital_status: regForm.marital_status,
            blood_group: regForm.blood_group,
            personal_email: regForm.personal_email.trim().toLowerCase(),
            work_email: regForm.work_email.trim().toLowerCase(),
            phone: regForm.phone.trim(),
            emergency_contact_name: regForm.emergency_contact_name.trim(),
            emergency_contact_relationship: regForm.emergency_contact_relationship.trim(),
            emergency_contact_phone: regForm.emergency_contact_phone.trim(),
            present_address_line_1: regForm.present_address_line_1.trim(),
            present_city: regForm.present_city.trim(),
            present_state: regForm.present_state.trim(),
            present_postal_code: regForm.present_postal_code.trim(),
            present_country: regForm.present_country.trim() || 'India',
            same_as_present: regForm.same_as_present,
            permanent_address_line_1: regForm.same_as_present
              ? regForm.present_address_line_1.trim()
              : regForm.permanent_address_line_1.trim(),
            permanent_city: regForm.same_as_present
              ? regForm.present_city.trim()
              : regForm.permanent_city.trim(),
            permanent_state: regForm.same_as_present
              ? regForm.present_state.trim()
              : regForm.permanent_state.trim(),
            permanent_postal_code: regForm.same_as_present
              ? regForm.present_postal_code.trim()
              : regForm.permanent_postal_code.trim(),
            permanent_country: regForm.same_as_present
              ? regForm.present_country.trim() || 'India'
              : regForm.permanent_country.trim() || 'India',
          },
          bank_statutory: {
            aadhaar_number: regForm.aadhaar_number.trim(),
            pan_number: regForm.pan_number.trim().toUpperCase(),
            bank_account_name: (regForm.bank_account_name || regForm.name).trim(),
            bank_name: regForm.bank_name.trim(),
            bank_account: regForm.bank_account.trim(),
            bank_ifsc: regForm.bank_ifsc.trim().toUpperCase(),
            uan: regForm.uan.trim(),
            pf_nominee_name: regForm.pf_nominee_name.trim(),
          },
        };

        const fd = new FormData();
        fd.append('payload', JSON.stringify(payload));
        (Object.entries(files) as Array<[FileFieldKey, File | undefined]>).forEach(
          ([fieldKey, fileObj]) => {
            if (fileObj) {
              fd.append(fieldKey, fileObj);
            }
          },
        );

        const res = await onboardingAPI.claimInvite(fd);
        loginEmail = res.data?.data?.email || regForm.work_email.trim().toLowerCase();
        assignedCode = res.data?.data?.employee_code || '';
      } else {
        const res = await onboardingAPI.completePasswordSetup({ token, password });
        loginEmail = res.data?.data?.email || '';
      }

      setCompletedInfo({ employee_code: assignedCode, email: loginEmail });

      if (loginEmail) {
        const loginRes = await authAPI.login({ email: loginEmail, password });
        const userObj = loginRes.data?.data?.user;
        if (userObj) {
          login(userObj);
          router.replace('/ess-onboarding');
          return;
        }
      }
      router.replace('/login');
    } catch (err: any) {
      setSubmitError(err?.response?.data?.message || 'Could not complete onboarding submission.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#edf2f7] dark:bg-[#0b0f19] text-slate-900 dark:text-slate-100 flex items-start sm:items-center justify-center p-4 sm:p-6 py-8 sm:py-12">
      <div
        className={`w-full ${
          isOpenInvite ? 'max-w-4xl' : 'max-w-md'
        } rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden`}
      >
        {/* Top Form Banner */}
        <div className="bg-slate-50 dark:bg-slate-900/75 border-b border-slate-200 dark:border-slate-800 px-6 sm:px-8 py-5 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-extrabold tracking-widest uppercase text-blue-600 dark:text-blue-400">
              WOREXA HRMS · {isOpenInvite ? 'EMPLOYEE ONBOARDING FORM' : 'ACCOUNT SETUP'}
            </span>
            {inviteInfo && isOpenInvite && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60">
                <span>ID:</span>
                <span>{inviteInfo.suggested_employee_code || 'Auto'}</span>
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
            {isOpenInvite
              ? 'Complete Your Onboarding & Create Worexa HRMS Account'
              : 'Set Your Account Password'}
          </h1>
          {!isOpenInvite && (
            <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1.5 mb-0 leading-relaxed max-w-3xl">
              Create your password to unlock your Employee Self-Service (ESS) onboarding portal.
            </p>
          )}
        </div>

        {/* Form Body */}
        <div className="p-5 sm:p-8">
          {loadingToken ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-500 dark:text-slate-400 text-sm">
              <Loader2 className="animate-spin text-blue-600" size={24} />
              <span>Verifying your onboarding invitation…</span>
            </div>
          ) : tokenError ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 p-4 flex items-start gap-3">
                <ShieldAlert className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" size={18} />
                <div className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">{tokenError}</div>
              </div>
              <Link
                href="/login"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold py-2.5 transition-colors"
              >
                <span>Go to Sign In</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          ) : completedInfo ? (
            <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
              <CheckCircle2 className="text-emerald-500" size={38} />
              <div className="text-base font-bold text-slate-900 dark:text-white">
                Onboarding Submitted &amp; Worexa HRMS Account Created!
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md m-0 leading-relaxed">
                {completedInfo.employee_code ? `Employee ID: ${completedInfo.employee_code} · ` : ''}
                Dedicated Worexa HRMS Login Email: <strong>{completedInfo.email}</strong>. Opening your portal…
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} autoComplete="off" className="space-y-6">
              {inviteInfo && !isOpenInvite && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 text-xs space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white text-sm">{inviteInfo.employee_name}</div>
                  <div className="text-slate-500 dark:text-slate-400">{inviteInfo.email}</div>
                  <div className="text-slate-500 pt-1">
                    {inviteInfo.company_name} · {inviteInfo.employee_code}
                    {inviteInfo.designation ? ` · ${inviteInfo.designation}` : ''}
                  </div>
                </div>
              )}

              {inviteInfo && isOpenInvite && (
                <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-blue-900 dark:text-blue-200">
                    Organization: {inviteInfo.company_name}
                  </span>
                  <span className="font-mono text-blue-700 dark:text-blue-300">
                    Assigned Employee ID: <strong>{inviteInfo.suggested_employee_code || 'Auto'}</strong>
                  </span>
                </div>
              )}

              {submitError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 font-medium leading-relaxed">
                  {submitError}
                </div>
              )}

              {isOpenInvite && (
                <>
                  {/* SECTION 1: Employment Category */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6">
                    <SectionHeader
                      icon={<UserCheck size={14} />}
                      title="1. Employment Category"
                      badgeText="Fields adapt automatically"
                      badgeTone="blue"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
                      <button
                        type="button"
                        onClick={() => setRegForm((p) => ({ ...p, employment_type: 'full_time' }))}
                        className={`h-full p-4 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                          !isIntern
                            ? 'bg-white dark:bg-[#0f172a] border-blue-500 ring-2 ring-blue-500/15 text-slate-900 dark:text-white shadow-xs'
                            : 'bg-white/70 dark:bg-[#0f172a]/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border shrink-0 mt-0.5 ${
                            !isIntern
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <UserCheck size={15} />
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold">Permanent Employee</span>
                            {!isIntern && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] opacity-80 m-0 leading-relaxed">
                            Aadhaar &amp; PAN (number + photo), Profile Photo, Compulsory Bank Details, Relieving &amp; Experience Letter, Work &amp; Personal Emails, PF UAN &amp; PF Nominee.
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRegForm((p) => ({ ...p, employment_type: 'intern' }))}
                        className={`h-full p-4 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                          isIntern
                            ? 'bg-white dark:bg-[#0f172a] border-blue-500 ring-2 ring-blue-500/15 text-slate-900 dark:text-white shadow-xs'
                            : 'bg-white/70 dark:bg-[#0f172a]/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border shrink-0 mt-0.5 ${
                            isIntern
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <GraduationCap size={15} />
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold">Intern</span>
                            {isIntern && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] opacity-80 m-0 leading-relaxed">
                            Aadhaar &amp; PAN (number + photo), Profile Photo, Optional Bank Details &amp; Certificates, Personal Details, Work &amp; Personal Emails, Present &amp; Permanent Address.
                          </p>
                        </div>
                      </button>
                    </div>
                  </section>

                  {/* SECTION 2: Dedicated Worexa HRMS Credentials & Emails */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6">
                    <SectionHeader
                      icon={<KeyRound size={14} />}
                      title="2. Dedicated Worexa HRMS Credentials & Emails"
                      badgeText="Work Email + Password = Login ID"
                      badgeTone="blue"
                    />

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Work Email ID (Worexa HRMS Login Email) *
                          </label>
                          <div className="input-icon-wrap">
                            <Mail size={15} />
                            <input
                              type="email"
                              name="onboarding_work_email"
                              autoComplete="off"
                              data-lpignore="true"
                              data-1p-ignore="true"
                              required
                              readOnly={Boolean(inviteInfo?.recipient_email) || !unlockedCreds.work_email}
                              onFocus={() => {
                                if (!inviteInfo?.recipient_email) unlockCred('work_email');
                              }}
                              onPointerDown={() => {
                                if (!inviteInfo?.recipient_email) unlockCred('work_email');
                              }}
                              value={regForm.work_email}
                              onChange={(e) => {
                                if (!inviteInfo?.recipient_email) {
                                  setRegForm((p) => ({ ...p, work_email: e.target.value }));
                                }
                              }}
                              title={
                                inviteInfo?.recipient_email
                                  ? 'Locked to the email address this onboarding invite was issued to.'
                                  : undefined
                              }
                              placeholder="name@worexatechnologies.com"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Personal Email ID *
                          </label>
                          <div className="input-icon-wrap">
                            <Mail size={15} />
                            <input
                              type="email"
                              name="onboarding_personal_email"
                              autoComplete="off"
                              data-lpignore="true"
                              data-1p-ignore="true"
                              readOnly={!unlockedCreds.personal_email}
                              onFocus={() => unlockCred('personal_email')}
                              onPointerDown={() => unlockCred('personal_email')}
                              required
                              value={regForm.personal_email}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, personal_email: e.target.value }))
                              }
                              placeholder="personal@gmail.com"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Worexa HRMS Password *
                          </label>
                          <div className="input-icon-wrap">
                            <KeyRound size={15} />
                            <input
                              type={showPwd ? 'text' : 'password'}
                              name="onboarding_new_password"
                              autoComplete="new-password"
                              data-lpignore="true"
                              data-1p-ignore="true"
                              readOnly={!unlockedCreds.password}
                              onFocus={() => unlockCred('password')}
                              onPointerDown={() => unlockCred('password')}
                              required
                              minLength={8}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Minimum 8 characters"
                              className="input-has-toggle"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPwd((v) => !v)}
                              className="input-eye-btn text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                              aria-label={showPwd ? 'Hide password' : 'Show password'}
                            >
                              {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Confirm Worexa HRMS Password *
                          </label>
                          <div className="input-icon-wrap">
                            <KeyRound size={15} />
                            <input
                              type={showPwd ? 'text' : 'password'}
                              name="onboarding_confirm_password"
                              autoComplete="new-password"
                              data-lpignore="true"
                              data-1p-ignore="true"
                              readOnly={!unlockedCreds.confirmPassword}
                              onFocus={() => unlockCred('confirmPassword')}
                              onPointerDown={() => unlockCred('confirmPassword')}
                              required
                              minLength={8}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Re-enter password"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* SECTION 3: Personal Details & Job Information */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6 space-y-4">
                    <SectionHeader
                      icon={<UserRound size={14} />}
                      title="3. Personal Details & Job Information"
                      badgeText="Required"
                      badgeTone="required"
                    />

                    {/* Primary Personal & Job Grid (Balanced 3x3) */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Full Name *
                          </label>
                          <div className="input-icon-wrap">
                            <UserRound size={15} />
                            <input
                              type="text"
                              required
                              value={regForm.name}
                              onChange={(e) => setRegForm((p) => ({ ...p, name: e.target.value }))}
                              placeholder="Your full name"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Mobile Number *
                          </label>
                          <div className="input-icon-wrap">
                            <Phone size={15} />
                            <input
                              type="tel"
                              required
                              value={regForm.phone}
                              onChange={(e) => setRegForm((p) => ({ ...p, phone: e.target.value }))}
                              placeholder="+91 98765 43210"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Date of Birth
                          </label>
                          <div className="input-icon-wrap">
                            <CalendarDays size={15} />
                            <input
                              type="date"
                              value={regForm.date_of_birth}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, date_of_birth: e.target.value }))
                              }
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Gender
                          </label>
                          <select
                            value={regForm.gender}
                            onChange={(e) => setRegForm((p) => ({ ...p, gender: e.target.value }))}
                          >
                            <option value="">Select gender</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Marital Status
                          </label>
                          <select
                            value={regForm.marital_status}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, marital_status: e.target.value }))
                            }
                          >
                            <option value="">Select status</option>
                            <option value="Single">Single</option>
                            <option value="Married">Married</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Blood Group
                          </label>
                          <select
                            value={regForm.blood_group}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, blood_group: e.target.value }))
                            }
                          >
                            <option value="">Select group</option>
                            {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => (
                              <option key={bg} value={bg}>
                                {bg}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Department
                          </label>
                          <div className="input-icon-wrap">
                            <Building2 size={15} />
                            <select
                              value={regForm.department}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, department: e.target.value }))
                              }
                            >
                              {(inviteInfo?.departments?.length
                                ? inviteInfo.departments
                                : ['Engineering', 'Human Resources', 'Operations', 'Design']
                              ).map((d: string) => (
                                <option key={d} value={d}>
                                  {d}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Designation / Role *
                          </label>
                          <div className="input-icon-wrap">
                            <Briefcase size={15} />
                            <input
                              type="text"
                              required
                              value={regForm.designation}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, designation: e.target.value }))
                              }
                              placeholder={isIntern ? 'e.g. Software Intern' : 'e.g. Software Engineer'}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Joining Date *
                          </label>
                          <div className="input-icon-wrap">
                            <CalendarDays size={15} />
                            <input
                              type="date"
                              required
                              value={regForm.joining_date}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, joining_date: e.target.value }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Emergency Contact Sub-Card (Balanced 3 columns) */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Emergency Contact Details
                        </span>
                        <span className="text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          Optional
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Contact Name
                          </label>
                          <input
                            type="text"
                            value={regForm.emergency_contact_name}
                            onChange={(e) =>
                              setRegForm((p) => ({
                                ...p,
                                emergency_contact_name: e.target.value,
                              }))
                            }
                            placeholder="Full name"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Relationship
                          </label>
                          <input
                            type="text"
                            value={regForm.emergency_contact_relationship}
                            onChange={(e) =>
                              setRegForm((p) => ({
                                ...p,
                                emergency_contact_relationship: e.target.value,
                              }))
                            }
                            placeholder="e.g. Parent / Spouse"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Emergency Phone
                          </label>
                          <input
                            type="tel"
                            value={regForm.emergency_contact_phone}
                            onChange={(e) =>
                              setRegForm((p) => ({
                                ...p,
                                emergency_contact_phone: e.target.value,
                              }))
                            }
                            placeholder="+91 98765 43210"
                          />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* SECTION 4: Present Address & Permanent Address */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6">
                    <SectionHeader
                      icon={<MapPin size={14} />}
                      title="4. Present Address & Permanent Address"
                      badgeText="Required"
                      badgeTone="required"
                    />

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                      {/* Present Address */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5 flex flex-col gap-3.5">
                        <div className="min-h-[30px] flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Present Address *
                          </span>
                          <span className="text-[11px] text-slate-400">Current Residence</span>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                            Street / House / Flat *
                          </label>
                          <input
                            type="text"
                            required
                            value={regForm.present_address_line_1}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, present_address_line_1: e.target.value }))
                            }
                            placeholder="House no., street, area"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              City
                            </label>
                            <input
                              type="text"
                              value={regForm.present_city}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, present_city: e.target.value }))
                              }
                              placeholder="City"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              State
                            </label>
                            <input
                              type="text"
                              value={regForm.present_state}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, present_state: e.target.value }))
                              }
                              placeholder="State"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              PIN Code
                            </label>
                            <input
                              type="text"
                              value={regForm.present_postal_code}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, present_postal_code: e.target.value }))
                              }
                              placeholder="PIN Code"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              Country
                            </label>
                            <input
                              type="text"
                              value={regForm.present_country}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, present_country: e.target.value }))
                              }
                              placeholder="India"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Permanent Address */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5 flex flex-col gap-3.5">
                        <div className="min-h-[30px] flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Permanent Address *
                          </span>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={regForm.same_as_present}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, same_as_present: e.target.checked }))
                              }
                              className="w-3.5 h-3.5 accent-blue-600 rounded"
                            />
                            <span>Same as Present Address</span>
                          </label>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                            Street / House / Flat *
                          </label>
                          <input
                            type="text"
                            required={!regForm.same_as_present}
                            disabled={regForm.same_as_present}
                            value={
                              regForm.same_as_present
                                ? regForm.present_address_line_1
                                : regForm.permanent_address_line_1
                            }
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, permanent_address_line_1: e.target.value }))
                            }
                            placeholder="Permanent street address"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              City
                            </label>
                            <input
                              type="text"
                              disabled={regForm.same_as_present}
                              value={
                                regForm.same_as_present ? regForm.present_city : regForm.permanent_city
                              }
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, permanent_city: e.target.value }))
                              }
                              placeholder="City"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              State
                            </label>
                            <input
                              type="text"
                              disabled={regForm.same_as_present}
                              value={
                                regForm.same_as_present ? regForm.present_state : regForm.permanent_state
                              }
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, permanent_state: e.target.value }))
                              }
                              placeholder="State"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              PIN Code
                            </label>
                            <input
                              type="text"
                              disabled={regForm.same_as_present}
                              value={
                                regForm.same_as_present
                                  ? regForm.present_postal_code
                                  : regForm.permanent_postal_code
                              }
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, permanent_postal_code: e.target.value }))
                              }
                              placeholder="PIN Code"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              Country
                            </label>
                            <input
                              type="text"
                              disabled={regForm.same_as_present}
                              value={
                                regForm.same_as_present
                                  ? regForm.present_country
                                  : regForm.permanent_country
                              }
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, permanent_country: e.target.value }))
                              }
                              placeholder="India"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* SECTION 5: Aadhaar, PAN, Bank & PF Details */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6 space-y-4">
                    <SectionHeader
                      icon={<Landmark size={14} />}
                      title="5. Aadhaar, PAN, Bank & PF Details"
                      badgeText={isIntern ? 'Bank Optional for Interns' : 'All Fields Required'}
                      badgeTone={isIntern ? 'neutral' : 'required'}
                    />

                    {/* Identity Numbers */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Government Identity Numbers
                        </span>
                        <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70">
                          Required
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            Aadhaar Number *
                          </label>
                          <div className="input-icon-wrap">
                            <CreditCard size={15} />
                            <input
                              type="text"
                              required
                              value={regForm.aadhaar_number}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, aadhaar_number: e.target.value }))
                              }
                              placeholder="XXXX XXXX XXXX"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                            PAN Number *
                          </label>
                          <div className="input-icon-wrap">
                            <CreditCard size={15} />
                            <input
                              type="text"
                              required
                              value={regForm.pan_number}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, pan_number: e.target.value.toUpperCase() }))
                              }
                              placeholder="ABCDE1234F"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Bank Details */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 sm:p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Bank Account Details
                        </span>
                        <span
                          className={`text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border ${
                            isIntern
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                          }`}
                        >
                          {isIntern ? 'Optional for Interns' : 'Compulsory'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                            Account Holder Name {!isIntern ? '*' : ''}
                          </label>
                          <input
                            type="text"
                            required={!isIntern}
                            value={regForm.bank_account_name}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, bank_account_name: e.target.value }))
                            }
                            placeholder="Name as per bank passbook"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                            Bank Name {!isIntern ? '*' : ''}
                          </label>
                          <input
                            type="text"
                            required={!isIntern}
                            value={regForm.bank_name}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, bank_name: e.target.value }))
                            }
                            placeholder="e.g. HDFC Bank"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                            Bank Account Number {!isIntern ? '*' : ''}
                          </label>
                          <input
                            type="text"
                            required={!isIntern}
                            value={regForm.bank_account}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, bank_account: e.target.value }))
                            }
                            placeholder="Account number"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                            IFSC Code {!isIntern ? '*' : ''}
                          </label>
                          <input
                            type="text"
                            required={!isIntern}
                            value={regForm.bank_ifsc}
                            onChange={(e) =>
                              setRegForm((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))
                            }
                            placeholder="e.g. HDFC0001234"
                          />
                        </div>
                      </div>
                    </div>

                    {/* PF UAN & Nominee for Permanent Employees */}
                    {!isIntern && (
                      <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-[#0f172a] p-4 sm:p-5 space-y-3.5">
                        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-blue-100 dark:border-blue-900/50">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Provident Fund (PF) Statutory Details
                          </span>
                          <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70">
                            Compulsory
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              PF UAN Number *
                            </label>
                            <input
                              type="text"
                              required
                              value={regForm.uan}
                              onChange={(e) => setRegForm((p) => ({ ...p, uan: e.target.value }))}
                              placeholder="12-digit UAN"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 leading-none">
                              PF Nominee Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={regForm.pf_nominee_name}
                              onChange={(e) =>
                                setRegForm((p) => ({ ...p, pf_nominee_name: e.target.value }))
                              }
                              placeholder="Nominee full name"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </section>

                  {/* SECTION 6: Photos & Document Uploads */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6">
                    <SectionHeader
                      icon={<Camera size={14} />}
                      title="6. Photos & Document Uploads"
                      badgeText="Max 2 MB per file"
                      badgeTone="blue"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
                      {uploadSlots.map((slot) => {
                        const selectedFile = files[slot.key];
                        const previewUrl = previews[slot.key];
                        return (
                          <div
                            key={slot.key}
                            className={`rounded-xl border p-4 bg-white dark:bg-[#0f172a] flex flex-col justify-between gap-3.5 transition-colors ${
                              selectedFile
                                ? 'border-emerald-400 dark:border-emerald-700'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                                  {slot.label}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${
                                    slot.required
                                      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  {slot.required ? 'Required' : 'Optional'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 m-0 leading-relaxed min-h-[32px]">
                                {slot.hint}
                              </p>
                            </div>

                            {selectedFile ? (
                              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {previewUrl ? (
                                    <img
                                      src={previewUrl}
                                      alt={slot.label}
                                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                      <FileText size={16} />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1">
                                      <FileCheck2 size={13} className="text-emerald-600 shrink-0" />
                                      <span className="truncate">{selectedFile.name}</span>
                                    </div>
                                    <div className="text-[10.5px] text-slate-500">
                                      {(selectedFile.size / 1024).toFixed(0)} KB
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => removeFile(slot.key)}
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer shrink-0"
                                  title="Remove file"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ) : (
                              <label className="h-[46px] flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 px-4 text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer transition-colors">
                                <UploadCloud size={15} />
                                <span>Choose File to Upload</span>
                                <input
                                  type="file"
                                  accept={slot.accept}
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] || null;
                                    handleFileChange(slot.key, f);
                                    e.currentTarget.value = '';
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* SECTION 7: Declarations */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-5 sm:p-6">
                    <SectionHeader
                      icon={<ShieldCheck size={14} />}
                      title="7. Declarations"
                      badgeText="Mandatory Confirmation"
                      badgeTone="required"
                    />
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-4 space-y-3">
                      <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer leading-relaxed">
                        <input
                          type="checkbox"
                          checked={policyAck}
                          onChange={(e) => setPolicyAck(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0 rounded"
                        />
                        <span>
                          I have read and agree to abide by the Worexa Technologies workplace policies &amp; code of conduct.
                        </span>
                      </label>
                      <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer leading-relaxed">
                        <input
                          type="checkbox"
                          checked={declarationAck}
                          onChange={(e) => setDeclarationAck(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0 rounded"
                        />
                        <span>
                          I declare that all information and uploaded documents provided in this onboarding form are true and accurate.
                        </span>
                      </label>
                    </div>
                  </section>
                </>
              )}

              {!isOpenInvite && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                      New Password *
                    </label>
                    <div className="input-icon-wrap">
                      <KeyRound size={15} />
                      <input
                        type={showPwd ? 'text' : 'password'}
                        name="account_setup_new_password"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        readOnly={!unlockedCreds.setupPassword}
                        onFocus={() => unlockCred('setupPassword')}
                        onPointerDown={() => unlockCred('setupPassword')}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="input-has-toggle"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="input-eye-btn text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showPwd ? 'Hide password' : 'Show password'}
                      >
                        {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 leading-none">
                      Confirm Password *
                    </label>
                    <div className="input-icon-wrap">
                      <KeyRound size={15} />
                      <input
                        type={showPwd ? 'text' : 'password'}
                        name="account_setup_confirm_password"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        readOnly={!unlockedCreds.setupConfirmPassword}
                        onFocus={() => unlockCred('setupConfirmPassword')}
                        onPointerDown={() => unlockCred('setupConfirmPassword')}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className={isOpenInvite ? 'flex justify-end pt-1' : 'pt-1'}>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`${
                    isOpenInvite ? 'px-7 h-10 text-xs sm:text-sm' : 'w-full h-11 text-sm'
                  } inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold transition-colors cursor-pointer shadow-xs`}
                >
                  {submitting ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={15} />
                  )}
                  <span>
                    {submitting
                      ? 'Submitting…'
                      : isOpenInvite
                        ? 'Submit'
                        : 'Set Password & Open ESS Portal'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#edf2f7] dark:bg-[#0b0f19] flex items-center justify-center text-slate-500 text-sm">
          Loading…
        </div>
      }
    >
      <SetPasswordInner />
    </Suspense>
  );
}
