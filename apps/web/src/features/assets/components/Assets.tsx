'use client';

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Package,
  Plus,
  Search,
  Printer,
  Eye,
  Pencil,
  Trash2,
  Users,
  CheckCircle2,
  Clock,
  FileText,
  X,
} from 'lucide-react';
import { useAuth, useToast } from '@/App';
import {
  useCreateAssetHandoverMutation,
  useDeleteAssetHandoverMutation,
  useGetAssetHandoversQuery,
  useGetEmployeesQuery,
  useUpdateAssetHandoverMutation,
} from '@/hooks/api';
import AssetHandoverFormSheet from './AssetHandoverFormSheet';
import AssetHandoverModal from './AssetHandoverModal';
import {
  AssetHandoverRecord,
  AssetHandoverStatus,
  HANDOVER_STATUS_META,
  formatAssetDate,
} from '../types';

const STATUS_TABS: Array<{ key: 'all' | AssetHandoverStatus; label: string }> = [
  { key: 'all', label: 'All Handovers' },
  { key: 'handed_over', label: 'Handed Over' },
  { key: 'partially_returned', label: 'Partially Returned' },
  { key: 'returned', label: 'Returned' },
  { key: 'draft', label: 'Drafts' },
];

export default function Assets() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AssetHandoverStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AssetHandoverRecord | null>(null);
  const [preselectedEmployeeId, setPreselectedEmployeeId] = useState('');
  const [previewRecord, setPreviewRecord] = useState<AssetHandoverRecord | null | undefined>(
    undefined,
  ); // undefined = closed, null = blank printable form, record = populated form

  const { data: handoversRes, isLoading } = useGetAssetHandoversQuery({
    per_page: 500,
  });
  const { data: employeesRes } = useGetEmployeesQuery({ per_page: 500 });

  const [createHandover, { isLoading: creating }] = useCreateAssetHandoverMutation();
  const [updateHandover, { isLoading: updating }] = useUpdateAssetHandoverMutation();
  const [deleteHandover] = useDeleteAssetHandoverMutation();

  const employees: any[] = useMemo(() => {
    const raw = employeesRes?.data?.employees ?? employeesRes?.data ?? [];
    return Array.isArray(raw) ? raw : [];
  }, [employeesRes]);

  const allHandovers: AssetHandoverRecord[] = useMemo(() => {
    const raw = handoversRes?.data?.handovers ?? [];
    return Array.isArray(raw) ? raw : [];
  }, [handoversRes]);

  const filteredHandovers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allHandovers.filter((rec) => {
      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        rec.employee_name,
        rec.employee_code,
        rec.department_branch,
        rec.department,
        rec.handed_over_by,
        rec.contact_number,
        rec.asset_received_by,
        ...rec.items.flatMap((it) => [
          it.serial_no,
          it.item_description,
          it.model,
          it.remark,
        ]),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allHandovers, search, statusFilter]);

  const groupedByEmployee = useMemo(() => {
    const map = new Map<
      string,
      {
        employee_id: string;
        employee_name: string;
        employee_code: string;
        department_branch: string;
        designation: string;
        contact_number: string;
        handovers: AssetHandoverRecord[];
        totalItems: number;
      }
    >();

    for (const rec of filteredHandovers) {
      const existing = map.get(rec.employee_id);
      if (existing) {
        existing.handovers.push(rec);
        existing.totalItems += rec.total_quantity || rec.items.length;
      } else {
        map.set(rec.employee_id, {
          employee_id: rec.employee_id,
          employee_name: rec.employee_name,
          employee_code: rec.employee_code,
          department_branch: rec.department_branch || rec.department || '',
          designation: rec.designation || '',
          contact_number: rec.contact_number || rec.employee_phone || '',
          handovers: [rec],
          totalItems: rec.total_quantity || rec.items.length,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      a.employee_name.localeCompare(b.employee_name),
    );
  }, [filteredHandovers]);

  const stats = useMemo(() => {
    const employeeSet = new Set(allHandovers.map((h) => h.employee_id));
    const activeCount = allHandovers.filter(
      (h) => h.status === 'handed_over' || h.status === 'partially_returned',
    ).length;
    const returnedCount = allHandovers.filter((h) => h.status === 'returned').length;
    const totalUnits = allHandovers.reduce(
      (sum, h) => sum + (Number(h.total_quantity) || 0),
      0,
    );
    return {
      totalHandovers: allHandovers.length,
      employeesCount: employeeSet.size,
      activeCount,
      returnedCount,
      totalUnits,
    };
  }, [allHandovers]);

  const handleOpenCreate = (empId = '') => {
    setEditingRecord(null);
    setPreselectedEmployeeId(empId);
    setModalOpen(true);
  };

  const handleOpenEdit = (record: AssetHandoverRecord) => {
    setEditingRecord(record);
    setPreselectedEmployeeId(record.employee_id);
    setModalOpen(true);
  };

  const handleSave = async (payload: any, existingId?: string) => {
    try {
      if (existingId) {
        await updateHandover({ id: existingId, data: payload }).unwrap();
        toast('Asset handover form updated.', 'success');
      } else {
        await createHandover(payload).unwrap();
        toast('Asset handover form saved.', 'success');
      }
      setModalOpen(false);
      setEditingRecord(null);
    } catch (err: any) {
      toast(
        err?.data?.message || err?.message || 'Failed to save asset handover.',
        'error',
      );
    }
  };

  const handleDelete = async (record: AssetHandoverRecord) => {
    if (
      !window.confirm(
        `Delete this asset handover form for ${record.employee_name}? This cannot be undone.`,
      )
    ) {
      return;
    }
    try {
      await deleteHandover(record.id).unwrap();
      toast('Asset handover form deleted.', 'success');
      if (previewRecord && previewRecord.id === record.id) {
        setPreviewRecord(undefined);
      }
    } catch (err: any) {
      toast(
        err?.data?.message || err?.message || 'Failed to delete asset handover.',
        'error',
      );
    }
  };

  const handlePrintRecord = (record: AssetHandoverRecord | null) => {
    setPreviewRecord(record);
    setTimeout(() => window.print(), 120);
  };

  const companyName = user?.company_name || 'Worexa Technologies';

  return (
    <div className="space-y-6 pb-8">
      {/* ── PAGE HEADER ── */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-5 sm:p-6 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
            <Package size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Assets &amp; Handover Forms
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Manage every employee&apos;s official {companyName} asset handover records, acknowledgements, and returns.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setPreviewRecord(null)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <FileText size={16} />
            Blank Form
          </button>
          <button
            type="button"
            onClick={() => handleOpenCreate()}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition cursor-pointer"
          >
            <Plus size={16} />
            New Handover Form
          </button>
        </div>
      </div>

      {/* ── SUMMARY STATS STRIP ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Forms
            </span>
            <FileText size={16} className="text-blue-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.totalHandovers}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {stats.totalUnits} asset unit{stats.totalUnits === 1 ? '' : 's'} logged
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Employees
            </span>
            <Users size={16} className="text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.employeesCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            with handover records
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Handovers
            </span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.activeCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            currently issued
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Returned
            </span>
            <CheckCircle2 size={16} className="text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.returnedCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            cleared &amp; received
          </div>
        </div>
      </div>

      {/* ── FILTERS & SEARCH ── */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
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
            placeholder="Search employee, code, serial no, item..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
      </div>

      {/* ── EMPLOYEE-GROUPED ASSET HANDOVERS ── */}
      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-44 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] animate-pulse"
            />
          ))}
        </div>
      ) : groupedByEmployee.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0e1422] px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400">
            <Package size={24} />
          </div>
          <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
            {allHandovers.length === 0
              ? 'No Asset Handovers Recorded Yet'
              : 'No Matching Asset Handovers Found'}
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {allHandovers.length === 0
              ? 'Create your first official Worexa Technologies Asset Handover Form to track employee equipment cleanly.'
              : 'Try adjusting your search query or status filter.'}
          </p>
          {allHandovers.length === 0 && (
            <button
              type="button"
              onClick={() => handleOpenCreate()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              <Plus size={16} />
              Create Asset Handover
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByEmployee.map((group) => (
            <section
              key={group.employee_id}
              className="rounded-2xl border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-[#0e1422] shadow-xs overflow-hidden"
            >
              {/* Employee Header Bar */}
              <div className="flex flex-col gap-3 border-b border-slate-300/80 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/70 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-600/10 text-xs font-bold text-blue-700 dark:text-blue-300">
                    {group.employee_name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase() || 'EM'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {group.employee_name}
                      </h2>
                      {group.employee_code && (
                        <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {group.employee_code}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[
                        group.department_branch,
                        group.designation,
                        group.contact_number,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'No additional particulars'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    {group.handovers.length} form{group.handovers.length === 1 ? '' : 's'} ·{' '}
                    {group.totalItems} item{group.totalItems === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenCreate(group.employee_id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                  >
                    <Plus size={13} /> Add Handover
                  </button>
                </div>
              </div>

              {/* Each Handover Card for this Employee */}
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {group.handovers.map((rec) => {
                  const statusMeta =
                    HANDOVER_STATUS_META[rec.status] ?? HANDOVER_STATUS_META.handed_over;

                  return (
                    <div key={rec.id} className="p-4 sm:p-5 space-y-3.5">
                      {/* Particulars & Action Bar */}
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold ${statusMeta.className}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClassName}`}
                            />
                            {statusMeta.label}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">
                            <strong className="font-semibold text-slate-800 dark:text-slate-100">
                              Handover Date:
                            </strong>{' '}
                            {formatAssetDate(rec.handover_date) || '—'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <span className="text-slate-600 dark:text-slate-300">
                            <strong className="font-semibold text-slate-800 dark:text-slate-100">
                              Return Date:
                            </strong>{' '}
                            {formatAssetDate(rec.return_date) || '—'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <span className="text-slate-600 dark:text-slate-300">
                            <strong className="font-semibold text-slate-800 dark:text-slate-100">
                              Handed Over By:
                            </strong>{' '}
                            {rec.handed_over_by || '—'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewRecord(rec)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            title="View full Asset Handover Form"
                          >
                            <Eye size={13} /> View Form
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintRecord(rec)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            title="Print or save PDF"
                          >
                            <Printer size={13} /> Print
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(rec)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-950/70 cursor-pointer"
                            title="Edit handover record"
                          >
                            <Pencil size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(rec)}
                            className="inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/40 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/70 cursor-pointer"
                            title="Delete handover record"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Neatly Aligned Asset Description Table */}
                      <div className="overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-700">
                        <table className="w-full min-w-[700px] border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold">
                              <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[15%]">
                                Serial No
                              </th>
                              <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[24%]">
                                Item Description
                              </th>
                              <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[17%]">
                                Model
                              </th>
                              <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-[9%]">
                                Qty
                              </th>
                              <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-[15%]">
                                Handover Status
                              </th>
                              <th className="border-b border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[20%]">
                                Remark
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {rec.items.map((item, idx) => (
                              <tr
                                key={idx}
                                className="border-b border-slate-200 dark:border-slate-800 last:border-b-0 bg-white dark:bg-[#0e1422]"
                              >
                                <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                                  {item.serial_no || '—'}
                                </td>
                                <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-2 font-semibold text-slate-900 dark:text-white">
                                  {item.item_description}
                                </td>
                                <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-slate-700 dark:text-slate-300">
                                  {item.model || '—'}
                                </td>
                                <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-center font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                  {item.quantity}
                                </td>
                                <td className="border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-center">
                                  <span
                                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                      item.handover_status === 'temporary'
                                        ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
                                        : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                                    }`}
                                  >
                                    {item.handover_status === 'temporary'
                                      ? 'Temporary'
                                      : 'Permanent'}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                                  {item.remark || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Footer Return Summary Strip when recorded */}
                      {(rec.asset_received_by ||
                        rec.return_remarks ||
                        rec.return_requester_date) && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-3.5 py-2.5 text-xs">
                          <div>
                            <span className="font-semibold text-slate-500 dark:text-slate-400">
                              Asset Received By:{' '}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {rec.asset_received_by || '—'}
                            </span>
                          </div>
                          <div>
                            <span className="font-semibold text-slate-500 dark:text-slate-400">
                              Returned On:{' '}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {formatAssetDate(rec.return_requester_date) || '—'}
                            </span>
                          </div>
                          <div className="truncate" title={rec.return_remarks}>
                            <span className="font-semibold text-slate-500 dark:text-slate-400">
                              Remarks:{' '}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              {rec.return_remarks || '—'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* ── CREATE / EDIT MODAL ── */}
      <AssetHandoverModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingRecord(null);
        }}
        onSubmit={handleSave}
        saving={creating || updating}
        employees={employees}
        defaultHandedOverBy={user?.name || ''}
        initialRecord={editingRecord}
        preselectedEmployeeId={preselectedEmployeeId}
      />

      {/* ── FULL PRINTABLE FORM VIEW MODAL ── */}
      {previewRecord !== undefined &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="asset-preview-overlay fixed inset-0 z-50 flex flex-col bg-slate-950/70 backdrop-blur-sm overflow-y-auto p-4 sm:p-6"
            onClick={() => setPreviewRecord(undefined)}
          >
            <div
              className="mx-auto my-2 w-full max-w-[900px] shrink-0 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0e1422] shadow-2xl overflow-hidden asset-preview-dialog"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="asset-preview-toolbar flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-5 py-3.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {previewRecord
                      ? `Asset Handover Form — ${previewRecord.employee_name}`
                      : 'Blank Asset Handover Form'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Internal use only · Print or save directly as PDF (A4 portrait)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {previewRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = previewRecord;
                        setPreviewRecord(undefined);
                        handleOpenEdit(target);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <Pencil size={13} /> Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Printer size={13} /> Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewRecord(undefined)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label="Close preview"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="bg-slate-100 dark:bg-slate-950/60 p-4 sm:p-6 overflow-x-auto asset-preview-body">
                <AssetHandoverFormSheet
                  record={previewRecord}
                  companyName={companyName}
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
