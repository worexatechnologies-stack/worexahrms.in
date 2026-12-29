'use client';

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  SlidersHorizontal,
  Search,
  Clock,
  Users,
  CheckCircle2,
  AlertTriangle,
  Plus,
  X,
  Timer,
  Pencil,
  Calendar,
} from 'lucide-react';
import { useToast } from '@/App';
import {
  useGetAttendanceQuery,
  useGetAttendanceSettingsQuery,
  useGetEmployeesQuery,
  useManualCreateAttendanceMutation,
  useManualUpdateAttendanceMutation,
  useSetProductiveWorkTimeMutation,
} from '@/hooks/api';

type FilterTab = 'all' | 'overridden' | 'late' | 'checked_in' | 'missing';

const STATUS_BADGE: Record<string, string> = {
  present:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300',
  late:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300',
  half_day:
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300',
  early_checkout:
    'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/40 dark:text-orange-300',
  absent:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300',
};

const todayIst = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const toTimeInput = (raw?: string | null) => {
  if (!raw) return '';
  const m = String(raw).trim().match(/^(\d{2}:\d{2})/);
  return m ? m[1] : '';
};

const formatDisplayTime = (raw?: string | null) => {
  if (!raw) return '—';
  const clean = String(raw).trim().slice(0, 8);
  const m = clean.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return clean;
  let hh = Number(m[1]);
  const suffix = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return `${String(hh).padStart(2, '0')}:${m[2]}${m[3] ? `:${m[3]}` : ''} ${suffix}`;
};

const calcLateMinutesFromCutoff = (checkInHm: string, lateAfterHm: string): number => {
  const ci = checkInHm.match(/^(\d{2}):(\d{2})/);
  const la = lateAfterHm.match(/^(\d{2}):(\d{2})/);
  if (!ci || !la) return 0;
  const ciMins = Number(ci[1]) * 60 + Number(ci[2]);
  const laMins = Number(la[1]) * 60 + Number(la[2]);
  return Math.max(0, ciMins - laMins);
};

export default function ClockInOverride() {
  const { toast } = useToast();

  const [selectedDate, setSelectedDate] = useState(todayIst());
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  // Override Timing Modal state
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [overrideDate, setOverrideDate] = useState(todayIst());
  const [checkIn, setCheckIn] = useState('09:00');
  const [checkOut, setCheckOut] = useState('');
  const [status, setStatus] = useState('present');
  const [lateMinutes, setLateMinutes] = useState('0');
  const [workMode, setWorkMode] = useState<'office' | 'wfh'>('office');
  const [notes, setNotes] = useState('');

  // Set Productive Hours Modal state
  const [productiveOpen, setProductiveOpen] = useState(false);
  const [productiveEmpId, setProductiveEmpId] = useState('');
  const [productiveHours, setProductiveHours] = useState('8');

  const { data: employeesRes, isLoading: loadingEmps } = useGetEmployeesQuery({
    per_page: 500,
    status: 'active',
  });
  const { data: attendanceRes, isLoading: loadingAtt } = useGetAttendanceQuery({
    date: selectedDate,
    per_page: 500,
  });
  const { data: settingsRes } = useGetAttendanceSettingsQuery();

  const [manualCreate, { isLoading: creating }] = useManualCreateAttendanceMutation();
  const [manualUpdate, { isLoading: updating }] = useManualUpdateAttendanceMutation();
  const [setProductiveTime, { isLoading: settingProductive }] =
    useSetProductiveWorkTimeMutation();

  const settings = settingsRes?.data || {};
  const checkinOpenHm = String(settings.checkin_open || '09:00').slice(0, 5);
  const lateAfterHm = String(settings.late_after || '09:40').slice(0, 5);
  const checkoutOpenHm = String(settings.checkout_open || '18:30').slice(0, 5);

  const employees: any[] = useMemo(() => {
    const raw = employeesRes?.data?.employees ?? employeesRes?.data ?? [];
    return Array.isArray(raw) ? raw : [];
  }, [employeesRes]);

  const records: any[] = useMemo(() => {
    const raw =
      attendanceRes?.data?.records ??
      attendanceRes?.data?.attendance ??
      attendanceRes?.data ??
      [];
    return Array.isArray(raw) ? raw : [];
  }, [attendanceRes]);

  const recordByEmployee = useMemo(() => {
    const map = new Map<string, any>();
    for (const r of records) {
      const id = r.employee_id || r.employeeId;
      if (id) map.set(String(id), r);
    }
    return map;
  }, [records]);

  const mergedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = employees.map((emp) => {
      const rec = recordByEmployee.get(String(emp.id)) || null;
      const source = String(rec?.source || '').toLowerCase();
      const isOverridden =
        source === 'manual' || source === 'hr_productive_override';
      return { emp, rec, isOverridden, source };
    });

    return rows
      .filter(({ emp, rec, isOverridden }) => {
        if (filterTab === 'overridden' && !isOverridden) return false;
        if (filterTab === 'late' && rec?.status !== 'late') return false;
        if (filterTab === 'checked_in' && !rec?.check_in) return false;
        if (filterTab === 'missing' && rec?.check_in && rec?.status !== 'absent')
          return false;

        if (!q) return true;
        const hay = [
          emp.name,
          emp.employee_code,
          emp.department,
          emp.designation,
          emp.email,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => String(a.emp.name || '').localeCompare(String(b.emp.name || '')));
  }, [employees, recordByEmployee, search, filterTab]);

  const stats = useMemo(() => {
    let overridden = 0;
    let late = 0;
    let checkedIn = 0;
    let missing = 0;
    for (const emp of employees) {
      const rec = recordByEmployee.get(String(emp.id));
      const src = String(rec?.source || '').toLowerCase();
      if (src === 'manual' || src === 'hr_productive_override') overridden += 1;
      if (rec?.status === 'late') late += 1;
      if (rec?.check_in && rec?.status !== 'absent') checkedIn += 1;
      else missing += 1;
    }
    return {
      totalEmployees: employees.length,
      overridden,
      late,
      checkedIn,
      missing,
    };
  }, [employees, recordByEmployee]);

  const openOverrideModal = (emp?: any, rec?: any) => {
    setOverrideDate(selectedDate);
    setEmployeeId(emp?.id ? String(emp.id) : '');
    setEditingRecordId(rec?.id ? String(rec.id) : null);
    setCheckIn(toTimeInput(rec?.check_in) || checkinOpenHm);
    setCheckOut(toTimeInput(rec?.check_out));
    setStatus(rec?.status && rec.status !== 'absent' ? rec.status : 'present');
    setLateMinutes(String(Number(rec?.late_minutes || 0)));
    setWorkMode(rec?.work_mode === 'wfh' || rec?.mode === 'wfh' ? 'wfh' : 'office');
    setNotes('');
    setOverrideOpen(true);
  };

  const openProductiveModal = (emp?: any) => {
    setProductiveEmpId(emp?.id ? String(emp.id) : '');
    setProductiveHours('8');
    setProductiveOpen(true);
  };

  const handleAutoCalcLate = () => {
    if (!checkIn) return;
    const mins = calcLateMinutesFromCutoff(checkIn, lateAfterHm);
    setLateMinutes(String(mins));
    if (mins > 0) setStatus('late');
    else if (status === 'late') setStatus('present');
  };

  const handleEmployeeSelectChange = (nextId: string) => {
    setEmployeeId(nextId);
    const rec = recordByEmployee.get(nextId);
    if (rec && overrideDate === selectedDate) {
      setEditingRecordId(rec.id || null);
      setCheckIn(toTimeInput(rec.check_in) || checkinOpenHm);
      setCheckOut(toTimeInput(rec.check_out));
      setStatus(rec.status || 'present');
      setLateMinutes(String(Number(rec.late_minutes || 0)));
      setWorkMode(rec.work_mode === 'wfh' || rec.mode === 'wfh' ? 'wfh' : 'office');
    } else {
      setEditingRecordId(null);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeId) {
      toast('Please select an employee.', 'error');
      return;
    }
    if (!overrideDate) {
      toast('Please select a date.', 'error');
      return;
    }
    if (status !== 'absent' && !checkIn) {
      toast('Please enter a check-in time.', 'error');
      return;
    }

    const payload = {
      employee_id: employeeId,
      date: overrideDate,
      status,
      check_in: status === 'absent' ? '' : checkIn,
      check_out: status === 'absent' ? '' : checkOut,
      late_minutes: status === 'absent' ? 0 : Math.max(0, Number(lateMinutes) || 0),
      work_mode: workMode,
      mode: workMode,
      notes: notes.trim() || undefined,
    };

    try {
      if (editingRecordId && overrideDate === selectedDate) {
        await manualUpdate({ id: editingRecordId, data: payload }).unwrap();
      } else {
        await manualCreate(payload).unwrap();
      }
      toast('Clock-in timing overridden successfully.', 'success');
      setOverrideOpen(false);
    } catch (err: any) {
      toast(
        err?.data?.message || err?.message || 'Failed to override clock-in timing.',
        'error',
      );
    }
  };

  const handleSaveProductiveHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productiveEmpId) {
      toast('Please select an employee.', 'error');
      return;
    }
    const hrs = Number(productiveHours);
    if (!Number.isFinite(hrs) || hrs < 0 || hrs > 24) {
      toast('Enter valid productive hours between 0 and 24.', 'error');
      return;
    }
    try {
      const res = await setProductiveTime({
        employee_ids: [productiveEmpId],
        productive_hours: hrs,
        date: selectedDate,
      }).unwrap();
      if (res?.data?.skipped?.length) {
        toast(res.data.skipped[0].reason || 'No attendance record for this date.', 'warning');
      } else {
        toast(`Productive work time set to ${hrs}h.`, 'success');
        setProductiveOpen(false);
      }
    } catch (err: any) {
      toast(
        err?.data?.message || err?.message || 'Failed to update productive work time.',
        'error',
      );
    }
  };

  const isLoading = loadingEmps || loadingAtt;
  const saving = creating || updating;

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20';
  const labelClass =
    'block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5';

  return (
    <div className="space-y-6 pb-8">
      {/* ── PAGE HEADER ── */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-5 sm:p-6 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
            <SlidersHorizontal size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Clock-In Timing Override
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Manually override any employee&apos;s clock-in, clock-out, late minutes, status, or productive hours (IST). Cutoff: <strong>{lateAfterHm}</strong>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative flex items-center">
            <Calendar
              size={14}
              className="pointer-events-none absolute left-3 text-slate-400"
            />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || todayIst())}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => openProductiveModal()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Timer size={15} />
            Set Productive Hours
          </button>
          <button
            type="button"
            onClick={() => openOverrideModal()}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-xs cursor-pointer"
          >
            <Plus size={16} />
            Override Timing
          </button>
        </div>
      </div>

      {/* ── STATS STRIP ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Staff
            </span>
            <Users size={16} className="text-blue-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.totalEmployees}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {stats.checkedIn} checked in on {selectedDate}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              HR Overridden
            </span>
            <SlidersHorizontal size={16} className="text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.overridden}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            manually adjusted today
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Late Entries
            </span>
            <AlertTriangle size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.late}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            after {lateAfterHm} IST cutoff
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Not Clocked In
            </span>
            <Clock size={16} className="text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.missing}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            missing or absent
          </div>
        </div>
      </div>

      {/* ── FILTERS & SEARCH ── */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'All Employees' },
              { key: 'overridden', label: 'Manual Overrides' },
              { key: 'late', label: 'Late' },
              { key: 'checked_in', label: 'Checked In' },
              { key: 'missing', label: 'Not Clocked In / Absent' },
            ] as Array<{ key: FilterTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterTab(tab.key)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                filterTab === tab.key
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-80">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee, code, department..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
      </div>

      {/* ── EMPLOYEE TIMINGS TABLE ── */}
      <div className="rounded-2xl border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-[#0e1422] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold">
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-4 py-3 text-left">
                  Employee
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Check-In (IST)
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Check-Out (IST)
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Status
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Late Min
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Mode
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Worked Hrs
                </th>
                <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-3 text-center">
                  Source
                </th>
                <th className="border-b border-slate-300 dark:border-slate-700 px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="border-b border-slate-200 dark:border-slate-800">
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-5 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : mergedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-12 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    No employees match the current filter for {selectedDate}.
                  </td>
                </tr>
              ) : (
                mergedRows.map(({ emp, rec, isOverridden, source }) => {
                  const statusKey = rec?.status || '';
                  const badgeCls =
                    STATUS_BADGE[statusKey] ||
                    'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400';

                  return (
                    <tr
                      key={emp.id}
                      className="border-b border-slate-200 dark:border-slate-800 last:border-b-0 hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                    >
                      <td className="border-r border-slate-200 dark:border-slate-800 px-4 py-3">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {emp.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {[emp.employee_code, emp.department].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {formatDisplayTime(rec?.check_in)}
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center font-mono text-slate-700 dark:text-slate-300">
                        {formatDisplayTime(rec?.check_out)}
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center">
                        {rec ? (
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${badgeCls}`}
                          >
                            {String(rec.status || '').replace('_', ' ')}
                          </span>
                        ) : (
                          <span className="text-slate-400">Not recorded</span>
                        )}
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                        {rec && Number(rec.late_minutes) > 0 ? `${rec.late_minutes}m` : '0m'}
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center uppercase text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {rec ? rec.work_mode || rec.mode || 'office' : '—'}
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center font-mono text-slate-800 dark:text-slate-200">
                        {rec?.net_working_hours || rec?.working_hours || '—'}
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-3 text-center">
                        {isOverridden ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300">
                            <CheckCircle2 size={11} />
                            {source === 'hr_productive_override' ? 'Productive Override' : 'Manual Override'}
                          </span>
                        ) : rec ? (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                            {source || 'Employee'}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {rec && (
                            <button
                              type="button"
                              onClick={() => openProductiveModal(emp)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              title="Override productive hours"
                            >
                              <Timer size={12} /> Hrs
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openOverrideModal(emp, rec)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-950/70 cursor-pointer"
                          >
                            <Pencil size={12} /> Override
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── OVERRIDE TIMING MODAL ── */}
      {overrideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm overflow-y-auto"
            onClick={() => !saving && setOverrideOpen(false)}
          >
            <div
              className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-6 py-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Manual Clock-In Timing Override
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Immediately updates the employee&apos;s attendance record, live timer, and dashboard.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOverrideOpen(false)}
                  disabled={saving}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveOverride} className="p-6 space-y-5">
                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                    Quick Fill:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckIn(checkinOpenHm);
                      setLateMinutes('0');
                      setStatus('present');
                    }}
                    className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                  >
                    On Time ({checkinOpenHm})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckIn(checkinOpenHm);
                      setCheckOut(checkoutOpenHm);
                      setLateMinutes('0');
                      setStatus('present');
                    }}
                    className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 cursor-pointer"
                  >
                    Full Day ({checkinOpenHm}–{checkoutOpenHm})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLateMinutes('0');
                      setStatus('present');
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Clear Late Flag
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckOut('');
                      if (status === 'absent') setStatus('present');
                    }}
                    className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 cursor-pointer"
                  >
                    Reopen Shift
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className={labelClass}>
                      Employee <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={employeeId}
                      onChange={(e) => handleEmployeeSelectChange(e.target.value)}
                      className={inputClass}
                      required
                    >
                      <option value="">Select employee...</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                          {emp.employee_code ? ` (${emp.employee_code})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className={labelClass}>
                      Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={overrideDate}
                      onChange={(e) => setOverrideDate(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>

                  <div>
                    <label className={labelClass}>Work Mode</label>
                    <select
                      value={workMode}
                      onChange={(e) =>
                        setWorkMode(e.target.value === 'wfh' ? 'wfh' : 'office')
                      }
                      className={inputClass}
                    >
                      <option value="office">Office</option>
                      <option value="wfh">Work From Home (WFH)</option>
                    </select>
                  </div>

                  <div>
                    <label className={labelClass}>Status</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                      className={inputClass}
                    >
                      <option value="present">Present</option>
                      <option value="late">Late</option>
                      <option value="half_day">Half Day</option>
                      <option value="early_checkout">Early Checkout</option>
                      <option value="absent">Absent</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Late Minutes
                      </label>
                      <button
                        type="button"
                        onClick={handleAutoCalcLate}
                        className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Auto-calc from {lateAfterHm}
                      </button>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={lateMinutes}
                      onChange={(e) => setLateMinutes(e.target.value)}
                      disabled={status === 'absent'}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      Check-In Time (IST) {status !== 'absent' && <span className="text-rose-500">*</span>}
                    </label>
                    <input
                      type="time"
                      value={checkIn}
                      onChange={(e) => setCheckIn(e.target.value)}
                      disabled={status === 'absent'}
                      required={status !== 'absent'}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      Check-Out Time (IST){' '}
                      <span className="font-normal text-slate-400">(blank = live shift)</span>
                    </label>
                    <input
                      type="time"
                      value={checkOut}
                      onChange={(e) => setCheckOut(e.target.value)}
                      disabled={status === 'absent'}
                      className={inputClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className={labelClass}>
                      Reason / Audit Note <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Approved late arrival due to client meeting / corrected punch time"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <button
                    type="button"
                    onClick={() => setOverrideOpen(false)}
                    disabled={saving}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-5 py-2 text-sm font-semibold text-white shadow-sm cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Apply Override'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* ── SET PRODUCTIVE HOURS MODAL ── */}
      {productiveOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
            onClick={() => !settingProductive && setProductiveOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-6 py-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Override Productive Work Hours
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    For {selectedDate} · applies silently without notifications.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setProductiveOpen(false)}
                  disabled={settingProductive}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleSaveProductiveHours} className="p-6 space-y-4">
                <div>
                  <label className={labelClass}>Employee *</label>
                  <select
                    value={productiveEmpId}
                    onChange={(e) => setProductiveEmpId(e.target.value)}
                    className={inputClass}
                    required
                  >
                    <option value="">Select employee...</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                        {emp.employee_code ? ` (${emp.employee_code})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Productive Hours (0–24)</label>
                  <input
                    type="number"
                    step="0.25"
                    min={0}
                    max={24}
                    value={productiveHours}
                    onChange={(e) => setProductiveHours(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
                <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <button
                    type="button"
                    onClick={() => setProductiveOpen(false)}
                    disabled={settingProductive}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={settingProductive}
                    className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-5 py-2 text-sm font-semibold text-white cursor-pointer"
                  >
                    {settingProductive ? 'Updating...' : 'Set Hours'}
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
