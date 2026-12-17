'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudDownload,
  Filter,
  Frown,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Timer,
  X,
  XCircle,
} from 'lucide-react';
import { API_BASE_URL } from '@/lib/api/client';
import MonthlyAttendanceDownloadModal from './MonthlyAttendanceDownloadModal';

export interface WeeklyOverviewProps {
  overview: any;
  loading: boolean;
  selectedDate: string;
  onChangeDate: (nextDate: string) => void;
  search: string;
  onChangeSearch: (q: string) => void;
  department: string;
  onChangeDepartment: (dept: string) => void;
  statusFilters: string[];
  onChangeStatusFilters: (next: string[]) => void;
  page: number;
  onChangePage: (nextPage: number) => void;
  activeView: string;
  onChangeView: (view: string) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onOpenAdd: () => void;
  onSelectEmployee: (empId: string) => void;
  onSelectCell: (emp: any, dateStr: string, record: any | null) => void;
}

const FILTER_OPTIONS = [
  { key: 'leave', label: 'Leave' },
  { key: 'absent', label: 'Absent' },
  { key: 'active', label: 'Active' },
  { key: 'present', label: 'Present' },
  { key: 'late', label: 'Late' },
];

function formatDisplayDate(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 'Select Date';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayPad = String(d).padStart(2, '0');
  const monthName = dt.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${dayPad}. ${monthName} ${y}`;
}

function padTwo(val: number | undefined | null): string {
  const n = Math.max(0, Number(val) || 0);
  return n < 10 ? `0${n}` : String(n);
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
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

function DayBadge({ cell }: { cell: any }) {
  if (!cell || !cell.label) return null;

  const t = cell.badge_type;
  if (t === 'full_hours') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 whitespace-nowrap">
        <CheckCircle2 size={12} className="shrink-0" />
        <span>{cell.label}</span>
      </span>
    );
  }
  if (t === 'short_hours') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 whitespace-nowrap">
        <Clock size={12} className="shrink-0" />
        <span>{cell.label}</span>
      </span>
    );
  }
  if (t === 'leave') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200/80 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30 whitespace-nowrap">
        <CalendarOff size={12} className="shrink-0" />
        <span>Leave</span>
      </span>
    );
  }
  if (t === 'absent') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 whitespace-nowrap">
        <XCircle size={12} className="shrink-0" />
        <span>Absent</span>
      </span>
    );
  }
  if (t === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200/80 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
        <span>Active</span>
      </span>
    );
  }
  if (t === 'holiday') {
    return (
      <span
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 max-w-[115px] truncate"
        title={cell.label}
      >
        {cell.label}
      </span>
    );
  }

  return null;
}

/**
 * Replicates the clean weekly Employee Attendance architecture (KPI strip, search + filter pills +
 * formatted date selector, and 7-day Sunday-Saturday matrix) matching Worexa HRMS design tokens.
 */
export default function WeeklyAttendanceDashboard({
  overview,
  loading,
  selectedDate,
  onChangeDate,
  search,
  onChangeSearch,
  department,
  onChangeDepartment,
  statusFilters,
  onChangeStatusFilters,
  page,
  onChangePage,
  activeView,
  onChangeView,
  onRefresh,
  onOpenSettings,
  onOpenAdd,
  onSelectEmployee,
  onSelectCell,
}: WeeklyOverviewProps) {
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const kpis = overview?.kpis || {
    present_today: 0,
    remaining_count: 0,
    late_entry: 0,
    on_time_count: 0,
    on_leave: 0,
    absent_count: 0,
    total_employees: 0,
  };
  const weekDays: any[] = overview?.week_days || [];
  const rows: any[] = overview?.rows || [];
  const departments: string[] = overview?.departments || [];
  const pagination = overview?.pagination || { page: 1, per_page: 20, total: 0, total_pages: 1 };

  const activeFilterCount = statusFilters.length + (department ? 1 : 0);

  const toggleStatusChip = (key: string) => {
    if (statusFilters.includes(key)) {
      onChangeStatusFilters(statusFilters.filter((k) => k !== key));
    } else {
      onChangeStatusFilters([...statusFilters, key]);
    }
  };

  const [showDownloadModal, setShowDownloadModal] = useState(false);

  const kpiCards = useMemo(
    () => [
      {
        key: 'present',
        title: 'Present Today',
        value: padTwo(kpis.present_today),
        subtitle: `${kpis.remaining_count ?? 0} People Remaining`,
        Icon: CheckCircle2,
      },
      {
        key: 'late',
        title: 'Late Entry',
        value: padTwo(kpis.late_entry),
        subtitle: `${kpis.on_time_count ?? 0} People are on Time`,
        Icon: Timer,
      },
      {
        key: 'leave',
        title: 'On Leave',
        value: padTwo(kpis.on_leave),
        subtitle: 'Approved Leave',
        Icon: CalendarOff,
      },
      {
        key: 'absent',
        title: 'Absent',
        value: padTwo(kpis.absent_count),
        subtitle: 'Without Informing',
        Icon: Frown,
      },
    ],
    [kpis],
  );

  return (
    <div className="space-y-4">
      {/* Main Unified Attendance Sheet Card */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {/* Top Title & Download Header */}
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-tight">
              Employee Attendance
            </h1>
            <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1 mb-0 leading-relaxed">
              Analyse attendance records of employee
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Compact Workspace Sub-Views */}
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

        {/* 4 KPI Summary Cards Row */}
        <div className="px-5 sm:px-6 pb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {kpiCards.map(({ key, title, value, subtitle, Icon }) => {
            const isSelected = statusFilters.includes(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggleStatusChip(key)}
                className={`text-left rounded-xl border p-4 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'bg-blue-50/60 dark:bg-blue-950/30 border-blue-500 ring-2 ring-blue-500/15'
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
                placeholder="Search anything ..."
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 ml-auto relative">
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh weekly overview"
              className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>

            {/* Filter Popover Button */}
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
                      Filter Attendance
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
                      Status Tags
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {FILTER_OPTIONS.map((opt) => {
                        const active = statusFilters.includes(opt.key);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => toggleStatusChip(opt.key)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {departments.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Department
                      </div>
                      <select
                        value={department}
                        onChange={(e) => onChangeDepartment(e.target.value)}
                      >
                        <option value="">All Departments</option>
                        {departments.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangeStatusFilters([]);
                        onChangeDepartment('');
                      }}
                      className="w-full py-1.5 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      Reset all filters
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Date Selector + Week Stepper */}
            <div className="inline-flex items-center h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={() => onChangeDate(shiftDate(selectedDate, -7))}
                title="Previous week"
                className="h-full px-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 cursor-pointer border-r border-slate-200 dark:border-slate-700"
              >
                <ChevronLeft size={14} />
              </button>

              <label className="relative h-full px-3.5 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
                <Calendar size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
                <span>{formatDisplayDate(selectedDate)}</span>
                <input
                  ref={dateInputRef}
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) onChangeDate(e.target.value);
                  }}
                  aria-label="Select reference date"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  style={{ minHeight: '100%', padding: 0, border: 'none' }}
                />
              </label>

              <button
                type="button"
                onClick={() => onChangeDate(shiftDate(selectedDate, 7))}
                title="Next week"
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
            {statusFilters.length === 0 && !department ? (
              <>
                <span className="text-[11px] font-semibold text-slate-400 mr-1">Quick Filters:</span>
                {['leave', 'absent', 'active'].map((key) => {
                  const opt = FILTER_OPTIONS.find((o) => o.key === key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleStatusChip(key)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer transition-colors"
                    >
                      <span>{opt?.label}</span>
                      <Plus size={11} className="text-slate-400" />
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                {statusFilters.map((key) => {
                  const opt = FILTER_OPTIONS.find((o) => o.key === key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleStatusChip(key)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-rose-300 cursor-pointer transition-colors"
                    >
                      <span>{opt?.label || key}</span>
                      <X size={12} className="text-slate-400" />
                    </button>
                  );
                })}
                {department && (
                  <button
                    type="button"
                    onClick={() => onChangeDepartment('')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs font-semibold text-blue-700 dark:text-blue-300 cursor-pointer"
                  >
                    <span>Dept: {department}</span>
                    <X size={12} />
                  </button>
                )}
              </>
            )}
          </div>

          <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
            {overview?.week_start && overview?.week_end
              ? `Week: ${overview.week_start} – ${overview.week_end}`
              : ''}
          </span>
        </div>

        {/* 7-Day Weekly Attendance Grid Table */}
        <div className="overflow-x-auto">
          {loading && !overview ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-slate-500 text-xs sm:text-sm">
              <Loader2 className="animate-spin text-blue-600" size={22} />
              <span>Loading weekly attendance matrix…</span>
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-3 px-5 text-xs font-bold text-slate-600 dark:text-slate-300 min-w-[220px]">
                    Employee
                  </th>
                  {weekDays.map((wd) => (
                    <th
                      key={wd.date}
                      className={`py-3 px-3.5 text-xs font-bold min-w-[126px] border-l border-slate-100 dark:border-slate-800/80 ${
                        wd.is_selected
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {wd.day_name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-xs sm:text-sm text-slate-500">
                      No employees match your current filter selection.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const emp = row.employee;
                    return (
                      <tr
                        key={emp.id}
                        className="border-b border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/60 dark:hover:bg-slate-900/30 transition-colors"
                      >
                        {/* Employee Identity Cell */}
                        <td className="py-3.5 px-5 align-middle">
                          <button
                            type="button"
                            onClick={() => onSelectEmployee(emp.id)}
                            className="flex items-center gap-3 text-left cursor-pointer group min-w-0"
                          >
                            <AvatarCircle name={emp.name} image={emp.profile_image} />
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate transition-colors">
                                {emp.name}
                              </div>
                              <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                                {emp.designation || emp.department || emp.employee_code}
                              </div>
                            </div>
                          </button>
                        </td>

                        {/* 7 Day Cells */}
                        {weekDays.map((wd) => {
                          const cell = row.days?.[wd.date];
                          const isStriped =
                            cell?.badge_type === 'future' || cell?.badge_type === 'week_off';
                          return (
                            <td
                              key={wd.date}
                              onClick={() => onSelectCell(emp, wd.date, cell?.record || null)}
                              title={`Click to add or update ${emp.name}'s attendance for ${wd.date}`}
                              className="p-3 border-l border-slate-100 dark:border-slate-800/80 align-top cursor-pointer transition-colors hover:bg-blue-50/30 dark:hover:bg-blue-950/20"
                              style={
                                isStriped
                                  ? {
                                      backgroundImage:
                                        'repeating-linear-gradient(-45deg, rgba(148,163,184,0.08), rgba(148,163,184,0.08) 6px, transparent 6px, transparent 12px)',
                                    }
                                  : undefined
                              }
                            >
                              <div className="flex flex-col justify-between gap-2 min-h-[52px]">
                                <span
                                  className={`text-xs leading-none ${
                                    wd.is_selected || wd.is_today
                                      ? 'font-extrabold text-slate-900 dark:text-white'
                                      : 'font-semibold text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {wd.day_number}
                                </span>

                                <div>
                                  <DayBadge cell={cell} />
                                </div>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Pagination */}
        <div className="px-5 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Showing <strong>{rows.length}</strong> of <strong>{pagination.total}</strong> employees
          </span>
          {pagination.total_pages > 1 && (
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
                Page {page} / {pagination.total_pages}
              </span>
              <button
                type="button"
                disabled={page >= pagination.total_pages}
                onClick={() => onChangePage(page + 1)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          )}
        </div>
      </section>

      <MonthlyAttendanceDownloadModal
        open={showDownloadModal}
        initialMonth={selectedDate ? selectedDate.slice(0, 7) : undefined}
        department={department}
        search={search}
        onClose={() => setShowDownloadModal(false)}
      />
    </div>
  );
}
