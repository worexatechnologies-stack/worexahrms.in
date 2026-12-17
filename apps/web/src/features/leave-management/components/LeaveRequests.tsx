'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Settings,
  X,
  XCircle,
} from 'lucide-react';
import {
  HALF_DAY_SESSION_LABELS,
  LEAVE_TYPE_LABELS,
  type CanonicalLeaveType,
  type HalfDaySession,
} from '@hrms/shared';
import {
  useDecideLeaveMutation,
  useGetLeavePolicyQuery,
  useGetLeavesQuery,
  useUpdateLeavePolicyMutation,
} from '@/hooks/api';
import { useAuth, useToast } from '@/App';

const PER_PAGE = 20;

function formatDaysLabel(days: number): string {
  const n = Number(days) || 0;
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

export default function HrLeaves() {
  const { user } = useAuth();
  const isHr = user?.role === 'hr';
  const [selectedLeave, setSelectedLeave] = useState<any>(null);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [page, setPage] = useState(1);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyForm, setPolicyForm] = useState({ casual: 12, sick: 8, earned: 15, other: 5 });
  const { toast } = useToast();

  const {
    data: leavesRes,
    isFetching: loading,
    refetch: load,
  } = useGetLeavesQuery(
    {
      page,
      per_page: PER_PAGE,
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
    },
    { pollingInterval: 30000, refetchOnFocus: true, refetchOnReconnect: true },
  );

  const { data: pendingRes, refetch: refetchPending } = useGetLeavesQuery(
    { page: 1, per_page: 1, status: 'pending' },
    { pollingInterval: 30000, refetchOnFocus: true, refetchOnReconnect: true },
  );

  const { data: policyRes, refetch: refetchPolicy } = useGetLeavePolicyQuery(undefined, {
    skip: !isHr,
  });

  const [decideLeave] = useDecideLeaveMutation();
  const [updatePolicy, { isLoading: savingPolicy }] = useUpdateLeavePolicyMutation();

  useEffect(() => {
    const onChanged = () => {
      void load();
      void refetchPending();
    };
    window.addEventListener('attendance-changed', onChanged);
    return () => window.removeEventListener('attendance-changed', onChanged);
  }, [load, refetchPending]);

  useEffect(() => {
    const p = policyRes?.data;
    if (p && !showPolicyModal) {
      setPolicyForm({
        casual: Number(p.casual ?? 12),
        sick: Number(p.sick ?? 8),
        earned: Number(p.earned ?? 15),
        other: Number(p.other ?? 5),
      });
    }
  }, [policyRes?.data, showPolicyModal]);

  const d = leavesRes?.data;
  const leaves: any[] = Array.isArray(d?.leaves) ? d.leaves : Array.isArray(d) ? d : [];
  const pagination = d?.pagination || null;
  const pendingCount = pendingRes?.data?.pagination?.total ?? 0;

  const updateStatus = async (id: string, status: 'approved' | 'rejected') => {
    setDecidingId(id);
    try {
      await decideLeave({ id, status }).unwrap();
      toast(`Leave ${status}.`, 'success');
      if (selectedLeave?.id === id) setSelectedLeave(null);
      window.dispatchEvent(new Event('attendance-changed'));
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Failed to update leave request.', 'error');
    } finally {
      setDecidingId(null);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updatePolicy({
        casual: Math.max(0, Math.min(365, Number(policyForm.casual) || 0)),
        sick: Math.max(0, Math.min(365, Number(policyForm.sick) || 0)),
        earned: Math.max(0, Math.min(365, Number(policyForm.earned) || 0)),
        other: Math.max(0, Math.min(365, Number(policyForm.other) || 0)),
      }).unwrap();
      toast('Annual leave quotas updated.', 'success');
      setShowPolicyModal(false);
      void refetchPolicy();
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Failed to update leave policy.', 'error');
    }
  };

  const totalRecords = pagination?.total ?? leaves.length;
  const totalPages = pagination ? Math.ceil(pagination.total / PER_PAGE) : 1;

  useEffect(() => {
    if (selectedLeave || showPolicyModal) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedLeave, showPolicyModal]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Leave Management</h1>
          <p>Review and manage employee leave requests with live auto-refresh.</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {isHr && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowPolicyModal(true)}
            >
              <Settings size={15} /> Leave Quotas
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              void load();
              void refetchPending();
            }}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="filter-bar flex flex-wrap gap-2 mb-5">
        {['pending', 'approved', 'rejected', 'cancelled', 'all'].map((s) => (
          <button
            key={s}
            type="button"
            className={`btn btn-sm ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              setStatusFilter(s);
              setPage(1);
            }}
            style={{ textTransform: 'capitalize' }}
          >
            {s}
            {s === 'pending' && pendingCount > 0 && (
              <span style={{ marginLeft: 6, background: '#ef4444', color: '#fff', borderRadius: '999px', padding: '1px 6px', fontSize: 11 }}>
                {pendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="card">
        {loading && leaves.length === 0 ? (
          <div className="loading"><div className="spinner" />Loading leave requests...</div>
        ) : leaves.length === 0 ? (
          <div className="empty-state">No {statusFilter !== 'all' ? statusFilter : ''} leave requests found.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee ID</th>
                  <th>Name</th>
                  <th>Branch</th>
                  <th>Type</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Working Days</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leaves.map((l) => {
                  const workingDays = Number(l.working_days ?? 0);
                  const calendarDays = Number(l.calendar_days ?? 0);
                  return (
                    <tr key={l.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedLeave(l)}>
                      <td><code>{l.employee_code}</code></td>
                      <td><b>{l.employee_name}</b></td>
                      <td>{l.branch || '-'}</td>
                      <td>
                        <div className="font-medium">
                          {l.leave_type_label || LEAVE_TYPE_LABELS[l.leave_type as CanonicalLeaveType] || l.leave_type}
                        </div>
                        {l.is_half_day && (
                          <span className="inline-block mt-0.5 text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                            Half Day · {l.half_day_session === 'second_half' ? '2nd Half' : '1st Half'}
                          </span>
                        )}
                      </td>
                      <td>{l.start_date}</td>
                      <td>{l.end_date}</td>
                      <td>
                        <strong>{formatDaysLabel(workingDays)}</strong>
                        {!l.is_half_day && calendarDays > workingDays && (
                          <span className="block text-[11px] text-slate-400">{calendarDays} cal</span>
                        )}
                      </td>
                      <td><span className={`status-badge status-${l.status}`}>{l.status}</span></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {l.status === 'pending' ? (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-success btn-icon"
                              disabled={decidingId === l.id}
                              onClick={() => void updateStatus(l.id, 'approved')}
                              title="Approve"
                            >
                              <CheckCircle size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger btn-icon"
                              disabled={decidingId === l.id}
                              onClick={() => void updateStatus(l.id, 'rejected')}
                              title="Reject"
                            >
                              <XCircle size={14} />
                            </button>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Decided</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="pagination" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Page {page} of {totalPages} ({totalRecords} records)
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(1)} disabled={page <= 1} aria-label="First page">«</button>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft size={14} /></button>
                  <span style={{ padding: '4px 10px', fontSize: 13, display: 'flex', alignItems: 'center' }}>{page}</span>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages} aria-label="Next page"><ChevronRight size={14} /></button>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(totalPages)} disabled={page >= totalPages} aria-label="Last page">»</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Detail modal */}
      {selectedLeave && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Leave Request Details"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setSelectedLeave(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            {/* Header */}
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                  Leave Request Details
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 m-0 leading-snug">
                  {selectedLeave.created_at ? `Submitted ${selectedLeave.created_at}` : 'Employee leave application'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLeave(null)}
                aria-label="Close details"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Employee
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {selectedLeave.employee_name}
                    {selectedLeave.employee_code ? ` (${selectedLeave.employee_code})` : ''}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Branch
                  </span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {selectedLeave.branch || '—'}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Leave Type
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {selectedLeave.leave_type_label || LEAVE_TYPE_LABELS[selectedLeave.leave_type as CanonicalLeaveType] || selectedLeave.leave_type}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Status
                  </span>
                  <div className="flex items-center">
                    <span className={`status-badge status-${selectedLeave.status}`}>{selectedLeave.status}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Date Range
                  </span>
                  <span className="text-sm font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                    {selectedLeave.start_date === selectedLeave.end_date
                      ? selectedLeave.start_date
                      : `${selectedLeave.start_date} → ${selectedLeave.end_date}`}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Chargeable Days
                  </span>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-slate-900 dark:text-white block">
                      {formatDaysLabel(selectedLeave.working_days)}
                    </span>
                    {selectedLeave.is_half_day ? (
                      <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold block">
                        {HALF_DAY_SESSION_LABELS[selectedLeave.half_day_session as HalfDaySession] || 'First Half'}
                      </span>
                    ) : Number(selectedLeave.calendar_days ?? 0) > Number(selectedLeave.working_days ?? 0) ? (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        {selectedLeave.calendar_days} calendar days total
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 space-y-2">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Reason
                </span>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words max-h-40 overflow-y-auto m-0">
                  {selectedLeave.reason}
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedLeave(null)}>
                Close
              </button>
              {selectedLeave.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className="btn btn-success"
                    disabled={decidingId === selectedLeave.id}
                    onClick={() => void updateStatus(selectedLeave.id, 'approved')}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={decidingId === selectedLeave.id}
                    onClick={() => void updateStatus(selectedLeave.id, 'rejected')}
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* HR Annual Leave Quotas Modal */}
      {isHr && showPolicyModal && typeof document !== 'undefined' && createPortal(
        <div
          style={{ position: 'fixed', inset: 0, top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100vh', background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '20px', boxSizing: 'border-box', overflowY: 'auto' }}
          onClick={() => !savingPolicy && setShowPolicyModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'relative', width: '100%', maxWidth: '460px', background: 'var(--bg-card)', borderRadius: '18px', boxShadow: '0 25px 60px -15px rgba(0,0,0,0.5)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          >
            <div className="modal-header">
              <h2>Annual Leave Quotas</h2>
              <button className="modal-close" onClick={() => !savingPolicy && setShowPolicyModal(false)} aria-label="Close quotas">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSavePolicy} style={{ padding: '0 24px 20px' }}>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Set annual paid leave days per employee. Unpaid / LOP leave has no quota cap and is deducted in Payroll.
              </p>
              <div className="grid grid-cols-2 gap-3 mb-4">
                {(
                  [
                    ['casual', 'Casual Leave'],
                    ['sick', 'Sick Leave'],
                    ['earned', 'Earned Leave'],
                    ['other', 'Other Leave'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="form-group">
                    <label className="form-label" htmlFor={`quota-${key}`}>{label} (days/yr)</label>
                    <input
                      id={`quota-${key}`}
                      type="number"
                      min={0}
                      max={365}
                      className="form-input"
                      value={policyForm[key]}
                      onChange={(e) =>
                        setPolicyForm((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                      }
                      required
                    />
                  </div>
                ))}
              </div>
              <div className="modal-footer" style={{ margin: '18px -24px -20px', padding: '14px 24px', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowPolicyModal(false)} disabled={savingPolicy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingPolicy}>
                  {savingPolicy ? 'Saving...' : 'Save Quotas'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
