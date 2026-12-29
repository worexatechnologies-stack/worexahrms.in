'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X, PackageCheck } from 'lucide-react';
import {
  AssetHandoverItem,
  AssetHandoverRecord,
  AssetHandoverStatus,
  createEmptyAssetItem,
} from '../types';

interface EmployeeOption {
  id: string;
  name: string;
  employee_code?: string;
  phone?: string;
  department?: string;
  branch?: string;
  designation?: string;
}

interface AssetHandoverModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: any, existingId?: string) => Promise<void>;
  saving?: boolean;
  employees: EmployeeOption[];
  defaultHandedOverBy?: string;
  initialRecord?: AssetHandoverRecord | null;
  preselectedEmployeeId?: string;
}

const todayIso = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export default function AssetHandoverModal({
  open,
  onClose,
  onSubmit,
  saving = false,
  employees,
  defaultHandedOverBy = '',
  initialRecord = null,
  preselectedEmployeeId = '',
}: AssetHandoverModalProps) {
  const [employeeId, setEmployeeId] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [departmentBranch, setDepartmentBranch] = useState('');
  const [handedOverBy, setHandedOverBy] = useState('');
  const [handoverDate, setHandoverDate] = useState(todayIso());
  const [returnDate, setReturnDate] = useState('');
  const [status, setStatus] = useState<AssetHandoverStatus>('handed_over');
  const [items, setItems] = useState<AssetHandoverItem[]>([createEmptyAssetItem()]);

  const [requesterSignature, setRequesterSignature] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [requesterAckDate, setRequesterAckDate] = useState('');
  const [issuingAuthoritySignature, setIssuingAuthoritySignature] = useState('');
  const [issuingAuthorityName, setIssuingAuthorityName] = useState('');

  const [returnRequesterSignature, setReturnRequesterSignature] = useState('');
  const [returnRequesterName, setReturnRequesterName] = useState('');
  const [returnRequesterDate, setReturnRequesterDate] = useState('');
  const [assetReceivedBy, setAssetReceivedBy] = useState('');
  const [returnRemarks, setReturnRemarks] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFormError('');
    if (initialRecord) {
      setEmployeeId(initialRecord.employee_id || '');
      setContactNumber(initialRecord.contact_number || '');
      setDepartmentBranch(initialRecord.department_branch || '');
      setHandedOverBy(initialRecord.handed_over_by || defaultHandedOverBy);
      setHandoverDate(initialRecord.handover_date || '');
      setReturnDate(initialRecord.return_date || '');
      setStatus(initialRecord.status || 'handed_over');
      setItems(
        initialRecord.items?.length
          ? initialRecord.items.map((it) => ({
              serial_no: it.serial_no || '',
              item_description: it.item_description || '',
              model: it.model || '',
              quantity: Math.max(1, Number(it.quantity) || 1),
              handover_status:
                it.handover_status === 'temporary' ? 'temporary' : 'permanent',
              remark: it.remark || '',
            }))
          : [createEmptyAssetItem()],
      );
      setRequesterSignature(initialRecord.requester_signature || '');
      setRequesterName(initialRecord.requester_name || '');
      setRequesterAckDate(initialRecord.requester_ack_date || '');
      setIssuingAuthoritySignature(initialRecord.issuing_authority_signature || '');
      setIssuingAuthorityName(initialRecord.issuing_authority_name || '');
      setReturnRequesterSignature(initialRecord.return_requester_signature || '');
      setReturnRequesterName(initialRecord.return_requester_name || '');
      setReturnRequesterDate(initialRecord.return_requester_date || '');
      setAssetReceivedBy(initialRecord.asset_received_by || '');
      setReturnRemarks(initialRecord.return_remarks || '');
    } else {
      const emp = employees.find((e) => e.id === preselectedEmployeeId);
      setEmployeeId(preselectedEmployeeId || '');
      setContactNumber(emp?.phone || '');
      setDepartmentBranch(
        emp ? [emp.department, emp.branch].filter(Boolean).join(' / ') : '',
      );
      setHandedOverBy(defaultHandedOverBy);
      setHandoverDate(todayIso());
      setReturnDate('');
      setStatus('handed_over');
      setItems([createEmptyAssetItem()]);
      setRequesterSignature('');
      setRequesterName(emp?.name || '');
      setRequesterAckDate(todayIso());
      setIssuingAuthoritySignature('');
      setIssuingAuthorityName(defaultHandedOverBy);
      setReturnRequesterSignature('');
      setReturnRequesterName('');
      setReturnRequesterDate('');
      setAssetReceivedBy('');
      setReturnRemarks('');
    }
  }, [open, initialRecord, preselectedEmployeeId, defaultHandedOverBy, employees]);

  if (!open || typeof document === 'undefined') return null;

  const handleEmployeeChange = (nextId: string) => {
    setEmployeeId(nextId);
    const emp = employees.find((e) => e.id === nextId);
    if (emp && !initialRecord) {
      setContactNumber(emp.phone || '');
      setDepartmentBranch(
        [emp.department, emp.branch].filter(Boolean).join(' / '),
      );
      setRequesterName(emp.name || '');
    }
  };

  const updateItem = (
    idx: number,
    patch: Partial<AssetHandoverItem>,
  ) => {
    setItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    );
  };

  const addItem = () => {
    setItems((prev) => [...prev, createEmptyAssetItem()]);
  };

  const removeItem = (idx: number) => {
    setItems((prev) =>
      prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!employeeId) {
      setFormError('Please select an employee.');
      return;
    }
    const validItems = items
      .map((it) => ({
        serial_no: it.serial_no.trim(),
        item_description: it.item_description.trim(),
        model: it.model.trim(),
        quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
        handover_status:
          it.handover_status === 'temporary' ? 'temporary' : 'permanent',
        remark: it.remark.trim(),
      }))
      .filter((it) => it.item_description.length > 0);

    if (validItems.length === 0) {
      setFormError('Add at least one asset item with an item description.');
      return;
    }

    await onSubmit(
      {
        employee_id: employeeId,
        contact_number: contactNumber.trim() || undefined,
        department_branch: departmentBranch.trim() || undefined,
        handed_over_by: handedOverBy.trim() || undefined,
        handover_date: handoverDate || undefined,
        return_date: returnDate || undefined,
        status,
        items: validItems,
        requester_signature: requesterSignature.trim() || undefined,
        requester_name: requesterName.trim() || undefined,
        requester_ack_date: requesterAckDate || undefined,
        issuing_authority_signature: issuingAuthoritySignature.trim() || undefined,
        issuing_authority_name: issuingAuthorityName.trim() || undefined,
        return_requester_signature: returnRequesterSignature.trim() || undefined,
        return_requester_name: returnRequesterName.trim() || undefined,
        return_requester_date: returnRequesterDate || undefined,
        asset_received_by: assetReceivedBy.trim() || undefined,
        return_remarks: returnRemarks.trim() || undefined,
      },
      initialRecord?.id,
    );
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20';
  const labelClass =
    'block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm sm:p-6"
      onClick={() => !saving && onClose()}
    >
      <div
        className="relative my-auto w-full max-w-5xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-900/60">
              <PackageCheck size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {initialRecord
                  ? 'Edit Asset Handover Form'
                  : 'New Asset Handover Form'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Record asset handover particulars, items, acknowledgements, and return details.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[82vh] overflow-y-auto p-6 space-y-6">
          {formError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          {/* Section 1: Handover Particulars */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Handover Particulars
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
              <div className="md:col-span-2 lg:col-span-1">
                <label className={labelClass}>
                  Handed Over To (Employee) <span className="text-rose-500">*</span>
                </label>
                <select
                  value={employeeId}
                  onChange={(e) => handleEmployeeChange(e.target.value)}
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
                <label className={labelClass}>Contact Number</label>
                <input
                  type="text"
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Department / Branch</label>
                <input
                  type="text"
                  value={departmentBranch}
                  onChange={(e) => setDepartmentBranch(e.target.value)}
                  placeholder="e.g. Engineering / Bengaluru"
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Handed Over By (Name)</label>
                <input
                  type="text"
                  value={handedOverBy}
                  onChange={(e) => setHandedOverBy(e.target.value)}
                  placeholder="Issuing HR / IT staff name"
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Handover Date</label>
                <input
                  type="date"
                  value={handoverDate}
                  onChange={(e) => setHandoverDate(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Return Date (*if needed*)</label>
                <input
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Handover Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AssetHandoverStatus)}
                  className={inputClass}
                >
                  <option value="draft">Draft</option>
                  <option value="handed_over">Handed Over</option>
                  <option value="partially_returned">Partially Returned</option>
                  <option value="returned">Returned</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Asset Description */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900 px-4 py-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Asset Description
              </span>
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
              >
                <Plus size={13} /> Add Asset Row
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/50 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left w-[14%]">
                      Serial No
                    </th>
                    <th className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left w-[24%]">
                      Item Description *
                    </th>
                    <th className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left w-[15%]">
                      Model
                    </th>
                    <th className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-center w-[9%]">
                      Qty
                    </th>
                    <th className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-center w-[17%]">
                      Item Handover Status
                    </th>
                    <th className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left w-[16%]">
                      Remark
                    </th>
                    <th className="border-b border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center w-[5%]">
                      &nbsp;
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-slate-200 dark:border-slate-800 last:border-b-0"
                    >
                      <td className="border-r border-slate-200 dark:border-slate-800 p-2">
                        <input
                          type="text"
                          value={item.serial_no}
                          onChange={(e) =>
                            updateItem(idx, { serial_no: e.target.value })
                          }
                          placeholder="SN / Tag"
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 p-2">
                        <input
                          type="text"
                          value={item.item_description}
                          onChange={(e) =>
                            updateItem(idx, { item_description: e.target.value })
                          }
                          placeholder="e.g. Laptop, Mouse, ID Card"
                          required
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 p-2">
                        <input
                          type="text"
                          value={item.model}
                          onChange={(e) =>
                            updateItem(idx, { model: e.target.value })
                          }
                          placeholder="e.g. Dell Latitude"
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 p-2">
                        <input
                          type="number"
                          min={1}
                          max={9999}
                          value={item.quantity}
                          onChange={(e) =>
                            updateItem(idx, {
                              quantity: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-center text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 p-2">
                        <div className="inline-flex w-full rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(idx, { handover_status: 'permanent' })
                            }
                            className={`flex-1 px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                              item.handover_status === 'permanent'
                                ? 'bg-blue-600 text-white'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            Permanent
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(idx, { handover_status: 'temporary' })
                            }
                            className={`flex-1 px-2 py-1.5 text-[11px] font-semibold border-l border-slate-200 dark:border-slate-700 transition cursor-pointer ${
                              item.handover_status === 'temporary'
                                ? 'bg-amber-500 text-white'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            Temporary
                          </button>
                        </div>
                      </td>
                      <td className="border-r border-slate-200 dark:border-slate-800 p-2">
                        <input
                          type="text"
                          value={item.remark}
                          onChange={(e) =>
                            updateItem(idx, { remark: e.target.value })
                          }
                          placeholder="Condition / notes"
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          disabled={items.length <= 1}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 disabled:opacity-30 cursor-pointer"
                          title="Remove row"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 3: Handover Acknowledgement */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Assets Handover Acknowledgement (Requester &amp; Authority)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4">
              <div>
                <label className={labelClass}>Requester Signature</label>
                <input
                  type="text"
                  value={requesterSignature}
                  onChange={(e) => setRequesterSignature(e.target.value)}
                  placeholder="Optional typed sign / ref"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Requester Name</label>
                <input
                  type="text"
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  placeholder="Employee name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Acknowledgement Date</label>
                <input
                  type="date"
                  value={requesterAckDate}
                  onChange={(e) => setRequesterAckDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Issuing / Approval Authority Name</label>
                <input
                  type="text"
                  value={issuingAuthorityName}
                  onChange={(e) => setIssuingAuthorityName(e.target.value)}
                  placeholder="Authority name"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>
                  Issuing / Approval Authority Signature
                </label>
                <input
                  type="text"
                  value={issuingAuthoritySignature}
                  onChange={(e) => setIssuingAuthoritySignature(e.target.value)}
                  placeholder="Optional typed signature / approval note"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Section 4: Returning Acknowledgement (For Office Use Only) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Assets Returning Acknowledgement (For Office Use Only)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4">
              <div>
                <label className={labelClass}>Return Requester Signature</label>
                <input
                  type="text"
                  value={returnRequesterSignature}
                  onChange={(e) => setReturnRequesterSignature(e.target.value)}
                  placeholder="Optional when returned"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Return Requester Name</label>
                <input
                  type="text"
                  value={returnRequesterName}
                  onChange={(e) => setReturnRequesterName(e.target.value)}
                  placeholder="Employee name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Return Date</label>
                <input
                  type="date"
                  value={returnRequesterDate}
                  onChange={(e) => setReturnRequesterDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Asset Received By</label>
                <input
                  type="text"
                  value={assetReceivedBy}
                  onChange={(e) => setAssetReceivedBy(e.target.value)}
                  placeholder="Receiver name"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Return Remarks</label>
                <input
                  type="text"
                  value={returnRemarks}
                  onChange={(e) => setReturnRemarks(e.target.value)}
                  placeholder="Condition upon return, missing items, deductions, etc."
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-6 py-2.5 text-sm font-semibold text-white shadow-sm cursor-pointer"
            >
              {saving
                ? 'Saving...'
                : initialRecord
                  ? 'Save Changes'
                  : 'Save Asset Handover'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
