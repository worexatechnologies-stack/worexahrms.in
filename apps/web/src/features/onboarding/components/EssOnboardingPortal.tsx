'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Camera, CheckCircle2, ClipboardCheck, ExternalLink, FileText,
  GraduationCap, Landmark, Loader2, Lock, MapPin, Plus, Save, Send, ShieldCheck,
  Trash2, UploadCloud, UserCheck, UserRound, Users,
} from 'lucide-react';
import {
  useGetMyEssOnboardingQuery,
  useRemoveEssOnboardingDocumentMutation,
  useSaveEssOnboardingDraftMutation,
  useSubmitEssOnboardingMutation,
  useUploadEssOnboardingDocumentMutation,
} from '@/hooks/api';
import { onboardingAPI } from '@/lib/api/client';
import { useToast } from '@/App';

const STATUS_META: Record<string, { label: string; tone: string }> = {
  not_started: {
    label: 'Not Initiated',
    tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
  draft: {
    label: 'Draft',
    tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
  invited: {
    label: 'Invitation Sent',
    tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  ess_in_progress: {
    label: 'In Progress',
    tone: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  },
  submitted: {
    label: 'Submitted · Pending HR Review',
    tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  changes_requested: {
    label: 'Corrections Requested by HR',
    tone: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  verified_closed: {
    label: 'Verified & Closed',
    tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
};

function makeMemberId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const INPUT_CLASS =
  'form-input w-full min-h-[42px] px-3.5 py-2.5 rounded-[10px] border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 text-[13px] font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60 disabled:cursor-not-allowed';

function FieldGroup({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 leading-tight">
        {label}
      </span>
      {children}
    </label>
  );
}

/**
 * Employee Self-Service (ESS) Onboarding Portal supporting tailored Intern vs
 * Permanent Employee checklists, Aadhaar/PAN/Profile photos, Present & Permanent addresses,
 * optional vs compulsory Bank Details, Certificates / Relieving & Experience Letter,
 * PF UAN & PF Nominee Name, and HR review resubmission loop.
 */
export default function EssOnboardingPortal() {
  const { toast } = useToast();
  const { data: res, isLoading } = useGetMyEssOnboardingQuery();
  const [saveDraft, { isLoading: savingDraft }] = useSaveEssOnboardingDraftMutation();
  const [uploadDoc, { isLoading: uploadingDoc }] = useUploadEssOnboardingDocumentMutation();
  const [removeDoc] = useRemoveEssOnboardingDocumentMutation();
  const [submitOnboarding, { isLoading: submitting }] = useSubmitEssOnboardingMutation();

  const payload = res?.data || {};
  const initiated = Boolean(payload.initiated);
  const ob = payload.onboarding;

  const [activeStep, setActiveStep] = useState<string>('personal_employment');
  const [employmentType, setEmploymentType] = useState<'full_time' | 'intern'>('full_time');
  const [personalInfo, setPersonalInfo] = useState<Record<string, any>>({});
  const [bankStatutory, setBankStatutory] = useState<Record<string, any>>({});
  const [familyMembers, setFamilyMembers] = useState<any[]>([]);
  const [policyAck, setPolicyAck] = useState(false);
  const [declarationAck, setDeclarationAck] = useState(false);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const hydratedIdRef = useRef<string | null>(null);
  const isDirtyRef = useRef(false);

  const markDirty = () => {
    isDirtyRef.current = true;
    setIsDirty(true);
  };

  const clearDirty = () => {
    isDirtyRef.current = false;
    setIsDirty(false);
  };

  const updatePersonalInfo = (patch: Record<string, any>) => {
    markDirty();
    setPersonalInfo((prev) => ({ ...prev, ...patch }));
  };

  const updateBankStatutory = (patch: Record<string, any>) => {
    markDirty();
    setBankStatutory((prev) => ({ ...prev, ...patch }));
  };

  const updateFamilyMembers = (updater: (prev: any[]) => any[]) => {
    markDirty();
    setFamilyMembers(updater);
  };

  useEffect(() => {
    if (!ob) return;
    const isNewRecord = hydratedIdRef.current !== ob.id;
    const key = `${ob.id}:${ob.updated_at}`;
    if (!isNewRecord && (hydratedKey === key || isDirtyRef.current)) return;
    const empType =
      String(ob.employment_type || ob.job_assignment?.employment_type || '').toLowerCase() === 'intern'
        ? 'intern'
        : 'full_time';
    setEmploymentType(empType);
    setPersonalInfo(ob.personal_info || {});
    setBankStatutory(ob.bank_statutory || {});
    setFamilyMembers(Array.isArray(ob.family_nomination?.members) ? ob.family_nomination.members : []);
    setPolicyAck(Boolean(ob.documents?.policy_acknowledged));
    setDeclarationAck(Boolean(ob.documents?.declaration_accepted));
    hydratedIdRef.current = ob.id;
    setHydratedKey(key);
    clearDirty();
  }, [ob, hydratedKey]);

  const sectionsCfg = ob?.form_config?.sections || {
    personal_employment: true,
    bank_statutory: true,
    family_nomination: true,
    documents: true,
  };

  const isIntern = employmentType === 'intern';

  const visibleSteps = useMemo(() => {
    const all = [
      { key: 'personal_employment', label: '1. Personal, Emails & Addresses', Icon: UserRound },
      { key: 'bank_statutory', label: '2. Identity, Bank & PF', Icon: Landmark },
      { key: 'family_nomination', label: '3. Family & Nomination', Icon: Users },
      { key: 'documents', label: '4. Photos & Documents', Icon: FileText },
    ];
    return all.filter((s) => sectionsCfg[s.key] !== false);
  }, [sectionsCfg]);

  useEffect(() => {
    if (visibleSteps.length && !visibleSteps.some((s) => s.key === activeStep)) {
      setActiveStep(visibleSteps[0].key);
    }
  }, [visibleSteps, activeStep]);

  const documentSlots = useMemo(() => {
    if (isIntern) {
      return [
        { docType: 'Profile Photo', required: true, accept: 'image/png,image/jpeg,image/webp', hint: 'Clear passport / headshot image (PNG/JPG)' },
        { docType: 'Aadhaar Photo', required: true, accept: '.pdf,image/png,image/jpeg,image/webp', hint: 'Front & back Aadhaar scan or e-Aadhaar PDF' },
        { docType: 'PAN Photo', required: true, accept: '.pdf,image/png,image/jpeg,image/webp', hint: 'Clear PAN card photo or PDF' },
        { docType: 'Certificates', required: false, accept: '.pdf,image/png,image/jpeg,image/webp', hint: 'Optional academic / internship / skill certificates' },
      ];
    }
    return [
      { docType: 'Profile Photo', required: true, accept: 'image/png,image/jpeg,image/webp', hint: 'Clear passport / headshot image (PNG/JPG)' },
      { docType: 'Aadhaar Photo', required: true, accept: '.pdf,image/png,image/jpeg,image/webp', hint: 'Front & back Aadhaar scan or e-Aadhaar PDF' },
      { docType: 'PAN Photo', required: true, accept: '.pdf,image/png,image/jpeg,image/webp', hint: 'Clear PAN card photo or PDF' },
      { docType: 'Relieving & Experience Letter', required: true, accept: '.pdf,image/png,image/jpeg,image/webp', hint: 'Previous employer relieving & experience letter' },
    ];
  }, [isIntern]);

  if (isLoading) {
    return (
      <div className="w-full max-w-[1480px] mx-auto py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="animate-spin text-blue-600" size={20} /> Loading your ESS Onboarding Portal…
      </div>
    );
  }

  if (!initiated || !ob) {
    return (
      <div className="w-full max-w-[1480px] mx-auto flex flex-col gap-5 pb-10">
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            <ClipboardCheck size={14} className="shrink-0" />
            <span>ESS Onboarding Portal</span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight m-0">
            Employee Onboarding
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 m-0">
            Your HR Administrator has not initiated an onboarding packet for your account yet.
          </p>
        </section>
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-10 sm:p-12 text-center space-y-2.5 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-center mx-auto text-slate-400">
            <ShieldCheck size={24} />
          </div>
          <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
            Waiting for HR Initiation
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed m-0">
            Once HR initiates your onboarding or sends your invite link, all required forms and uploads will appear here.
          </p>
        </section>
      </div>
    );
  }

  const statusMeta = STATUS_META[ob.status] || STATUS_META.ess_in_progress;
  const isReadOnly = ob.status === 'verified_closed' || ob.status === 'submitted';
  const reviews = ob.section_reviews || {};
  const uploadedDocs: any[] = ob.documents?.items || [];

  const buildDraftPayload = (overrideEmpType?: 'full_time' | 'intern') => {
    const samePresent = Boolean(personalInfo.same_as_present);
    const presentLine1 = String(personalInfo.present_address_line_1 || personalInfo.address_line_1 || '').trim();
    const presentCity = String(personalInfo.present_city || personalInfo.city || '').trim();
    const presentState = String(personalInfo.present_state || personalInfo.state || '').trim();
    const presentPostal = String(personalInfo.present_postal_code || personalInfo.postal_code || '').trim();
    const presentCountry = String(personalInfo.present_country || personalInfo.country || 'India').trim() || 'India';

    const normalizedPersonal = {
      ...personalInfo,
      work_email: String(personalInfo.work_email || ob.email || '').trim().toLowerCase(),
      personal_email: String(personalInfo.personal_email || '').trim().toLowerCase(),
      present_address_line_1: presentLine1,
      present_city: presentCity,
      present_state: presentState,
      present_postal_code: presentPostal,
      present_country: presentCountry,
      same_as_present: samePresent,
      permanent_address_line_1: samePresent
        ? presentLine1
        : String(personalInfo.permanent_address_line_1 || '').trim(),
      permanent_city: samePresent ? presentCity : String(personalInfo.permanent_city || '').trim(),
      permanent_state: samePresent ? presentState : String(personalInfo.permanent_state || '').trim(),
      permanent_postal_code: samePresent
        ? presentPostal
        : String(personalInfo.permanent_postal_code || '').trim(),
      permanent_country: samePresent
        ? presentCountry
        : String(personalInfo.permanent_country || 'India').trim() || 'India',
      address_line_1: presentLine1,
      city: presentCity,
      state: presentState,
      postal_code: presentPostal,
      country: presentCountry,
    };

    const normalizedBank = {
      ...bankStatutory,
      pan_number: String(bankStatutory.pan_number || '').trim().toUpperCase(),
      bank_ifsc: String(bankStatutory.bank_ifsc || '').trim().toUpperCase(),
    };

    return {
      employment_type: overrideEmpType || employmentType,
      personal_info: normalizedPersonal,
      bank_statutory: normalizedBank,
      family_nomination: { members: familyMembers },
      documents: {
        policy_acknowledged: policyAck,
        declaration_accepted: declarationAck,
      },
    };
  };

  const persistDraftIfDirty = async () => {
    if (!isDirtyRef.current) return;
    const savedRes = await saveDraft(buildDraftPayload()).unwrap();
    const saved = savedRes?.data;
    if (saved?.id && saved?.updated_at) {
      setHydratedKey(`${saved.id}:${saved.updated_at}`);
    }
    clearDirty();
  };

  const handleSaveDraft = async (overrideEmpType?: 'full_time' | 'intern') => {
    try {
      const savedRes = await saveDraft(buildDraftPayload(overrideEmpType)).unwrap();
      const saved = savedRes?.data;
      if (saved?.id && saved?.updated_at) {
        setHydratedKey(`${saved.id}:${saved.updated_at}`);
      }
      clearDirty();
      toast('Onboarding progress saved.', 'success');
    } catch (err: any) {
      toast(err?.data?.message || 'Unable to save draft.', 'error');
    }
  };

  const handleSwitchCategory = async (nextType: 'full_time' | 'intern') => {
    if (isReadOnly || nextType === employmentType) return;
    setEmploymentType(nextType);
    try {
      const savedRes = await saveDraft(buildDraftPayload(nextType)).unwrap();
      const saved = savedRes?.data;
      if (saved?.id && saved?.updated_at) {
        setHydratedKey(`${saved.id}:${saved.updated_at}`);
      }
      clearDirty();
      toast(
        `Switched onboarding checklist to ${nextType === 'intern' ? 'Intern' : 'Permanent Employee'}.`,
        'info',
      );
    } catch {
      // Keep local selection cleanly even if draft call fails
    }
  };

  const handleSubmitFinal = async () => {
    try {
      const submittedRes = await submitOnboarding(buildDraftPayload()).unwrap();
      const saved = submittedRes?.data;
      if (saved?.id && saved?.updated_at) {
        setHydratedKey(`${saved.id}:${saved.updated_at}`);
      }
      clearDirty();
      toast(
        ob.status === 'changes_requested'
          ? 'Corrected onboarding resubmitted for HR review.'
          : 'Onboarding submitted for HR review!',
        'success',
      );
    } catch (err: any) {
      toast(err?.data?.message || 'Please complete all required fields and documents.', 'error');
    }
  };

  const handleUploadFile = async (docType: string, file?: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast(`${docType}: File size must be 2 MB or smaller.`, 'error');
      return;
    }
    try {
      await persistDraftIfDirty();
      const uploadedRes = await uploadDoc({ docType, file }).unwrap();
      const saved = uploadedRes?.data;
      if (saved?.id && saved?.updated_at) {
        setHydratedKey(`${saved.id}:${saved.updated_at}`);
      }
      toast(`${docType} uploaded and saved.`, 'success');
    } catch (err: any) {
      toast(err?.data?.message || 'Failed to upload document.', 'error');
    }
  };

  const handleRemoveFile = async (docId: string) => {
    try {
      await persistDraftIfDirty();
      const removedRes = await removeDoc(docId).unwrap();
      const saved = removedRes?.data;
      if (saved?.id && saved?.updated_at) {
        setHydratedKey(`${saved.id}:${saved.updated_at}`);
      }
      toast('Document removed.', 'info');
    } catch (err: any) {
      toast(err?.data?.message || 'Failed to remove document.', 'error');
    }
  };

  const addFamilyMember = () => {
    updateFamilyMembers((prev) => [
      ...prev,
      { id: makeMemberId(), name: '', relationship: '', dob: '', phone: '', is_nominee: false, allocation_percent: '' },
    ]);
  };

  const sameAsPresent = Boolean(personalInfo.same_as_present);

  return (
    <div className="w-full max-w-[1480px] mx-auto flex flex-col gap-5 pb-10">
      {/* ── 1. HERO HEADER ── */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5">
        <div className="min-w-0 space-y-2">
          <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            <ClipboardCheck size={14} className="shrink-0" />
            <span>ESS Onboarding Portal · {ob.employee_code}</span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight m-0">
            Welcome to onboarding, {ob.name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-2xl leading-relaxed m-0">
            Complete all assigned sections, upload verification photos &amp; documents, and submit for HR approval.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className={`inline-flex items-center px-3 py-1 rounded-full font-semibold text-xs border border-slate-200 dark:border-slate-700/80 ${statusMeta.tone}`}>
              {statusMeta.label}
            </span>
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/25 text-xs font-bold text-blue-700 dark:text-blue-300">
              {isIntern ? 'Intern Track' : 'Permanent Employee Track'}
            </span>
            {ob.job_assignment?.designation && (
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300">
                {ob.job_assignment.designation} · {ob.job_assignment.department || 'Team'}
              </span>
            )}
          </div>
        </div>

        {!isReadOnly && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0 w-full xl:w-auto">
            {isDirty && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                Unsaved changes
              </span>
            )}
            <button
              type="button"
              onClick={() => handleSaveDraft()}
              disabled={savingDraft || uploadingDoc || submitting}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap w-full sm:w-auto"
            >
              {savingDraft ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              <span>Save Draft</span>
            </button>
            <button
              type="button"
              onClick={handleSubmitFinal}
              disabled={submitting || savingDraft || uploadingDoc}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap w-full sm:w-auto"
            >
              {submitting ? <Loader2 className="animate-spin" size={14} /> : <Send size={14} />}
              <span>{ob.status === 'changes_requested' ? 'Correct & Resubmit' : 'Submit Onboarding'}</span>
            </button>
          </div>
        )}
      </section>

      {/* ── STATUS / HR REMARKS BANNERS ── */}
      {ob.status === 'changes_requested' && (
        <section className="rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 p-4 sm:p-5 flex items-start gap-3">
          <AlertTriangle className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" size={18} />
          <div className="space-y-1 text-xs sm:text-sm">
            <div className="font-bold text-rose-900 dark:text-rose-200">
              HR requested corrections before final approval
            </div>
            {ob.review_remarks && <p className="text-rose-700 dark:text-rose-300 m-0">{ob.review_remarks}</p>}
            <p className="text-rose-600 dark:text-rose-400 text-xs m-0">
              Review the highlighted sections below, update the details/documents, and click &ldquo;Correct &amp; Resubmit&rdquo;.
            </p>
          </div>
        </section>
      )}

      {ob.status === 'submitted' && (
        <section className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 p-4 sm:p-5 flex items-start gap-3">
          <Loader2 className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" size={18} />
          <div className="text-xs sm:text-sm text-amber-900 dark:text-amber-200">
            <strong>Submitted for HR Review.</strong> HR is verifying your submitted details and documents.
          </div>
        </section>
      )}

      {ob.status === 'verified_closed' && (
        <section className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-4 sm:p-5 flex items-start gap-3">
          <CheckCircle2 className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" size={18} />
          <div className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
            <strong>Employee Onboarding Verified &amp; Closed.</strong> All details and documents are verified and synced to your employee profile.
          </div>
        </section>
      )}

      {/* ── MAIN STEPPER & SECTION FORM ── */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {/* Step Tabs & Employment Track Bar */}
        <div className="px-5 sm:px-6 py-3.5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2">
            {visibleSteps.map(({ key, label, Icon }) => {
              const secRev = reviews[key];
              const isRejected = secRev?.status === 'rejected';
              const isApproved = secRev?.status === 'approved';
              const isActive = activeStep === key;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveStep(key)}
                  className={`inline-flex items-center justify-start gap-2 h-9 px-3.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : isRejected
                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                  }`}
                >
                  <Icon size={14} className="shrink-0" />
                  <span className="truncate">{label}</span>
                  {isRejected && <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] shrink-0">Fix</span>}
                  {isApproved && !isActive && <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 w-fit shrink-0">
            {isIntern ? <GraduationCap size={13} /> : <UserCheck size={13} />}
            <span>{isIntern ? 'Intern Track (Assigned by HR)' : 'Permanent Employee Track (Assigned by HR)'}</span>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {ob.form_config?.instructions && (
            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 px-4 py-3 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
              <strong>HR Instructions:</strong> {ob.form_config.instructions}
            </div>
          )}
          {reviews[activeStep]?.status === 'rejected' && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
              <strong>HR Remark for this section:</strong>{' '}
              {reviews[activeStep]?.remarks || 'Please verify and correct the details in this section.'}
            </div>
          )}

          {/* ── STEP 1: PERSONAL DETAILS, EMAILS & PRESENT/PERMANENT ADDRESSES ── */}
          {activeStep === 'personal_employment' && (
            <div className="space-y-5">
              {/* Assigned Job Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <Lock size={13} className="text-blue-500 shrink-0" />
                  <span>Assigned Employment Details</span>
                </div>
                <div className="p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {[
                    { label: 'Employee ID', value: ob.employee_code, mono: true },
                    { label: 'Category', value: isIntern ? 'Intern' : 'Permanent Employee' },
                    { label: 'Department', value: ob.job_assignment?.department || '—' },
                    { label: 'Designation', value: ob.job_assignment?.designation || '—' },
                    { label: 'Joining Date', value: ob.job_assignment?.joining_date || '—' },
                    { label: 'Reporting Manager', value: ob.job_assignment?.reporting_manager || '—' },
                    { label: 'Work Mode', value: ob.job_assignment?.work_mode || 'office', cap: true },
                    { label: 'Branch', value: ob.job_assignment?.branch || 'Headquarters' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 min-w-0"
                    >
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                        {item.label}
                      </span>
                      <strong
                        title={String(item.value)}
                        className={`mt-0.5 block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate ${item.mono ? 'font-mono' : ''} ${item.cap ? 'capitalize' : ''}`}
                      >
                        {item.value}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>

              {/* Personal Details & Emails */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">
                    Personal Details &amp; Contact Emails
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                    Provide your personal information, Personal Email ID, Work Email ID, and emergency contact.
                  </p>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <FieldGroup label="Full / Preferred Name">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.preferred_name || ''}
                        onChange={(e) => updatePersonalInfo({ preferred_name: e.target.value })}
                        placeholder="Full legal name"
                      />
                    </FieldGroup>
                    <FieldGroup label="Date of Birth">
                      <input
                        type="date"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.date_of_birth || ''}
                        onChange={(e) => updatePersonalInfo({ date_of_birth: e.target.value })}
                      />
                    </FieldGroup>
                    <FieldGroup label="Gender">
                      <select
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.gender || ''}
                        onChange={(e) => updatePersonalInfo({ gender: e.target.value })}
                      >
                        <option value="">Select</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Non-binary">Non-binary</option>
                        <option value="Prefer not to say">Prefer not to say</option>
                      </select>
                    </FieldGroup>
                    <FieldGroup label="Blood Group">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.blood_group || ''}
                        onChange={(e) => updatePersonalInfo({ blood_group: e.target.value })}
                        placeholder="e.g. O+"
                      />
                    </FieldGroup>
                    <FieldGroup label="Marital Status">
                      <select
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.marital_status || ''}
                        onChange={(e) => updatePersonalInfo({ marital_status: e.target.value })}
                      >
                        <option value="">Select</option>
                        <option value="Single">Single</option>
                        <option value="Married">Married</option>
                      </select>
                    </FieldGroup>
                    <FieldGroup label="Mobile Number *">
                      <input
                        type="tel"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.phone || ''}
                        onChange={(e) => updatePersonalInfo({ phone: e.target.value })}
                        placeholder="+91 98765 43210"
                      />
                    </FieldGroup>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FieldGroup label="Personal Email ID *">
                      <input
                        type="email"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.personal_email || ''}
                        onChange={(e) => updatePersonalInfo({ personal_email: e.target.value })}
                        placeholder="personal@gmail.com"
                      />
                    </FieldGroup>
                    <FieldGroup label="Work Email ID *">
                      <input
                        type="email"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.work_email || ob.email || ''}
                        onChange={(e) => updatePersonalInfo({ work_email: e.target.value })}
                        placeholder="name@worexatechnologies.com"
                      />
                    </FieldGroup>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <FieldGroup label="Emergency Contact Name">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.emergency_contact_name || ''}
                        onChange={(e) => updatePersonalInfo({ emergency_contact_name: e.target.value })}
                        placeholder="Parent / Guardian / Spouse"
                      />
                    </FieldGroup>
                    <FieldGroup label="Emergency Relationship">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.emergency_contact_relationship || ''}
                        onChange={(e) =>
                          updatePersonalInfo({ emergency_contact_relationship: e.target.value })
                        }
                        placeholder="Father / Mother / Spouse"
                      />
                    </FieldGroup>
                    <FieldGroup label="Emergency Phone">
                      <input
                        type="tel"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.emergency_contact_phone || ''}
                        onChange={(e) => updatePersonalInfo({ emergency_contact_phone: e.target.value })}
                        placeholder="+91 98765 43210"
                      />
                    </FieldGroup>
                  </div>
                </div>
              </div>

              {/* Present Address & Permanent Address */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden flex flex-col">
                  <div className="min-h-[48px] px-4 sm:px-5 py-3 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin size={15} className="text-blue-500 shrink-0" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">Present Address *</h3>
                    </div>
                  </div>
                  <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <FieldGroup label="Street / Flat / Locality *" className="sm:col-span-2">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.present_address_line_1 || ''}
                        onChange={(e) =>
                          updatePersonalInfo({ present_address_line_1: e.target.value })
                        }
                        placeholder="Current residential address"
                      />
                    </FieldGroup>
                    <FieldGroup label="City">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.present_city || ''}
                        onChange={(e) => updatePersonalInfo({ present_city: e.target.value })}
                      />
                    </FieldGroup>
                    <FieldGroup label="State">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.present_state || ''}
                        onChange={(e) => updatePersonalInfo({ present_state: e.target.value })}
                      />
                    </FieldGroup>
                    <FieldGroup label="Postal Code">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.present_postal_code || ''}
                        onChange={(e) => updatePersonalInfo({ present_postal_code: e.target.value })}
                      />
                    </FieldGroup>
                    <FieldGroup label="Country">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={personalInfo.present_country || 'India'}
                        onChange={(e) => updatePersonalInfo({ present_country: e.target.value })}
                      />
                    </FieldGroup>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden flex flex-col">
                  <div className="min-h-[48px] px-4 sm:px-5 py-3 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin size={15} className="text-blue-500 shrink-0" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">Permanent Address *</h3>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={sameAsPresent}
                        onChange={(e) =>
                          updatePersonalInfo({
                            same_as_present: e.target.checked,
                            ...(e.target.checked
                              ? {
                                  permanent_address_line_1: personalInfo.present_address_line_1 || '',
                                  permanent_city: personalInfo.present_city || '',
                                  permanent_state: personalInfo.present_state || '',
                                  permanent_postal_code: personalInfo.present_postal_code || '',
                                  permanent_country: personalInfo.present_country || 'India',
                                }
                              : {}),
                          })
                        }
                        className="w-4 h-4 accent-blue-600"
                      />
                      <span>Same as Present Address</span>
                    </label>
                  </div>
                  <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <FieldGroup label="Street / Flat / Locality *" className="sm:col-span-2">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly || sameAsPresent}
                        value={
                          sameAsPresent
                            ? personalInfo.present_address_line_1 || ''
                            : personalInfo.permanent_address_line_1 || ''
                        }
                        onChange={(e) =>
                          updatePersonalInfo({ permanent_address_line_1: e.target.value })
                        }
                        placeholder="Permanent home address"
                      />
                    </FieldGroup>
                    <FieldGroup label="City">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly || sameAsPresent}
                        value={
                          sameAsPresent ? personalInfo.present_city || '' : personalInfo.permanent_city || ''
                        }
                        onChange={(e) => updatePersonalInfo({ permanent_city: e.target.value })}
                      />
                    </FieldGroup>
                    <FieldGroup label="State">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly || sameAsPresent}
                        value={
                          sameAsPresent ? personalInfo.present_state || '' : personalInfo.permanent_state || ''
                        }
                        onChange={(e) => updatePersonalInfo({ permanent_state: e.target.value })}
                      />
                    </FieldGroup>
                    <FieldGroup label="Postal Code">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly || sameAsPresent}
                        value={
                          sameAsPresent
                            ? personalInfo.present_postal_code || ''
                            : personalInfo.permanent_postal_code || ''
                        }
                        onChange={(e) =>
                          updatePersonalInfo({ permanent_postal_code: e.target.value })
                        }
                      />
                    </FieldGroup>
                    <FieldGroup label="Country">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly || sameAsPresent}
                        value={
                          sameAsPresent
                            ? personalInfo.present_country || 'India'
                            : personalInfo.permanent_country || 'India'
                        }
                        onChange={(e) => updatePersonalInfo({ permanent_country: e.target.value })}
                      />
                    </FieldGroup>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── STEP 2: IDENTITY, BANK & PF STATUTORY ── */}
          {activeStep === 'bank_statutory' && (
            <div className="space-y-5">
              {/* Aadhaar & PAN Numbers */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">
                      Government Identification Numbers
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                      Enter your verified Aadhaar and PAN numbers for statutory records.
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25 shrink-0">
                    Compulsory
                  </span>
                </div>
                <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FieldGroup label="Aadhaar Number *">
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      disabled={isReadOnly}
                      maxLength={14}
                      value={bankStatutory.aadhaar_number || ''}
                      onChange={(e) =>
                        updateBankStatutory({ aadhaar_number: e.target.value.replace(/[^\d\s-]/g, '') })
                      }
                      placeholder="1234 5678 9012"
                    />
                  </FieldGroup>
                  <FieldGroup label="PAN Number *">
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      disabled={isReadOnly}
                      maxLength={10}
                      value={bankStatutory.pan_number || ''}
                      onChange={(e) =>
                        updateBankStatutory({ pan_number: e.target.value.toUpperCase() })
                      }
                      placeholder="ABCDE1234F"
                    />
                  </FieldGroup>
                </div>
              </div>

              {/* Bank Details (Optional for Intern / Compulsory for Permanent) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">
                      Bank Account Details
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                      {isIntern
                        ? 'Optional for interns — fill if stipend transfer applies.'
                        : 'Compulsory for salary disbursement and payroll processing.'}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                      isIntern
                        ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25'
                    }`}
                  >
                    {isIntern ? 'Optional' : 'Compulsory'}
                  </span>
                </div>
                <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FieldGroup label={`Account Holder Name ${!isIntern ? '*' : ''}`}>
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      disabled={isReadOnly}
                      value={bankStatutory.bank_account_name || ''}
                      onChange={(e) => updateBankStatutory({ bank_account_name: e.target.value })}
                    />
                  </FieldGroup>
                  <FieldGroup label={`Bank Name ${!isIntern ? '*' : ''}`}>
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      disabled={isReadOnly}
                      value={bankStatutory.bank_name || ''}
                      onChange={(e) => updateBankStatutory({ bank_name: e.target.value })}
                      placeholder="e.g. HDFC Bank"
                    />
                  </FieldGroup>
                  <FieldGroup label={`Bank Account Number ${!isIntern ? '*' : ''}`}>
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      disabled={isReadOnly}
                      value={bankStatutory.bank_account || ''}
                      onChange={(e) => updateBankStatutory({ bank_account: e.target.value })}
                    />
                  </FieldGroup>
                  <FieldGroup label={`IFSC Code ${!isIntern ? '*' : ''}`}>
                    <input
                      type="text"
                      className={INPUT_CLASS}
                      disabled={isReadOnly}
                      value={bankStatutory.bank_ifsc || ''}
                      onChange={(e) =>
                        updateBankStatutory({ bank_ifsc: e.target.value.toUpperCase() })
                      }
                      placeholder="HDFC0001234"
                    />
                  </FieldGroup>
                </div>
              </div>

              {/* PF UAN & PF Nominee (Compulsory for Permanent Employee) */}
              {!isIntern && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">
                        Provident Fund (PF) &amp; Nomination
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                        Compulsory statutory PF UAN and official PF nominee details for permanent employees.
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25 shrink-0">
                      Compulsory
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FieldGroup label="PF UAN Number *">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={bankStatutory.uan || ''}
                        onChange={(e) => updateBankStatutory({ uan: e.target.value })}
                        placeholder="12-digit UAN (or NEW if first PF)"
                      />
                    </FieldGroup>
                    <FieldGroup label="PF Nominee Name *">
                      <input
                        type="text"
                        className={INPUT_CLASS}
                        disabled={isReadOnly}
                        value={bankStatutory.pf_nominee_name || ''}
                        onChange={(e) => updateBankStatutory({ pf_nominee_name: e.target.value })}
                        placeholder="Full legal name of PF nominee"
                      />
                    </FieldGroup>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── STEP 3: FAMILY & NOMINATION ── */}
          {activeStep === 'family_nomination' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/20 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white m-0">
                    Family &amp; Nomination Details
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                    Add dependents and PF/insurance nominee records.
                  </p>
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={addFamilyMember}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus size={14} /> Add Member
                  </button>
                )}
              </div>

              <div className="p-4 sm:p-5">
                {familyMembers.length === 0 ? (
                  <div className="py-10 px-4 rounded-xl bg-slate-50/80 dark:bg-slate-900/40 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                    <Users size={22} className="mx-auto text-slate-400" />
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200">No family members added yet</div>
                    <p className="text-[11px] text-slate-400 m-0">
                      Click &ldquo;Add Member&rdquo; above to add dependent or nominee records.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {familyMembers.map((member, idx) => (
                      <div
                        key={member.id || idx}
                        className="rounded-xl bg-slate-50/60 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 overflow-hidden"
                      >
                        <div className="px-4 py-2.5 bg-slate-100/70 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Member #{idx + 1}
                          </span>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => updateFamilyMembers((prev) => prev.filter((_, i) => i !== idx))}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                            >
                              <Trash2 size={12} /> Remove
                            </button>
                          )}
                        </div>
                        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
                          <FieldGroup label="Full Name">
                            <input
                              type="text"
                              className={INPUT_CLASS}
                              disabled={isReadOnly}
                              value={member.name || ''}
                              onChange={(e) =>
                                updateFamilyMembers((prev) =>
                                  prev.map((m, i) => (i === idx ? { ...m, name: e.target.value } : m)),
                                )
                              }
                            />
                          </FieldGroup>
                          <FieldGroup label="Relationship">
                            <input
                              type="text"
                              className={INPUT_CLASS}
                              disabled={isReadOnly}
                              value={member.relationship || ''}
                              onChange={(e) =>
                                updateFamilyMembers((prev) =>
                                  prev.map((m, i) => (i === idx ? { ...m, relationship: e.target.value } : m)),
                                )
                              }
                              placeholder="Spouse / Father / Mother"
                            />
                          </FieldGroup>
                          <FieldGroup label="Date of Birth">
                            <input
                              type="date"
                              className={INPUT_CLASS}
                              disabled={isReadOnly}
                              value={member.dob || ''}
                              onChange={(e) =>
                                updateFamilyMembers((prev) =>
                                  prev.map((m, i) => (i === idx ? { ...m, dob: e.target.value } : m)),
                                )
                              }
                            />
                          </FieldGroup>
                          <FieldGroup label="Contact Phone">
                            <input
                              type="tel"
                              className={INPUT_CLASS}
                              disabled={isReadOnly}
                              value={member.phone || ''}
                              onChange={(e) =>
                                updateFamilyMembers((prev) =>
                                  prev.map((m, i) => (i === idx ? { ...m, phone: e.target.value } : m)),
                                )
                              }
                            />
                          </FieldGroup>
                          <FieldGroup label="Nominee Share (%)">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              className={INPUT_CLASS}
                              disabled={isReadOnly}
                              value={member.allocation_percent || ''}
                              onChange={(e) =>
                                updateFamilyMembers((prev) =>
                                  prev.map((m, i) =>
                                    i === idx ? { ...m, allocation_percent: e.target.value } : m,
                                  ),
                                )
                              }
                              placeholder="100"
                            />
                          </FieldGroup>
                          <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 leading-tight">
                              Nominee Status
                            </span>
                            <label className="min-h-[42px] px-3.5 rounded-[10px] border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                              <input
                                type="checkbox"
                                disabled={isReadOnly}
                                checked={Boolean(member.is_nominee)}
                                onChange={(e) =>
                                  updateFamilyMembers((prev) =>
                                    prev.map((m, i) => (i === idx ? { ...m, is_nominee: e.target.checked } : m)),
                                  )
                                }
                                className="w-4 h-4 accent-blue-600 shrink-0"
                              />
                              <span>PF / Insurance Nominee</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── STEP 4: PROFILE PHOTO & REQUIRED DOCUMENTS ── */}
          {activeStep === 'documents' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                {documentSlots.map((slot) => {
                  const uploaded = uploadedDocs.find(
                    (d) => String(d.doc_type).toLowerCase() === slot.docType.toLowerCase(),
                  );
                  const isPhoto = slot.docType === 'Profile Photo';
                  return (
                    <div
                      key={slot.docType}
                      className="rounded-xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3.5 min-w-0"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {isPhoto ? (
                              <Camera size={15} className={`shrink-0 ${uploaded ? 'text-emerald-500' : 'text-blue-500'}`} />
                            ) : (
                              <FileText size={15} className={`shrink-0 ${uploaded ? 'text-emerald-500' : 'text-blue-500'}`} />
                            )}
                            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                              {slot.docType}
                            </span>
                          </div>
                          {uploaded ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/25 shrink-0">
                              Uploaded
                            </span>
                          ) : (
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                                slot.required
                                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25'
                                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {slot.required ? 'Required' : 'Optional'}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 m-0 leading-relaxed">{slot.hint}</p>
                        {uploaded && (
                          <div
                            title={uploaded.file_name}
                            className="inline-flex items-center max-w-full rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate"
                          >
                            {uploaded.file_name} ({Math.max(1, Math.round((uploaded.size_bytes || 0) / 1024))} KB)
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                        {uploaded && ob.id && (
                          <a
                            href={onboardingAPI.documentUrl(ob.id, uploaded.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-700"
                          >
                            <ExternalLink size={12} /> View
                          </a>
                        )}
                        {uploaded && !isReadOnly && (
                          <button
                            type="button"
                            disabled={uploadingDoc || savingDraft || submitting}
                            onClick={() => handleRemoveFile(uploaded.id)}
                            className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:text-rose-500 hover:border-rose-300 disabled:opacity-50 cursor-pointer"
                            title="Remove document"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                        {!isReadOnly && (
                          <label
                            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-opacity ${
                              uploadingDoc || savingDraft || submitting
                                ? 'opacity-60 pointer-events-none'
                                : 'cursor-pointer'
                            }`}
                          >
                            {uploadingDoc ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />}
                            <span>{uploaded ? 'Replace' : isPhoto ? 'Upload Photo' : 'Upload File'}</span>
                            <input
                              type="file"
                              accept={slot.accept}
                              disabled={uploadingDoc || savingDraft || submitting}
                              className="hidden"
                              onChange={(e) => {
                                handleUploadFile(slot.docType, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-start gap-2.5 cursor-pointer leading-relaxed">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={policyAck}
                    onChange={(e) => {
                      markDirty();
                      setPolicyAck(e.target.checked);
                    }}
                    className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0"
                  />
                  <span>
                    I acknowledge having reviewed the company code of conduct, confidentiality, and information security policies.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer leading-relaxed">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={declarationAck}
                    onChange={(e) => {
                      markDirty();
                      setDeclarationAck(e.target.checked);
                    }}
                    className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0"
                  />
                  <span>
                    I declare that all personal, bank, PF, address, family, and document uploads provided above are accurate and authentic.
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
