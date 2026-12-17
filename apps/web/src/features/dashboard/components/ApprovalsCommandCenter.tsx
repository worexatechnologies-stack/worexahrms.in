'use client';

import React, { memo, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Coffee,
  Home,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { parseServerDate } from '@/features/attendance/hooks/useAttendanceTimer';

export type ApprovalChannelKey = 'wfh' | 'leave' | 'late' | 'break';

interface ApprovalsCommandCenterProps {
  pendingLeaves: any[];
  pendingWfh: any[];
  pendingLates: any[];
  pendingBreaks: any[];
  overdueCount?: number;
  busyId: string | null;
  approveAllBusy: boolean;
  actionError: string;
  isRefreshing?: boolean;
  autoRefreshEnabled?: boolean;
  lastSyncedAt?: number | null;
  avatarSrc: (img?: string | null) => string;
  initialsOf: (name?: string) => string;
  leaveTypeLabel: (type?: string) => string;
  breakTypeLabel: (item: any) => string;
  fmtShortDate: (date?: string) => string;
  fmtTimeHM: (time?: string) => string;
  onRefresh: () => void;
  onToggleAutoRefresh?: () => void;
  onNavigate: (path: string) => void;
  onDecideLeave: (item: any, status: 'approved' | 'rejected') => void;
  onDecideWfh: (item: any, status: 'approved' | 'rejected') => void;
  onDecideLate: (item: any, status: 'approve' | 'reject') => void;
  onDecideBreak: (item: any, status: 'approve' | 'reject') => void;
  onApproveAll: () => void;
  onResetLateTokens?: () => void;
  resettingLateTokens?: boolean;
}

function fmtDateTimeSafe(value?: string | null): string {
  if (!value) return '';
  const dt = parseServerDate(value);
  if (!dt) return String(value);
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function leaveDaysUtc(start?: string, end?: string): number {
  if (!start || !end) return 1;
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e)) return 1;
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

function ApprovalsCommandCenter({
  pendingLeaves,
  pendingWfh,
  pendingLates,
  pendingBreaks,
  overdueCount = 0,
  busyId,
  approveAllBusy,
  actionError,
  isRefreshing = false,
  autoRefreshEnabled = true,
  lastSyncedAt = null,
  avatarSrc,
  initialsOf,
  leaveTypeLabel,
  breakTypeLabel,
  fmtShortDate,
  fmtTimeHM,
  onRefresh,
  onToggleAutoRefresh,
  onNavigate,
  onDecideLeave,
  onDecideWfh,
  onDecideLate,
  onDecideBreak,
  onApproveAll,
  onResetLateTokens,
  resettingLateTokens = false,
}: ApprovalsCommandCenterProps) {
  const [openApproval, setOpenApproval] = useState<ApprovalChannelKey | null>(null);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});

  const approvalTypes = useMemo(
    () => [
      {
        key: 'wfh' as ApprovalChannelKey,
        label: 'Work From Home',
        shortLabel: 'WFH',
        desc: 'Remote shifts & geofence requests',
        count: pendingWfh.length,
        list: pendingWfh,
        manage: '/wfh',
        tone: 'cyan',
        Icon: Home,
      },
      {
        key: 'leave' as ApprovalChannelKey,
        label: 'Leave Requests',
        shortLabel: 'Leave',
        desc: 'Casual, sick & paid time-off',
        count: pendingLeaves.length,
        list: pendingLeaves,
        manage: '/leaves',
        tone: 'emerald',
        Icon: CalendarDays,
      },
      {
        key: 'late' as ApprovalChannelKey,
        label: 'Late Check-in',
        shortLabel: 'Late Login',
        desc: 'Late clock-in approval waivers',
        count: pendingLates.length,
        list: pendingLates,
        manage: '/attendance',
        tone: 'amber',
        Icon: Clock3,
      },
      {
        key: 'break' as ApprovalChannelKey,
        label: 'Break & Overtime',
        shortLabel: 'Break',
        desc: 'Extended breaks, meetings & undo requests',
        count: pendingBreaks.length,
        list: pendingBreaks,
        manage: '/attendance',
        tone: 'purple',
        Icon: Coffee,
      },
    ],
    [pendingWfh, pendingLeaves, pendingLates, pendingBreaks],
  );

  const totalPending =
    pendingWfh.length + pendingLeaves.length + pendingLates.length + pendingBreaks.length;
  const activeApprovalType = approvalTypes.find((t) => t.key === openApproval) ?? null;

  const renderApprovalItem = (kind: ApprovalChannelKey, item: any) => {
    const imgKey = `${kind}:${item.employee_id || item.id}`;
    const imgUrl = avatarSrc(item.profile_image);
    const showImg = Boolean(imgUrl) && !failedAvatars[imgKey];

    const who = (
      <div className="exec-pending-head">
        {showImg ? (
          <img
            className="exec-pending-avatar"
            src={imgUrl}
            alt={item.employee_name || 'Employee'}
            loading="lazy"
            decoding="async"
            onError={() => setFailedAvatars((prev) => ({ ...prev, [imgKey]: true }))}
          />
        ) : (
          <span className="exec-pending-avatar exec-pending-avatar-fallback">
            {initialsOf(item.employee_name)}
          </span>
        )}
        <div className="exec-pending-who">
          <b>{item.employee_name || 'Employee'}</b>
          <small>
            {item.employee_code || 'Team Member'}
            {item.department ? ` · ${item.department}` : ''}
          </small>
        </div>
        <span className="exec-status status-pending">Pending</span>
      </div>
    );

    let detail: React.ReactNode;
    if (kind === 'leave') {
      const days = Number(item.days) || leaveDaysUtc(item.start_date, item.end_date);
      detail = (
        <div className="exec-pending-dates">
          <span className="exec-pending-type inline-flex items-center gap-1.5">
            <CalendarDays size={13} className="text-blue-500" />
            {leaveTypeLabel(item.leave_type || item.type)}
          </span>
          <span>
            {fmtShortDate(item.start_date)} – {fmtShortDate(item.end_date)} · {days} day
            {days > 1 ? 's' : ''}
          </span>
        </div>
      );
    } else if (kind === 'wfh') {
      const days = Number(item.days) || leaveDaysUtc(item.start_date, item.end_date);
      detail = (
        <div className="exec-pending-dates">
          <span className="exec-pending-type inline-flex items-center gap-1.5">
            <Home size={13} className="text-cyan-500" /> Work From Home
          </span>
          <span>
            {fmtShortDate(item.start_date)} – {fmtShortDate(item.end_date)} · {days} day
            {days > 1 ? 's' : ''}
          </span>
        </div>
      );
    } else if (kind === 'late') {
      detail = (
        <div className="exec-pending-dates">
          <span className="exec-pending-type inline-flex items-center gap-1.5">
            <Clock3 size={13} className="text-amber-500" /> Late Check-In
            {Number(item.late_minutes) > 0 ? ` (+${item.late_minutes}m)` : ''}
          </span>
          {Number(item.request_number) > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60">
              Request {item.request_number}/{item.monthly_limit || 3}
            </span>
          )}
          <span>
            {item.check_in_date ? fmtShortDate(item.check_in_date) : ''}
            {item.check_in_time ? ` at ${fmtTimeHM(item.check_in_time)}` : ''}
          </span>
        </div>
      );
    } else if (item.request_type === 'late_return') {
      const mins = item.requested_minutes ?? item.duration_minutes ?? 0;
      detail = (
        <div className="exec-pending-dates">
          <span className="exec-pending-type inline-flex items-center gap-1.5">
            <Clock3 size={13} className="text-purple-500" /> Late Break Return · {mins} min late
          </span>
          <span>{item.date ? `on ${fmtShortDate(item.date)}` : ''}</span>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              fontSize: '0.75rem',
              color: 'var(--color-success, #22c55e)',
              marginTop: 2,
            }}
          >
            <CheckCircle2 size={13} className="shrink-0" />
            <span>
              Approving will credit <strong>{mins} min</strong> to active shift hours
            </span>
          </span>
        </div>
      );
    } else {
      const reqKind = String(item.request_type || item.break_type || '').toLowerCase();
      if (reqKind === 'early_checkout') {
        detail = (
          <div className="exec-pending-dates">
            <span className="exec-pending-type inline-flex items-center gap-1.5">
              <Clock3 size={13} className="text-amber-500" /> Early Check-Out Approval
            </span>
            <span>
              {item.date ? `on ${fmtShortDate(item.date)}` : ''}
              {item.worked_hours ? ` · Worked ${item.worked_hours} / 08:00:00` : ''}
            </span>
          </div>
        );
      } else {
        const mins = item.requested_minutes ?? item.duration_minutes ?? 0;
        detail = (
          <div className="exec-pending-dates">
            <span className="exec-pending-type inline-flex items-center gap-1.5">
              <Coffee size={13} className="text-purple-500" /> {breakTypeLabel(item)}
            </span>
            <span>
              {item.date ? `on ${fmtShortDate(item.date)}` : ''}
              {mins ? ` · ${mins} min` : ''}
            </span>
          </div>
        );
      }
    }

    const reason =
      kind === 'late' ? (
        <div className="exec-pending-reason">
          {item.message && !item.message.includes(';')
            ? item.message
            : 'Late check-in waiver submitted by employee.'}
        </div>
      ) : (
        <div className="exec-pending-reason">Reason: {item.reason || '—'}</div>
      );

    const requestedTs = item.created_at || item.applied_on;
    const meta = (
      <div className="exec-pending-meta">
        {requestedTs ? `Requested ${fmtDateTimeSafe(requestedTs)}` : 'Pending review'}
      </div>
    );

    const actionDisabled = Boolean(busyId) || approveAllBusy;
    let actions: React.ReactNode;
    if (kind === 'leave') {
      actions = (
        <div className="exec-pending-actions">
          <button
            type="button"
            className="exec-btn exec-btn-reject"
            disabled={actionDisabled}
            onClick={() => onDecideLeave(item, 'rejected')}
          >
            {busyId === `${item.id}:rejected` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <X size={14} />
            )}{' '}
            Reject
          </button>
          <button
            type="button"
            className="exec-btn exec-btn-approve"
            disabled={actionDisabled}
            onClick={() => onDecideLeave(item, 'approved')}
          >
            {busyId === `${item.id}:approved` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Check size={14} />
            )}{' '}
            Approve
          </button>
        </div>
      );
    } else if (kind === 'wfh') {
      actions = (
        <div className="exec-pending-actions">
          <button
            type="button"
            className="exec-btn exec-btn-reject"
            disabled={actionDisabled}
            onClick={() => onDecideWfh(item, 'rejected')}
          >
            {busyId === `wfh:${item.id}:rejected` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <X size={14} />
            )}{' '}
            Reject
          </button>
          <button
            type="button"
            className="exec-btn exec-btn-approve"
            disabled={actionDisabled}
            onClick={() => onDecideWfh(item, 'approved')}
          >
            {busyId === `wfh:${item.id}:approved` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Check size={14} />
            )}{' '}
            Approve
          </button>
        </div>
      );
    } else if (kind === 'late') {
      actions = (
        <div className="exec-pending-actions">
          <button
            type="button"
            className="exec-btn exec-btn-reject"
            disabled={actionDisabled}
            onClick={() => onDecideLate(item, 'reject')}
          >
            {busyId === `late:${item.id}:reject` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <X size={14} />
            )}{' '}
            Reject
          </button>
          <button
            type="button"
            className="exec-btn exec-btn-approve"
            disabled={actionDisabled}
            onClick={() => onDecideLate(item, 'approve')}
          >
            {busyId === `late:${item.id}:approve` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Check size={14} />
            )}{' '}
            Approve
          </button>
        </div>
      );
    } else {
      actions = (
        <div className="exec-pending-actions">
          <button
            type="button"
            className="exec-btn exec-btn-reject"
            disabled={actionDisabled}
            onClick={() => onDecideBreak(item, 'reject')}
          >
            {busyId === `brk:${item.id}:reject` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <X size={14} />
            )}{' '}
            Reject
          </button>
          <button
            type="button"
            className="exec-btn exec-btn-approve"
            disabled={actionDisabled}
            onClick={() => onDecideBreak(item, 'approve')}
          >
            {busyId === `brk:${item.id}:approve` ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Check size={14} />
            )}{' '}
            Approve
          </button>
        </div>
      );
    }

    return (
      <div key={item.id} className="exec-pending-card">
        {who}
        {detail}
        {reason}
        {meta}
        {actions}
      </div>
    );
  };

  return (
    <section className="exec-panel exec-approvals-panel p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 shadow-sm">
      <div className="exec-panel-head">
        <div className="exec-panel-head-left">
          <span className="exec-kicker">Governance &amp; Decisions</span>
          <div className="exec-panel-title-row">
            <h2>Approvals Command Center</h2>
            {totalPending > 0 ? (
              <span className="approvals-head-pill pending">
                <span className="pulse-dot" />
                {totalPending} Action{totalPending > 1 ? 's' : ''} Required
              </span>
            ) : (
              <span className="approvals-head-pill clear">
                <CheckCircle2 size={13} />
                Inbox Zero · All Clear
              </span>
            )}
            {overdueCount > 0 && (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                title="Requests pending for more than 24 hours"
              >
                <AlertTriangle size={12} />
                {overdueCount} Overdue (&gt;24h)
              </span>
            )}
          </div>
        </div>
        <div className="exec-panel-head-right flex-wrap">
          {onToggleAutoRefresh && (
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              aria-pressed={autoRefreshEnabled}
              title={
                autoRefreshEnabled
                  ? `Auto-refresh active${lastSyncedAt ? ` (last synced ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })})` : ''} · Refreshes automatically when new requests arrive. Click to pause.`
                  : 'Auto-refresh paused. Click to resume automatic request updates.'
              }
              className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer ${
                autoRefreshEnabled
                  ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className={
                  autoRefreshEnabled
                    ? 'pulse-dot text-emerald-500 dark:text-emerald-400'
                    : 'w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-600'
                }
              />
              <span>
                {isRefreshing && autoRefreshEnabled
                  ? 'Syncing…'
                  : autoRefreshEnabled
                    ? 'Auto-Refresh On'
                    : 'Auto-Refresh Paused'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Refresh pending approvals"
            aria-label="Refresh pending approvals"
            className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
          {totalPending > 0 && (
            <button
              type="button"
              className="exec-btn exec-btn-approve"
              disabled={approveAllBusy || Boolean(busyId)}
              onClick={onApproveAll}
              style={{ padding: '8px 14px', fontSize: '13px' }}
            >
              {approveAllBusy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}{' '}
              Approve All
            </button>
          )}
        </div>
      </div>

      {actionError && <div className="exec-action-error">{actionError}</div>}

      <div className="approvals-channels-grid">
        {approvalTypes.map((type) => {
          const isSelected = openApproval === type.key;
          const IconComp = type.Icon;
          return (
            <div
              key={type.key}
              className={`approvals-channel-card tone-${type.tone} ${isSelected ? 'selected' : ''}`}
              onClick={() => setOpenApproval(isSelected ? null : type.key)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setOpenApproval(isSelected ? null : type.key);
                }
              }}
            >
              <div className="approvals-card-top">
                <span className="approvals-card-icon-wrap">
                  <IconComp size={18} />
                </span>
                {type.count > 0 ? (
                  <span className="approvals-card-pill pending">
                    <span className="pulse-dot" />
                    {type.count} Pending
                  </span>
                ) : (
                  <span className="approvals-card-pill clear">
                    <Check size={11} />
                    Clear
                  </span>
                )}
              </div>

              <div className="approvals-card-info">
                <h4>{type.label}</h4>
                <p>{type.desc}</p>
              </div>

              <div className="approvals-card-action">
                <span className="approvals-card-trigger">
                  {type.count > 0
                    ? isSelected
                      ? 'Hide Queue'
                      : `Review (${type.count})`
                    : isSelected
                      ? 'Close'
                      : 'Inspect Queue'}
                  <ChevronRight
                    size={13}
                    className={`approvals-card-arrow ${isSelected ? 'open' : ''}`}
                  />
                </span>
                <button
                  type="button"
                  className="approvals-card-manage-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate(type.manage);
                  }}
                  title={`Open ${type.label} page`}
                >
                  Manage &rarr;
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {openApproval && activeApprovalType && (
        <div className="approvals-expansion-panel">
          <div className="approvals-expansion-head">
            <div className="approvals-expansion-title">
              <span className={`approvals-expansion-icon tone-${activeApprovalType.tone}`}>
                <activeApprovalType.Icon size={18} />
              </span>
              <div>
                <h3>{activeApprovalType.label} Queue</h3>
                <p>
                  {activeApprovalType.count > 0
                    ? `${activeApprovalType.count} pending request${
                        activeApprovalType.count > 1 ? 's' : ''
                      } awaiting administrative decision`
                    : 'All requests in this channel have been resolved'}
                </p>
              </div>
            </div>
            <div className="approvals-expansion-controls">
              {activeApprovalType.key === 'late' && onResetLateTokens && (
                <button
                  type="button"
                  className="approvals-direct-page-btn"
                  disabled={resettingLateTokens || Boolean(busyId) || approveAllBusy}
                  onClick={onResetLateTokens}
                  title="Reset monthly clock-in approval quotas and clear pending clock-in approval notifications for all employees"
                >
                  {resettingLateTokens ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  {resettingLateTokens ? 'Resetting Tokens...' : 'Reset All Clock-In Tokens'}
                </button>
              )}
              <button
                type="button"
                className="approvals-direct-page-btn"
                onClick={() => onNavigate(activeApprovalType.manage)}
              >
                Go to {activeApprovalType.shortLabel} Manager <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="approvals-close-panel-btn"
                onClick={() => setOpenApproval(null)}
                title="Close queue"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {activeApprovalType.list.length === 0 ? (
            <div className="approvals-channel-empty">
              <div className="approvals-empty-icon">
                <CheckCircle2 size={30} className="text-emerald-500" />
              </div>
              <div className="approvals-empty-text">
                <h4>No pending {activeApprovalType.label.toLowerCase()} requests</h4>
                <p>All employee requests in this category are up to date and resolved.</p>
              </div>
              <button
                type="button"
                className="exec-link text-xs font-bold text-blue-600"
                onClick={() => onNavigate(activeApprovalType.manage)}
              >
                View past {activeApprovalType.shortLabel.toLowerCase()} records &rarr;
              </button>
            </div>
          ) : (
            <div className="approvals-cards-grid">
              {activeApprovalType.list.map((item) => renderApprovalItem(activeApprovalType.key, item))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default memo(ApprovalsCommandCenter);
