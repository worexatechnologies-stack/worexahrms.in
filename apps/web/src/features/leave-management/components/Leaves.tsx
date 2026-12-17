'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  FileText,
  Plus,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react';
import {
  HALF_DAY_SESSION_LABELS,
  LEAVE_TYPE_LABELS,
  type CanonicalLeaveType,
  type HalfDaySession,
} from '@hrms/shared';
import { countLeaveWorkingDays } from '@hrms/shared-utils';
import {
  useCancelLeaveMutation,
  useCreateLeaveMutation,
  useGetLeaveSummaryQuery,
  useGetLeavesQuery,
} from '@/hooks/api';
import { useToast } from '@/App';

const PER_PAGE = 15;

const LEAVE_OPTIONS: Array<{ value: CanonicalLeaveType; label: string }> = [
  { value: 'casual', label: LEAVE_TYPE_LABELS.casual },
  { value: 'sick', label: LEAVE_TYPE_LABELS.sick },
  { value: 'earned', label: LEAVE_TYPE_LABELS.earned },
  { value: 'unpaid', label: LEAVE_TYPE_LABELS.unpaid },
  { value: 'other', label: LEAVE_TYPE_LABELS.other },
];

function formatDaysLabel(days: number): string {
  const n = Number(days) || 0;
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

export default function EmpLeaves() {
  const [showForm, setShowForm] = useState(false);
  const [viewLeave, setViewLeave] = useState<any>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    leave_type: CanonicalLeaveType;
    start_date: string;
    end_date: string;
    is_half_day: boolean;
    half_day_session: HalfDaySession;
    reason: string;
  }>({
    leave_type: 'casual',
    start_date: '',
    end_date: '',
    is_half_day: false,
    half_day_session: 'first_half',
    reason: '',
  });
  const [page, setPage] = useState(1);
  const { toast } = useToast();

  useEffect(() => {
    if (showForm || viewLeave) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [showForm, viewLeave]);

  const {
    data: leavesRes,
    isLoading: loading,
    isFetching,
    refetch: load,
  } = useGetLeavesQuery(
    { page, per_page: PER_PAGE },
    { refetchOnFocus: true, refetchOnReconnect: true },
  );
  const { data: summaryRes, refetch: refetchSummary } = useGetLeaveSummaryQuery(undefined, {
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });
  const [createLeave, { isLoading: submitting }] = useCreateLeaveMutation();
  const [cancelLeave] = useCancelLeaveMutation();

  useEffect(() => {
    const onChanged = () => {
      void load();
      void refetchSummary();
    };
    window.addEventListener('attendance-changed', onChanged);
    return () => window.removeEventListener('attendance-changed', onChanged);
  }, [load, refetchSummary]);

  const d = leavesRes?.data;
  const leaves: any[] = Array.isArray(d?.leaves) ? d.leaves : Array.isArray(d) ? d : [];
  const pagination = d?.pagination || null;

  const summary = summaryRes?.data || {};
  const balances: any[] = Array.isArray(summary.balances) ? summary.balances : [];
  const holidaySet = useMemo(
    () => new Set<string>(Array.isArray(summary.holiday_dates) ? summary.holiday_dates : []),
    [summary.holiday_dates],
  );
  const bypassSaturdayRule = Boolean(summary.bypass_saturday_rule);

  const balanceMap = useMemo(() => {
    const m = new Map<string, any>();
    for (const b of balances) m.set(b.leave_type, b);
    return m;
  }, [balances]);

  const previewCalc = useMemo(() => {
    const start = form.start_date;
    const end = form.is_half_day ? form.start_date : form.end_date;
    if (!start || !end) return { workingDays: 0, calendarDays: 0, validDates: false };
    if (end < start) return { workingDays: 0, calendarDays: 0, validDates: false, inverted: true };
    const { workingDays, calendarDays } = countLeaveWorkingDays(
      start,
      end,
      holidaySet,
      bypassSaturdayRule,
      form.is_half_day,
    );
    return { workingDays, calendarDays, validDates: true, inverted: false };
  }, [form.start_date, form.end_date, form.is_half_day, holidaySet, bypassSaturdayRule]);

  const selectedBalance = balanceMap.get(form.leave_type);
  const insufficientBalance =
    form.leave_type !== 'unpaid' &&
    selectedBalance &&
    !selectedBalance.unlimited &&
    previewCalc.validDates &&
    previewCalc.workingDays > Number(selectedBalance.remaining ?? 0);

  const zeroWorkingDays = previewCalc.validDates && !previewCalc.inverted && previewCalc.workingDays === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveEnd = form.is_half_day ? form.start_date : form.end_date;
    if (!form.start_date || !effectiveEnd || !form.reason.trim()) {
      toast('Please fill in all required fields.', 'error');
      return;
    }
    if (effectiveEnd < form.start_date) {
      toast('End date cannot be before start date.', 'error');
      return;
    }
    if (zeroWorkingDays) {
      toast('Selected dates fall only on weekends or company holidays.', 'error');
      return;
    }
    if (insufficientBalance) {
      toast(
        `Insufficient ${LEAVE_TYPE_LABELS[form.leave_type]} balance. Choose Unpaid / LOP or adjust dates.`,
        'error',
      );
      return;
    }
    try {
      const res = await createLeave({
        leave_type: form.leave_type,
        start_date: form.start_date,
        end_date: effectiveEnd,
        is_half_day: form.is_half_day,
        ...(form.is_half_day ? { half_day_session: form.half_day_session } : {}),
        reason: form.reason.trim(),
      }).unwrap();
      toast(res?.message || 'Leave request submitted.', 'success');
      setShowForm(false);
      setForm({
        leave_type: 'casual',
        start_date: '',
        end_date: '',
        is_half_day: false,
        half_day_session: 'first_half',
        reason: '',
      });
      setPage(1);
    } catch (err: any) {
      const msg = Array.isArray(err?.data?.message)
        ? err.data.message[0]
        : err?.data?.message || err?.message || 'Failed to submit leave request.';
      toast(msg, 'error');
    }
  };

  const handleCancelLeave = async (leaveId: string) => {
    setCancellingId(leaveId);
    try {
      await cancelLeave(leaveId).unwrap();
      toast('Pending leave request cancelled.', 'success');
      if (viewLeave?.id === leaveId) setViewLeave(null);
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Unable to cancel leave request.', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const totalPages = pagination ? Math.ceil(pagination.total / PER_PAGE) : 1;

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
            My Leave Requests
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 mb-0">
            Track annual leave quotas, request full or half-day leave, and monitor approvals.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              void load();
              void refetchSummary();
            }}
            disabled={isFetching}
          >
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowForm(true)}
          >
            <Plus size={15} />
            <span>Apply for Leave</span>
          </button>
        </div>
      </div>

      {/* Leave Balance Cards */}
      {balances.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {balances.map((b) => {
            const pct =
              !b.unlimited && b.quota > 0
                ? Math.min(100, Math.round(((b.used + b.pending) / b.quota) * 100))
                : 0;
            const isLow = !b.unlimited && Number(b.remaining ?? 0) <= 1;
            return (
              <div
                key={b.leave_type}
                className="bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {b.label}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      b.unlimited
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        : isLow
                          ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                          : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    {b.unlimited ? 'LOP' : `${b.remaining} left`}
                  </span>
                </div>

                <div className="flex items-baseline justify-between">
                  <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white tabular-nums">
                    {b.unlimited ? b.used : b.remaining}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {b.unlimited ? 'used (Payroll LOP)' : `of ${b.quota} / yr`}
                  </span>
                </div>

                {!b.unlimited && (
                  <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isLow ? 'bg-rose-500' : 'bg-blue-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                  <span>Used: <strong className="text-slate-700 dark:text-slate-200">{b.used}d</strong></span>
                  <span>Pending: <strong className="text-amber-600 dark:text-amber-400">{b.pending}d</strong></span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Leave History Card */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Leave History
          </span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {pagination ? `${pagination.total} requests` : `${leaves.length} requests`}
          </span>
        </div>

        {loading ? (
          <div className="loading-container"><div className="spinner" /></div>
        ) : leaves.length === 0 ? (
          <div className="table-empty py-12">
            <Calendar size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
            <p>No leave requests yet.</p>
          </div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Working Days</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leaves.map((l) => {
                  const workingDays = Number(l.working_days ?? 0);
                  const calendarDays = Number(l.calendar_days ?? 0);
                  const isPending = l.status === 'pending';
                  return (
                    <tr key={l.id}>
                      <td>
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {l.leave_type_label || LEAVE_TYPE_LABELS[l.leave_type as CanonicalLeaveType] || l.leave_type}
                        </div>
                        {l.is_half_day && (
                          <span className="inline-block mt-0.5 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60">
                            Half Day · {l.half_day_session === 'second_half' ? '2nd Half' : '1st Half'}
                          </span>
                        )}
                      </td>
                      <td className="font-mono text-xs">{l.start_date}</td>
                      <td className="font-mono text-xs">{l.end_date}</td>
                      <td>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatDaysLabel(workingDays)}
                        </span>
                        {!l.is_half_day && calendarDays > workingDays && (
                          <span className="block text-[11px] text-slate-400">
                            {calendarDays} calendar
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="leave-reason-preview">{l.reason}</span>
                      </td>
                      <td>
                        <span className={`status-badge status-${l.status}`}>{l.status}</span>
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="btn btn-icon btn-secondary leave-view-btn"
                            title="View full details"
                            aria-label="View full details"
                            onClick={() => setViewLeave(l)}
                          >
                            <Eye size={14} />
                          </button>
                          {isPending && (
                            <button
                              type="button"
                              className="btn btn-icon btn-danger"
                              title="Cancel pending request"
                              aria-label="Cancel pending request"
                              disabled={cancellingId === l.id}
                              onClick={() => void handleCancelLeave(l.id)}
                            >
                              <Ban size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Pagination */}
            {pagination && totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 20px', borderTop: '1px solid var(--border)', background: 'var(--bg-card)' }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  Page {page} of {totalPages} &nbsp;·&nbsp; {pagination.total} requests
                </span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(1)} disabled={page === 1} aria-label="First page">«</button>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(page - 1)} disabled={page === 1} aria-label="Previous page">
                    <ChevronLeft size={14} />
                  </button>
                  <span style={{ fontSize: 13, padding: '0 8px' }}>{page}</span>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(page + 1)} disabled={page >= totalPages} aria-label="Next page">
                    <ChevronRight size={14} />
                  </button>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(totalPages)} disabled={page >= totalPages} aria-label="Last page">»</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Leave detail modal */}
      {viewLeave && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Leave Request Details"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setViewLeave(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            {/* Header */}
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <FileText size={17} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                    Leave Request Details
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 m-0 leading-snug">
                    {viewLeave.created_at ? `Submitted ${viewLeave.created_at}` : 'Leave summary & approval status'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewLeave(null)}
                aria-label="Close details"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Tag size={12} /> Leave Type
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {viewLeave.leave_type_label || LEAVE_TYPE_LABELS[viewLeave.leave_type as CanonicalLeaveType] || viewLeave.leave_type}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <CheckCircle size={12} /> Status
                  </span>
                  <div className="flex items-center">
                    <span className={`status-badge status-${viewLeave.status}`}>{viewLeave.status}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Calendar size={12} /> Date Range
                  </span>
                  <span className="text-sm font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                    {viewLeave.start_date === viewLeave.end_date
                      ? viewLeave.start_date
                      : `${viewLeave.start_date} → ${viewLeave.end_date}`}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Clock3 size={12} /> Chargeable Days
                  </span>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-slate-900 dark:text-white block">
                      {formatDaysLabel(viewLeave.working_days)}
                    </span>
                    {viewLeave.is_half_day ? (
                      <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold block">
                        {HALF_DAY_SESSION_LABELS[viewLeave.half_day_session as HalfDaySession] || 'First Half (Morning)'}
                      </span>
                    ) : Number(viewLeave.calendar_days ?? 0) > Number(viewLeave.working_days ?? 0) ? (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        {viewLeave.calendar_days} calendar days total
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 space-y-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <FileText size={12} /> Reason
                </span>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words max-h-40 overflow-y-auto m-0">
                  {viewLeave.reason}
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
              <button type="button" className="btn btn-secondary" onClick={() => setViewLeave(null)}>
                Close
              </button>
              {viewLeave.status === 'pending' && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={cancellingId === viewLeave.id}
                  onClick={() => void handleCancelLeave(viewLeave.id)}
                >
                  {cancellingId === viewLeave.id ? 'Cancelling...' : 'Cancel Request'}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Apply form modal */}
      {showForm && typeof document !== 'undefined' && createPortal(
        <div
          style={{ position: 'fixed', inset: 0, top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100vh', background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '20px', boxSizing: 'border-box', overflowY: 'auto' }}
          onClick={() => !submitting && setShowForm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'relative', width: '100%', maxWidth: '540px', background: 'var(--bg-card)', borderRadius: '18px', boxShadow: '0 25px 60px -15px rgba(0,0,0,0.5)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', overflow: 'hidden', maxHeight: 'calc(100vh - 40px)' }}
          >
            <div className="modal-header">
              <h2>Apply for Leave</h2>
              <button className="modal-close" onClick={() => !submitting && setShowForm(false)} aria-label="Close form">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="overflow-y-auto" style={{ padding: '0 24px 20px' }}>
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label" htmlFor="leave-type">Leave Type</label>
                <select
                  className="form-select"
                  id="leave-type"
                  value={form.leave_type}
                  onChange={(e) => setForm({ ...form, leave_type: e.target.value as CanonicalLeaveType })}
                >
                  {LEAVE_OPTIONS.map((opt) => {
                    const bal = balanceMap.get(opt.value);
                    const suffix = bal
                      ? bal.unlimited
                        ? ' (Deducted via LOP)'
                        : ` (${bal.remaining} of ${bal.quota} left)`
                      : '';
                    return (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}{suffix}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Full Day vs Half Day Toggle */}
              <div className="form-group" style={{ marginBottom: 14 }}>
                <span className="form-label block mb-1.5">Leave Duration</span>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { val: false, label: 'Full Day(s)' },
                    { val: true, label: 'Half Day (0.5 day)' },
                  ].map((opt) => (
                    <button
                      key={String(opt.val)}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          is_half_day: opt.val,
                          end_date: opt.val ? prev.start_date : prev.end_date,
                        }))
                      }
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        form.is_half_day === opt.val
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label" htmlFor="start-date">
                    {form.is_half_day ? 'Leave Date' : 'Start Date'}
                  </label>
                  <input
                    type="date"
                    className="form-input"
                    id="start-date"
                    value={form.start_date}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        start_date: val,
                        end_date: prev.is_half_day || !prev.end_date ? val : prev.end_date,
                      }));
                    }}
                    required
                  />
                </div>
                {form.is_half_day ? (
                  <div className="form-group">
                    <label className="form-label" htmlFor="half-session">Half-Day Session</label>
                    <select
                      id="half-session"
                      className="form-select"
                      value={form.half_day_session}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          half_day_session: e.target.value as HalfDaySession,
                        }))
                      }
                    >
                      <option value="first_half">First Half (Morning)</option>
                      <option value="second_half">Second Half (Afternoon)</option>
                    </select>
                  </div>
                ) : (
                  <div className="form-group">
                    <label className="form-label" htmlFor="end-date">End Date</label>
                    <input
                      type="date"
                      className="form-input"
                      id="end-date"
                      min={form.start_date || undefined}
                      value={form.end_date}
                      onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                      required
                    />
                  </div>
                )}
              </div>

              {/* Live Working Days & Balance Preview */}
              {previewCalc.validDates && !previewCalc.inverted && (
                <div
                  className={`mb-3.5 rounded-xl p-3 border text-xs flex items-start gap-2 ${
                    zeroWorkingDays || insufficientBalance
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      : 'bg-blue-50 dark:bg-blue-950/35 border-blue-200/80 dark:border-blue-800/60 text-blue-800 dark:text-blue-200'
                  }`}
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    {zeroWorkingDays ? (
                      <span>
                        Selected dates contain <strong>0 working days</strong> (only Sundays, off-Saturdays, or company holidays).
                      </span>
                    ) : (
                      <>
                        <div>
                          Chargeable duration:{' '}
                          <strong>{formatDaysLabel(previewCalc.workingDays)}</strong>
                          {!form.is_half_day && previewCalc.calendarDays > previewCalc.workingDays && (
                            <span> ({previewCalc.calendarDays} calendar days, excluding weekends &amp; holidays)</span>
                          )}
                        </div>
                        {insufficientBalance && (
                          <div className="font-semibold">
                            Insufficient {LEAVE_TYPE_LABELS[form.leave_type]} balance ({selectedBalance?.remaining ?? 0} days left). Switch to Unpaid / LOP or shorten dates.
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label" htmlFor="leave-reason">Reason</label>
                <textarea
                  className="form-textarea"
                  id="leave-reason"
                  placeholder="Enter reason for leave..."
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  required
                />
              </div>
              <div className="modal-footer" style={{ margin: '18px -24px -20px', padding: '14px 24px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)} disabled={submitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting || zeroWorkingDays || Boolean(insufficientBalance)}
                >
                  {submitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
