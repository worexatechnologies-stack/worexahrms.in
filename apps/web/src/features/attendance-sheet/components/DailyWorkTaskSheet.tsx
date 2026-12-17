'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Download,
  Edit3,
  FileSpreadsheet,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  useCreateDailyTaskMutation,
  useDeleteDailyTaskEntryMutation,
  useGetDailyTasksQuery,
  useGetMyTlContextQuery,
  useUpdateDailyTaskEntryMutation,
} from '@/hooks/api';
import api from '@/lib/api/client';
import { useToast } from '@/App';
import { useAuthStore } from '@/store/useAuthStore';

function istDate() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function istMonth() {
  return istDate().slice(0, 7);
}

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending', badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
  { value: 'in_progress', label: 'In Progress', badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30' },
  { value: 'partially_completed', label: 'Partially Completed', badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' },
  { value: 'completed', label: 'Completed', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
  { value: 'blocked', label: 'Blocked', badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' },
] as const;

function getStatusMeta(status?: string) {
  return STATUS_OPTIONS.find((s) => s.value === status) || STATUS_OPTIONS[0];
}

function formatDateDisplay(dateStr?: string) {
  if (!dateStr) return '—';
  const dt = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

interface TaskModalProps {
  open: boolean;
  editing: any | null;
  isHrMode: boolean;
  canManage: boolean;
  currentUserId: string;
  members: any[];
  defaultEmployeeId: string;
  onClose: () => void;
  onSave: (payload: Record<string, any>) => Promise<void>;
  submitting: boolean;
}

function DailyTaskModal({
  open,
  editing,
  isHrMode,
  canManage,
  currentUserId,
  members,
  defaultEmployeeId,
  onClose,
  onSave,
  submitting,
}: TaskModalProps) {
  const selectableMembers = isHrMode ? members : members.filter((m) => m.id !== currentUserId);
  const initialAssignee =
    editing?.employee_id || defaultEmployeeId || selectableMembers[0]?.id || '';
  const isTlAssigned = editing ? editing.assigned_by_role !== 'employee' : false;
  const canEditDefinition = !editing ? true : (isHrMode || (canManage && editing.employee_id !== currentUserId)) || !isTlAssigned;

  const [form, setForm] = useState({
    employee_id: initialAssignee,
    task_date: editing?.task_date || istDate(),
    assigned_task: editing?.assigned_task || '',
    daily_target: editing?.daily_target || '',
    completed_task: editing?.completed_task || '',
    pending_task: editing?.pending_task || '',
    completion_percent: editing?.completion_percent ?? 0,
    status: editing?.status || 'pending',
    remarks: editing?.remarks || '',
    team_leader_review:
      isHrMode || (canManage && editing?.employee_id !== currentUserId)
        ? editing?.team_leader_review || ''
        : '',
  });
  const canEditReview =
    isHrMode || (canManage && Boolean(form.employee_id) && form.employee_id !== currentUserId);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const setField = (key: string, val: any) =>
    setForm((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'status' && val === 'completed') {
        next.completion_percent = 100;
      }
      return next;
    });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) {
      const payload: Record<string, any> = {
        completed_task: form.completed_task,
        pending_task: form.pending_task,
        completion_percent: Number(form.completion_percent || 0),
        status: form.status,
        remarks: form.remarks,
      };
      if (canEditDefinition) {
        payload.task_date = form.task_date;
        payload.assigned_task = form.assigned_task;
        payload.daily_target = form.daily_target;
      }
      if (canEditReview) {
        payload.team_leader_review = form.team_leader_review;
      }
      await onSave(payload);
    } else {
      const payload: Record<string, any> = {
        task_date: form.task_date,
        assigned_task: form.assigned_task,
        daily_target: form.daily_target,
        completed_task: form.completed_task,
        pending_task: form.pending_task,
        completion_percent: Number(form.completion_percent || 0),
        status: form.status,
        remarks: form.remarks,
      };
      if (canManage && form.employee_id) {
        payload.employee_id = form.employee_id;
      }
      if (canEditReview && form.team_leader_review.trim()) {
        payload.team_leader_review = form.team_leader_review;
      }
      await onSave(payload);
    }
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 999999,
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 660,
          maxHeight: 'calc(100vh - 32px)',
          background: 'var(--bg-card)',
          color: 'var(--text)',
          borderRadius: 18,
          border: '1px solid var(--border)',
          boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="modal-header">
          <h2>
            {editing
              ? canManage
                ? 'Edit / Review Daily Work Task'
                : 'Update Daily Task Progress'
              : canManage
                ? 'Assign Daily Task to Member'
                : 'Add Daily Work Task'}
          </h2>
          <button className="modal-close" type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}
        >
          <div
            className="modal-body"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '20px 24px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
              gap: 14,
            }}
          >
            {!editing && canManage && (
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" htmlFor="task-employee-select">
                  Department Member *
                </label>
                <select
                  id="task-employee-select"
                  className="form-select"
                  value={form.employee_id}
                  onChange={(e) => setField('employee_id', e.target.value)}
                  required
                >
                  <option value="">Select department member</option>
                  {selectableMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (#{m.employee_code}){m.department ? ` · ${m.department}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="task-date-input">
                Date *
              </label>
              <input
                id="task-date-input"
                type="date"
                className="form-input"
                value={form.task_date}
                onChange={(e) => setField('task_date', e.target.value)}
                disabled={!canEditDefinition}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="task-status-select">
                Status
              </label>
              <select
                id="task-status-select"
                className="form-select"
                value={form.status}
                onChange={(e) => setField('status', e.target.value)}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="task-assigned-input">
                Assigned Task *
              </label>
              <textarea
                id="task-assigned-input"
                rows={2}
                className="form-input"
                value={form.assigned_task}
                onChange={(e) => setField('assigned_task', e.target.value)}
                placeholder="Describe the assigned task"
                disabled={!canEditDefinition}
                required
              />
            </div>

            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="task-target-input">
                Daily Target
              </label>
              <input
                id="task-target-input"
                className="form-input"
                value={form.daily_target}
                onChange={(e) => setField('daily_target', e.target.value)}
                placeholder="Expected deliverable / quota for today"
                disabled={!canEditDefinition}
              />
            </div>

            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="task-completed-input">
                Completed Task
              </label>
              <textarea
                id="task-completed-input"
                rows={2}
                className="form-input"
                value={form.completed_task}
                onChange={(e) => setField('completed_task', e.target.value)}
                placeholder="Work completed so far"
              />
            </div>

            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="task-pending-input">
                Pending Task
              </label>
              <textarea
                id="task-pending-input"
                rows={2}
                className="form-input"
                value={form.pending_task}
                onChange={(e) => setField('pending_task', e.target.value)}
                placeholder="Remaining items or follow-ups"
              />
            </div>

            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label className="form-label" htmlFor="task-pct-input" style={{ margin: 0 }}>
                  Completion %
                </label>
                <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--primary)' }}>
                  {form.completion_percent}%
                </span>
              </div>
              <input
                id="task-pct-input"
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.completion_percent}
                onChange={(e) => setField('completion_percent', Number(e.target.value))}
                style={{ width: '100%' }}
              />
            </div>

            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="task-remarks-input">
                Remarks
              </label>
              <input
                id="task-remarks-input"
                className="form-input"
                value={form.remarks}
                onChange={(e) => setField('remarks', e.target.value)}
                placeholder="Blockers, notes, or comments"
              />
            </div>

            {canEditReview && (
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" htmlFor="task-review-input">
                  Team Leader Review (Visible to TL, HR &amp; CEO Only)
                </label>
                <textarea
                  id="task-review-input"
                  rows={2}
                  className="form-input"
                  value={form.team_leader_review}
                  onChange={(e) => setField('team_leader_review', e.target.value)}
                  placeholder="Enter Team Leader feedback (hidden from teammates & employees)"
                  disabled={!canEditReview}
                />
              </div>
            )}
          </div>

          <div
            className="modal-footer"
            style={{
              flexShrink: 0,
              padding: '14px 24px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
            }}
          >
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving…' : editing ? 'Save Changes' : canManage ? 'Assign Task' : 'Save Task'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export default function DailyWorkTaskSheet({ mode = 'employee' }: { mode?: 'hr' | 'employee' }) {
  const { toast } = useToast();
  const authUser = useAuthStore((state) => state.user);
  const currentUserId = String(authUser?.id || '');
  const isHrMode = mode === 'hr';

  const { data: tlRes } = useGetMyTlContextQuery();
  const tlContext = tlRes?.data || tlRes || {};
  const isTeamLead = Boolean(tlContext.is_team_lead);
  const ledDepartments: any[] = Array.isArray(tlContext.led_departments)
    ? tlContext.led_departments
    : [];
  const members: any[] = Array.isArray(tlContext.members) ? tlContext.members : [];

  // In employee mode: 'my' (own sheet) or 'team' (if TL). In HR mode: always 'team'.
  const [scopeTab, setScopeTab] = useState<'my' | 'team'>(isHrMode ? 'team' : 'my');
  const [month, setMonth] = useState(istMonth());
  const [rangeMode, setRangeMode] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any | null>(null);
  const [exporting, setExporting] = useState(false);

  const canManageCurrentView = isHrMode || (scopeTab === 'team' && isTeamLead);
  const showTlReviewColumn = isHrMode || (scopeTab === 'team' && isTeamLead);

  const filteredMembers = useMemo(() => {
    if (!selectedDeptId) return members;
    const dept = ledDepartments.find((d) => d.id === selectedDeptId);
    const deptNameLower = dept?.name ? String(dept.name).trim().toLowerCase() : '';
    return members.filter(
      (m) =>
        m.department_id === selectedDeptId ||
        (deptNameLower && String(m.department || '').trim().toLowerCase() === deptNameLower),
    );
  }, [members, selectedDeptId, ledDepartments]);

  const queryParams = useMemo(() => {
    const base: Record<string, any> = rangeMode
      ? { from: fromDate, to: toDate }
      : { month };
    if (statusFilter) base.status = statusFilter;

    if (!isHrMode && scopeTab === 'my') {
      base.my = '1';
    } else {
      if (selectedDeptId) base.department_id = selectedDeptId;
      if (selectedEmpId) base.employee_id = selectedEmpId;
    }
    return base;
  }, [isHrMode, scopeTab, rangeMode, fromDate, toDate, month, statusFilter, selectedDeptId, selectedEmpId]);

  const skipQuery = rangeMode && (!fromDate || !toDate);
  const { data: tasksRes, isFetching, isLoading, refetch } = useGetDailyTasksQuery(queryParams, {
    skip: skipQuery,
  });

  const payload = tasksRes?.data || tasksRes || {};
  const tasks: any[] = Array.isArray(payload.tasks) ? payload.tasks : [];
  const summary = payload.summary || {};

  const [createTask, { isLoading: creating }] = useCreateDailyTaskMutation();
  const [updateTask, { isLoading: updating }] = useUpdateDailyTaskEntryMutation();
  const [deleteTask] = useDeleteDailyTaskEntryMutation();

  const monthLabel = useMemo(() => {
    try {
      const [y, m] = month.split('-').map(Number);
      return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    } catch {
      return month;
    }
  }, [month]);

  const isCurrentMonth = month === istMonth();

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (delta > 0 && next > istMonth()) return;
    setMonth(next);
  };

  const handleSaveTask = async (data: Record<string, any>) => {
    try {
      if (editingTask) {
        await updateTask({ id: editingTask.id, data }).unwrap();
        toast('Daily work task updated in database.', 'success');
      } else {
        await createTask(data).unwrap();
        toast('Daily work task saved to database.', 'success');
      }
      setModalOpen(false);
      setEditingTask(null);
      refetch();
    } catch (err: any) {
      toast(err?.data?.message || 'Could not save daily work task.', 'error');
    }
  };

  const handleDeleteTask = async (task: any) => {
    if (!window.confirm(`Delete task "${task.assigned_task}" dated ${task.task_date}?`)) return;
    try {
      await deleteTask(task.id).unwrap();
      toast('Daily work task deleted from database.', 'success');
      refetch();
    } catch (err: any) {
      toast(err?.data?.message || 'Could not delete task.', 'error');
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await api.get('/attendance-sheet/tasks', {
        params: { ...queryParams, download: '1' },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Daily_Work_Update_${month || fromDate || istDate()}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      toast('Failed to download Excel sheet.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Scope & TL Header Bar */}
      <div className="dw-card" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: 'var(--primary)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FileSpreadsheet size={18} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 15.5, fontWeight: 800, color: 'var(--text)' }}>
                  Daily Work Update Sheet
                </strong>
                {isTeamLead && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '2px 9px',
                      borderRadius: 99,
                      fontSize: 11,
                      fontWeight: 700,
                      background: 'rgba(245,158,11,0.12)',
                      color: '#d97706',
                      border: '1px solid rgba(245,158,11,0.3)',
                    }}
                  >
                    <Crown size={11} />
                    TL · {ledDepartments.map((d) => d.name).join(', ')}
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                {isHrMode
                  ? 'Assign daily tasks across departments, track completion %, and view Team Leader reviews.'
                  : canManageCurrentView
                    ? 'Assign daily tasks to your department members, track completion %, and manage Team Leader reviews.'
                    : 'Track your assigned tasks, update completed/pending work, completion %, and daily remarks.'}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {!isHrMode && isTeamLead && (
              <div
                style={{
                  display: 'inline-flex',
                  padding: 3,
                  borderRadius: 10,
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setScopeTab('my');
                    setSelectedEmpId('');
                    setSelectedDeptId('');
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 700,
                    background: scopeTab === 'my' ? 'var(--bg-card)' : 'transparent',
                    color: scopeTab === 'my' ? 'var(--primary)' : 'var(--text-secondary)',
                  }}
                >
                  My Tasks
                </button>
                <button
                  type="button"
                  onClick={() => setScopeTab('team')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: scopeTab === 'team' ? 'var(--bg-card)' : 'transparent',
                    color: scopeTab === 'team' ? 'var(--primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Users size={13} />
                  Team Tasks (TL)
                </button>
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingTask(null);
                setModalOpen(true);
              }}
              style={{ borderRadius: 10, padding: '8px 14px', fontSize: 12.5, fontWeight: 700 }}
            >
              <Plus size={14} />
              {canManageCurrentView ? 'Assign Task' : 'Add Task'}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportExcel}
              disabled={exporting}
              style={{ borderRadius: 10, padding: '8px 14px', fontSize: 12.5, fontWeight: 700 }}
            >
              {exporting ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
              Export Daily Sheet (.xlsx)
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => refetch()}
              title="Refresh tasks"
              aria-label="Refresh tasks"
              style={{ borderRadius: 10, padding: '8px 10px' }}
            >
              <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Filters Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          {(isHrMode || (scopeTab === 'team' && isTeamLead)) && (
            <>
              {ledDepartments.length > 1 || isHrMode ? (
                <select
                  className="form-select"
                  aria-label="Filter by department"
                  value={selectedDeptId}
                  onChange={(e) => {
                    setSelectedDeptId(e.target.value);
                    setSelectedEmpId('');
                  }}
                  style={{ minWidth: 180, borderRadius: 10 }}
                >
                  <option value="">All Departments</option>
                  {ledDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                className="form-select"
                aria-label="Filter by member"
                value={selectedEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                style={{ minWidth: 210, borderRadius: 10 }}
              >
                <option value="">All Department Members</option>
                {filteredMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} (#{m.employee_code})
                  </option>
                ))}
              </select>
            </>
          )}

          <select
            className="form-select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ minWidth: 165, borderRadius: 10 }}
          >
            <option value="">All Statuses</option>
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setRangeMode((v) => !v)}
            className="btn btn-secondary"
            style={{ borderRadius: 10, padding: '7px 12px', fontSize: 12 }}
          >
            <Calendar size={13} />
            {rangeMode ? 'Switch to Month' : 'Custom Dates'}
          </button>

          {rangeMode ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="date"
                className="form-input"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                style={{ borderRadius: 10, padding: '6px 10px', fontSize: 12 }}
              />
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>to</span>
              <input
                type="date"
                className="form-input"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                style={{ borderRadius: 10, padding: '6px 10px', fontSize: 12 }}
              />
            </div>
          ) : (
            <div className="dw-month-stepper" style={{ marginLeft: 'auto' }}>
              <button
                type="button"
                className="dw-month-btn"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous Month"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="dw-month-display">{monthLabel}</div>
              <button
                type="button"
                className="dw-month-btn"
                onClick={() => shiftMonth(1)}
                disabled={isCurrentMonth}
                aria-label="Next Month"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Summary Metrics Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 12,
        }}
      >
        {[
          { label: 'Total Tasks', value: summary.total ?? tasks.length, tone: '#2563eb' },
          { label: 'Completed', value: summary.completed ?? 0, tone: '#059669' },
          { label: 'In Progress', value: summary.in_progress ?? 0, tone: '#0284c7' },
          { label: 'Pending / Blocked', value: (summary.pending ?? 0) + (summary.blocked ?? 0), tone: '#d97706' },
          { label: 'Avg Completion', value: `${summary.average_completion ?? 0}%`, tone: '#7c3aed' },
        ].map((card) => (
          <div
            key={card.label}
            className="dw-card"
            style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {card.label}
            </span>
            <strong style={{ fontSize: 22, fontWeight: 800, color: card.tone }}>
              {card.value}
            </strong>
          </div>
        ))}
      </div>

      {/* Exact 10-Column Daily Work Update Table (matching Daily day updated sheet .xlsx) */}
      <div className="card attendance-sheet-card">
        {isLoading && !tasks.length ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
            <Loader2 size={24} className="spin" style={{ margin: '0 auto 8px' }} />
            <div>Loading daily work update sheet…</div>
          </div>
        ) : tasks.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
            <FileSpreadsheet size={34} style={{ margin: '0 auto 10px', opacity: 0.5 }} />
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
              No tasks recorded for this period
            </div>
            <p style={{ fontSize: 12.5, margin: '6px 0 16px' }}>
              {canManageCurrentView
                ? 'Click "Assign Task" to assign daily targets to your department members.'
                : 'No tasks have been assigned yet. Click "Add Task" to log your daily task update.'}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingTask(null);
                setModalOpen(true);
              }}
            >
              <Plus size={14} /> {canManageCurrentView ? 'Assign First Task' : 'Add First Task'}
            </button>
          </div>
        ) : (
          <div className="table-container attendance-sheet-table-wrap">
            <table className="attendance-sheet-table" style={{ minWidth: showTlReviewColumn ? 1380 : 1180 }}>
              <thead>
                <tr>
                  <th style={{ width: 64, textAlign: 'center' }}>Sl no</th>
                  <th style={{ width: 125 }}>Date</th>
                  <th style={{ minWidth: 220 }}>Assigned Task</th>
                  <th style={{ minWidth: 180 }}>Daily Target</th>
                  <th style={{ minWidth: 200 }}>Completed Task</th>
                  <th style={{ minWidth: 180 }}>Pending Task</th>
                  <th style={{ width: 120, textAlign: 'center' }}>Completion %</th>
                  <th style={{ width: 145, textAlign: 'center' }}>Status</th>
                  <th style={{ minWidth: 170 }}>Remarks</th>
                  {showTlReviewColumn && <th style={{ minWidth: 200 }}>Team Leader Review</th>}
                  <th style={{ width: 110, textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task, idx) => {
                  const statusMeta = getStatusMeta(task.status);
                  const pct = Math.min(100, Math.max(0, Number(task.completion_percent ?? 0)));
                  const canDeleteRow =
                    isHrMode ||
                    (canManageCurrentView && task.employee_id !== currentUserId) ||
                    (task.employee_id === currentUserId && task.assigned_by_role === 'employee');

                  return (
                    <tr key={task.id}>
                      <td style={{ textAlign: 'center', fontWeight: 700 }}>
                        {task.sl_no ?? idx + 1}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {formatDateDisplay(task.task_date)}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text)', lineHeight: 1.45 }}>
                          {task.assigned_task}
                        </div>
                        {(canManageCurrentView && !selectedEmpId) && task.employee_name && (
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }}>
                            {task.employee_name}
                            {task.employee_code ? ` (#${task.employee_code})` : ''}
                            {task.department ? ` · ${task.department}` : ''}
                          </div>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>
                        {task.daily_target || '—'}
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {task.completed_task || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {task.pending_task || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: pct === 100 ? '#059669' : 'var(--primary)' }}>
                            {pct}%
                          </span>
                          <div style={{ width: 72, height: 6, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                background: pct === 100 ? '#10b981' : 'var(--primary)',
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${statusMeta.badge}`}>
                          {task.status === 'completed' && <CheckCircle2 size={11} />}
                          {statusMeta.label}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {task.remarks || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                      </td>
                      {showTlReviewColumn && (
                        <td style={{ fontSize: 12.5 }}>
                          {!isHrMode && task.employee_id === currentUserId ? (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          ) : task.team_leader_review ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 5, fontWeight: 600 }}>
                                <MessageSquare size={12} style={{ marginTop: 2, color: 'var(--primary)', flexShrink: 0 }} />
                                <span>{task.team_leader_review}</span>
                              </span>
                              {task.reviewed_by_name && (
                                <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                                  Reviewed by {task.reviewed_by_name}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Pending review</span>
                          )}
                        </td>
                      )}
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="emp-action-btn edit-btn"
                            title={canManageCurrentView ? 'Edit / Review task' : 'Update progress'}
                            aria-label="Edit task"
                            onClick={() => {
                              setEditingTask(task);
                              setModalOpen(true);
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          {canDeleteRow && (
                            <button
                              type="button"
                              className="emp-action-btn delete-btn"
                              title="Delete task"
                              aria-label="Delete task"
                              onClick={() => handleDeleteTask(task)}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <DailyTaskModal
          open={modalOpen}
          editing={editingTask}
          isHrMode={isHrMode}
          canManage={canManageCurrentView}
          currentUserId={currentUserId}
          members={filteredMembers}
          defaultEmployeeId={selectedEmpId}
          onClose={() => {
            setModalOpen(false);
            setEditingTask(null);
          }}
          onSave={handleSaveTask}
          submitting={creating || updating}
        />
      )}
    </div>
  );
}
