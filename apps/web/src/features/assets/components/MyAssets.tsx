'use client';

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Package,
  Printer,
  Eye,
  FileText,
  CheckCircle2,
  Clock,
  Layers,
  X,
} from 'lucide-react';
import { useAuth } from '@/App';
import { useGetMyAssetHandoversQuery } from '@/hooks/api';
import AssetHandoverFormSheet from './AssetHandoverFormSheet';
import {
  AssetHandoverRecord,
  HANDOVER_STATUS_META,
  formatAssetDate,
} from '../types';

export default function MyAssets() {
  const { user } = useAuth();
  const [previewRecord, setPreviewRecord] = useState<AssetHandoverRecord | null>(
    null,
  );

  const { data: res, isLoading } = useGetMyAssetHandoversQuery();

  const handovers: AssetHandoverRecord[] = useMemo(() => {
    const raw = res?.data?.handovers ?? [];
    return Array.isArray(raw) ? raw : [];
  }, [res]);

  const stats = useMemo(() => {
    const activeCount = handovers.filter(
      (h) => h.status === 'handed_over' || h.status === 'partially_returned',
    ).length;
    const returnedCount = handovers.filter((h) => h.status === 'returned').length;
    const totalUnits = handovers.reduce(
      (sum, h) => sum + (Number(h.total_quantity) || 0),
      0,
    );
    return {
      totalForms: handovers.length,
      activeCount,
      returnedCount,
      totalUnits,
    };
  }, [handovers]);

  const handlePrint = (record: AssetHandoverRecord) => {
    setPreviewRecord(record);
    setTimeout(() => window.print(), 120);
  };

  const companyName = user?.company_name || 'Worexa Technologies';

  return (
    <div className="space-y-6 pb-8">
      {/* ── PAGE HEADER ── */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-5 sm:p-6 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
            <Package size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              My Assets &amp; Handover Forms
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              View and print your official {companyName} asset handover forms and issued equipment details.
            </p>
          </div>
        </div>
      </div>

      {/* ── SUMMARY STATS STRIP ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Handover Forms
            </span>
            <FileText size={16} className="text-blue-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.totalForms}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            assigned to you
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Items
            </span>
            <Layers size={16} className="text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.totalUnits}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            asset unit{stats.totalUnits === 1 ? '' : 's'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0e1422] p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active
            </span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.activeCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            currently in your care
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
            received back by office
          </div>
        </div>
      </div>

      {/* ── HANDOVER LIST ── */}
      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-44 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] animate-pulse"
            />
          ))}
        </div>
      ) : handovers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0e1422] px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400">
            <Package size={24} />
          </div>
          <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
            No Asset Handover Forms Yet
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Once HR issues company assets and records your handover form, it will appear here for you to view and print.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {handovers.map((rec) => {
            const statusMeta =
              HANDOVER_STATUS_META[rec.status] ?? HANDOVER_STATUS_META.handed_over;

            return (
              <section
                key={rec.id}
                className="rounded-2xl border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-[#0e1422] shadow-xs overflow-hidden"
              >
                {/* Header Bar */}
                <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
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

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewRecord(rec)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Eye size={13} /> View Form
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint(rec)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Printer size={13} /> Print / PDF
                    </button>
                  </div>
                </div>

                {/* Bordered Asset Description Table */}
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-700">
                    <table className="w-full min-w-[680px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold">
                          <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[15%]">
                            Serial No
                          </th>
                          <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[25%]">
                            Item Description
                          </th>
                          <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-left w-[17%]">
                            Model
                          </th>
                          <th className="border-b border-r border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-[8%]">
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
              </section>
            );
          })}
        </div>
      )}

      {/* ── FULL PRINTABLE FORM VIEW MODAL ── */}
      {previewRecord &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="asset-preview-overlay fixed inset-0 z-50 flex flex-col bg-slate-950/70 backdrop-blur-sm overflow-y-auto p-4 sm:p-6"
            onClick={() => setPreviewRecord(null)}
          >
            <div
              className="mx-auto my-2 w-full max-w-[900px] shrink-0 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0e1422] shadow-2xl overflow-hidden asset-preview-dialog"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="asset-preview-toolbar flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-5 py-3.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Asset Handover Form — {previewRecord.employee_name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Internal use only · Print or save directly as PDF (A4 portrait)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Printer size={13} /> Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewRecord(null)}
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
