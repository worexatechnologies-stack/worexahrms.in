'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, CloudDownload, FileSpreadsheet, Loader2, X } from 'lucide-react';
import { useToast } from '@/App';
import { downloadMonthlyAttendanceExcel } from '../utils/downloadMonthlyAttendanceExcel';

const MONTHS = [
  { num: '01', short: 'Jan', full: 'January' },
  { num: '02', short: 'Feb', full: 'February' },
  { num: '03', short: 'Mar', full: 'March' },
  { num: '04', short: 'Apr', full: 'April' },
  { num: '05', short: 'May', full: 'May' },
  { num: '06', short: 'Jun', full: 'June' },
  { num: '07', short: 'Jul', full: 'July' },
  { num: '08', short: 'Aug', full: 'August' },
  { num: '09', short: 'Sep', full: 'September' },
  { num: '10', short: 'Oct', full: 'October' },
  { num: '11', short: 'Nov', full: 'November' },
  { num: '12', short: 'Dec', full: 'December' },
];

const LEGEND_PREVIEW = [
  { code: 'P', label: 'Present', cls: 'bg-green-600 text-white dark:bg-green-600 dark:text-white' },
  { code: 'H', label: 'Half Day', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  { code: 'A', label: 'Absent', cls: 'bg-red-700 text-white dark:bg-red-700 dark:text-white' },
  { code: 'SL', label: 'Sick', cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/60 dark:text-yellow-300' },
  { code: 'L', label: 'Leave', cls: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300' },
  { code: 'PH', label: 'Holiday', cls: 'bg-lime-100 text-lime-800 dark:bg-lime-950/60 dark:text-lime-300' },
];

export interface MonthlyAttendanceDownloadModalProps {
  open: boolean;
  initialMonth?: string;
  department?: string;
  search?: string;
  onClose: () => void;
}

function getDefaultMonth(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
}

export default function MonthlyAttendanceDownloadModal({
  open,
  initialMonth,
  department,
  search,
  onClose,
}: MonthlyAttendanceDownloadModalProps) {
  const { toast } = useToast();
  const fallback = getDefaultMonth();
  const resolvedInitial = /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth || '')
    ? String(initialMonth)
    : fallback;

  const [selectedYear, setSelectedYear] = useState<number>(() => Number(resolvedInitial.slice(0, 4)));
  const [selectedMonthNum, setSelectedMonthNum] = useState<string>(() => resolvedInitial.slice(5, 7));
  const [applyFilters, setApplyFilters] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const hasActiveFilter = Boolean(
    (department && department !== 'all') || (search && search.trim()),
  );

  useEffect(() => {
    if (!open) return;
    const next = /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth || '')
      ? String(initialMonth)
      : getDefaultMonth();
    setSelectedYear(Number(next.slice(0, 4)));
    setSelectedMonthNum(next.slice(5, 7));
    setApplyFilters(false);
  }, [open, initialMonth]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !downloading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, downloading, onClose]);

  const summary = useMemo(() => {
    const mObj = MONTHS.find((m) => m.num === selectedMonthNum) || MONTHS[0];
    const mIdx = Number(selectedMonthNum);
    const totalDays = new Date(Date.UTC(selectedYear, mIdx, 0)).getUTCDate();
    return {
      monthKey: `${selectedYear}-${selectedMonthNum}`,
      fullLabel: `${mObj.full} ${selectedYear}`,
      rangeLabel: `1-${mObj.short} to ${totalDays}-${mObj.short}`,
    };
  }, [selectedYear, selectedMonthNum]);

  if (!open) return null;

  const handleConfirmDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadMonthlyAttendanceExcel({
        month: summary.monthKey,
        department: applyFilters ? department : undefined,
        search: applyFilters ? search : undefined,
      });
      toast(`Downloaded ${summary.fullLabel} attendance Excel.`, 'success');
      onClose();
    } catch {
      toast('Failed to download Monthly Attendance Excel.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={() => {
        if (!downloading) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="monthly-excel-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet size={18} />
            </span>
            <div className="min-w-0">
              <h2
                id="monthly-excel-modal-title"
                className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug"
              >
                Download Monthly Attendance
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-0 leading-relaxed">
                Which month&apos;s attendance Excel sheet would you like to download?
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={downloading}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {/* Year Stepper */}
          <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSelectedYear((y) => Math.max(2020, y - 1))}
              disabled={downloading}
              aria-label="Previous year"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
              <Calendar size={14} className="text-blue-600 dark:text-blue-400" />
              <span>{selectedYear}</span>
            </div>

            <button
              type="button"
              onClick={() => setSelectedYear((y) => Math.min(2035, y + 1))}
              disabled={downloading}
              aria-label="Next year"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {/* Aligned 4x3 Month Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {MONTHS.map((m) => {
              const isSelected = m.num === selectedMonthNum;
              return (
                <button
                  key={m.num}
                  type="button"
                  disabled={downloading}
                  onClick={() => setSelectedMonthNum(m.num)}
                  className={`h-10 rounded-xl text-xs font-bold transition-all cursor-pointer border flex items-center justify-center ${
                    isSelected
                      ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/50 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.short}
                </button>
              );
            })}
          </div>

          {/* Summary & Code Legend Preview */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3.5 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-500 dark:text-slate-400">Selected Period</span>
              <span className="font-extrabold text-slate-900 dark:text-white">
                {summary.fullLabel} ({summary.rangeLabel})
              </span>
            </div>

            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
              {LEGEND_PREVIEW.map((item) => (
                <span
                  key={item.code}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold ${item.cls}`}
                >
                  <span>{item.code}</span>
                  <span className="font-medium opacity-85">{item.label}</span>
                </span>
              ))}
            </div>
          </div>

          {hasActiveFilter && (
            <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyFilters}
                onChange={(e) => setApplyFilters(e.target.checked)}
                disabled={downloading}
                className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                Export only currently filtered employees
                {department && department !== 'all' ? ` (${department})` : ''}
                {search?.trim() ? ` matching "${search.trim()}"` : ''}
              </span>
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-900/40 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={downloading}
            className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmDownload}
            disabled={downloading}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            {downloading ? <Loader2 size={14} className="animate-spin" /> : <CloudDownload size={14} />}
            <span>{downloading ? 'Generating Excel...' : 'Download Excel'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
