'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, BriefcaseBusiness, CheckCircle2, ClipboardCheck,
  Copy, ExternalLink, FileText, KeyRound, Landmark, Link2, Loader2,
  Mail, Plus, RefreshCw, Search, Send, ShieldCheck, UserCheck, UserPlus, Users, X,
} from 'lucide-react';
import {
  useApproveOnboardingMutation,
  useGenerateOnboardingInviteLinkMutation,
  useGenerateOnboardingLinkMutation,
  useGetDepartmentsQuery,
  useGetOnboardingDashboardQuery,
  useInitiateOnboardingMutation,
  useRejectOnboardingMutation,
  useResendOnboardingWelcomeMutation,
  useSendOnboardingInviteEmailMutation,
  useSendOnboardingLinkEmailMutation,
} from '@/hooks/api';
import { onboardingAPI } from '@/lib/api/client';
import { useToast } from '@/App';

const DEFAULT_REQUIRED_DOCS = [
  'Profile Photo',
  'Aadhaar Photo',
  'PAN Photo',
  'Relieving & Experience Letter',
];

const STATUS_BADGE: Record<string, { label: string; tone: string }> = {
  not_started: {
    label: 'Not Initiated',
    tone: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  draft: {
    label: 'Draft',
    tone: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  invited: {
    label: 'Welcome Sent · Pending Password',
    tone: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/25',
  },
  ess_in_progress: {
    label: 'ESS Portal Active',
    tone: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25',
  },
  submitted: {
    label: 'Submitted · HR Review Pending',
    tone: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25',
  },
  changes_requested: {
    label: 'Rejected · Awaiting Resubmission',
    tone: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25',
  },
  verified_closed: {
    label: 'Verified & Closed',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25',
  },
};

const SECTION_LABELS: Record<string, string> = {
  personal_employment: 'Personal & Employment Info',
  bank_statutory: 'Bank & Statutory Info',
  family_nomination: 'Family & Nomination Info',
  documents: 'Documents & Forms',
};

function nextEmployeeCode(records: any[]): string {
  let maxNum = 100;
  for (const r of records) {
    const match = String(r?.employee_code || '').match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `EMP${maxNum + 1}`;
}

function initials(name?: string) {
  return String(name || '?')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function ReviewField({
  label,
  value,
  mono = false,
  className = '',
}: {
  label: string;
  value?: string | null;
  mono?: boolean;
  className?: string;
}) {
  const display = value && String(value).trim() ? String(value).trim() : '—';
  return (
    <div
      className={`rounded-lg bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2 min-w-0 ${className}`}
    >
      <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
        {label}
      </span>
      <strong
        title={display}
        className={`mt-0.5 block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate ${mono ? 'font-mono' : ''}`}
      >
        {display}
      </strong>
    </div>
  );
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * HR Onboarding Hub with clean 12-column & card alignment across all workflow stages.
 */
export default function Onboarding() {
  const { toast } = useToast();

  const { data: res, isLoading } = useGetOnboardingDashboardQuery();
  const { data: deptRes } = useGetDepartmentsQuery();
  const [initiateOnboarding, { isLoading: initiating }] = useInitiateOnboardingMutation();
  const [generateOpenInvite, { isLoading: generatingOpenInvite }] =
    useGenerateOnboardingInviteLinkMutation();
  const [sendOpenInviteEmail, { isLoading: sendingOpenInviteEmail }] =
    useSendOnboardingInviteEmailMutation();
  const [generateFormLink, { isLoading: generatingLink }] = useGenerateOnboardingLinkMutation();
  const [sendLinkEmail, { isLoading: sendingLinkEmail }] = useSendOnboardingLinkEmailMutation();
  const [resendWelcome, { isLoading: resending }] = useResendOnboardingWelcomeMutation();
  const [rejectOnboarding, { isLoading: rejecting }] = useRejectOnboardingMutation();
  const [approveOnboarding, { isLoading: approving }] = useApproveOnboardingMutation();

  const payload = res?.data || {};
  const records: any[] = useMemo(
    () =>
      (Array.isArray(payload.records) ? payload.records : []).filter(
        (r: any) => String(r?.employee_status || 'active').toLowerCase() === 'active',
      ),
    [payload.records],
  );
  const pendingCandidates: any[] = Array.isArray(payload.pending_candidates)
    ? payload.pending_candidates
    : [];
  const stats = payload.stats || {};

  const departmentNames: string[] = useMemo(() => {
    const fromDepts = (deptRes?.data?.departments || deptRes?.data || [])
      .map((d: any) => d?.name)
      .filter(Boolean);
    const fromRecs = records.map((r) => r.department).filter(Boolean);
    return Array.from(new Set([...fromDepts, ...fromRecs])).sort();
  }, [deptRes, records]);

  const [tab, setTab] = useState<'active' | 'pipeline' | 'verified'>('active');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');

  // ── INITIATE / CONFIGURE ONBOARDING WIZARD MODAL ───────────────────────────
  const [showInitiateModal, setShowInitiateModal] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [targetEmployeeId, setTargetEmployeeId] = useState<string | null>(null);
  const [targetApplicantId, setTargetApplicantId] = useState<string | null>(null);
  const [empForm, setEmpForm] = useState({
    employee_code: '',
    name: '',
    email: '',
    phone: '',
    department: 'Engineering',
    designation: '',
    joining_date: todayIsoDate(),
    reporting_manager: '',
    work_mode: 'office',
    branch: 'Worexa Headquarters',
    shift: 'General Shift (09:30 AM - 06:00 PM)',
    probation_end_date: '',
    employment_type: 'full_time',
    basic_salary: '',
  });
  const [formConfig, setFormConfig] = useState({
    sections: {
      personal_employment: true,
      bank_statutory: true,
      family_nomination: true,
      documents: true,
    },
    requiredDocuments: [...DEFAULT_REQUIRED_DOCS],
    instructions: '',
  });
  const [customDocName, setCustomDocName] = useState('');
  const [initiatedResult, setInitiatedResult] = useState<{
    setup_url: string;
    email_sent: boolean;
    email_error?: string | null;
    email: string;
  } | null>(null);

  // ── HR REVIEW & DECISION MODAL ─────────────────────────────────────────────
  const [reviewRecord, setReviewRecord] = useState<any>(null);
  const [sectionDecisions, setSectionDecisions] = useState<
    Record<string, { status: 'pending' | 'approved' | 'rejected'; remarks: string }>
  >({});
  const [overallRemarks, setOverallRemarks] = useState('');

  // ── GENERATE ONBOARDING FORM LINK + SEND TO EMAIL MODAL ───────────────────
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [generatedLinkData, setGeneratedLinkData] = useState<{
    kind: 'invite' | 'employee';
    target_id: string;
    setup_url: string;
    employee_name?: string;
  } | null>(null);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [unlockedEmails, setUnlockedEmails] = useState<Record<string, boolean>>({});
  const unlockEmail = (key: string) =>
    setUnlockedEmails((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  const [emailDispatchStatus, setEmailDispatchStatus] = useState<{
    sent: boolean;
    to?: string;
    error?: string | null;
  } | null>(null);

  const openGenerateLinkModal = async (presetRec?: any) => {
    setGeneratedLinkData(null);
    setEmailDispatchStatus(null);
    setUnlockedEmails((prev) => ({ ...prev, recipient: false }));
    setRecipientEmail(presetRec?.email || '');
    setShowLinkModal(true);

    if (presetRec?.employee_id) {
      try {
        const resData = await generateFormLink({ employee_id: presetRec.employee_id }).unwrap();
        const data = resData?.data;
        if (data?.onboarding?.id && data?.setup_url) {
          setGeneratedLinkData({
            kind: 'employee',
            target_id: data.onboarding.id,
            setup_url: data.setup_url,
            employee_name: data.onboarding.name,
          });
          setRecipientEmail(data.default_email || presetRec.email || '');
        }
      } catch (err: any) {
        toast(err?.data?.message || 'Unable to generate onboarding link.', 'error');
      }
      return;
    }

    // Zero-entry self-onboarding invite link: employee fills their own details & creates HRMS account
    try {
      const resData = await generateOpenInvite({}).unwrap();
      const data = resData?.data;
      if (data?.invite_id && data?.setup_url) {
        setGeneratedLinkData({
          kind: 'invite',
          target_id: data.invite_id,
          setup_url: data.setup_url,
        });
      }
    } catch (err: any) {
      toast(err?.data?.message || 'Unable to generate onboarding form link.', 'error');
    }
  };

  const handleSendGeneratedLinkToEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!generatedLinkData?.target_id || !recipientEmail.trim()) return;
    try {
      const resData =
        generatedLinkData.kind === 'invite'
          ? await sendOpenInviteEmail({
              id: generatedLinkData.target_id,
              email: recipientEmail.trim(),
              setup_url: generatedLinkData.setup_url,
            }).unwrap()
          : await sendLinkEmail({
              id: generatedLinkData.target_id,
              email: recipientEmail.trim(),
              setup_url: generatedLinkData.setup_url,
            }).unwrap();

      const info = resData?.data;
      setEmailDispatchStatus({
        sent: Boolean(info?.email_sent),
        to: info?.sent_to || recipientEmail.trim(),
        error: info?.email_error || null,
      });
      if (info?.email_sent) {
        toast(`Onboarding form link sent to ${info.sent_to}.`, 'success');
      } else {
        toast(info?.email_error || 'Could not send email via SMTP.', 'error');
      }
    } catch (err: any) {
      toast(err?.data?.message || 'Unable to send email.', 'error');
    }
  };

  const openInitiateForNew = (candidate?: any) => {
    setTargetEmployeeId(null);
    setTargetApplicantId(candidate?.id || null);
    setWizardStep(1);
    setInitiatedResult(null);
    setUnlockedEmails((prev) => ({ ...prev, initiate: false }));
    setEmpForm({
      employee_code: nextEmployeeCode(records),
      name: candidate?.candidate_name || '',
      email: candidate?.email || '',
      phone: candidate?.phone || '',
      department: candidate?.department || departmentNames[0] || 'Engineering',
      designation: candidate?.position || '',
      joining_date: todayIsoDate(),
      reporting_manager: '',
      work_mode: 'office',
      branch: 'Worexa Headquarters',
      shift: 'General Shift (09:30 AM - 06:00 PM)',
      probation_end_date: '',
      employment_type:
        String(candidate?.employment_type || '').toLowerCase().includes('intern')
          ? 'intern'
          : String(candidate?.employment_type || '').toLowerCase().includes('contract')
            ? 'contract'
            : 'full_time',
      basic_salary: '',
    });
    setFormConfig({
      sections: {
        personal_employment: true,
        bank_statutory: true,
        family_nomination: true,
        documents: true,
      },
      requiredDocuments: [...DEFAULT_REQUIRED_DOCS],
      instructions: '',
    });
    setShowInitiateModal(true);
  };

  const openInitiateForEmployee = (rec: any) => {
    setTargetEmployeeId(rec.employee_id);
    setTargetApplicantId(rec.applicant_id || null);
    setWizardStep(1);
    setInitiatedResult(null);
    setEmpForm({
      employee_code: rec.employee_code || '',
      name: rec.name || '',
      email: rec.email || '',
      phone: rec.phone || '',
      department: rec.job_assignment?.department || rec.department || departmentNames[0] || 'Engineering',
      designation: rec.job_assignment?.designation || rec.designation || '',
      joining_date: rec.job_assignment?.joining_date || rec.joining_date || todayIsoDate(),
      reporting_manager: rec.job_assignment?.reporting_manager || rec.reporting_manager || '',
      work_mode: rec.job_assignment?.work_mode || 'office',
      branch: rec.job_assignment?.branch || 'Worexa Headquarters',
      shift: rec.job_assignment?.shift || 'General Shift (09:30 AM - 06:00 PM)',
      probation_end_date: rec.job_assignment?.probation_end_date || '',
      employment_type: rec.job_assignment?.employment_type || 'full_time',
      basic_salary: '',
    });
    setFormConfig({
      sections: {
        personal_employment: rec.form_config?.sections?.personal_employment !== false,
        bank_statutory: rec.form_config?.sections?.bank_statutory !== false,
        family_nomination: rec.form_config?.sections?.family_nomination !== false,
        documents: rec.form_config?.sections?.documents !== false,
      },
      requiredDocuments: Array.isArray(rec.form_config?.requiredDocuments)
        ? [...rec.form_config.requiredDocuments]
        : [...DEFAULT_REQUIRED_DOCS],
      instructions: rec.form_config?.instructions || '',
    });
    setShowInitiateModal(true);
  };

  const handleInitiateSubmit = async () => {
    try {
      const body: Record<string, any> = {
        applicant_id: targetApplicantId || undefined,
        employee_id: targetEmployeeId || undefined,
        employee: targetEmployeeId
          ? undefined
          : {
              employee_code: empForm.employee_code,
              name: empForm.name,
              email: empForm.email,
              phone: empForm.phone,
              department: empForm.department,
              designation: empForm.designation,
              joining_date: empForm.joining_date,
              employment_type: empForm.employment_type,
              basic_salary: empForm.basic_salary,
            },
        job_assignment: {
          employee_code: empForm.employee_code,
          department: empForm.department,
          designation: empForm.designation,
          joining_date: empForm.joining_date,
          reporting_manager: empForm.reporting_manager,
          work_mode: empForm.work_mode,
          branch: empForm.branch,
          shift: empForm.shift,
          probation_end_date: empForm.probation_end_date,
          employment_type: empForm.employment_type,
        },
        form_config: formConfig,
      };

      const resData = await initiateOnboarding(body).unwrap();
      const result = resData?.data;
      setInitiatedResult({
        setup_url: result?.setup_url || '',
        email_sent: Boolean(result?.email_sent),
        email_error: result?.email_error || null,
        email: empForm.email,
      });
      setWizardStep(3);
      toast(
        result?.email_sent
          ? `Onboarding initiated and welcome email sent to ${empForm.email}.`
          : 'Onboarding initiated. Copy and share the setup link below with the employee.',
        result?.email_sent ? 'success' : 'info',
      );
    } catch (err: any) {
      toast(err?.data?.message || 'Unable to initiate onboarding.', 'error');
    }
  };

  const handleResendWelcome = async (rec: any) => {
    if (!rec?.id) {
      openInitiateForEmployee(rec);
      return;
    }
    try {
      const resData = await resendWelcome(rec.id).unwrap();
      const info = resData?.data;
      if (info?.setup_url && navigator.clipboard) {
        navigator.clipboard.writeText(info.setup_url).catch(() => {});
      }
      toast(
        info?.email_sent
          ? `Welcome email resent to ${rec.email} (setup link copied).`
          : 'Setup link regenerated & copied to clipboard.',
        info?.email_sent ? 'success' : 'info',
      );
    } catch (err: any) {
      toast(err?.data?.message || 'Unable to resend welcome email.', 'error');
    }
  };

  const openReviewWorkbench = (rec: any) => {
    setReviewRecord(rec);
    const rev = rec.section_reviews || {};
    setSectionDecisions({
      personal_employment: {
        status: rev.personal_employment?.status || 'pending',
        remarks: rev.personal_employment?.remarks || '',
      },
      bank_statutory: {
        status: rev.bank_statutory?.status || 'pending',
        remarks: rev.bank_statutory?.remarks || '',
      },
      family_nomination: {
        status: rev.family_nomination?.status || 'pending',
        remarks: rev.family_nomination?.remarks || '',
      },
      documents: {
        status: rev.documents?.status || 'pending',
        remarks: rev.documents?.remarks || '',
      },
    });
    setOverallRemarks(rec.review_remarks || '');
  };

  const handleRejectWithRemarks = async () => {
    if (!reviewRecord?.id) return;
    try {
      await rejectOnboarding({
        id: reviewRecord.id,
        data: {
          section_reviews: sectionDecisions,
          review_remarks: overallRemarks,
        },
      }).unwrap();
      toast(`Sections rejected with remarks. ${reviewRecord.name} notified to resubmit.`, 'info');
      setReviewRecord(null);
    } catch (err: any) {
      toast(err?.data?.message || 'Select at least one section to reject or enter remarks.', 'error');
    }
  };

  const handleApproveAndClose = async () => {
    if (!reviewRecord?.id) return;
    try {
      await approveOnboarding({
        id: reviewRecord.id,
        data: { review_remarks: overallRemarks },
      }).unwrap();
      toast(
        `Onboarding verified & closed! ${reviewRecord.name}'s employee record has been updated.`,
        'success',
      );
      setReviewRecord(null);
    } catch (err: any) {
      toast(err?.data?.message || 'Unable to approve onboarding.', 'error');
    }
  };

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (tab === 'verified' && r.status !== 'verified_closed') return false;
      if (tab === 'active' && r.status === 'verified_closed') return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (deptFilter !== 'all' && (r.department || '') !== deptFilter) return false;
      if (!q) return true;
      return `${r.name || ''} ${r.email || ''} ${r.employee_code || ''} ${r.designation || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [records, tab, statusFilter, deptFilter, query]);

  const activeCount = records.filter((r) => r.status !== 'verified_closed').length;
  const reviewPendingCount = stats.submitted || 0;
  const changesRequestedCount = stats.changes_requested || 0;
  const verifiedCount = stats.verified_closed || 0;

  const lifecycleStages = [
    { step: '01', key: 'not_started', label: 'Not Initiated', count: stats.not_started || 0 },
    { step: '02', key: 'invited', label: 'Welcome Email Sent', count: stats.invited || 0 },
    { step: '03', key: 'ess_in_progress', label: 'ESS Portal Active', count: stats.ess_in_progress || 0 },
    { step: '04', key: 'submitted', label: 'HR Review Pending', count: stats.submitted || 0 },
    { step: '05', key: 'changes_requested', label: 'Rejected / Resubmit', count: stats.changes_requested || 0 },
    { step: '06', key: 'verified_closed', label: 'Verified & Closed', count: stats.verified_closed || 0 },
  ];

  return (
    <div className="w-full max-w-[1480px] mx-auto flex flex-col gap-5 pb-10">
      {/* ── 1. HEADER SECTION ── */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5">
        <div className="min-w-0 space-y-2">
          <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            <ClipboardCheck size={14} className="shrink-0" />
            <span>Operations &amp; Payroll · Onboarding Architecture</span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight m-0">
            Employee Onboarding
          </h1>
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Mail size={12} className="text-blue-500 shrink-0" />
              <span>{(stats.invited || 0) + (stats.ess_in_progress || 0)} awaiting submission</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <UserCheck size={12} className="shrink-0" />
              <span>{reviewPendingCount} ready for HR review</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={12} className="shrink-0" />
              <span>{verifiedCount} verified &amp; closed</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openGenerateLinkModal()}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-bold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Link2 size={14} className="shrink-0" />
            <span>Generate Onboarding Form Link</span>
          </button>
          <button
            type="button"
            onClick={() => openInitiateForNew()}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserPlus size={14} className="shrink-0" />
            <span>Initiate New Hire</span>
          </button>
        </div>
      </section>

      {/* ── 2. KPI SUMMARY CARDS (12-COL ALIGNED) ── */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            title: 'Awaiting Submission',
            value: (stats.invited || 0) + (stats.ess_in_progress || 0),
            hint: 'Welcome sent or ESS active',
            Icon: Send,
            tone: 'bg-blue-50 text-blue-600 border-blue-200/70 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/20',
          },
          {
            title: 'Pending HR Review',
            value: reviewPendingCount,
            hint: 'Submitted for verification',
            Icon: ClipboardCheck,
            tone: 'bg-amber-50 text-amber-600 border-amber-200/70 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20',
          },
          {
            title: 'Corrections Loop',
            value: changesRequestedCount,
            hint: 'Rejected with section remarks',
            Icon: AlertTriangle,
            tone: 'bg-rose-50 text-rose-600 border-rose-200/70 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20',
          },
          {
            title: 'Verified & Closed',
            value: verifiedCount,
            hint: `${pendingCandidates.length} ready in hiring pipeline`,
            Icon: CheckCircle2,
            tone: 'bg-emerald-50 text-emerald-600 border-emerald-200/70 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20',
          },
        ].map(({ title, value, hint, Icon, tone }) => (
          <article
            key={title}
            className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs flex items-start justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                {title}
              </span>
              <strong className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white block tabular-nums">
                {value}
              </strong>
              <small className="text-[11px] text-slate-400 dark:text-slate-500 block">
                {hint}
              </small>
            </div>
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${tone}`}>
              <Icon size={18} />
            </div>
          </article>
        ))}
      </section>

      {/* ── 3. LIFECYCLE WORKFLOW STAGE STRIP ── */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight m-0">
              Onboarding Lifecycle Stages
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
              Select any stage below to filter employees currently in that phase.
            </p>
          </div>
          {statusFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Clear stage filter
            </button>
          )}
        </div>

        <div className="p-5 sm:p-6 bg-slate-50/70 dark:bg-slate-900/40 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          {lifecycleStages.map((st) => {
            const isSelected = statusFilter === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => {
                  if (st.key === 'verified_closed') {
                    setTab('verified');
                    setStatusFilter(isSelected ? 'all' : 'verified_closed');
                  } else {
                    setTab('active');
                    setStatusFilter(isSelected ? 'all' : st.key);
                  }
                }}
                className={`min-h-[82px] rounded-xl p-3.5 text-left border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {st.step}
                  </span>
                  <span className="text-base font-extrabold tabular-nums">{st.count}</span>
                </div>
                <span className={`text-xs font-semibold leading-snug ${isSelected ? 'text-white' : 'text-slate-700 dark:text-slate-300'}`}>
                  {st.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── 4. ONBOARDING TRACKER TABLE SECTION ── */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight m-0">
                Onboarding Tracker
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                Track invitation status, document uploads, and HR approval decisions
              </p>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700/70 w-fit">
              <button
                type="button"
                onClick={() => {
                  setTab('active');
                  if (statusFilter === 'verified_closed') setStatusFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  tab === 'active'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Active &amp; Review Queue ({activeCount})
              </button>
              <button
                type="button"
                onClick={() => setTab('pipeline')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  tab === 'pipeline'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Hiring Decisions ({pendingCandidates.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('verified');
                  setStatusFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  tab === 'verified'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Verified &amp; Closed ({verifiedCount})
              </button>
            </div>

            {tab !== 'pipeline' && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="input-icon-wrap w-full sm:w-64">
                  <Search size={14} />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search name, code, email"
                    className="h-9 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter by department"
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none sm:w-44"
                >
                  <option value="all">All teams</option>
                  {departmentNames.map((team) => (
                    <option key={team} value={team}>{team}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {tab === 'pipeline' ? (
          pendingCandidates.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse whitespace-nowrap">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">New Hire (Hiring Decision)</th>
                    <th className="!px-5 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Role &amp; Team</th>
                    <th className="!px-5 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Stage</th>
                    <th className="!px-5 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Type</th>
                    <th className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {pendingCandidates.map((cand) => (
                    <tr key={cand.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                      <td className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <div className="flex items-center gap-3">
                          <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center shrink-0 border border-blue-200/60 dark:border-blue-500/20">
                            {initials(cand.candidate_name)}
                          </span>
                          <div className="min-w-0">
                            <strong className="text-slate-900 dark:text-white font-semibold block">{cand.candidate_name}</strong>
                            <small className="text-slate-500 dark:text-slate-400 block">
                              {cand.email || 'No email'} {cand.phone ? `· ${cand.phone}` : ''}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td className="!px-5 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <strong className="text-slate-800 dark:text-slate-200 font-semibold block">{cand.position || 'Role'}</strong>
                        <small className="text-slate-500 dark:text-slate-400 block">{cand.department || 'Engineering'}</small>
                      </td>
                      <td className="!px-5 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 capitalize">
                          {cand.stage}
                        </span>
                      </td>
                      <td className="!px-5 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800 text-slate-600 dark:text-slate-300">
                        {cand.employment_type || 'Full time'}
                      </td>
                      <td className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800 text-right">
                        <button
                          type="button"
                          onClick={() => openInitiateForNew(cand)}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer whitespace-nowrap"
                        >
                          <UserPlus size={13} />
                          <span>Create Record &amp; Initiate</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 px-6 flex flex-col items-center justify-center text-center gap-2 text-slate-500 dark:text-slate-400">
              <BriefcaseBusiness size={24} className="text-slate-400" />
              <strong className="text-sm font-bold text-slate-800 dark:text-slate-200">
                No pending candidates in hiring queue
              </strong>
              <span className="text-xs max-w-md">
                Move a candidate to Offer or Hired in Talent &amp; Hiring to start onboarding here, or click Initiate New Hire above.
              </span>
            </div>
          )
        ) : isLoading ? (
          <div className="py-12 px-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="animate-spin" size={16} /> Loading onboarding workflow records…
          </div>
        ) : filteredRecords.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Employee</th>
                  <th className="!px-5 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Assigned Role &amp; Joining</th>
                  <th className="!px-5 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Workflow Milestones</th>
                  <th className="!px-5 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800">Stage</th>
                  <th className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200 dark:!border-slate-800 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {filteredRecords.map((rec) => {
                  const badge = STATUS_BADGE[rec.status] || STATUS_BADGE.not_started;
                  const docsCount = rec.documents?.items?.length || 0;
                  const reqCount = rec.form_config?.requiredDocuments?.length || 0;
                  return (
                    <tr key={rec.employee_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                      <td className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <div className="flex items-center gap-3">
                          <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center shrink-0 border border-blue-200/60 dark:border-blue-500/20">
                            {initials(rec.name)}
                          </span>
                          <div className="min-w-0">
                            <strong className="text-slate-900 dark:text-white font-semibold block">{rec.name}</strong>
                            <small className="text-slate-500 dark:text-slate-400 block">
                              {rec.employee_code} · {rec.email}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td className="!px-5 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <strong className="text-slate-800 dark:text-slate-200 font-semibold block">
                          {rec.designation || 'Team Member'}
                        </strong>
                        <small className="text-slate-500 dark:text-slate-400 block">
                          {rec.department || 'General'}
                          {rec.joining_date ? ` · Joining ${rec.joining_date}` : ''}
                        </small>
                      </td>
                      <td className="!px-5 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`px-2 py-0.5 rounded-md font-medium border ${
                            rec.welcome_email_sent_at
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                          }`}>
                            {rec.welcome_email_sent_at ? '✓ Welcome Email' : 'Welcome Pending'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md font-medium border ${
                            rec.password_set_at
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                          }`}>
                            {rec.password_set_at ? '✓ Password Set' : 'Password Pending'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md font-medium border ${
                            docsCount >= reqCount && reqCount > 0
                              ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/20'
                              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                          }`}>
                            Docs {docsCount}/{reqCount}
                          </span>
                        </div>
                      </td>
                      <td className="!px-5 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.tone}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="!px-5 sm:!px-6 !py-3.5 !border-b !border-slate-200/80 dark:!border-slate-800">
                        <div className="flex items-center gap-2 justify-end">
                          {rec.status === 'not_started' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openGenerateLinkModal(rec)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 cursor-pointer whitespace-nowrap"
                              >
                                <Link2 size={12} /> Form Link
                              </button>
                              <button
                                type="button"
                                onClick={() => openInitiateForEmployee(rec)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer whitespace-nowrap"
                              >
                                <Send size={12} /> Initiate Onboarding
                              </button>
                            </>
                          ) : (
                            <>
                              {['invited', 'ess_in_progress'].includes(rec.status) && (
                                <button
                                  type="button"
                                  disabled={resending}
                                  onClick={() => handleResendWelcome(rec)}
                                  title="Resend Welcome Email & Copy Setup Link"
                                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                                >
                                  <RefreshCw size={12} /> Resend Link
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openReviewWorkbench(rec)}
                                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer border whitespace-nowrap ${
                                  rec.status === 'submitted'
                                    ? 'bg-amber-600 hover:bg-amber-500 border-amber-600 text-white'
                                    : 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700 dark:bg-blue-500/10 dark:hover:bg-blue-500/20 dark:border-blue-500/25 dark:text-blue-300'
                                }`}
                              >
                                <span>{rec.status === 'submitted' ? 'Review Submission' : 'Inspect'}</span>
                                <ArrowRight size={12} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 px-6 flex flex-col items-center justify-center text-center gap-2 text-slate-500 dark:text-slate-400">
            <Users size={24} className="text-slate-400" />
            <strong className="text-sm font-bold text-slate-800 dark:text-slate-200">
              No onboarding records match your filters
            </strong>
            <span className="text-xs max-w-md">
              Click &ldquo;Initiate New Hire&rdquo; to create an employee record and launch onboarding.
            </span>
          </div>
        )}
      </section>

      {/* ── MODAL 1: HR INITIATE & CONFIGURE ONBOARDING WIZARD ── */}
      {showInitiateModal && (
        <div
          className="people-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowInitiateModal(false);
          }}
        >
          <div className="people-modal" style={{ maxWidth: 680 }}>
            <div className="people-modal-head border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <span className="people-eyebrow">
                  {wizardStep === 1
                    ? 'STEP 1 · EMPLOYEE RECORD & JOB ASSIGNMENT'
                    : wizardStep === 2
                      ? 'STEP 2 · CONFIGURE ONBOARDING FORM & DOCUMENTS'
                      : 'STEP 3 · ONBOARDING INITIATED & WELCOME EMAIL'}
                </span>
                <h2>{targetEmployeeId ? `Initiate Onboarding · ${empForm.name}` : 'Create Employee & Initiate Onboarding'}</h2>
              </div>
              <button type="button" className="people-icon-btn" onClick={() => setShowInitiateModal(false)}>
                <X size={18} />
              </button>
            </div>

            {wizardStep === 1 && (
              <div className="space-y-4">
                <div className="people-form-grid">
                  <label>Employee Code *
                    <input
                      required
                      disabled={Boolean(targetEmployeeId)}
                      value={empForm.employee_code}
                      onChange={(e) => setEmpForm({ ...empForm, employee_code: e.target.value })}
                    />
                  </label>
                  <label>Full Name *
                    <input
                      required
                      disabled={Boolean(targetEmployeeId)}
                      value={empForm.name}
                      onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                    />
                  </label>
                  <label>Work Email *
                    <input
                      required
                      type="email"
                      name="initiate_employee_email"
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      readOnly={Boolean(targetEmployeeId) || !unlockedEmails.initiate}
                      onFocus={() => {
                        if (!targetEmployeeId) unlockEmail('initiate');
                      }}
                      onPointerDown={() => {
                        if (!targetEmployeeId) unlockEmail('initiate');
                      }}
                      disabled={Boolean(targetEmployeeId)}
                      value={empForm.email}
                      onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                      placeholder="name@worexatechnologies.com"
                    />
                  </label>
                  <label>Phone
                    <input
                      type="tel"
                      value={empForm.phone}
                      onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    />
                  </label>
                  <label>Department
                    <select
                      value={empForm.department}
                      onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })}
                    >
                      {departmentNames.map((d) => <option key={d} value={d}>{d}</option>)}
                      {!departmentNames.includes('Engineering') && <option value="Engineering">Engineering</option>}
                    </select>
                  </label>
                  <label>Designation / Role
                    <input
                      value={empForm.designation}
                      onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })}
                      placeholder="Software Engineer"
                    />
                  </label>
                  <label>Joining Date *
                    <input
                      type="date"
                      required
                      value={empForm.joining_date}
                      onChange={(e) => setEmpForm({ ...empForm, joining_date: e.target.value })}
                    />
                  </label>
                  <label>Reporting Manager
                    <input
                      value={empForm.reporting_manager}
                      onChange={(e) => setEmpForm({ ...empForm, reporting_manager: e.target.value })}
                      placeholder="Manager Name"
                    />
                  </label>
                  <label>Work Mode
                    <select
                      value={empForm.work_mode}
                      onChange={(e) => setEmpForm({ ...empForm, work_mode: e.target.value })}
                    >
                      <option value="office">Office</option>
                      <option value="hybrid">Hybrid</option>
                      <option value="remote">Remote / WFH</option>
                    </select>
                  </label>
                  <label>Employment Type
                    <select
                      value={empForm.employment_type}
                      onChange={(e) => setEmpForm({ ...empForm, employment_type: e.target.value })}
                    >
                      <option value="full_time">Full time</option>
                      <option value="intern">Intern</option>
                      <option value="contract">Contract</option>
                    </select>
                  </label>
                  <label>Probation End Date
                    <input
                      type="date"
                      value={empForm.probation_end_date}
                      onChange={(e) => setEmpForm({ ...empForm, probation_end_date: e.target.value })}
                    />
                  </label>
                  {!targetEmployeeId && (
                    <label>Basic Monthly Salary
                      <input
                        type="number"
                        min="0"
                        value={empForm.basic_salary}
                        onChange={(e) => setEmpForm({ ...empForm, basic_salary: e.target.value })}
                        placeholder="0"
                      />
                    </label>
                  )}
                </div>

                <div className="people-modal-actions border-t border-slate-200 dark:border-slate-800 pt-4">
                  <button type="button" className="people-secondary" onClick={() => setShowInitiateModal(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="people-primary"
                    onClick={() => {
                      if (!empForm.name.trim() || !empForm.email.trim() || !empForm.employee_code.trim() || !empForm.joining_date) {
                        toast('Fill required employee code, name, email, and joining date.', 'error');
                        return;
                      }
                      setWizardStep(2);
                    }}
                  >
                    <span>Next: Configure Form &amp; Docs</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    ESS Onboarding Form Sections
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Object.entries(SECTION_LABELS).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs font-semibold cursor-pointer"
                      >
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={(formConfig.sections as any)[key]}
                          onChange={(e) =>
                            setFormConfig((prev) => ({
                              ...prev,
                              sections: { ...prev.sections, [key]: e.target.checked },
                            }))
                          }
                          className="w-4 h-4 accent-blue-600"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Required Documents Checklist
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {formConfig.requiredDocuments.map((doc) => (
                      <span
                        key={doc}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/20 text-xs font-semibold"
                      >
                        <span>{doc}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setFormConfig((prev) => ({
                              ...prev,
                              requiredDocuments: prev.requiredDocuments.filter((d) => d !== doc),
                            }))
                          }
                          className="hover:text-rose-500 cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={customDocName}
                      onChange={(e) => setCustomDocName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const v = customDocName.trim();
                          if (v && !formConfig.requiredDocuments.includes(v)) {
                            setFormConfig((p) => ({ ...p, requiredDocuments: [...p.requiredDocuments, v] }));
                            setCustomDocName('');
                          }
                        }
                      }}
                      placeholder="Add required document (e.g. Relieving Letter)"
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = customDocName.trim();
                        if (v && !formConfig.requiredDocuments.includes(v)) {
                          setFormConfig((p) => ({ ...p, requiredDocuments: [...p.requiredDocuments, v] }));
                          setCustomDocName('');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                    >
                      <Plus size={13} /> Add
                    </button>
                  </div>
                </div>

                <label className="block text-xs font-semibold space-y-1.5">
                  <span>Onboarding Instructions for Employee</span>
                  <textarea
                    rows={2}
                    value={formConfig.instructions}
                    onChange={(e) => setFormConfig({ ...formConfig, instructions: e.target.value })}
                    placeholder="Optional notes displayed in the ESS Onboarding Portal..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-2.5 text-xs"
                  />
                </label>

                <div className="people-modal-actions border-t border-slate-200 dark:border-slate-800 pt-4">
                  <button type="button" className="people-secondary" onClick={() => setWizardStep(1)}>
                    Back
                  </button>
                  <button type="button" className="people-primary" disabled={initiating} onClick={handleInitiateSubmit}>
                    {initiating ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
                    <span>Initiate Onboarding &amp; Send Welcome Email</span>
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 3 && initiatedResult && (
              <div className="space-y-4">
                <div className={`rounded-xl p-4 border text-xs space-y-1.5 ${
                  initiatedResult.email_sent
                    ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                }`}>
                  <div className="font-bold text-sm flex items-center gap-2">
                    <CheckCircle2 size={16} />
                    <span>
                      {initiatedResult.email_sent
                        ? `Welcome email sent to ${initiatedResult.email}`
                        : 'Onboarding initiated (SMTP email warning)'}
                    </span>
                  </div>
                  {initiatedResult.email_error && <p>{initiatedResult.email_error}</p>}
                  <p>The employee can use the secure link below to set their password and open the ESS Onboarding Portal.</p>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Employee Password Setup Link
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={initiatedResult.setup_url}
                      className="flex-1 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(initiatedResult.setup_url);
                        toast('Setup link copied to clipboard.', 'success');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Copy size={13} /> Copy
                    </button>
                  </div>
                </div>

                <div className="people-modal-actions border-t border-slate-200 dark:border-slate-800 pt-4">
                  <button type="button" className="people-primary" onClick={() => setShowInitiateModal(false)}>
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL 2: HR REVIEW WORKBENCH & ACCEPTANCE DECISION ── */}
      {reviewRecord && (() => {
        const isClosed = reviewRecord.status === 'verified_closed';
        const statusMeta = STATUS_BADGE[reviewRecord.status] || STATUS_BADGE.draft;
        const empTypeLabel =
          String(
            reviewRecord.employment_type || reviewRecord.job_assignment?.employment_type || '',
          ).toLowerCase() === 'intern'
            ? 'INTERN'
            : 'PERMANENT EMPLOYEE';

        const presentAddr =
          [
            reviewRecord.personal_info?.present_address_line_1 ||
              reviewRecord.personal_info?.address_line_1,
            reviewRecord.personal_info?.present_city,
            reviewRecord.personal_info?.present_state,
            reviewRecord.personal_info?.present_postal_code,
          ]
            .filter(Boolean)
            .join(', ') || '—';

        const permanentAddr = reviewRecord.personal_info?.same_as_present
          ? presentAddr
          : [
              reviewRecord.personal_info?.permanent_address_line_1 ||
                reviewRecord.personal_info?.address_line_1,
              reviewRecord.personal_info?.permanent_city,
              reviewRecord.personal_info?.permanent_state,
              reviewRecord.personal_info?.permanent_postal_code,
            ]
              .filter(Boolean)
              .join(', ') || '—';

        const familyMembers = Array.isArray(reviewRecord.family_nomination?.members)
          ? reviewRecord.family_nomination.members
          : [];
        const docItems = Array.isArray(reviewRecord.documents?.items)
          ? reviewRecord.documents.items
          : [];

        const renderSectionCard = (
          sectionKey: 'personal_employment' | 'bank_statutory' | 'family_nomination' | 'documents',
          title: string,
          icon: React.ReactNode,
          placeholder: string,
          content: React.ReactNode,
        ) => {
          const decision = sectionDecisions[sectionKey];
          return (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/30 flex flex-col justify-between min-w-0">
              <div className="min-h-[42px] px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70 rounded-t-xl flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-xs text-slate-800 dark:text-slate-100 min-w-0">
                  {icon}
                  <span className="truncate">{title}</span>
                </div>
                {!isClosed && (
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    {(['approved', 'rejected'] as const).map((dec) => {
                      const active = decision?.status === dec;
                      return (
                        <button
                          key={dec}
                          type="button"
                          onClick={() =>
                            setSectionDecisions((prev) => ({
                              ...prev,
                              [sectionKey]: { ...prev[sectionKey], status: dec },
                            }))
                          }
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold capitalize cursor-pointer border transition-colors ${
                            active
                              ? dec === 'approved'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-rose-600 text-white border-rose-600'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {dec}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-3 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
                {content}
                {!isClosed && decision?.status === 'rejected' && (
                  <input
                    value={decision.remarks}
                    onChange={(e) =>
                      setSectionDecisions((p) => ({
                        ...p,
                        [sectionKey]: { ...p[sectionKey], remarks: e.target.value },
                      }))
                    }
                    placeholder={placeholder}
                    className="w-full h-8 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20 px-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                )}
              </div>
            </section>
          );
        };

        return (
          <div
            className="fixed inset-0 z-[1500] bg-slate-950/60 backdrop-blur-[5px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto lg:overflow-hidden"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setReviewRecord(null);
            }}
          >
            <div className="w-full max-w-[1140px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl text-slate-900 dark:text-slate-100">
              {/* Top Workbench Header */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    HR REVIEW WORKBENCH · {reviewRecord.employee_code} · {empTypeLabel}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white m-0">
                      {reviewRecord.name}
                    </h2>
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.tone}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close HR Review Workbench"
                  className="people-icon-btn shrink-0"
                  onClick={() => setReviewRecord(null)}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Non-scrolling 2x2 Bento Review Grid */}
              <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
                {/* 1. Personal & Employment */}
                {renderSectionCard(
                  'personal_employment',
                  '1. Personal & Employment Information',
                  <Users size={14} className="text-blue-500 shrink-0" />,
                  'Add rejection remarks for Personal & Employment...',
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <ReviewField label="Phone" value={reviewRecord.personal_info?.phone} />
                    <ReviewField
                      label="DOB / Blood"
                      value={
                        reviewRecord.personal_info?.date_of_birth
                          ? `${reviewRecord.personal_info.date_of_birth}${reviewRecord.personal_info?.blood_group ? ` (${reviewRecord.personal_info.blood_group})` : ''}`
                          : reviewRecord.personal_info?.blood_group || '—'
                      }
                    />
                    <ReviewField label="Personal Email" value={reviewRecord.personal_info?.personal_email} />
                    <ReviewField
                      label="Work Email"
                      value={reviewRecord.personal_info?.work_email || reviewRecord.email}
                    />
                    <ReviewField
                      label="Emergency Contact"
                      value={
                        reviewRecord.personal_info?.emergency_contact_name ||
                        reviewRecord.personal_info?.emergency_contact_phone
                          ? `${reviewRecord.personal_info?.emergency_contact_name || '—'} (${reviewRecord.personal_info?.emergency_contact_phone || '—'})`
                          : '—'
                      }
                      className="col-span-2"
                    />
                    <div className="col-span-2 sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <ReviewField label="Present Address" value={presentAddr} />
                      <ReviewField label="Permanent Address" value={permanentAddr} />
                    </div>
                  </div>,
                )}

                {/* 2. Bank & Statutory */}
                {renderSectionCard(
                  'bank_statutory',
                  '2. Bank & Statutory Information',
                  <Landmark size={14} className="text-blue-500 shrink-0" />,
                  'Add rejection remarks for Bank & Statutory...',
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <ReviewField label="Aadhaar Number" value={reviewRecord.bank_statutory?.aadhaar_number} mono />
                    <ReviewField label="PAN Number" value={reviewRecord.bank_statutory?.pan_number} mono />
                    <ReviewField label="Account Holder" value={reviewRecord.bank_statutory?.bank_account_name} />
                    <ReviewField label="Bank Name" value={reviewRecord.bank_statutory?.bank_name} />
                    <ReviewField label="Account Number" value={reviewRecord.bank_statutory?.bank_account} mono />
                    <ReviewField label="IFSC" value={reviewRecord.bank_statutory?.bank_ifsc} mono />
                    <ReviewField label="PF UAN Number" value={reviewRecord.bank_statutory?.uan} mono />
                    <ReviewField label="PF Nominee Name" value={reviewRecord.bank_statutory?.pf_nominee_name} />
                  </div>,
                )}

                {/* 3. Family & Nomination */}
                {renderSectionCard(
                  'family_nomination',
                  '3. Family & Nomination Information',
                  <KeyRound size={14} className="text-blue-500 shrink-0" />,
                  'Add rejection remarks for Family & Nomination...',
                  familyMembers.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {familyMembers.map((m: any, idx: number) => (
                        <div
                          key={m.id || idx}
                          className="rounded-lg bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2 flex items-center justify-between gap-2 min-w-0"
                        >
                          <div className="min-w-0">
                            <strong className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {m.name}
                            </strong>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {m.relationship}
                              {m.phone ? ` · ${m.phone}` : ''}
                            </span>
                          </div>
                          <span className="shrink-0 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/60 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                            {m.is_nominee ? `Nominee · ${m.allocation_percent || '100'}%` : 'Dependent'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-900/50 border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-xs text-slate-400">
                      No family members added yet.
                    </div>
                  ),
                )}

                {/* 4. Documents & Declarations */}
                {renderSectionCard(
                  'documents',
                  '4. Documents & Declarations',
                  <FileText size={14} className="text-blue-500 shrink-0" />,
                  'Add rejection remarks for Documents...',
                  docItems.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {docItems.map((doc: any) => (
                        <div
                          key={doc.id}
                          className="rounded-lg bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2 flex items-center justify-between gap-2 min-w-0"
                        >
                          <div className="min-w-0">
                            <strong className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {doc.doc_type}
                            </strong>
                            <span title={doc.file_name} className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {doc.file_name}
                            </span>
                          </div>
                          {reviewRecord.id && (
                            <a
                              href={onboardingAPI.documentUrl(reviewRecord.id, doc.id)}
                              target="_blank"
                              rel="noreferrer"
                              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            >
                              <ExternalLink size={11} /> View
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-slate-50/80 dark:bg-slate-900/50 border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-xs text-slate-400">
                      No documents uploaded yet.
                    </div>
                  ),
                )}
              </div>

              {/* Footer Remarks & Action Bar */}
              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 rounded-b-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {!isClosed ? (
                  <label className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span className="shrink-0">Overall HR Remarks</span>
                    <input
                      type="text"
                      value={overallRemarks}
                      onChange={(e) => setOverallRemarks(e.target.value)}
                      placeholder="Specify corrections or additional documents (required if rejecting sections)..."
                      className="flex-1 min-w-0 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-normal text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </label>
                ) : (
                  <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 size={15} />
                    <span>Onboarding record verified and closed.</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    onClick={() => setReviewRecord(null)}
                  >
                    Close
                  </button>
                  {!isClosed && (
                    <>
                      <button
                        type="button"
                        disabled={rejecting || approving}
                        onClick={handleRejectWithRemarks}
                        className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                      >
                        {rejecting ? <Loader2 className="spin" size={14} /> : <AlertTriangle size={14} />}
                        <span>Reject Sections &amp; Add Remarks</span>
                      </button>
                      <button
                        type="button"
                        disabled={rejecting || approving}
                        onClick={handleApproveAndClose}
                        className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shadow-xs"
                      >
                        {approving ? <Loader2 className="spin" size={14} /> : <ShieldCheck size={14} />}
                        <span>Approve, Update Employee &amp; Close</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* ── MODAL 3: GENERATE ONBOARDING FORM LINK + SEND TO EMAIL ── */}
      {showLinkModal && (
        <div
          className="people-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowLinkModal(false);
          }}
        >
          <div className="people-modal" style={{ maxWidth: 560 }}>
            <div className="people-modal-head border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <span className="people-eyebrow">ONBOARDING LINK GENERATOR</span>
                <h2>Onboarding Form Link</h2>
              </div>
              <button
                type="button"
                className="people-icon-btn"
                onClick={() => setShowLinkModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            {generatingOpenInvite || generatingLink || !generatedLinkData ? (
              <div className="py-10 flex flex-col items-center justify-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="animate-spin text-blue-600" size={24} />
                <span>Generating secure onboarding form link…</span>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Generated Onboarding Form Link Card */}
                <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                      <CheckCircle2 size={15} className="text-blue-600 dark:text-blue-400" />
                      <span>
                        {generatedLinkData.employee_name
                          ? `Onboarding Form Link Ready for ${generatedLinkData.employee_name}`
                          : 'Self-Service Onboarding Link Generated'}
                      </span>
                    </span>
                    <a
                      href={generatedLinkData.setup_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <ExternalLink size={12} /> Open Form
                    </a>
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed m-0">
                    The employee opens this link to fill their details &amp; upload photos inside the onboarding form, auto-create their Employee ID &amp; Worexa HRMS credentials, and submit for HR review. <strong>Valid for 24 hours</strong> (automatically expires after 24 hours).
                  </p>

                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={generatedLinkData.setup_url}
                      className="flex-1 h-[42px] text-xs font-mono bg-white dark:bg-slate-950 border border-blue-200 dark:border-slate-700 rounded-xl px-3 text-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(generatedLinkData.setup_url);
                        toast('Onboarding form link copied!', 'success');
                      }}
                      className="h-[42px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      <Copy size={13} /> Copy
                    </button>
                  </div>
                </div>

                {/* Ask HR: Send to this dedicated email? */}
                <form
                  onSubmit={handleSendGeneratedLinkToEmail}
                  autoComplete="off"
                  className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Mail size={14} className="text-blue-500" />
                      <span>Send onboarding link to this email?</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 m-0">
                      Enter the dedicated email address of the employee to send them this onboarding form link directly.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex-1">
                      <input
                        type="email"
                        name="invite_recipient_email"
                        autoComplete="off"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        readOnly={!unlockedEmails.recipient}
                        onFocus={() => unlockEmail('recipient')}
                        onPointerDown={() => unlockEmail('recipient')}
                        required
                        value={recipientEmail}
                        onChange={(e) => setRecipientEmail(e.target.value)}
                        placeholder="employee@email.com"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={sendingOpenInviteEmail || sendingLinkEmail}
                      className="h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                    >
                      {sendingOpenInviteEmail || sendingLinkEmail ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Send size={14} />
                      )}
                      <span>Send to This Email</span>
                    </button>
                  </div>

                  {emailDispatchStatus && (
                    <div
                      className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                        emailDispatchStatus.sent
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {emailDispatchStatus.sent
                        ? `✓ Onboarding form link sent to ${emailDispatchStatus.to}`
                        : `Could not send email: ${emailDispatchStatus.error}`}
                    </div>
                  )}
                </form>

                <div className="people-modal-actions border-t border-slate-200 dark:border-slate-800 pt-4">
                  <button
                    type="button"
                    className="people-secondary"
                    onClick={() => setShowLinkModal(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
