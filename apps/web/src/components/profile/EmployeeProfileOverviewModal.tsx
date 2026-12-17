'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BriefcaseBusiness,
  Camera,
  CreditCard,
  ExternalLink,
  FileText,
  GraduationCap,
  Landmark,
  Loader2,
  MapPin,
  Phone,
  ShieldCheck,
  UserCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { API_BASE_URL, onboardingAPI } from '@/lib/api/client';
import { useAuth, useToast } from '@/contexts/AppContext';
import {
  useGetEmployeeQuery,
  useGetMyEssOnboardingQuery,
  useUploadMyPhotoMutation,
} from '@/hooks/api';

interface EmployeeProfileOverviewModalProps {
  isOpen: boolean;
  user: any;
  onClose: () => void;
}

function resolveAvatarSrc(path?: string | null): string {
  if (!path) return '';
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  const cleanPath = String(path).replace(/^\/+/, '');
  const cleanBase = String(API_BASE_URL || '/api/v1').replace(/\/+$/, '');
  return `${cleanBase}/${cleanPath}`;
}

function formatEmploymentType(val?: string | null): string {
  const lower = String(val || 'full_time').toLowerCase();
  if (lower === 'intern') return 'Intern';
  if (lower === 'contract') return 'Contract';
  return 'Permanent Employee';
}

function SectionBlock({
  icon,
  title,
  badge,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/45 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
            {icon}
          </span>
          <h3 className="text-xs sm:text-[13px] font-extrabold tracking-wide uppercase text-slate-800 dark:text-slate-100 m-0 leading-tight">
            {title}
          </h3>
        </div>
        {badge && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
            {badge}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

function FieldTile({
  label,
  value,
  mono = false,
}: {
  label: string;
  value?: string | number | null;
  mono?: boolean;
}) {
  const display =
    value !== undefined && value !== null && String(value).trim() !== ''
      ? String(value).trim()
      : '—';

  return (
    <div className="rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0f172a] px-3.5 py-2.5 min-w-0">
      <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 leading-none">
        {label}
      </div>
      <div
        className={`mt-1.5 text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-slate-100 break-words leading-snug ${
          mono ? 'font-mono' : ''
        }`}
      >
        {display}
      </div>
    </div>
  );
}

/**
 * Clean, responsive Employee Profile Overview window opened from the header profile pill
 * on both desktop and mobile viewports. Displays all stored employee & onboarding details
 * (excluding any password fields).
 */
export default function EmployeeProfileOverviewModal({
  isOpen,
  user,
  onClose,
}: EmployeeProfileOverviewModalProps) {
  const { user: authUser, login } = useAuth();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [localAvatarSrc, setLocalAvatarSrc] = useState<string>('');
  const [uploadMyPhoto, { isLoading: uploadingPhoto }] = useUploadMyPhotoMutation();

  const { data: empRes, isLoading: loadingEmp, refetch: refetchEmployee } = useGetEmployeeQuery(user?.id, {
    skip: !isOpen || !user?.id || user?.role === 'hr' || user?.role === 'ceo',
  });

  const { data: essRes, isLoading: loadingEss, refetch: refetchEss } = useGetMyEssOnboardingQuery(undefined, {
    skip: !isOpen || !user?.id || user?.role === 'hr' || user?.role === 'ceo',
  });

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const emp = empRes?.data || {};
  const ob = essRes?.data?.onboarding || null;

  const freshAuthImg =
    authUser?.profile_image && String(authUser.profile_image).includes('?v=')
      ? authUser.profile_image
      : '';
  const avatarSrc =
    localAvatarSrc || resolveAvatarSrc(freshAuthImg || emp.profile_image || user?.profile_image);
  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarSrc, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setLocalAvatarSrc('');
    }
  }, [isOpen]);

  const handlePhotoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file || !user?.id) return;

    const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    if (!allowedTypes.has(file.type)) {
      toast('Please upload a JPG, PNG, or WEBP image.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('Profile picture must be 5 MB or smaller.', 'error');
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setLocalAvatarSrc(previewUrl);
    setAvatarFailed(false);

    try {
      const fd = new FormData();
      fd.append('profile_image', file);
      const res = await uploadMyPhoto({ formData: fd, id: user.id }).unwrap();
      const rawPath =
        res?.data?.profile_image ||
        res?.profile_image ||
        `employees/${user.id}/avatar?v=${Date.now()}`;
      const cacheBusted = rawPath.includes('?') ? rawPath : `${rawPath}?v=${Date.now()}`;

      if (authUser) {
        login({ ...authUser, profile_image: cacheBusted });
      }
      setLocalAvatarSrc(resolveAvatarSrc(cacheBusted));
      await Promise.all([refetchEmployee(), refetchEss()]).catch(() => undefined);
      toast('Profile picture updated and saved to your profile.', 'success');
    } catch (err: any) {
      setLocalAvatarSrc('');
      toast(err?.data?.message || 'Unable to update profile picture.', 'error');
    } finally {
      URL.revokeObjectURL(previewUrl);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const p = {
    ...(emp.personal_profile || {}),
    ...(ob?.personal_info || {}),
  };
  const ec = {
    ...(emp.emergency_contact || {}),
  };
  const ed = {
    ...(emp.employment_details || {}),
    ...(ob?.job_assignment || {}),
  };
  const b = {
    ...(emp.compensation_details || {}),
    ...(ob?.bank_statutory || {}),
  };

  const fullName = emp.name || user?.name || 'Employee';
  const employeeCode = emp.employee_code || ob?.employee_code || '—';
  const empTypeRaw = ob?.employment_type || emp.employment_type || ed.employment_type || 'full_time';
  const isIntern = String(empTypeRaw).toLowerCase() === 'intern';
  const workEmail = p.work_email || emp.email || user?.email || '';
  const personalEmail = p.personal_email || '';
  const phone = emp.phone || p.phone || '';
  const department = emp.department || ob?.department || '';
  const designation = emp.designation || ob?.designation || '';
  const joiningDate = emp.joining_date || ob?.joining_date || '';
  const dob = emp.date_of_birth || p.date_of_birth || '';
  const status = String(emp.status || 'active').toLowerCase();

  const presentAddrLine = p.present_address_line_1 || p.address_line_1 || '';
  const presentCity = p.present_city || p.city || '';
  const presentState = p.present_state || p.state || '';
  const presentPin = p.present_postal_code || p.postal_code || '';
  const presentCountry = p.present_country || p.country || '';

  const sameAsPresent = Boolean(p.same_as_present);
  const permAddrLine = sameAsPresent
    ? presentAddrLine
    : p.permanent_address_line_1 || '';
  const permCity = sameAsPresent ? presentCity : p.permanent_city || '';
  const permState = sameAsPresent ? presentState : p.permanent_state || '';
  const permPin = sameAsPresent ? presentPin : p.permanent_postal_code || '';
  const permCountry = sameAsPresent ? presentCountry : p.permanent_country || '';

  const emergencyName = ec.name || p.emergency_contact_name || '';
  const emergencyRelation = ec.relationship || p.emergency_contact_relationship || '';
  const emergencyPhone = ec.phone || p.emergency_contact_phone || '';

  const familyMembers: any[] = Array.isArray(ob?.family_nomination?.members)
    ? ob.family_nomination.members
    : [];
  const docItems: any[] = Array.isArray(ob?.documents?.items) ? ob.documents.items : [];

  const initialsText = String(fullName || 'E')
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const isLoading = loadingEmp && !emp.id;

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-6 overflow-hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="employee-profile-overview-title"
    >
      <div className="w-full max-w-4xl max-h-[92vh] sm:max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Top Gradient Header + Avatar */}
        <div className="shrink-0">
          <div className="h-20 sm:h-24 bg-gradient-to-r from-[#173b70] via-[#1d4ed8] to-[#2563eb] px-4 sm:px-6 pt-3.5 flex items-start justify-between">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-extrabold uppercase tracking-widest text-blue-100/90 mt-1">
              <UserRound size={13} />
              <span>Employee Profile Overview</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile overview"
              className="w-8 h-8 rounded-full bg-slate-950/30 hover:bg-slate-950/50 border border-white/20 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          <div className="px-4 sm:px-6 pb-4 sm:pb-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <div className="-mt-10 sm:-mt-12 flex flex-col sm:flex-row sm:items-end justify-between gap-3.5">
              <div className="flex items-end gap-3.5 sm:gap-4 min-w-0">
                <div className="relative shrink-0">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full border-4 border-white dark:border-[#111827] bg-blue-600 text-white shadow-md flex items-center justify-center text-xl sm:text-2xl font-extrabold overflow-hidden">
                    {avatarSrc && !avatarFailed ? (
                      <img
                        src={avatarSrc}
                        alt={fullName}
                        className="w-full h-full object-cover"
                        onError={() => setAvatarFailed(true)}
                      />
                    ) : (
                      <span>{initialsText}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingPhoto}
                    title="Edit profile picture"
                    aria-label="Edit profile picture"
                    className="absolute bottom-0 right-0 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white border-2 border-white dark:border-[#111827] shadow-sm inline-flex items-center justify-center cursor-pointer transition-colors"
                  >
                    {uploadingPhoto ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Camera size={13} />
                    )}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoFileSelected}
                    className="hidden"
                  />
                </div>

                <div className="min-w-0 pb-0.5">
                  <h2
                    id="employee-profile-overview-title"
                    className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate m-0 leading-tight"
                  >
                    {fullName}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 mb-0 truncate">
                    {[designation || 'Employee', department].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingPhoto}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white cursor-pointer transition-colors whitespace-nowrap"
                >
                  {uploadingPhoto ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Camera size={12} />
                  )}
                  <span>{uploadingPhoto ? 'Saving Photo…' : 'Edit Photo'}</span>
                </button>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70">
                  {employeeCode}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                  {isIntern ? <GraduationCap size={12} /> : <UserCheck size={12} />}
                  <span>{formatEmploymentType(empTypeRaw)}</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border capitalize ${
                    status === 'active'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      status === 'active' ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {status}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Details Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400 text-sm">
              <Loader2 className="animate-spin text-blue-600" size={24} />
              <span>Loading your profile overview…</span>
            </div>
          ) : (
            <>
              {/* 1. Employment & Role Overview */}
              <SectionBlock
                icon={<BriefcaseBusiness size={14} />}
                title="Employment & Role Overview"
                badge={user?.company_name || 'Worexa Technologies'}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <FieldTile label="Employee ID" value={employeeCode} mono />
                  <FieldTile label="Employment Category" value={formatEmploymentType(empTypeRaw)} />
                  <FieldTile label="Department" value={department} />
                  <FieldTile label="Designation / Role" value={designation} />
                  <FieldTile label="Work Email ID (Login ID)" value={workEmail} />
                  <FieldTile label="Joining Date" value={joiningDate} mono />
                  <FieldTile
                    label="Reporting Manager"
                    value={emp.reporting_manager || ed.reporting_manager || ed.manager_name}
                  />
                  <FieldTile label="Work Mode" value={ed.work_mode ? String(ed.work_mode).toUpperCase() : 'OFFICE'} />
                  <FieldTile label="Branch / Shift" value={[emp.branch, emp.shift || ed.shift].filter(Boolean).join(' · ') || '—'} />
                </div>
              </SectionBlock>

              {/* 2. Personal Details & Emails */}
              <SectionBlock
                icon={<UserRound size={14} />}
                title="Personal Details & Emails"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <FieldTile label="Full Name" value={fullName} />
                  <FieldTile label="Personal Email ID" value={personalEmail} />
                  <FieldTile label="Work Email ID" value={workEmail} />
                  <FieldTile label="Mobile Number" value={phone} mono />
                  <FieldTile label="Date of Birth" value={dob} mono />
                  <FieldTile label="Gender" value={p.gender} />
                  <FieldTile label="Marital Status" value={p.marital_status} />
                  <FieldTile label="Blood Group" value={p.blood_group} />
                  <FieldTile label="Nationality" value={p.nationality || 'Indian'} />
                </div>
              </SectionBlock>

              {/* 3. Present & Permanent Address */}
              <SectionBlock
                icon={<MapPin size={14} />}
                title="Present & Permanent Address"
                badge={sameAsPresent ? 'Permanent same as present' : undefined}
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-3.5 sm:p-4 space-y-2.5">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 pb-2 border-b border-slate-100 dark:border-slate-800">
                      Present Address
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2">
                        <FieldTile label="Street / House / Flat" value={presentAddrLine} />
                      </div>
                      <FieldTile label="City" value={presentCity} />
                      <FieldTile label="State" value={presentState} />
                      <FieldTile label="PIN Code" value={presentPin} mono />
                      <FieldTile label="Country" value={presentCountry || 'India'} />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-3.5 sm:p-4 space-y-2.5">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span>Permanent Address</span>
                      {sameAsPresent && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
                          Same as Present
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2">
                        <FieldTile label="Street / House / Flat" value={permAddrLine} />
                      </div>
                      <FieldTile label="City" value={permCity} />
                      <FieldTile label="State" value={permState} />
                      <FieldTile label="PIN Code" value={permPin} mono />
                      <FieldTile label="Country" value={permCountry || 'India'} />
                    </div>
                  </div>
                </div>
              </SectionBlock>

              {/* 4. Identity, Bank & PF Details */}
              <SectionBlock
                icon={<Landmark size={14} />}
                title="Identity, Bank & Statutory (PF) Details"
                badge={isIntern ? 'Intern KYC & Bank' : 'Permanent KYC, Bank & PF'}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <FieldTile label="Aadhaar Number" value={b.aadhaar_number || p.aadhaar_number} mono />
                  <FieldTile label="PAN Number" value={b.pan_number} mono />
                  <FieldTile label="Bank Account Holder" value={b.bank_account_name} />
                  <FieldTile label="Bank Name" value={b.bank_name} />
                  <FieldTile label="Bank Account Number" value={b.bank_account} mono />
                  <FieldTile label="IFSC Code" value={b.bank_ifsc} mono />
                  {(!isIntern || b.uan || b.pf_nominee_name) && (
                    <>
                      <FieldTile label="PF UAN Number" value={b.uan} mono />
                      <FieldTile label="PF Nominee Name" value={b.pf_nominee_name} />
                    </>
                  )}
                </div>
              </SectionBlock>

              {/* 5. Emergency Contact & Family */}
              <SectionBlock
                icon={<Phone size={14} />}
                title="Emergency Contact & Family"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FieldTile label="Emergency Contact Name" value={emergencyName} />
                  <FieldTile label="Relationship" value={emergencyRelation} />
                  <FieldTile label="Emergency Phone" value={emergencyPhone} mono />
                </div>

                {familyMembers.length > 0 && (
                  <div className="mt-3.5 pt-3.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <Users size={12} />
                      <span>Family &amp; Nominees ({familyMembers.length})</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {familyMembers.map((m: any, i: number) => (
                        <div
                          key={m.id || i}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                              {m.name || 'Member'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {[m.relationship, m.phone].filter(Boolean).join(' · ') || '—'}
                            </div>
                          </div>
                          {m.is_nominee && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                              Nominee{m.allocation_percent ? ` · ${m.allocation_percent}%` : ''}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </SectionBlock>

              {/* 6. Uploaded Photos & Verification Documents */}
              <SectionBlock
                icon={<CreditCard size={14} />}
                title="Uploaded Photos & Documents"
                badge={`${docItems.length} uploaded`}
              >
                {loadingEss && !ob ? (
                  <div className="text-xs text-slate-400 py-2">Loading uploaded documents…</div>
                ) : docItems.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {docItems.map((doc: any) => (
                      <div
                        key={doc.id || doc.doc_type}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] px-3.5 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                            <FileText size={15} />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                              {doc.doc_type}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {doc.file_name}
                              {doc.size_bytes ? ` · ${(doc.size_bytes / 1024).toFixed(0)} KB` : ''}
                            </div>
                          </div>
                        </div>

                        {ob?.id && doc.id && (
                          <a
                            href={onboardingAPI.documentUrl(ob.id, doc.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-950 text-blue-600 dark:text-blue-400 text-[11px] font-semibold shrink-0 transition-colors"
                          >
                            <ExternalLink size={12} />
                            <span>View</span>
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] px-4 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    No verification documents or photos uploaded yet.
                  </div>
                )}
              </SectionBlock>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>For your security, your account password is never displayed.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer transition-colors ml-auto"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
