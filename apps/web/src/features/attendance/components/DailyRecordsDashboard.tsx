'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CloudDownload,
  Coffee,
  Filter,
  Laptop,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '@/lib/api/client';
import { computeTimers } from '@/features/attendance/hooks/useAttendanceTimer';
import MonthlyAttendanceDownloadModal from './MonthlyAttendanceDownloadModal';
import { detectDeviceInfo, formatDeviceLines } from '@/utils/deviceInfo';
import StatusBadge from '@/components/ui/StatusBadge';

export interface DailyRecordsDashboardProps {
  records: any[];
  pagination: { page: number; total: number; per_page?: number } | null;
  loading: boolean;
  isViyana: boolean;
  cfg: any;
  selectedDate: string;
  statusFilter: string;
  search: string;
  page: number;
  perPage: number;
  activeView: string;
  updatingId: any;
  onChangeView: (view: string) => void;
  onChangeSearch: (q: string) => void;
  onApplyFilter: (nextDate: string, nextStatus: string) => void;
  onChangePage: (nextPage: number) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onOpenAdd: () => void;
  onSelectEmployee: (empId: string) => void;
  onEditRecord: (record: any) => void;
  onUpdateStatus: (record: any, nextStatus: string) => void;
}

const STATUS_OPTIONS = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'absent', label: 'Absent' },
  { value: 'early_checkout', label: 'Early Checkout' },
  { value: 'half_day', label: 'Half Day' },
];

function padTwo(val: number | undefined | null): string {
  const n = Math.max(0, Number(val) || 0);
  return n < 10 ? `0${n}` : String(n);
}

function formatDisplayDate(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 'All Dates';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayPad = String(d).padStart(2, '0');
  const monthName = dt.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${dayPad}. ${monthName} ${y}`;
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function format12HourTime(t?: string): string {
  if (!t) return '';
  const str = String(t).trim();
  const part = str.includes(' ') ? str.split(' ')[1] : str;
  const [hStr, mStr] = part.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return part.slice(0, 5);
  const m = mStr ? mStr.slice(0, 2) : '00';
  const hour = h % 12 || 12;
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${hour}:${m} ${ampm}`;
}

function formatSeconds(seconds: number): string {
  const safe = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function hrNetHours(record: any, isViyana = false): string {
  if (!record?.check_in) return '—';
  if (isViyana) {
    return formatSeconds(computeTimers(record, { isViyana: true }).productive);
  }
  const isCheckedIn = Boolean(record.check_in && !record.check_out && !record.is_checked_out);
  if (!isCheckedIn) {
    return (
      record?.net_working_hours ||
      record?.working_hours ||
      formatSeconds(computeTimers(record, { isViyana: false }).productive)
    );
  }
  return formatSeconds(computeTimers(record, { isViyana: false }).productive);
}

function getDeviceLabel(record: any): string {
  if (!record) return '—';
  if (record.checkin_device === 'Biometric Scanner') return 'Biometric Scanner';
  if (record.checkin_device) return record.checkin_device;
  if (record.checkin_user_agent) {
    const di = detectDeviceInfo(record.checkin_user_agent);
    const lines = formatDeviceLines(di);
    return lines[0] || 'Web Browser';
  }
  return '—';
}

function AvatarCircle({ name, image }: { name: string; image?: string | null }) {
  const [failed, setFailed] = useState(false);
  const src = image
    ? /^(https?:|data:|blob:)/.test(image)
      ? image
      : `${String(API_BASE_URL || '/api/v1').replace(/\/+$/, '')}/${String(image).replace(/^\/+/, '')}`
    : '';
  const initials = String(name || '?')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setFailed(true)}
        className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
      />
    );
  }

  return (
    <div className="w-9 h-9 rounded-full bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
      {initials}
    </div>
  );
}

/**
 * HR Daily Records view styled identically to WeeklyAttendanceDashboard
 * matching Worexa HRMS White & Blue Enterprise cards, toolbar, and table tokens.
 */
export default function DailyRecordsDashboard({
  records,
  pagination,
  loading,
  isViyana,
  cfg,
  selectedDate,
  statusFilter,
  search,
  page,
  perPage,
  activeView,
  updatingId,
  onChangeView,
  onChangeSearch,
  onApplyFilter,
  onChangePage,
  onRefresh,
  onOpenSettings,
  onOpenAdd,
  onSelectEmployee,
  onEditRecord,
  onUpdateStatus,
}: DailyRecordsDashboardProps) {
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const todayStr = new Date().toISOString().slice(0, 10);

  const totalScheduledCount = pagination ? pagination.total : records.length;
  const presentCount = records.filter((r) => r.status === 'present' || r.status === 'half_day').length;
  const lateCount = records.filter(
    (r) => r.status === 'late' || (r.late_minutes && Number(r.late_minutes) > 0),
  ).length;
  const onBreakCount = records.filter(
    (r) =>
      r.active_activity_type === 'lunch' ||
      r.active_activity_type === 'evening' ||
      r.active_activity_type === 'break' ||
      (Array.isArray(r.breaks) && r.breaks.some((b: any) => b.status === 'active')),
  ).length;
  const absentCount = records.filter((r) => r.status === 'absent').length;

  const activeFilterCount = (statusFilter ? 1 : 0) + (selectedDate ? 1 : 0);
  const totalPages = pagination ? Math.max(1, Math.ceil(pagination.total / perPage)) : 1;

  const [showDownloadModal, setShowDownloadModal] = useState(false);

  const kpiCards = useMemo(
    () => [
      {
        key: '',
        title: 'Total Records',
        value: padTwo(totalScheduledCount),
        subtitle: selectedDate ? `Date: ${formatDisplayDate(selectedDate)}` : 'All recorded dates',
        Icon: Users,
        clickable: true,
      },
      {
        key: 'present',
        title: 'Present in Office / WFH',
        value: padTwo(presentCount),
        subtitle: `${onBreakCount} Currently on Break`,
        Icon: UserCheck,
        clickable: true,
      },
      {
        key: 'late',
        title: 'Late Entry',
        value: padTwo(lateCount),
        subtitle: `Late after ${cfg?.late_after || '09:40'}`,
        Icon: Clock3,
        clickable: true,
      },
      {
        key: 'absent',
        title: 'Absent',
        value: padTwo(absentCount),
        subtitle: 'Without Check-In',
        Icon: AlertCircle,
        clickable: true,
      },
    ],
    [totalScheduledCount, presentCount, onBreakCount, lateCount, absentCount, selectedDate, cfg],
  );

  return (
    <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
      {/* Top Header */}
      <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-tight">
            Employee Attendance
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1 mb-0 leading-relaxed">
            Monitor live punches, break timers, locations &amp; daily attendance logs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Unified Segmented Tabs */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {[
              { key: 'weekly', label: 'Weekly Overview' },
              { key: 'records', label: 'Daily Records' },
              { key: 'sheet', label: 'Daily Work Update' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeView(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeView === tab.key
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Rules & Settings"
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Settings size={14} />
            <span className="hidden sm:inline">Settings</span>
          </button>

          <button
            type="button"
            onClick={onOpenAdd}
            title="Add or Update Attendance Record"
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus size={14} />
            <span className="hidden sm:inline">Add Record</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDownloadModal(true)}
            disabled={loading}
            title="Download Monthly Employee Attendance (.xlsx)"
            className="h-9 sm:h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs sm:text-[13px] font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer transition-colors whitespace-nowrap"
          >
            <span>Download</span>
            <CloudDownload size={15} />
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="px-5 sm:px-6 pb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {kpiCards.map(({ key, title, value, subtitle, Icon }) => {
          const isSelected = statusFilter === key && (key !== '' || statusFilter === '');
          const isHighlight = key !== '' && statusFilter === key;
          return (
            <button
              key={title}
              type="button"
              onClick={() => onApplyFilter(selectedDate, statusFilter === key ? '' : key)}
              className={`text-left rounded-xl border p-4 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                isHighlight || (key === '' && isSelected)
                  ? key === ''
                    ? 'bg-white dark:bg-[#0f172a] border-slate-200 dark:border-slate-800 hover:border-blue-300'
                    : 'bg-blue-50/60 dark:bg-blue-950/30 border-blue-500 ring-2 ring-blue-500/15'
                  : 'bg-white dark:bg-[#0f172a] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                  <Icon size={13} />
                </span>
                <span className="text-xs sm:text-[13px] font-semibold leading-none">{title}</span>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums leading-none">
                  {value}
                </div>
                <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1.5 leading-snug">
                  {subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Search, Filter & Date Toolbar */}
      <div className="px-5 sm:px-6 py-3.5 border-t border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#111827]">
        <div className="w-full sm:w-72 md:w-80">
          <div className="input-icon-wrap">
            <Search size={15} />
            <input
              type="text"
              value={search}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Search employee, code, or dept..."
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 ml-auto relative">
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh daily records"
            className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>

          {/* Status Filter Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowFilterMenu((v) => !v)}
              className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                activeFilterCount > 0 || showFilterMenu
                  ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Filter size={13} />
              <span>Filter {padTwo(activeFilterCount)}</span>
            </button>

            {showFilterMenu && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 shadow-xl p-3.5 z-30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Filter Daily Records
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFilterMenu(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Attendance Status
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onApplyFilter(selectedDate, '')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                        statusFilter === ''
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      All
                    </button>
                    {STATUS_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onApplyFilter(selectedDate, statusFilter === opt.value ? '' : opt.value)
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                          statusFilter === opt.value
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Date Scope
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => onApplyFilter(todayStr, statusFilter)}
                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        selectedDate === todayStr
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyFilter('', statusFilter)}
                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        selectedDate === ''
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      All Dates
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Formatted Date Picker Pill */}
          <div className="inline-flex items-center h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => onApplyFilter(shiftDate(selectedDate, -1), statusFilter)}
              title="Previous day"
              className="h-full px-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 cursor-pointer border-r border-slate-200 dark:border-slate-700"
            >
              <ChevronLeft size={14} />
            </button>
            <label className="relative h-full px-3.5 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
              <Calendar size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
              <span>{formatDisplayDate(selectedDate)}</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => onApplyFilter(e.target.value, statusFilter)}
                aria-label="Filter by date"
                className="absolute inset-0 opacity-0 cursor-pointer"
                style={{ minHeight: '100%', padding: 0, border: 'none' }}
              />
            </label>
            <button
              type="button"
              onClick={() => onApplyFilter(shiftDate(selectedDate, 1), statusFilter)}
              title="Next day"
              className="h-full px-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 cursor-pointer border-l border-slate-200 dark:border-slate-700"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Active Filter Chips Strip */}
      <div className="px-5 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-900/25">
        <div className="flex flex-wrap items-center gap-2">
          {selectedDate ? (
            <button
              type="button"
              onClick={() => onApplyFilter('', statusFilter)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-rose-300 cursor-pointer"
            >
              <span>Date: {selectedDate}</span>
              <X size={12} className="text-slate-400" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onApplyFilter(todayStr, statusFilter)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-blue-400 cursor-pointer"
            >
              <span>All Dates</span>
              <Plus size={11} className="text-slate-400" />
            </button>
          )}

          {statusFilter ? (
            <button
              type="button"
              onClick={() => onApplyFilter(selectedDate, '')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs font-semibold text-blue-700 dark:text-blue-300 cursor-pointer"
            >
              <span>Status: {STATUS_OPTIONS.find((s) => s.value === statusFilter)?.label || statusFilter}</span>
              <X size={12} />
            </button>
          ) : (
            STATUS_OPTIONS.slice(0, 3).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onApplyFilter(selectedDate, opt.value)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <span>{opt.label}</span>
                <Plus size={11} className="text-slate-400" />
              </button>
            ))
          )}
        </div>

        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          {pagination ? `${pagination.total} Records` : `${records.length} Records`}
        </span>
      </div>

      {/* Daily Records Table */}
      <div className="overflow-x-auto">
        {loading && records.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-slate-500 text-xs sm:text-sm">
            <Loader2 className="animate-spin text-blue-600" size={22} />
            <span>Loading daily attendance records…</span>
          </div>
        ) : records.length === 0 ? (
          <div className="py-14 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            No attendance records found matching your filters.
          </div>
        ) : (
          <table className="w-full min-w-[1180px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                <th className="py-3 px-5 text-xs font-bold text-slate-600 dark:text-slate-300">Employee</th>
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Date</th>
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Timings (IST)</th>
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Net Hours</th>
                {!isViyana && (
                  <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Breaks</th>
                )}
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Mode</th>
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Location &amp; Device</th>
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Status</th>
                <th className="py-3 px-3.5 text-xs font-bold text-slate-600 dark:text-slate-300 border-l border-slate-100 dark:border-slate-800/80">Daily Task</th>
                <th className="py-3 px-5 text-xs font-bold text-slate-600 dark:text-slate-300 text-right border-l border-slate-100 dark:border-slate-800/80">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => {
                const isCheckedIn = Boolean(r.check_in && !r.check_out);
                const timerObj = isCheckedIn ? computeTimers(r, { isViyana }) : null;
                const isBreak =
                  Boolean(timerObj && !isViyana && (timerObj.state === 'lunch' || timerObj.state === 'break'));

                return (
                  <tr
                    key={r.id}
                    className="border-b border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/60 dark:hover:bg-slate-900/30 transition-colors"
                  >
                    {/* Employee */}
                    <td className="py-3.5 px-5 align-middle">
                      <button
                        type="button"
                        onClick={() => onSelectEmployee(r.employee_id)}
                        className="flex items-center gap-3 text-left cursor-pointer group min-w-0"
                        title="View employee profile & analytics"
                      >
                        <AvatarCircle name={r.employee_name} image={r.profile_image} />
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate transition-colors">
                            {r.employee_name}
                          </div>
                          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                            {r.designation || r.department || (r.employee_code ? `#${r.employee_code}` : 'Team Member')}
                          </div>
                        </div>
                      </button>
                    </td>

                    {/* Date */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap font-mono">
                      {r.date}
                    </td>

                    {/* Timings */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                      <div className="space-y-0.5 text-xs">
                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                          <span className="text-[10px] text-slate-400 mr-1">IN</span>
                          {r.check_in ? format12HourTime(r.check_in) : '—'}
                        </div>
                        <div className="font-semibold text-slate-600 dark:text-slate-300">
                          <span className="text-[10px] text-slate-400 mr-1">OUT</span>
                          {r.check_out ? (
                            format12HourTime(r.check_out)
                          ) : isCheckedIn ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-teal-50 text-teal-700 border border-teal-200/80 dark:bg-teal-500/15 dark:text-teal-300">
                              Active
                            </span>
                          ) : (
                            '—'
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Net Hours */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {isCheckedIn && (
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isBreak
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            }`}
                          />
                        )}
                        <span className="text-xs sm:text-[13px] font-extrabold font-mono text-slate-900 dark:text-white">
                          {hrNetHours(r, isViyana)}
                        </span>
                      </div>
                      {!isViyana && r.late_minutes > 0 && (
                        <span className="inline-block mt-1 text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300">
                          +{r.late_minutes}m late
                        </span>
                      )}
                    </td>

                    {/* Breaks */}
                    {!isViyana && (
                      <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                        {Array.isArray(r.breaks) && r.breaks.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {r.breaks.map((b: any, idx: number) => {
                              const type = (b.break_type || 'break').toLowerCase();
                              const label =
                                type === 'lunch' ? 'Lunch' : type === 'evening' ? 'Evening' : 'Break';
                              const sTime = format12HourTime(b.started_at);
                              const eTime = b.ended_at
                                ? format12HourTime(b.ended_at)
                                : b.status === 'active'
                                  ? 'Active'
                                  : '';
                              return (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-amber-50/80 text-amber-700 border border-amber-200/70 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25 w-fit"
                                >
                                  <Coffee size={10} />
                                  {label}: {sTime}
                                  {eTime ? ` – ${eTime}` : ''}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    )}

                    {/* Mode */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          r.mode === 'wfh'
                            ? 'bg-purple-50 text-purple-700 border-purple-200/80 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30'
                            : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <Laptop size={11} />
                        {r.mode === 'wfh' ? 'WFH' : 'Office'}
                      </span>
                    </td>

                    {/* Location & Device */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 max-w-[200px]">
                      <div className="space-y-1 text-[11.5px]">
                        {r.checkin_lat && r.checkin_lng ? (
                          <a
                            href={`https://maps.google.com/?q=${r.checkin_lat},${r.checkin_lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline truncate"
                          >
                            <MapPin size={11} className="shrink-0" />
                            <span className="truncate">
                              {r.checkin_location || 'Map'}
                              {r.checkin_accuracy ? ` (${Math.round(Number(r.checkin_accuracy))}m)` : ''}
                            </span>
                          </a>
                        ) : (
                          <div className="flex items-center gap-1 text-slate-700 dark:text-slate-200 truncate">
                            <MapPin size={11} className="text-blue-500 shrink-0" />
                            <span className="truncate">{r.checkin_location || '—'}</span>
                          </div>
                        )}
                        <div className="text-[11px] text-slate-400 truncate">
                          {getDeviceLabel(r)}
                        </div>
                      </div>
                    </td>

                    {/* Status */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap">
                      <select
                        className={`att-status-select att-status-${r.status || 'present'}`}
                        value={r.status || 'present'}
                        disabled={updatingId === r.id}
                        onChange={(e) => onUpdateStatus(r, e.target.value)}
                        aria-label="Update record status"
                        title="Change attendance status"
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Daily Task */}
                    <td className="py-3 px-3.5 border-l border-slate-100 dark:border-slate-800/80 max-w-[230px]">
                      <div className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {r.daily_task_update || '—'}
                      </div>
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-5 border-l border-slate-100 dark:border-slate-800/80 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onEditRecord(r)}
                          title="Edit attendance details"
                          className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Pencil size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Footer Pagination */}
      <div className="px-5 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
        <span>
          Showing <strong>{records.length}</strong> of <strong>{pagination?.total ?? records.length}</strong> records
        </span>
        {pagination && totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onChangePage(page - 1)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
            >
              <ChevronLeft size={13} /> Prev
            </button>
            <span className="px-2 font-semibold text-slate-700 dark:text-slate-200">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onChangePage(page + 1)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
            >
              Next <ChevronRight size={13} />
            </button>
          </div>
        )}
      </div>
      <MonthlyAttendanceDownloadModal
        open={showDownloadModal}
        initialMonth={selectedDate ? selectedDate.slice(0, 7) : undefined}
        search={search}
        onClose={() => setShowDownloadModal(false)}
      />
    </section>
  );
}
