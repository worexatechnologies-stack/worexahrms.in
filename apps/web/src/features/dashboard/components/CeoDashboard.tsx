'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import {
  Activity,
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  Clock,
  CreditCard,
  Crown,
  Eye,
  FileText,
  IndianRupee,
  LayoutGrid,
  List,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/App';
import { resolveAvatarUrl } from '@/lib/api/client';
import { useGetCeoDashboardQuery } from '@/hooks/api';
import { useVisibilityPolling } from '@/hooks/useVisibilityPolling';

function formatINR(value?: number | null) {
  const num = Number(value || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDateNice(dateStr?: string | null) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  const day = d.toLocaleDateString('en-GB', { day: '2-digit' });
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  return `${day} ${month}, ${d.getFullYear()}`;
}

function getInitials(name?: string | null) {
  return (
    (name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}

function PersonAvatar({
  person,
  size = 44,
}: {
  person: any;
  size?: number;
}) {
  const src = resolveAvatarUrl(person?.profile_image);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={person?.name || 'User'}
        onError={() => setFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          flexShrink: 0,
        }}
        className="border-2 border-white dark:border-slate-800 shadow-2xs"
      />
    );
  }

  const hue =
    ((person?.name?.charCodeAt(0) || 0) * 23 +
      (person?.name?.charCodeAt(1) || 0) * 7) %
    360;

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background:
          person?.role === 'hr'
            ? 'linear-gradient(135deg, #4f46e5, #7c3aed)'
            : person?.role === 'ceo'
              ? 'linear-gradient(135deg, #d97706, #b45309)'
              : `linear-gradient(135deg, hsl(${hue}, 68%, 48%), hsl(${(hue + 40) % 360}, 74%, 38%))`,
        color: '#fff',
        fontSize: Math.round(size * 0.36),
      }}
      className="flex items-center justify-center font-extrabold shrink-0 border-2 border-white dark:border-slate-800 shadow-2xs select-none"
    >
      {getInitials(person?.name)}
    </div>
  );
}

function RoleTag({ role, label }: { role?: string; label?: string }) {
  if (role === 'ceo') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
        <Crown size={10} /> {label || 'CEO'}
      </span>
    );
  }
  if (role === 'hr') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30">
        <Shield size={10} /> {label || 'HR Admin'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30">
      {label || 'Employee'}
    </span>
  );
}

function AttendancePill({ person }: { person: any }) {
  if (person?.role === 'hr' || person?.role === 'ceo') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
        Admin Account
      </span>
    );
  }
  const att = person?.today_attendance;
  if (!att) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800/80 dark:text-slate-400 dark:border-slate-700">
        Not Checked In
      </span>
    );
  }
  const st = String(att.status || '').toLowerCase();
  if (st === 'absent') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
        Absent
      </span>
    );
  }
  if (st === 'late') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
        Late {att.check_in ? `(${att.check_in})` : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
      {att.work_mode === 'wfh' ? 'WFH' : 'Present'}
      {att.check_in ? ` · ${att.check_in}` : ''}
    </span>
  );
}

function DetailRow({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 text-xs">
      <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">{label}</span>
      <span className="text-slate-900 dark:text-slate-100 font-semibold text-right break-words min-w-0">
        {value ?? '—'}
      </span>
    </div>
  );
}

function CeoPersonDetailModal({
  person,
  onClose,
}: {
  person: any;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  if (!person) return null;

  const isMgmt = person.role === 'hr' || person.role === 'ceo';
  const personal = person.personal_profile || {};
  const emergency = person.emergency_contact || {};
  const empDetails = person.employment_details || {};
  const comp = person.compensation_details || {};
  const addressParts = [
    personal.address_line_1,
    personal.address_line_2,
    personal.city,
    personal.state,
    personal.postal_code,
    personal.country,
  ]
    .filter(Boolean)
    .join(', ');

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-sm">
          <div className="flex items-center gap-3.5 min-w-0">
            <PersonAvatar person={person} size={52} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white m-0 truncate">
                  {person.name}
                </h2>
                <RoleTag role={person.role} label={person.role_label} />
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                    person.status === 'active'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                  }`}
                >
                  {person.status || 'active'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5 truncate">
                {person.designation || 'Team Member'} · {person.department || 'General'} · #{person.employee_code || '—'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details modal"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-5">
          {/* Quick Top Grid: Contact + Work Identity */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 m-0 mb-2.5 flex items-center gap-1.5">
                <Mail size={13} className="text-blue-600" /> Contact &amp; Identity
              </h3>
              <DetailRow label="Work Email" value={person.email} />
              <DetailRow label="Phone" value={person.phone || '—'} />
              <DetailRow label="Employee Code" value={person.employee_code || '—'} />
              <DetailRow label="Role" value={person.role_label} />
              {!isMgmt && <DetailRow label="Personal Email" value={personal.personal_email || '—'} />}
              {!isMgmt && <DetailRow label="Date of Birth" value={formatDateNice(person.date_of_birth)} />}
              {!isMgmt && <DetailRow label="Address" value={addressParts || '—'} />}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 m-0 mb-2.5 flex items-center gap-1.5">
                <Briefcase size={13} className="text-blue-600" /> Organization &amp; Role
              </h3>
              <DetailRow label="Department" value={person.department || '—'} />
              <DetailRow label="Designation" value={person.designation || '—'} />
              <DetailRow label="Branch" value={person.branch || 'Head Office'} />
              <DetailRow label="Joining Date" value={formatDateNice(person.joining_date)} />
              <DetailRow
                label="Reporting Manager"
                value={empDetails.manager_name || person.reporting_manager || '—'}
              />
              {!isMgmt && (
                <>
                  <DetailRow
                    label="Employment Type"
                    value={String(person.employment_type || 'full_time').replace('_', ' ').toUpperCase()}
                  />
                  <DetailRow label="Work Mode / Shift" value={empDetails.work_mode || person.shift || '—'} />
                  <DetailRow
                    label="Onboarding"
                    value={String(person.onboarding_status || 'not_started').replace('_', ' ').toUpperCase()}
                  />
                </>
              )}
            </div>
          </div>

          {!isMgmt ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Attendance & Hours */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/30 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 m-0 mb-2.5 flex items-center gap-1.5">
                  <Clock size={13} className="text-emerald-600" /> Live Attendance &amp; Month Summary
                </h3>
                <DetailRow label="Today Status" value={<AttendancePill person={person} />} />
                <DetailRow label="Check-In" value={person.today_attendance?.check_in || '—'} />
                <DetailRow label="Check-Out" value={person.today_attendance?.check_out || '—'} />
                <DetailRow label="Today Hours" value={`${person.today_attendance?.total_hours ?? 0} hrs`} />
                <DetailRow label="Month Present Days" value={person.month_stats?.present_days ?? 0} />
                <DetailRow label="Month Late Days" value={person.month_stats?.late_days ?? 0} />
                <DetailRow label="Month Total Hours" value={`${person.month_stats?.total_hours ?? 0} hrs`} />
              </div>

              {/* Compensation & Payroll */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/30 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 m-0 mb-2.5 flex items-center gap-1.5">
                  <CreditCard size={13} className="text-blue-600" /> Compensation &amp; Statutory
                </h3>
                <DetailRow label="Basic Salary" value={formatINR(person.basic_salary)} />
                <DetailRow
                  label="Latest Net Payroll"
                  value={
                    person.latest_payroll
                      ? `${formatINR(person.latest_payroll.net_salary)} (${person.latest_payroll.month}/${person.latest_payroll.year} · ${person.latest_payroll.status})`
                      : 'No payroll generated yet'
                  }
                />
                <DetailRow label="Bank / Account" value={comp.bank_account || '—'} />
                <DetailRow label="PAN" value={comp.pan_number || '—'} />
                <DetailRow label="UAN" value={comp.uan || '—'} />
                <DetailRow
                  label="Emergency Contact"
                  value={
                    emergency.name
                      ? `${emergency.name}${emergency.relationship ? ` (${emergency.relationship})` : ''}${emergency.phone ? ` · ${emergency.phone}` : ''}`
                      : '—'
                  }
                />
              </div>
            </div>
          ) : (
            /* HR / Leadership Audit & Activity Summary */
            <div className="rounded-xl border border-violet-200/80 dark:border-violet-900/50 bg-violet-50/40 dark:bg-violet-950/20 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300 m-0 mb-2.5 flex items-center gap-1.5">
                <Activity size={13} /> Management Account &amp; Recent System Activity ({person.actions_count || 0})
              </h3>
              {(person.recent_actions || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 m-0">
                  No recent audit actions logged for this account.
                </p>
              ) : (
                <div className="divide-y divide-violet-200/50 dark:divide-violet-900/40">
                  {person.recent_actions.map((act: any) => (
                    <div key={act.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {act.action} <span className="text-slate-500 font-normal">({act.entity_type})</span>
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">{act.created_at}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Recent Leaves & WFH for Employees */}
          {!isMgmt && ((person.recent_leaves || []).length > 0 || (person.recent_wfh || []).length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 m-0 mb-2">
                  Recent Leave Requests
                </h3>
                {(person.recent_leaves || []).length === 0 ? (
                  <p className="text-xs text-slate-400 m-0">No leave history.</p>
                ) : (
                  <div className="space-y-1.5">
                    {person.recent_leaves.map((l: any) => (
                      <div key={l.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {l.leave_type} ({l.start_date} → {l.end_date})
                        </span>
                        <span className="uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {l.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 m-0 mb-2">
                  Recent WFH Requests
                </h3>
                {(person.recent_wfh || []).length === 0 ? (
                  <p className="text-xs text-slate-400 m-0">No WFH history.</p>
                ) : (
                  <div className="space-y-1.5">
                    {person.recent_wfh.map((w: any) => (
                      <div key={w.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {w.start_date} → {w.end_date}
                        </span>
                        <span className="uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {w.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function CeoDashboard() {
  const { user } = useAuth();
  const pollMs = useVisibilityPolling(15000, 60000);
  const { data: res, isFetching, refetch } = useGetCeoDashboardQuery('day', {
    pollingInterval: pollMs,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => {
    const onAttendanceChanged = () => {
      refetch();
    };
    window.addEventListener('attendance-changed', onAttendanceChanged);
    return () => window.removeEventListener('attendance-changed', onAttendanceChanged);
  }, [refetch]);

  const payload = res?.data ?? {};
  const summary = payload.ceo_summary ?? {};
  const allPeople: any[] = useMemo(() => payload.all_people ?? [], [payload.all_people]);
  const hrAndLeadership: any[] = useMemo(() => payload.hr_and_leadership ?? [], [payload.hr_and_leadership]);
  const deptSummary: any[] = useMemo(() => payload.department_summary ?? [], [payload.department_summary]);
  const recentAuditLogs: any[] = useMemo(() => payload.recent_audit_logs ?? [], [payload.recent_audit_logs]);

  const [roleTab, setRoleTab] = useState<'all' | 'hr' | 'employee' | 'present'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [selectedPerson, setSelectedPerson] = useState<any>(null);

  const departmentsList = useMemo(() => {
    const names = new Set<string>();
    allPeople.forEach((p) => {
      if (p.department) names.add(p.department);
    });
    return Array.from(names).sort();
  }, [allPeople]);

  const filteredPeople = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPeople.filter((p) => {
      if (roleTab === 'hr' && p.role !== 'hr' && p.role !== 'ceo') return false;
      if (roleTab === 'employee' && p.role !== 'employee') return false;
      if (roleTab === 'present' && (!p.today_attendance || p.today_attendance.status === 'absent')) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (deptFilter !== 'all' && p.department !== deptFilter) return false;
      if (!q) return true;
      return [
        p.name,
        p.email,
        p.employee_code,
        p.department,
        p.designation,
        p.phone,
        p.role_label,
        p.branch,
        p.status,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [allPeople, roleTab, statusFilter, deptFilter, search]);

  const presentRate =
    summary.active_employees > 0
      ? Math.round((Number(summary.present_today || 0) / Number(summary.active_employees)) * 100)
      : 0;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* ── CEO Quick Action Tags ── */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors shadow-2xs"
        >
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
          Refresh Live Data
        </button>
        <Link
          href="/employees"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors shadow-2xs"
        >
          <Users size={14} className="text-blue-600" /> Employee Directory
        </Link>
        <Link
          href="/attendance"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white transition-colors shadow-2xs"
        >
          <Clock size={14} /> Attendance Hub
        </Link>
      </div>

      {/* ── Executive KPI Grid ── */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            title: 'Total Personnel',
            value: summary.total_people ?? allPeople.length,
            sub: `${summary.total_employees ?? 0} Staff · ${summary.total_hr_and_leadership ?? 0} HR & CEO`,
            Icon: Users,
            tone: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15 dark:text-blue-300',
          },
          {
            title: 'Present Today',
            value: summary.present_today ?? 0,
            sub: `${presentRate}% of active workforce`,
            Icon: UserCheck,
            tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300',
          },
          {
            title: 'Departments / Units',
            value: summary.departments_count ?? deptSummary.length,
            sub: `${summary.active_employees ?? 0} active staff across units`,
            Icon: Building2,
            tone: 'text-violet-600 bg-violet-50 dark:bg-violet-500/15 dark:text-violet-300',
          },
          {
            title: 'Pending Approvals',
            value: summary.pending_approvals ?? 0,
            sub: 'Leaves, WFH, breaks & late check-ins',
            Icon: FileText,
            tone: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-300',
          },
          {
            title: 'Monthly Payroll Est.',
            value: formatINR(summary.monthly_payroll_total ?? 0),
            sub: `Base: ${formatINR(summary.monthly_basic_payroll ?? 0)}`,
            Icon: IndianRupee,
            tone: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-500/15 dark:text-cyan-300',
          },
        ].map(({ title, value, sub, Icon, tone }) => (
          <div
            key={title}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 shadow-2xs flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</span>
              <span className={`w-9 h-9 rounded-xl inline-flex items-center justify-center ${tone}`}>
                <Icon size={17} />
              </span>
            </div>
            <div>
              <div className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {value}
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                {sub}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* ── HR & Executive Leadership Roster ── */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
              <Shield size={16} className="text-violet-600" /> HR &amp; Executive Leadership ({hrAndLeadership.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5">
              Direct visibility into HR administrators and leadership accounts — click any card to inspect profile and recent system actions.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {hrAndLeadership.map((leader) => (
            <div
              key={leader.id}
              onClick={() => setSelectedPerson(leader)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedPerson(leader);
                }
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 hover:border-violet-400 dark:hover:border-violet-600 p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <PersonAvatar person={leader} size={46} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {leader.name}
                    </span>
                    <RoleTag role={leader.role} label={leader.role_label} />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {leader.designation} · {leader.department}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {leader.email}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <Eye size={12} /> Details
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Complete Everyone Roster (HR + Leadership + All Employees) ── */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white m-0">
              Complete Organization Roster (HR &amp; All Employees)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5">
              Showing {filteredPeople.length} of {allPeople.length} total accounts across Worexa. Click any person to inspect full details.
            </p>
          </div>

          {/* Role Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'all', label: `All (${allPeople.length})` },
              { key: 'hr', label: `HR & CEO (${hrAndLeadership.length})` },
              { key: 'employee', label: `Employees (${summary.total_employees ?? 0})` },
              { key: 'present', label: `Checked In Today (${summary.present_today ?? 0})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setRoleTab(t.key as any)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  roleTab === t.key
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search & Secondary Filters */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && search) setSearch('');
                }}
                placeholder="Search any employee or HR by name, email, ID, department, role..."
                className="w-full h-10 pl-9 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear people search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="all">All Departments</option>
              {departmentsList.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Table View"
              className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <List size={14} /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Card View"
              className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <LayoutGrid size={14} /> Cards
            </button>
          </div>
        </div>

        {filteredPeople.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center text-xs text-slate-500">
            No people match your active filters.
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-3.5 font-bold">Person</th>
                  <th className="py-3 px-3 font-bold">Role</th>
                  <th className="py-3 px-3 font-bold">Department &amp; Designation</th>
                  <th className="py-3 px-3 font-bold">Contact</th>
                  <th className="py-3 px-3 font-bold">Today Presence</th>
                  <th className="py-3 px-3 font-bold">Salary / Net</th>
                  <th className="py-3 px-3.5 font-bold text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredPeople.map((person) => (
                  <tr
                    key={`${person.account_type}-${person.id}`}
                    onClick={() => setSelectedPerson(person)}
                    className="hover:bg-blue-50/40 dark:hover:bg-slate-900/50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-3.5">
                      <div className="flex items-center gap-2.5 min-w-[180px]">
                        <PersonAvatar person={person} size={36} />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">
                            {person.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            #{person.employee_code || '—'} ·{' '}
                            <span className={person.status === 'active' ? 'text-emerald-600' : 'text-slate-400'}>
                              {person.status}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <RoleTag role={person.role} label={person.role_label} />
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {person.department || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {person.designation || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-slate-700 dark:text-slate-300">{person.email}</div>
                      <div className="text-[11px] text-slate-500">{person.phone || '—'}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <AttendancePill person={person} />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap font-semibold text-slate-800 dark:text-slate-200">
                      {person.role === 'employee'
                        ? formatINR(person.latest_payroll?.net_salary ?? person.basic_salary)
                        : 'Executive / Admin'}
                    </td>
                    <td className="py-3 px-3.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPerson(person);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Eye size={12} /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredPeople.map((person) => (
              <article
                key={`${person.account_type}-${person.id}`}
                onClick={() => setSelectedPerson(person)}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 hover:border-blue-400 dark:hover:border-blue-600 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-semibold text-slate-500">
                    #{person.employee_code || '—'}
                  </span>
                  <RoleTag role={person.role} label={person.role_label} />
                </div>

                <div className="flex flex-col items-center text-center">
                  <PersonAvatar person={person} size={60} />
                  <h3 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white truncate w-full m-0">
                    {person.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate w-full m-0 mt-0.5">
                    {person.designation || 'Team Member'}
                  </p>
                  <div className="mt-2">
                    <AttendancePill person={person} />
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2 space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 truncate">
                    <Mail size={12} className="text-slate-400 shrink-0" />
                    <span className="truncate">{person.email}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 truncate">
                    <Phone size={12} className="text-slate-400 shrink-0" />
                    <span>{person.phone || 'Not provided'}</span>
                  </div>
                </div>

                <div className="rounded-xl bg-blue-50/75 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 px-3 py-2 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Department</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {person.department || '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      {person.role === 'employee' ? 'Compensation' : 'Activity'}
                    </span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {person.role === 'employee'
                        ? formatINR(person.latest_payroll?.net_salary ?? person.basic_salary)
                        : `${person.actions_count || 0} logged actions`}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* ── Bottom Intelligence Grid: Department Overview + Recent Organization Audit ── */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 shadow-2xs">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white m-0 mb-3 flex items-center gap-2">
            <Building2 size={15} className="text-blue-600" /> Department Headcount Breakdown
          </h2>
          <div className="space-y-2.5">
            {deptSummary.length === 0 ? (
              <p className="text-xs text-slate-400 m-0">No department metrics available.</p>
            ) : (
              deptSummary.map((dept: any) => (
                <div key={dept.id || dept.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{dept.name}</span>
                    <span className="font-bold text-slate-600 dark:text-slate-300">
                      {dept.count} staff ({dept.percentage ?? 0}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(4, Number(dept.percentage || 0)))}%`,
                        background: dept.color || '#2563eb',
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
              <Activity size={15} className="text-violet-600" /> Recent HR &amp; Organization Activity
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[300px] overflow-y-auto">
            {recentAuditLogs.length === 0 ? (
              <p className="text-xs text-slate-400 m-0">No recent audit logs recorded.</p>
            ) : (
              recentAuditLogs.map((log: any) => (
                <div key={log.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {log.actor_name}{' '}
                      <span className="text-[10px] font-bold uppercase text-violet-600 dark:text-violet-300">
                        ({log.actor_role})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {log.action} · {log.entity_type}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">{log.created_at}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {selectedPerson && (
        <CeoPersonDetailModal
          person={selectedPerson}
          onClose={() => setSelectedPerson(null)}
        />
      )}
    </div>
  );
}
