'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCheck,
  Clock3,
  Coffee,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import api from '@/lib/api/client';
import {
  useDecideBreakMutation,
  useDecideLateCheckinMutation,
  useDecideLeaveMutation,
} from '@/hooks/api';
import { useToast } from '@/App';
import ConfirmModal from '@/components/ui/ConfirmModal';

export type DirectoryQueueKey = 'leave' | 'late' | 'break';

interface DirectoryApprovalQueuesPanelProps {
  activeQueue: DirectoryQueueKey | null;
  onChangeQueue: (queue: DirectoryQueueKey | null) => void;
  pendingLeaves: any[];
  pendingLates: any[];
  pendingBreaks: any[];
  isFetchingDashboard: boolean;
  onRefresh: () => Promise<any> | void;
}

const LEAVE_LABELS: Record<string, string> = {
  casual: 'Casual Leave',
  sick: 'Sick Leave',
  earned: 'Annual / Earned Leave',
  unpaid: 'Unpaid / LOP Leave',
  lop: 'Loss of Pay (LOP)',
  other: 'Other Leave',
};

function formatLeaveType(raw?: string): string {
  if (!raw) return 'Leave Request';
  const key = String(raw).toLowerCase();
  return (
    LEAVE_LABELS[key] ||
    key
      .split('_')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ')
  );
}

function formatBreakType(item: any): string {
  const t = String(item?.type || item?.request_type || item?.break_type || '').toLowerCase();
  if (t === 'early_checkout') return 'Early Check-Out';
  if (t === 'checkout_undo') return 'Check-Out Undo';
  if (t === 'late_return') return 'Late Break Return';
  if (t === 'meeting') return 'Client / Tech Meeting';
  if (t === 'lunch_break' || t === 'lunch') return 'Lunch Break';
  if (t === 'evening_break' || t === 'evening') return 'Evening Break';
  if (t === 'overtime') return 'Overtime Request';
  if (t === 'break' || t === 'manual') return 'Extended Break';
  return t ? t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Break / Overtime';
}

function formatShortDate(raw?: string): string {
  if (!raw) return '—';
  const parsed = new Date(`${String(raw).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function initialsOf(name?: string): string {
  if (!name) return 'EM';
  return name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function DirectoryApprovalQueuesPanel({
  activeQueue,
  onChangeQueue,
  pendingLeaves,
  pendingLates,
  pendingBreaks,
  isFetchingDashboard,
  onRefresh,
}: DirectoryApprovalQueuesPanelProps) {
  const { toast } = useToast();
  const [decideLeave] = useDecideLeaveMutation();
  const [decideLate] = useDecideLateCheckinMutation();
  const [decideBreak] = useDecideBreakMutation();

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [queueError, setQueueError] = useState('');
  const [queueSearch, setQueueSearch] = useState('');
  const [confirmApproveAll, setConfirmApproveAll] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const queueConfigs: Array<{
    key: DirectoryQueueKey;
    label: string;
    subtitle: string;
    items: any[];
    manageHref: string;
    manageLabel: string;
    Icon: React.ComponentType<{ size?: number }>;
  }> = [
    {
      key: 'leave',
      label: 'Leave Requests Queue',
      subtitle: 'Approve or decline pending casual, sick, earned, and unpaid leave requests.',
      items: pendingLeaves,
      manageHref: '/leaves',
      manageLabel: 'Open Leaves Portal',
      Icon: CalendarDays,
    },
    {
      key: 'late',
      label: 'Late Check-in Queue',
      subtitle: 'Review today’s late arrival explanations and approve or reject attendance waivers.',
      items: pendingLates,
      manageHref: '/attendance',
      manageLabel: 'Open Attendance Hub',
      Icon: Clock3,
    },
    {
      key: 'break',
      label: 'Break & Overtime Queue',
      subtitle: 'Approve or reject extended break, overtime, meeting, and check-out undo requests.',
      items: pendingBreaks,
      manageHref: '/attendance',
      manageLabel: 'Open Attendance Hub',
      Icon: Coffee,
    },
  ];

  const activeConfig = useMemo(
    () => queueConfigs.find((q) => q.key === activeQueue) || null,
    [activeQueue, pendingLeaves, pendingLates, pendingBreaks],
  );

  const filteredItems = useMemo(() => {
    if (!activeConfig) return [];
    const q = queueSearch.trim().toLowerCase();
    if (!q) return activeConfig.items;
    return activeConfig.items.filter((item) =>
      [
        item.employee_name,
        item.employee_code,
        item.type,
        item.reason,
        item.message,
        item.designation,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q)),
    );
  }, [activeConfig, queueSearch]);

  if (!activeConfig) return null;

  const handleDecision = async (item: any, approve: boolean) => {
    const decisionKey = `${activeConfig.key}:${item.id}:${approve ? 'approve' : 'reject'}`;
    if (busyKey || bulkBusy) return;
    setBusyKey(decisionKey);
    setQueueError('');

    try {
      if (activeConfig.key === 'leave') {
        await decideLeave({
          id: item.id,
          status: approve ? 'approved' : 'rejected',
        }).unwrap();
        toast(
          `${approve ? 'Approved' : 'Rejected'} leave request for ${item.employee_name}.`,
          approve ? 'success' : 'info',
        );
      } else if (activeConfig.key === 'late') {
        await decideLate({
          action: approve ? 'approve' : 'reject',
          notification_id: item.id,
        }).unwrap();
        toast(
          `${approve ? 'Approved' : 'Rejected'} late check-in for ${item.employee_name}.`,
          approve ? 'success' : 'info',
        );
      } else {
        await decideBreak({
          action: approve ? 'approve' : 'reject',
          request_id: item.id,
        }).unwrap();
        toast(
          `${approve ? 'Approved' : 'Rejected'} break/overtime request for ${item.employee_name}.`,
          approve ? 'success' : 'info',
        );
      }

      await Promise.resolve(onRefresh());
    } catch (err: any) {
      const msg =
        err?.data?.message || err?.message || 'Could not update request. Please retry.';
      setQueueError(msg);
      toast(msg, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveAllInActiveQueue = async () => {
    if (!activeConfig || activeConfig.items.length === 0) return;
    setBulkBusy(true);
    setQueueError('');
    try {
      if (activeConfig.key === 'break') {
        await api.post('/attendance/approve-all-breaks', {});
      } else if (activeConfig.key === 'leave') {
        for (const item of activeConfig.items) {
          await decideLeave({ id: item.id, status: 'approved' }).unwrap();
        }
      } else {
        for (const item of activeConfig.items) {
          await decideLate({ action: 'approve', notification_id: item.id }).unwrap();
        }
      }
      toast(
        `Approved ${activeConfig.items.length} request(s) in ${activeConfig.label}.`,
        'success',
      );
      setConfirmApproveAll(false);
      await Promise.resolve(onRefresh());
    } catch (err: any) {
      const msg =
        err?.data?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Some requests could not be approved.';
      setQueueError(msg);
      toast(msg, 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <section
      aria-label={activeConfig.label}
      className="mb-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xs overflow-hidden animate-fade-in"
    >
      {/* Queue Tabs & Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center gap-2">
          {queueConfigs.map(({ key, label, items, Icon }) => {
            const isActive = key === activeConfig.key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setQueueError('');
                  setQueueSearch('');
                  onChangeQueue(key);
                }}
                className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                }`}
              >
                <Icon size={14} />
                <span>{label}</span>
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-extrabold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : items.length > 0
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {items.length}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeConfig.items.length > 1 && (
            <button
              type="button"
              disabled={bulkBusy || Boolean(busyKey)}
              onClick={() => setConfirmApproveAll(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <CheckCheck size={13} /> Approve All ({activeConfig.items.length})
            </button>
          )}

          <Link
            href={activeConfig.manageHref}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400"
          >
            <ExternalLink size={12} /> {activeConfig.manageLabel}
          </Link>

          <button
            type="button"
            onClick={() => onRefresh()}
            disabled={isFetchingDashboard}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-blue-400 cursor-pointer"
            title="Refresh queue"
          >
            <RefreshCw size={12} className={isFetchingDashboard ? 'animate-spin' : ''} />
          </button>

          <button
            type="button"
            onClick={() => onChangeQueue(null)}
            className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            title="Close queue panel"
            aria-label="Close queue panel"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Subtitle & Queue Search */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800/80">
        <p className="text-xs text-slate-500 dark:text-slate-400 m-0">{activeConfig.subtitle}</p>
        {activeConfig.items.length > 0 && (
          <div className="relative w-full sm:w-[240px]">
            <Search
              size={13}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={queueSearch}
              onChange={(e) => setQueueSearch(e.target.value)}
              placeholder="Filter queue by employee…"
              className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {queueSearch && (
              <button
                type="button"
                onClick={() => setQueueSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear queue filter"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Error Banner */}
      {queueError && (
        <div className="mx-4 sm:mx-5 mt-3 px-3.5 py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={14} />
          <span>{queueError}</span>
        </div>
      )}

      {/* Queue List */}
      <div className="p-4 sm:p-5">
        {activeConfig.items.length === 0 ? (
          <div className="py-8 text-center">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 mb-2">
              <CheckCheck size={20} />
            </div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 m-0">
              {activeConfig.label} is clear
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-0">
              There are no pending requests waiting for HR review right now.
            </p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            No pending requests match “{queueSearch}”.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            {filteredItems.map((item) => {
              const approveKey = `${activeConfig.key}:${item.id}:approve`;
              const rejectKey = `${activeConfig.key}:${item.id}:reject`;
              const isRowBusy = busyKey === approveKey || busyKey === rejectKey || bulkBusy;

              return (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 font-extrabold text-xs flex items-center justify-center shrink-0">
                      {initialsOf(item.employee_name)}
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                          {item.employee_name || 'Employee'}
                        </strong>
                        {item.employee_code && (
                          <span className="text-[11px] font-mono text-slate-500">
                            #{item.employee_code}
                          </span>
                        )}

                        {activeConfig.key === 'leave' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                            {formatLeaveType(item.type)} · {item.days || 1}d
                          </span>
                        )}

                        {activeConfig.key === 'late' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                            +{item.late_minutes || 0}m late ·{' '}
                            {item.check_in_time ? String(item.check_in_time).slice(0, 5) : 'Late'}
                          </span>
                        )}

                        {activeConfig.key === 'break' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/25">
                            {formatBreakType(item)}
                            {Number(item.duration_minutes) > 0
                              ? ` · ${item.duration_minutes} mins`
                              : ''}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 break-words">
                        {activeConfig.key === 'leave' && (
                          <span>
                            {formatShortDate(item.start_date)}
                            {item.end_date && item.end_date !== item.start_date
                              ? ` → ${formatShortDate(item.end_date)}`
                              : ''}
                            {item.reason ? ` — “${item.reason}”` : ''}
                          </span>
                        )}

                        {activeConfig.key === 'late' && (
                          <span>
                            Date: {formatShortDate(item.check_in_date)}
                            {item.message
                              ? ` — ${String(item.message).replace(/;decision=[^;]+/, '')}`
                              : ''}
                          </span>
                        )}

                        {activeConfig.key === 'break' && (
                          <span>
                            {item.reason ? `Reason: “${item.reason}”` : 'No reason specified'}
                            {item.created_at ? ` · Requested ${item.created_at}` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      disabled={isRowBusy || Boolean(busyKey)}
                      onClick={() => handleDecision(item, false)}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 text-red-700 dark:text-red-300 text-xs font-bold disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      {busyKey === rejectKey ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <X size={13} />
                      )}
                      Reject
                    </button>

                    <button
                      type="button"
                      disabled={isRowBusy || Boolean(busyKey)}
                      onClick={() => handleDecision(item, true)}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      {busyKey === approveKey ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Check size={13} />
                      )}
                      Approve
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {confirmApproveAll && (
        <ConfirmModal
          title={`Approve All (${activeConfig.label})`}
          message={`Approve all ${activeConfig.items.length} pending request(s) in ${activeConfig.label}? Employees will be notified automatically.`}
          confirmLabel={`Approve All (${activeConfig.items.length})`}
          loading={bulkBusy}
          onConfirm={handleApproveAllInActiveQueue}
          onClose={() => !bulkBusy && setConfirmApproveAll(false)}
        />
      )}
    </section>
  );
}
