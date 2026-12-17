'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { escapeCsvCell } from '@hrms/shared-utils';
import { useAuth } from '@/contexts/AppContext';
import { useGetActivityLogsQuery } from '@/hooks/api';
import { executeApiRequest } from '@/lib/query/hooksFactory';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Globe,
  Info,
  Laptop,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  User,
  X,
} from 'lucide-react';

const SEVERITY_OPTIONS = [
  { value: '', label: 'All Severities' },
  { value: 'warning', label: 'Warning' },
  { value: 'error', label: 'Error' },
  { value: 'info', label: 'Info' },
  { value: 'success', label: 'Success' },
];

const CATEGORY_OPTIONS = [
  { value: '', label: 'All Categories' },
  { value: 'attendance', label: 'Attendance' },
  { value: 'leave', label: 'Leaves' },
  { value: 'wfh', label: 'WFH' },
  { value: 'break', label: 'Breaks & Pauses' },
  { value: 'payroll', label: 'Payroll' },
  { value: 'employee', label: 'Employees' },
  { value: 'auth', label: 'Security & Auth' },
  { value: 'helpdesk', label: 'Helpdesk' },
  { value: 'system', label: 'System' },
];

const CATEGORY_BADGES: Record<string, { label: string; color: string; bg: string }> = {
  attendance: { label: 'Attendance', color: '#2563eb', bg: '#eff6ff' },
  break: { label: 'Break / Pause', color: '#d97706', bg: '#fffbeb' },
  leave: { label: 'Leave & Off', color: '#059669', bg: '#ecfdf3' },
  wfh: { label: 'Remote / WFH', color: '#0891b2', bg: '#ecfeff' },
  auth: { label: 'Security & Auth', color: '#7c3aed', bg: '#f5f3ff' },
  payroll: { label: 'Payroll', color: '#0284c7', bg: '#e0f2fe' },
  employee: { label: 'People & Org', color: '#4f46e5', bg: '#eef2ff' },
  helpdesk: { label: 'IT Helpdesk', color: '#be185d', bg: '#fdf2f8' },
  system: { label: 'System', color: '#64748b', bg: '#f1f5f9' },
};

function getActivityCategory(log: any) {
  const explicit = String(log?.category || '').toLowerCase();
  if (explicit && CATEGORY_BADGES[explicit]) {
    return CATEGORY_BADGES[explicit];
  }
  const t = `${log?.title || ''} ${log?.message || ''}`.toLowerCase();
  if (t.includes('break') || t.includes('pause') || t.includes('lunch')) return CATEGORY_BADGES.break;
  if (t.includes('wfh')) return CATEGORY_BADGES.wfh;
  if (t.includes('attendance') || t.includes('check-in') || t.includes('late')) return CATEGORY_BADGES.attendance;
  if (t.includes('leave') || t.includes('holiday')) return CATEGORY_BADGES.leave;
  if (t.includes('login') || t.includes('password') || t.includes('auth') || t.includes('security')) return CATEGORY_BADGES.auth;
  if (t.includes('payroll') || t.includes('salary') || t.includes('payslip')) return CATEGORY_BADGES.payroll;
  if (t.includes('employee') || t.includes('onboarding')) return CATEGORY_BADGES.employee;
  if (t.includes('helpdesk') || t.includes('ticket')) return CATEGORY_BADGES.helpdesk;
  return CATEGORY_BADGES.system;
}

function parseMessage(log: any): { text: string; meta: Record<string, any> | null } {
  if (!log) return { text: '', meta: null };
  const rawMsg = String(log.message || '');
  const inlineMeta: Record<string, string> = {};
  const cleanParts: string[] = [];

  if (rawMsg.includes('=') && rawMsg.includes(';')) {
    rawMsg.split(';').forEach((part) => {
      const trimmed = part.trim();
      if (!trimmed) return;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx > 0) {
        const k = trimmed.slice(0, eqIdx).trim();
        const v = trimmed.slice(eqIdx + 1).trim();
        if (k && v) inlineMeta[k] = v;
      } else {
        cleanParts.push(trimmed);
      }
    });
  }

  const text =
    String(log.summary || '').trim() ||
    (cleanParts.length > 0 ? cleanParts.join(' — ') : rawMsg.replace(/;decision=[^;]+/gi, '').trim());

  const serverMeta =
    log.metadata && typeof log.metadata === 'object' ? (log.metadata as Record<string, any>) : {};

  const mergedMeta: Record<string, any> = {
    name: serverMeta.employee_name || serverMeta.actor_name || log.employee_name || log.source_employee_name || inlineMeta.employee_name || '',
    code: serverMeta.employee_code || log.employee_code || inlineMeta.employee_code || '',
    role: serverMeta.actor_role || log.role || '',
    time:
      serverMeta.check_in_time ||
      serverMeta.login_time ||
      log.check_in_time ||
      log.login_time ||
      inlineMeta.check_in_time ||
      log.created_at ||
      '',
    device: serverMeta.device || log.device || inlineMeta.device || '',
    lat: serverMeta.lat ?? log.lat ?? inlineMeta.lat ?? null,
    lng: serverMeta.lng ?? log.lng ?? inlineMeta.lng ?? null,
    accuracy: serverMeta.accuracy ?? log.accuracy ?? inlineMeta.accuracy ?? '',
    ipAddress: serverMeta.ip_address || serverMeta.ip || inlineMeta.ip || '',
    decision: serverMeta.decision || inlineMeta.decision || '',
    reason: serverMeta.reason || inlineMeta.reason || '',
    lateMinutes: serverMeta.late_minutes ?? inlineMeta.late_minutes ?? null,
    entityType: serverMeta.entity_type || log.category || '',
  };

  const hasAnyMeta = Object.values(mergedMeta).some((v) => v !== null && v !== undefined && String(v).trim() !== '');
  return { text, meta: hasAnyMeta ? mergedMeta : null };
}

export default function ActivityLogs() {
  const { user } = useAuth();
  const isCeo = user?.role === 'ceo';

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Debounce search input cleanly so typing stays smooth and Enter/Submit works immediately
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === appliedSearch) return;
    const handle = window.setTimeout(() => {
      setAppliedSearch(trimmed);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(handle);
  }, [searchInput, appliedSearch]);

  const queryArgs = useMemo(
    () => ({
      page,
      per_page: 20,
      ...(appliedSearch ? { search: appliedSearch } : {}),
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
      ...(typeFilter ? { severity: typeFilter, type: typeFilter } : {}),
      ...(categoryFilter ? { category: categoryFilter } : {}),
    }),
    [page, appliedSearch, fromDate, toDate, typeFilter, categoryFilter],
  );

  const {
    data: logsRes,
    isFetching: loading,
    isError,
    error: queryError,
    refetch: load,
  } = useGetActivityLogsQuery(queryArgs);

  const d = logsRes?.data;
  const logs = Array.isArray(d?.logs) ? d.logs : [];
  const pagination = d?.pagination || null;
  const totalPages = pagination?.total_pages ?? pagination?.pages ?? 1;
  const leaves = Array.isArray(d?.leaves) ? d.leaves : [];
  const leaveSummary = d?.leave_summary || null;
  const serverSeverity = d?.severity_summary || null;
  const categorySummary = (d?.category_summary || {}) as Record<string, number>;
  const filtersApplied = d?.filters_applied || null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setPage(1);
  };

  const handleReset = () => {
    setSearchInput('');
    setAppliedSearch('');
    setFromDate('');
    setToDate('');
    setTypeFilter('');
    setCategoryFilter('');
    setPage(1);
    setExpandedId(null);
  };

  const handleSetToday = () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    setFromDate(today);
    setToDate(today);
    setPage(1);
  };

  const handleSetLast7Days = () => {
    const end = new Date();
    const start = new Date(end.getTime() - 6 * 86400000);
    setFromDate(start.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
    setToDate(end.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
    setPage(1);
  };

  const handleFromDateChange = (val: string) => {
    setFromDate(val);
    if (val && toDate && val > toDate) {
      setToDate(val);
    }
    setPage(1);
  };

  const handleToDateChange = (val: string) => {
    setToDate(val);
    if (val && fromDate && val < fromDate) {
      setFromDate(val);
    }
    setPage(1);
  };

  const toggleRow = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handlePageChange = (newPg: number) => {
    if (newPg < 1 || newPg > totalPages) return;
    setPage(newPg);
    setExpandedId(null);
  };

  // Full filtered CSV export (fetches up to 1,000 matching audit records across pages)
  const handleExportCSV = async () => {
    if (exportingCsv || (logs.length === 0 && !pagination?.total)) return;
    setExportingCsv(true);
    try {
      const exportRows: any[] = [];
      let curPage = 1;
      let maxPages = 1;

      while (curPage <= maxPages && exportRows.length < 1000) {
        const res = await executeApiRequest<any>({
          url: '/activity-logs',
          params: {
            page: curPage,
            per_page: 200,
            ...(appliedSearch ? { search: appliedSearch } : {}),
            ...(fromDate ? { from: fromDate } : {}),
            ...(toDate ? { to: toDate } : {}),
            ...(typeFilter ? { severity: typeFilter, type: typeFilter } : {}),
            ...(categoryFilter ? { category: categoryFilter } : {}),
          },
        });
        const pageLogs = res?.data?.logs || [];
        exportRows.push(...pageLogs);
        maxPages = Math.min(5, res?.data?.pagination?.total_pages ?? res?.data?.pagination?.pages ?? 1);
        if (pageLogs.length === 0) break;
        curPage += 1;
      }

      if (exportRows.length === 0) return;

      const headers = [
        'Timestamp (IST)',
        'Activity',
        'Category',
        'Severity',
        'Employee / Actor',
        'Employee Code',
        'Summary',
      ];
      const lines = [
        headers.map(escapeCsvCell).join(','),
        ...exportRows.map((l) => {
          const parsed = parseMessage(l);
          const cat = getActivityCategory(l);
          return [
            l.created_at || '',
            l.title || '',
            cat.label,
            l.type || 'info',
            l.employee_name || parsed.meta?.name || '',
            l.employee_code || parsed.meta?.code || '',
            parsed.text || '',
          ]
            .map(escapeCsvCell)
            .join(',');
        }),
      ];

      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `hrms_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      setExportingCsv(false);
    }
  };

  // Accurate severity counts from backend summary (fallback to current page only if absent)
  const severityCounts = useMemo(() => {
    if (serverSeverity) {
      return {
        total: Number(serverSeverity.total || 0),
        warning: Number(serverSeverity.warning || 0),
        error: Number(serverSeverity.error || 0),
        info: Number(serverSeverity.info || 0),
        success: Number(serverSeverity.success || 0),
      };
    }
    const counts = { total: logs.length, warning: 0, error: 0, info: 0, success: 0 };
    logs.forEach((l: any) => {
      const t = (l.type || 'info') as keyof typeof counts;
      if (t !== 'total' && counts[t] !== undefined) counts[t] += 1;
      else counts.info += 1;
    });
    return counts;
  }, [serverSeverity, logs]);

  const totalCurrent = severityCounts.total || 1;
  const warningPct = Math.round((severityCounts.warning / totalCurrent) * 100);
  const errorPct = Math.round((severityCounts.error / totalCurrent) * 100);
  const infoPct = Math.round((severityCounts.info / totalCurrent) * 100);
  const successPct = Math.round((severityCounts.success / totalCurrent) * 100);

  // Leave approval ratio
  const leaveTotal = leaveSummary?.total || 0;
  const leaveApprovedPct = leaveTotal > 0 ? Math.round((leaveSummary.approved / leaveTotal) * 100) : 0;
  const leavePendingPct = leaveTotal > 0 ? Math.round((leaveSummary.pending / leaveTotal) * 100) : 0;
  const leaveRejectedPct = leaveTotal > 0 ? Math.round((leaveSummary.rejected / leaveTotal) * 100) : 0;

  return (
    <div className="activity-logs-page" style={{ padding: '4px 0 24px 0' }}>
      {/* ── 1. Executive Audit Overview KPI Cards ── */}
      <div className="audit-overview-kpis animate-fade-in">
        {/* Total Audit Records */}
        <div
          className={`audit-kpi-card ${!typeFilter ? 'active' : ''}`}
          onClick={() => {
            setTypeFilter('');
            setPage(1);
          }}
          title="Click to view all audit logs"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon navy">
              <ClipboardList size={20} />
            </div>
            <span className="emp-kpi-badge">
              {isCeo ? 'Executive Trail' : 'Enterprise Trail'}
            </span>
          </div>
          <div className="emp-kpi-value">{severityCounts.total.toLocaleString()}</div>
          <div className="emp-kpi-label">Total System Logged Events</div>
        </div>

        {/* Flagged Review / Warnings */}
        <div
          className={`audit-kpi-card ${typeFilter === 'warning' ? 'active' : ''}`}
          onClick={() => {
            setTypeFilter(typeFilter === 'warning' ? '' : 'warning');
            setPage(1);
          }}
          title="Click to filter warning events"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon amber">
              <AlertTriangle size={20} />
            </div>
            <span className="emp-kpi-badge bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
              ● Requires Review
            </span>
          </div>
          <div className="emp-kpi-value text-amber-600 dark:text-amber-400">
            {severityCounts.warning.toLocaleString()}
          </div>
          <div className="emp-kpi-label">Flagged Warnings &amp; Incidents</div>
        </div>

        {/* System & Security Events */}
        <div
          className={`audit-kpi-card ${typeFilter === 'info' ? 'active' : ''}`}
          onClick={() => {
            setTypeFilter(typeFilter === 'info' ? '' : 'info');
            setPage(1);
          }}
          title="Click to filter operational info events"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon purple">
              <ShieldCheck size={20} />
            </div>
            <span className="emp-kpi-badge bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30">
              Verified
            </span>
          </div>
          <div className="emp-kpi-value text-violet-600 dark:text-violet-400">
            {severityCounts.info.toLocaleString()}
          </div>
          <div className="emp-kpi-label">Operational &amp; Auth Events</div>
        </div>

        {/* Leave Clearance Rate */}
        <div className="audit-kpi-card" title="Leave clearance compliance">
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon green">
              <TrendingUp size={20} />
            </div>
            <span className="emp-kpi-badge bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
              {leaveSummary && leaveTotal > 0
                ? `${leaveSummary.approved}/${leaveTotal} Approved`
                : 'No Submissions'}
            </span>
          </div>
          <div className="emp-kpi-value text-emerald-600 dark:text-emerald-400">
            {leaveTotal > 0 ? `${leaveApprovedPct}%` : '—'}
          </div>
          <div className="emp-kpi-label">Leave Clearance Rate</div>
        </div>
      </div>

      {/* ── 2. Search, Category, Severity & Date Filter Toolbar ── */}
      <div
        className="search-bar animate-fade-in"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          marginBottom: 20,
          padding: '16px 18px',
          background: 'var(--bg-card)',
          borderRadius: 16,
          border: '1px solid var(--border)',
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          {/* Search Field */}
          <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: 8, flex: '1 1 280px', minWidth: 240 }}>
            <div style={{ position: 'relative', width: '100%' }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  left: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                placeholder="Search employee name, code, activity, or summary..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 36px 9px 38px',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-2)',
                  color: 'var(--text-primary)',
                  fontSize: 13.5,
                  outline: 'none',
                  transition: 'border-color 0.18s, box-shadow 0.18s',
                }}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedSearch('');
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    padding: 4,
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ padding: '9px 18px', borderRadius: 10, fontSize: 13, fontWeight: 600 }}
            >
              Search
            </button>
          </form>

          {/* Severity Dropdown */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Filter size={15} style={{ color: 'var(--text-muted)' }} />
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by severity"
              style={{
                padding: '8px 12px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'var(--surface-2)',
                color: 'var(--text-primary)',
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              {SEVERITY_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {/* Date range filters */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Calendar size={15} style={{ color: 'var(--text-muted)' }} />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => handleFromDateChange(e.target.value)}
              aria-label="From date"
              style={{
                padding: '7px 10px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--surface-2)',
                color: 'var(--text-primary)',
                fontSize: 12.5,
              }}
            />
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => handleToDateChange(e.target.value)}
              aria-label="To date"
              style={{
                padding: '7px 10px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--surface-2)',
                color: 'var(--text-primary)',
                fontSize: 12.5,
              }}
            />
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleSetToday}
              title="Set date range to today"
              style={{ fontSize: 11.5, padding: '6px 10px', borderRadius: 8 }}
            >
              Today
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleSetLast7Days}
              title="Set date range to last 7 days"
              style={{ fontSize: 11.5, padding: '6px 10px', borderRadius: 8 }}
            >
              7D
            </button>
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => load()}
              title="Refresh Logs"
              aria-label="Refresh logs"
              style={{ padding: '8px 12px', borderRadius: 9 }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin-fast' : ''} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReset}
              style={{ padding: '8px 14px', borderRadius: 9, fontSize: 13 }}
            >
              Reset
            </button>
          </div>
        </div>

        {/* Quick Filter Severity Chips + Functional Domain Category Chips */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            paddingTop: 8,
            borderTop: '1px solid var(--border)',
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>Severity:</span>
          <button
            type="button"
            className={`audit-filter-chip ${typeFilter === '' ? 'active' : ''}`}
            onClick={() => {
              setTypeFilter('');
              setPage(1);
            }}
          >
            All ({severityCounts.total})
          </button>
          <button
            type="button"
            className={`audit-filter-chip ${typeFilter === 'warning' ? 'active' : ''}`}
            onClick={() => {
              setTypeFilter(typeFilter === 'warning' ? '' : 'warning');
              setPage(1);
            }}
            style={typeFilter === 'warning' ? { background: '#ea580c', borderColor: '#ea580c', color: '#fff' } : {}}
          >
            <AlertTriangle size={13} style={{ color: typeFilter === 'warning' ? '#fff' : '#ea580c' }} />
            Warnings ({severityCounts.warning})
          </button>
          <button
            type="button"
            className={`audit-filter-chip ${typeFilter === 'error' ? 'active' : ''}`}
            onClick={() => {
              setTypeFilter(typeFilter === 'error' ? '' : 'error');
              setPage(1);
            }}
            style={typeFilter === 'error' ? { background: '#ef4444', borderColor: '#ef4444', color: '#fff' } : {}}
          >
            <AlertCircle size={13} style={{ color: typeFilter === 'error' ? '#fff' : '#ef4444' }} />
            Errors ({severityCounts.error})
          </button>
          <button
            type="button"
            className={`audit-filter-chip ${typeFilter === 'info' ? 'active' : ''}`}
            onClick={() => {
              setTypeFilter(typeFilter === 'info' ? '' : 'info');
              setPage(1);
            }}
          >
            <Info size={13} style={{ color: typeFilter === 'info' ? '#fff' : '#2563eb' }} />
            Info ({severityCounts.info})
          </button>
          <button
            type="button"
            className={`audit-filter-chip ${typeFilter === 'success' ? 'active' : ''}`}
            onClick={() => {
              setTypeFilter(typeFilter === 'success' ? '' : 'success');
              setPage(1);
            }}
            style={typeFilter === 'success' ? { background: '#10b981', borderColor: '#10b981', color: '#fff' } : {}}
          >
            <CheckCircle2 size={13} style={{ color: typeFilter === 'success' ? '#fff' : '#10b981' }} />
            Success ({severityCounts.success})
          </button>

          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginLeft: 8 }}>
            Domain:
          </span>
          {CATEGORY_OPTIONS.map((cat) => {
            const active = categoryFilter === cat.value;
            const catCount = cat.value ? categorySummary[cat.value] : undefined;
            return (
              <button
                key={cat.value || 'all-cat'}
                type="button"
                className={`audit-filter-chip ${active ? 'active' : ''}`}
                onClick={() => {
                  setCategoryFilter(active && cat.value ? '' : cat.value);
                  setPage(1);
                }}
              >
                {cat.label}
                {typeof catCount === 'number' && catCount > 0 ? ` (${catCount})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── 3. Main Two-Column Layout ── */}
      <div className="activity-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 20 }}>
        {/* Left Column: System Activities Table */}
        <div
          className="card"
          style={{
            padding: 0,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 16,
          }}
        >
          <div
            style={{
              padding: '16px 22px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-card)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: '#eff6ff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#1d4ed8',
                }}
              >
                <Activity size={18} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                  System Activities &amp; Audit Trail
                </h3>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {isCeo
                    ? 'Executive compliance stream across HR, attendance, payroll & security'
                    : 'Immutable event stream for HR compliance & operations'}
                </span>
              </div>
            </div>
            {pagination && (
              <span
                className="badge"
                style={{
                  background: 'var(--surface-2)',
                  color: 'var(--text-secondary)',
                  padding: '5px 12px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {Number(pagination.total || 0).toLocaleString()} Records
              </span>
            )}
          </div>

          {loading && logs.length === 0 ? (
            <div className="loading-container" style={{ minHeight: 340 }}>
              <div className="spinner" />
            </div>
          ) : isError && logs.length === 0 ? (
            <div
              className="table-empty"
              style={{
                minHeight: 340,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 10,
                padding: '0 24px',
                textAlign: 'center',
              }}
            >
              <AlertCircle size={38} style={{ color: '#ef4444', opacity: 0.85 }} />
              <p style={{ color: 'var(--text-primary)', margin: 0, fontWeight: 600 }}>
                {String((queryError as any)?.data?.message || (queryError as any)?.message || 'Unable to load audit logs for the selected filters.')}
              </p>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleReset}>
                Reset Date &amp; Filters
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div
              className="table-empty"
              style={{
                minHeight: 340,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <ClipboardList size={38} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
              <p style={{ color: 'var(--text-muted)', margin: 0, fontWeight: 500 }}>
                No audit logs found matching the selected criteria.
              </p>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleReset}>
                Clear All Filters
              </button>
            </div>
          ) : (
            <div className="table-container activity-log-table-wrap" style={{ overflowX: 'auto' }}>
              <table className="activity-log-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1.5px solid var(--border)', background: 'var(--surface-2)' }}>
                    <th style={{ width: '44px', padding: '12px 14px' }}></th>
                    <th
                      style={{
                        padding: '12px 16px',
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      Timestamp
                    </th>
                    <th
                      style={{
                        padding: '12px 16px',
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      Activity
                    </th>
                    <th
                      style={{
                        padding: '12px 16px',
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      Severity
                    </th>
                    <th
                      style={{
                        padding: '12px 16px',
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      Summary
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log: any) => {
                    const parsed = parseMessage(log);
                    const isExpanded = expandedId === log.id;
                    const cat = getActivityCategory(log);
                    const sev = log.type || 'info';

                    return (
                      <React.Fragment key={log.id}>
                        <tr
                          onClick={() => toggleRow(log.id)}
                          style={{
                            borderBottom: '1px solid var(--border)',
                            cursor: 'pointer',
                            background: isExpanded ? 'var(--surface-2)' : 'transparent',
                            transition: 'background 0.18s ease',
                          }}
                          onMouseEnter={(e) => {
                            if (!isExpanded) e.currentTarget.style.background = 'rgba(37, 99, 235, 0.03)';
                          }}
                          onMouseLeave={(e) => {
                            if (!isExpanded) e.currentTarget.style.background = 'transparent';
                          }}
                        >
                          <td style={{ textAlign: 'center', padding: '14px 10px', color: 'var(--text-muted)' }}>
                            <div
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: 6,
                                background: isExpanded ? 'var(--primary)' : 'var(--surface-2)',
                                color: isExpanded ? '#fff' : 'var(--text-secondary)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </div>
                          </td>
                          <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                              <Clock size={13} style={{ color: 'var(--text-muted)' }} />
                              {log.created_at}
                            </div>
                          </td>
                          <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-primary)' }}>
                                {log.title}
                              </span>
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  padding: '2px 7px',
                                  borderRadius: 999,
                                  background: cat.bg,
                                  color: cat.color,
                                }}
                              >
                                {cat.label}
                              </span>
                            </div>
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            {sev === 'warning' && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '3px 9px',
                                  borderRadius: 999,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  background: '#fff7ed',
                                  color: '#ea580c',
                                  border: '1px solid rgba(234, 88, 12, 0.2)',
                                }}
                              >
                                <AlertTriangle size={12} />
                                Warning
                              </span>
                            )}
                            {sev === 'error' && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '3px 9px',
                                  borderRadius: 999,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  background: '#fef2f2',
                                  color: '#ef4444',
                                  border: '1px solid rgba(239, 68, 68, 0.2)',
                                }}
                              >
                                <AlertCircle size={12} />
                                Error
                              </span>
                            )}
                            {sev === 'success' && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '3px 9px',
                                  borderRadius: 999,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  background: '#ecfdf5',
                                  color: '#10b981',
                                  border: '1px solid rgba(16, 185, 129, 0.2)',
                                }}
                              >
                                <CheckCircle2 size={12} />
                                Success
                              </span>
                            )}
                            {sev !== 'warning' && sev !== 'error' && sev !== 'success' && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '3px 9px',
                                  borderRadius: 999,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  background: '#eff6ff',
                                  color: '#2563eb',
                                  border: '1px solid rgba(37, 99, 235, 0.2)',
                                }}
                              >
                                <Info size={12} />
                                Info
                              </span>
                            )}
                          </td>
                          <td
                            style={{
                              padding: '14px 16px',
                              fontSize: 13,
                              color: 'var(--text-secondary)',
                              maxWidth: 320,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {parsed.text}
                          </td>
                        </tr>

                        {/* Expanded details view */}
                        {isExpanded && (
                          <tr
                            key={`expand-${log.id}`}
                            style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--border)' }}
                          >
                            <td></td>
                            <td colSpan={4} style={{ padding: '18px 22px' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                                {/* Detailed message text */}
                                <div
                                  style={{
                                    background: 'var(--bg-card)',
                                    padding: '14px 16px',
                                    borderRadius: 10,
                                    border: '1px solid var(--border)',
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                                    <FileSpreadsheet size={15} style={{ color: 'var(--primary)' }} />
                                    <h4 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                                      Event Narrative
                                    </h4>
                                    {log.event_type && (
                                      <span
                                        style={{
                                          marginLeft: 'auto',
                                          fontSize: 11,
                                          fontFamily: 'monospace',
                                          color: 'var(--text-muted)',
                                        }}
                                      >
                                        {log.event_type}
                                      </span>
                                    )}
                                  </div>
                                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                                    {parsed.text}
                                  </p>
                                </div>

                                {/* Structured Metadata Cards */}
                                {parsed.meta && (
                                  <div
                                    style={{
                                      display: 'grid',
                                      gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                                      gap: 12,
                                    }}
                                  >
                                    {parsed.meta.name && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '10px 14px',
                                          background: 'var(--bg-card)',
                                          borderRadius: 10,
                                          border: '1px solid var(--border)',
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: 30,
                                            height: 30,
                                            borderRadius: 8,
                                            background: '#eff6ff',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#2563eb',
                                          }}
                                        >
                                          <User size={15} />
                                        </div>
                                        <div>
                                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                            Actor / Employee
                                          </div>
                                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                                            {parsed.meta.name}
                                            {parsed.meta.code ? ` (#${parsed.meta.code})` : ''}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                    {parsed.meta.time && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '10px 14px',
                                          background: 'var(--bg-card)',
                                          borderRadius: 10,
                                          border: '1px solid var(--border)',
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: 30,
                                            height: 30,
                                            borderRadius: 8,
                                            background: '#f5f3ff',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#7c3aed',
                                          }}
                                        >
                                          <Clock size={15} />
                                        </div>
                                        <div>
                                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                            Action Timestamp
                                          </div>
                                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                                            {parsed.meta.time}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                    {parsed.meta.device && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '10px 14px',
                                          background: 'var(--bg-card)',
                                          borderRadius: 10,
                                          border: '1px solid var(--border)',
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: 30,
                                            height: 30,
                                            borderRadius: 8,
                                            background: '#ecfeff',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#0891b2',
                                          }}
                                        >
                                          <Laptop size={15} />
                                        </div>
                                        <div>
                                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                            Device / Platform
                                          </div>
                                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                                            {parsed.meta.device}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                    {parsed.meta.ipAddress && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '10px 14px',
                                          background: 'var(--bg-card)',
                                          borderRadius: 10,
                                          border: '1px solid var(--border)',
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: 30,
                                            height: 30,
                                            borderRadius: 8,
                                            background: '#f1f5f9',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#475569',
                                          }}
                                        >
                                          <Globe size={15} />
                                        </div>
                                        <div>
                                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                            Network Origin
                                          </div>
                                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                                            {parsed.meta.ipAddress}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                    {parsed.meta.lat && parsed.meta.lng && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '10px 14px',
                                          background: 'var(--bg-card)',
                                          borderRadius: 10,
                                          border: '1px solid var(--border)',
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: 30,
                                            height: 30,
                                            borderRadius: 8,
                                            background: '#ecfdf5',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#059669',
                                          }}
                                        >
                                          <MapPin size={15} />
                                        </div>
                                        <div>
                                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                            GPS Geolocation
                                          </div>
                                          <a
                                            href={`https://www.google.com/maps?q=${parsed.meta.lat},${parsed.meta.lng}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            style={{
                                              fontSize: 12.5,
                                              fontWeight: 600,
                                              color: 'var(--primary)',
                                              textDecoration: 'none',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: 4,
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            {parseFloat(parsed.meta.lat).toFixed(4)},{' '}
                                            {parseFloat(parsed.meta.lng).toFixed(4)}
                                            <ExternalLink size={11} />
                                          </a>
                                          {parsed.meta.accuracy && (
                                            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 4 }}>
                                              (±{parsed.meta.accuracy}m)
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    )}
                                    {(parsed.meta.decision || parsed.meta.reason || parsed.meta.lateMinutes) && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '10px 14px',
                                          background: 'var(--bg-card)',
                                          borderRadius: 10,
                                          border: '1px solid var(--border)',
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: 30,
                                            height: 30,
                                            borderRadius: 8,
                                            background: '#fff7ed',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#ea580c',
                                          }}
                                        >
                                          <ShieldCheck size={15} />
                                        </div>
                                        <div>
                                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                            Context / Decision
                                          </div>
                                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                                            {[
                                              parsed.meta.decision ? `Decision: ${parsed.meta.decision}` : '',
                                              parsed.meta.lateMinutes ? `${parsed.meta.lateMinutes}m late` : '',
                                              parsed.meta.reason ? parsed.meta.reason : '',
                                            ]
                                              .filter(Boolean)
                                              .join(' · ')}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Controls */}
          {pagination && totalPages > 1 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '14px 22px',
                borderTop: '1px solid var(--border)',
                background: 'var(--bg-card)',
              }}
            >
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                Showing page <strong style={{ color: 'var(--text-primary)' }}>{page}</strong> of{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{totalPages}</strong> (
                {Number(pagination.total || 0).toLocaleString()} total)
              </span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => handlePageChange(1)}
                  disabled={page === 1}
                  title="First page"
                >
                  «
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page === 1}
                >
                  Prev
                </button>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: 32,
                    height: 28,
                    borderRadius: 6,
                    background: 'var(--surface-2)',
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--primary)',
                  }}
                >
                  {page}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= totalPages}
                >
                  Next
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => handlePageChange(totalPages)}
                  disabled={page >= totalPages}
                  title="Last page"
                >
                  »
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Analytics, Recent Leaves, and Audit Intelligence */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Card 1: Leaves Stats (Date Range) */}
          <div className="card" style={{ padding: '18px 20px', borderRadius: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid var(--border)',
                paddingBottom: 12,
                marginBottom: 14,
              }}
            >
              <h3
                style={{
                  margin: 0,
                  fontSize: 14,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--text-primary)',
                }}
              >
                <CheckSquare size={16} style={{ color: 'var(--primary)' }} />
                Leaves Status Overview
              </h3>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  background: 'var(--surface-2)',
                  padding: '2px 8px',
                  borderRadius: 6,
                }}
              >
                {fromDate || toDate ? 'Filtered Range' : 'All Recent'}
              </span>
            </div>

            {leaveSummary ? (
              <>
                <div className="audit-progress-bar">
                  <div
                    className="audit-progress-segment"
                    style={{ width: `${leaveApprovedPct}%`, background: '#10b981' }}
                    title={`Approved: ${leaveApprovedPct}%`}
                  />
                  <div
                    className="audit-progress-segment"
                    style={{ width: `${leavePendingPct}%`, background: '#f59e0b' }}
                    title={`Pending: ${leavePendingPct}%`}
                  />
                  <div
                    className="audit-progress-segment"
                    style={{ width: `${leaveRejectedPct}%`, background: '#ef4444' }}
                    title={`Rejected: ${leaveRejectedPct}%`}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div
                    style={{
                      background: 'var(--surface-2)',
                      padding: '10px 12px',
                      borderRadius: 10,
                      textAlign: 'center',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                      Total Submissions
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginTop: 2 }}>
                      {leaveSummary.total}
                    </div>
                  </div>
                  <div
                    style={{
                      background: '#fffbeb',
                      padding: '10px 12px',
                      borderRadius: 10,
                      textAlign: 'center',
                      border: '1px solid rgba(245, 158, 11, 0.25)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: '#b45309' }}>Pending Review</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: '#f59e0b', marginTop: 2 }}>
                      {leaveSummary.pending}
                    </div>
                  </div>
                  <div
                    style={{
                      background: '#ecfdf5',
                      padding: '10px 12px',
                      borderRadius: 10,
                      textAlign: 'center',
                      border: '1px solid rgba(16, 185, 129, 0.25)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: '#047857' }}>Approved</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: '#10b981', marginTop: 2 }}>
                      {leaveSummary.approved}
                    </div>
                  </div>
                  <div
                    style={{
                      background: '#fef2f2',
                      padding: '10px 12px',
                      borderRadius: 10,
                      textAlign: 'center',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: '#b91c1c' }}>Rejected</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: '#ef4444', marginTop: 2 }}>
                      {leaveSummary.rejected}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '14px 0', fontSize: 12 }}>
                Loading leave summary...
              </div>
            )}
          </div>

          {/* Card 2: Recent Leave Submissions */}
          <div className="card" style={{ padding: '18px 20px', borderRadius: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid var(--border)',
                paddingBottom: 12,
                marginBottom: 12,
              }}
            >
              <h3
                style={{
                  margin: 0,
                  fontSize: 14,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--text-primary)',
                }}
              >
                <Clock size={16} style={{ color: 'var(--primary)' }} />
                Recent Leave Submissions
              </h3>
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                {leaves.length} records
              </span>
            </div>

            {loading && leaves.length === 0 ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}>
                <div className="spinner" />
              </div>
            ) : leaves.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '30px 0', fontSize: 12 }}>
                No leaves submitted in this range.
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  maxHeight: '340px',
                  overflowY: 'auto',
                  paddingRight: 4,
                }}
              >
                {leaves.slice(0, 10).map((l: any) => {
                  const empInitials = (l.employee_name || 'U')
                    .split(' ')
                    .map((n: string) => n[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();
                  const statusColors: Record<string, { bg: string; color: string }> = {
                    approved: { bg: '#ecfdf5', color: '#059669' },
                    pending: { bg: '#fffbeb', color: '#d97706' },
                    rejected: { bg: '#fef2f2', color: '#dc2626' },
                  };
                  const badge = statusColors[l.status] || {
                    bg: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                  };

                  return (
                    <div
                      key={l.id}
                      style={{
                        padding: '11px 13px',
                        borderRadius: 10,
                        background: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: '50%',
                              background: '#eff6ff',
                              color: '#2563eb',
                              fontWeight: 800,
                              fontSize: 10,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {empInitials}
                          </div>
                          <span style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--text-primary)' }}>
                            {l.employee_name}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: badge.bg,
                            color: badge.color,
                            textTransform: 'capitalize',
                          }}
                        >
                          {l.status}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-secondary)' }}>
                        <span style={{ fontWeight: 600 }}>{l.leave_type || l.type}</span>
                        <span>•</span>
                        <span>
                          {l.start_date} to {l.end_date} ({l.days}d)
                        </span>
                      </div>

                      {l.reason && (
                        <div
                          style={{
                            color: 'var(--text-muted)',
                            fontSize: 11,
                            fontStyle: 'italic',
                            background: 'var(--bg-card)',
                            padding: '5px 8px',
                            borderRadius: 6,
                            border: '1px solid var(--border)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          &ldquo;{l.reason}&rdquo;
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 3: Audit Intelligence & Export */}
          <div className="audit-intel-card animate-fade-in" style={{ borderRadius: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid var(--border)',
                paddingBottom: 12,
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={16} style={{ color: '#2563eb' }} />
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Audit Health &amp; Intelligence
                </h3>
              </div>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#059669',
                  background: '#ecfdf5',
                  padding: '3px 8px',
                  borderRadius: 999,
                }}
              >
                <span className="audit-pulse-dot" />
                Live Audited
              </span>
            </div>

            {/* Severity Breakdown Bar */}
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 11,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  marginBottom: 6,
                }}
              >
                <span>Event Distribution</span>
                <span>Full Filtered Window</span>
              </div>
              <div className="audit-progress-bar" style={{ margin: 0 }}>
                <div style={{ width: `${warningPct}%`, background: '#ea580c' }} title={`Warnings: ${warningPct}%`} />
                <div style={{ width: `${errorPct}%`, background: '#ef4444' }} title={`Errors: ${errorPct}%`} />
                <div style={{ width: `${infoPct}%`, background: '#2563eb' }} title={`Info: ${infoPct}%`} />
                <div style={{ width: `${successPct}%`, background: '#10b981' }} title={`Success: ${successPct}%`} />
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 10.5,
                  color: 'var(--text-muted)',
                  marginTop: 6,
                }}
              >
                <span style={{ color: '#ea580c', fontWeight: 600 }}>{warningPct}% Warn</span>
                <span style={{ color: '#2563eb', fontWeight: 600 }}>{infoPct}% Info</span>
                <span style={{ color: '#10b981', fontWeight: 600 }}>{successPct}% OK</span>
                <span style={{ color: '#ef4444', fontWeight: 600 }}>{errorPct}% Err</span>
              </div>
            </div>

            {/* Security & System Metadata Rows */}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="audit-intel-row">
                <span style={{ color: 'var(--text-muted)' }}>Active Query Window</span>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  {filtersApplied?.from && filtersApplied?.to
                    ? `${filtersApplied.from} → ${filtersApplied.to}`
                    : 'Last 30 Days'}
                </span>
              </div>
              <div className="audit-intel-row">
                <span style={{ color: 'var(--text-muted)' }}>Max Query Window</span>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Up to 90 Days</span>
              </div>
              <div className="audit-intel-row">
                <span style={{ color: 'var(--text-muted)' }}>Role Scope</span>
                <span style={{ fontWeight: 600, color: '#2563eb' }}>
                  {isCeo ? 'Executive Command' : 'HR Compliance'}
                </span>
              </div>
            </div>

            {/* Export CSV Button */}
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={exportingCsv || Number(pagination?.total ?? logs.length) === 0}
              className="btn btn-secondary"
              style={{
                width: '100%',
                marginTop: 14,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '9px 16px',
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 600,
                cursor: exportingCsv || Number(pagination?.total ?? logs.length) === 0 ? 'not-allowed' : 'pointer',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
              }}
            >
              <Download size={14} />
              {exportingCsv ? 'Preparing CSV Export...' : 'Export Audit Trail (CSV)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
