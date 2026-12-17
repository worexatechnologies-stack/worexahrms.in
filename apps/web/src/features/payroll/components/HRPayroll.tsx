'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Calculator,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  Eye,
  FileDown,
  FilePlus2,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import {
  computeBengaluruSalary,
  EpfCalculationMode,
  formatInrAmount,
  fromCents,
  toCents,
} from '@hrms/shared-utils';
import api from '@/lib/api/client';
import {
  useBulkGeneratePayrollMutation,
  useDeletePayrollMutation,
  useGeneratePayrollMutation,
  useGetEmployeesQuery,
  useGetPayrollQuery,
  usePublishAllPayrollMutation,
  usePublishPayrollMutation,
  useUpdatePayrollRecordMutation,
} from '@/hooks/api';
import { useAuth, useToast } from '@/App';
import ConfirmModal from '@/components/ui/ConfirmModal';
import PayslipPreviewPaper from './PayslipPreviewPaper';
import {
  buildPayslipPreviewContext,
  computePayrollFormTotals,
  createEmptySingleForm,
  EditPayrollFormState,
  hasAnySingleFormInput,
  PAYSLIP_MONTH_NAMES as MONTHS,
  PayrollStudioMode as StudioMode,
  SinglePayrollFormState,
} from '../utils/payrollStudio.helpers';

const PER_PAGE = 20;

interface ConfirmDialogState {
  type: 'publish_single' | 'publish_all' | 'delete';
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  record?: any;
}

const STUDIO_MODES: Array<{
  id: StudioMode;
  label: string;
  description: string;
  Icon: React.ComponentType<{ size?: number }>;
}> = [
  {
    id: 'single',
    label: 'Single payslip',
    description: 'Draft or publish one employee salary slip',
    Icon: FilePlus2,
  },
  {
    id: 'bulk',
    label: 'Bulk monthly pay run',
    description: 'Auto-generate drafts for all active staff',
    Icon: Users,
  },
  {
    id: 'edit',
    label: 'Review & adjust',
    description: 'Fine-tune figures on a saved ledger entry',
    Icon: SlidersHorizontal,
  },
];

function initialsFor(name?: string): string {
  if (!name) return 'EM';
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function summarizeDeductionItems(p: any): string {
  const parts: string[] = [];
  if (Number(p.epf_deduction) > 0) parts.push(`EPF ₹${Number(p.epf_deduction).toLocaleString('en-IN')}`);
  if (Number(p.pt_deduction) > 0) parts.push(`PT ₹${Number(p.pt_deduction).toLocaleString('en-IN')}`);
  if (Number(p.esic_deduction) > 0) parts.push(`ESIC ₹${Number(p.esic_deduction).toLocaleString('en-IN')}`);
  if (Number(p.lop_deduction) > 0) parts.push(`LOP ₹${Number(p.lop_deduction).toLocaleString('en-IN')}`);
  if (Number(p.other_deductions) > 0) parts.push(`Other ₹${Number(p.other_deductions).toLocaleString('en-IN')}`);
  return parts.join(' · ');
}

export default function HrPayroll() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const currentPathname = usePathname() || '/payroll';
  const { user } = useAuth();
  const { toast } = useToast();

  const paramYear = searchParams?.get('year') || null;
  const paramMonth = searchParams?.get('month') || null;

  const [yearFilter, setYearFilter] = useState(
    paramYear || String(new Date().getFullYear()),
  );
  const [monthFilter, setMonthFilter] = useState(paramMonth || '');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [mode, setMode] = useState<StudioMode>('single');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [previewSource, setPreviewSource] = useState<'form' | 'ledger'>('form');
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [submittingSingle, setSubmittingSingle] = useState(false);
  const [estimatingLop, setEstimatingLop] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const defaultPrevDate = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return d;
  }, []);

  // Mode 1: Single Payslip Form (with Bengaluru / Karnataka itemized deductions)
  const [epfMode, setEpfMode] = useState<EpfCalculationMode>('capped_15k');
  const [autoStatutorySingle, setAutoStatutorySingle] = useState(true);
  const [singleForm, setSingleForm] = useState<SinglePayrollFormState>(() =>
    createEmptySingleForm(
      paramMonth ? Number(paramMonth) : new Date().getMonth() + 1,
      paramYear ? Number(paramYear) : new Date().getFullYear(),
    ),
  );

  // Mode 2: Bulk Monthly Pay Run Form
  const [bulkMonth, setBulkMonth] = useState(
    paramMonth ? Number(paramMonth) : defaultPrevDate.getMonth() + 1,
  );
  const [bulkYear, setBulkYear] = useState(
    paramYear ? Number(paramYear) : defaultPrevDate.getFullYear(),
  );
  const [bulkEpfMode, setBulkEpfMode] = useState<EpfCalculationMode>('capped_15k');
  const [bulkAutoStatutory, setBulkAutoStatutory] = useState(true);

  // Mode 3: Edit Existing Record Form
  const [editingRecord, setEditingRecord] = useState<any>(null);
  const [editEpfMode, setEditEpfMode] = useState<EpfCalculationMode>('capped_15k');
  const [editForm, setEditForm] = useState<EditPayrollFormState>({
    id: '',
    basic_salary: '0',
    allowances: '0',
    epf_deduction: '0',
    pt_deduction: '0',
    esic_deduction: '0',
    lop_days: '0',
    lop_deduction: '0',
    other_deductions: '0',
  });

  useEffect(() => {
    if (paramYear && paramYear !== yearFilter) setYearFilter(paramYear);
    if (paramMonth && paramMonth !== monthFilter) setMonthFilter(paramMonth);
  }, [paramYear, paramMonth]);

  const queryParams = {
    page,
    per_page: PER_PAGE,
    ...(yearFilter ? { year: yearFilter } : {}),
    ...(monthFilter ? { month: monthFilter } : {}),
    ...(statusFilter && statusFilter !== 'all' ? { status: statusFilter } : {}),
  };

  const { data: payrollRes, isLoading: loading, refetch: load } = useGetPayrollQuery(queryParams);
  const { data: employeesRes, isLoading: employeesLoading } = useGetEmployeesQuery({
    per_page: 500,
    status: 'active',
  });

  const [generatePayroll] = useGeneratePayrollMutation();
  const [bulkGeneratePayroll, { isLoading: bulkGenerating }] = useBulkGeneratePayrollMutation();
  const [updatePayrollRecord, { isLoading: updating }] = useUpdatePayrollRecordMutation();
  const [publishPayroll] = usePublishPayrollMutation();
  const [publishAllPayroll, { isLoading: publishingAll }] = usePublishAllPayrollMutation();
  const [deletePayroll] = useDeletePayrollMutation();

  const payrollData = payrollRes?.data;
  const payrolls: any[] = Array.isArray(payrollData?.payroll)
    ? payrollData.payroll
    : Array.isArray(payrollData)
      ? payrollData
      : [];
  const pagination = payrollData?.pagination || null;

  const rawEmployees = employeesRes?.data?.employees || employeesRes?.data || [];
  const employees: any[] = Array.isArray(rawEmployees) ? rawEmployees : [];

  const singleEmployee = useMemo(
    () => employees.find((e) => String(e.id) === String(singleForm.employee_id)) || null,
    [employees, singleForm.employee_id],
  );

  const selectedLedgerRecord = useMemo(
    () => payrolls.find((p) => String(p.id) === String(selectedRecordId)) || null,
    [payrolls, selectedRecordId],
  );

  const draftCount = useMemo(
    () => payrolls.filter((p) => p.status === 'draft').length,
    [payrolls],
  );

  const applyKarnatakaToSingle = (
    nextValues: Partial<SinglePayrollFormState>,
    nextEpfMode: EpfCalculationMode = epfMode,
  ) => {
    setSingleForm((prev) => {
      const merged = { ...prev, ...nextValues };
      const hasEarningsEntered =
        merged.basic_salary.trim() !== '' || merged.allowances.trim() !== '';
      if (!hasEarningsEntered) {
        return {
          ...merged,
          epf_deduction: '',
          pt_deduction: '',
          esic_deduction: '',
          lop_deduction: '',
        };
      }
      const calc = computeBengaluruSalary({
        basicSalary: merged.basic_salary || 0,
        allowances: merged.allowances || 0,
        month: Number(merged.month),
        year: Number(merged.year),
        lopDays: merged.lop_days || 0,
        otherDeductions: merged.other_deductions || 0,
        epfMode: nextEpfMode,
      });
      return {
        ...merged,
        epf_deduction: String(calc.epfDeduction),
        pt_deduction: String(calc.ptDeduction),
        esic_deduction: String(calc.esicDeduction),
        lop_deduction:
          calc.lopDeduction > 0 || merged.lop_days.trim() !== ''
            ? String(calc.lopDeduction)
            : '',
      };
    });
  };

  // Auto-fetch real attendance/unpaid leave LOP estimate when selecting employee/month/year
  useEffect(() => {
    if (!singleForm.employee_id || mode !== 'single') return;
    let cancelled = false;
    setEstimatingLop(true);
    api
      .get('/payroll/estimate', {
        params: {
          employee_id: singleForm.employee_id,
          month: singleForm.month,
          year: singleForm.year,
          epf_mode: epfMode,
        },
      })
      .then((res) => {
        if (cancelled) return;
        const est = res.data?.data;
        if (est && autoStatutorySingle && Number(est.lop_days ?? 0) > 0) {
          applyKarnatakaToSingle({ lop_days: String(est.lop_days) }, epfMode);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setEstimatingLop(false);
      });
    return () => {
      cancelled = true;
    };
  }, [singleForm.employee_id, singleForm.month, singleForm.year, mode]);

  const changeYear = (y: string) => {
    setYearFilter(y);
    setPage(1);
    const p = new URLSearchParams(searchParams?.toString() || '');
    if (y) p.set('year', y);
    else p.delete('year');
    const qs = p.toString();
    router.replace(qs ? `${currentPathname}?${qs}` : currentPathname);
  };

  const changeMonth = (m: string) => {
    setMonthFilter(m);
    setPage(1);
    const p = new URLSearchParams(searchParams?.toString() || '');
    if (m) p.set('month', m);
    else p.delete('month');
    const qs = p.toString();
    router.replace(qs ? `${currentPathname}?${qs}` : currentPathname);
  };

  const handleClearSingleForm = () => {
    setSelectedRecordId(null);
    setEditingRecord(null);
    setPreviewSource('form');
    setSingleForm((prev) => createEmptySingleForm(prev.month, prev.year));
  };

  const handleSelectSingleEmployee = (id: string) => {
    const emp = employees.find((e) => String(e.id) === String(id)) || null;
    if (!emp) {
      handleClearSingleForm();
      return;
    }

    setSelectedRecordId(null);
    setPreviewSource('form');
    const numericBasic = Number(emp.basic_salary ?? 0);
    const baseSalary = numericBasic > 0 ? String(numericBasic) : '';

    if (autoStatutorySingle) {
      applyKarnatakaToSingle({
        employee_id: id,
        basic_salary: baseSalary,
        allowances: '',
        lop_days: '',
        other_deductions: '',
      });
    } else {
      setSingleForm((prev) => ({
        ...prev,
        employee_id: id,
        basic_salary: baseSalary,
        allowances: '',
      }));
    }
  };

  const handleSelectLedgerRow = (id: string) => {
    setSelectedRecordId(id);
    setPreviewSource('ledger');
  };

  const loadRecordIntoEdit = (record: any, scrollToTop = true) => {
    setSelectedRecordId(String(record.id));
    setEditingRecord(record);
    setEditForm({
      id: String(record.id),
      basic_salary: String(record.basic_salary ?? 0),
      allowances: String(record.allowances ?? 0),
      epf_deduction: String(record.epf_deduction ?? 0),
      pt_deduction: String(record.pt_deduction ?? 0),
      esic_deduction: String(record.esic_deduction ?? 0),
      lop_days: String(record.lop_days ?? 0),
      lop_deduction: String(record.lop_deduction ?? 0),
      other_deductions: String(
        Number(record.epf_deduction ?? 0) === 0 &&
          Number(record.pt_deduction ?? 0) === 0 &&
          Number(record.esic_deduction ?? 0) === 0 &&
          Number(record.lop_deduction ?? 0) === 0 &&
          Number(record.other_deductions ?? 0) === 0 &&
          Number(record.deductions ?? 0) > 0
          ? record.deductions
          : (record.other_deductions ?? 0),
      ),
    });
    setMode('edit');
    if (scrollToTop && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSwitchMode = (nextMode: StudioMode) => {
    setMode(nextMode);
    if (nextMode === 'single') {
      setPreviewSource(hasSingleFormInput ? 'form' : 'ledger');
    } else if (nextMode === 'bulk') {
      setPreviewSource('ledger');
    } else if (nextMode === 'edit' && !editingRecord) {
      const target =
        selectedLedgerRecord && (selectedLedgerRecord.status || 'draft') === 'draft'
          ? selectedLedgerRecord
          : payrolls.find((p) => (p.status || 'draft') === 'draft');
      if (target) {
        loadRecordIntoEdit(target, false);
      }
    }
  };

  const hasSingleFormInput = useMemo(
    () => hasAnySingleFormInput(singleForm),
    [singleForm],
  );
  const singleTotals = useMemo(() => computePayrollFormTotals(singleForm), [singleForm]);
  const editTotals = useMemo(() => computePayrollFormTotals(editForm), [editForm]);

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleForm.employee_id || !singleForm.month || !singleForm.year) {
      toast('Please select an employee and pay period.', 'error');
      return;
    }
    setSubmittingSingle(true);
    try {
      const res = await generatePayroll({
        employee_id: singleForm.employee_id,
        month: parseInt(String(singleForm.month), 10),
        year: parseInt(String(singleForm.year), 10),
        basic_salary: singleTotals.basic,
        allowances: singleTotals.allowances,
        epf_deduction: singleTotals.epf,
        pt_deduction: singleTotals.pt,
        esic_deduction: singleTotals.esic,
        lop_days: singleTotals.lopDays,
        lop_deduction: singleTotals.lop,
        other_deductions: singleTotals.other,
        epf_mode: epfMode,
        status: singleForm.status || 'draft',
      }).unwrap();

      toast(
        singleForm.status === 'published'
          ? 'Payslip created and published to employee.'
          : 'Draft payslip created in ledger.',
        'success',
      );
      const createdId = res?.data?.id;
      if (createdId) {
        setSelectedRecordId(String(createdId));
        setPreviewSource('ledger');
      }
      setPage(1);
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to create payslip.', 'error');
    } finally {
      setSubmittingSingle(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await bulkGeneratePayroll({
        month: parseInt(String(bulkMonth), 10),
        year: parseInt(String(bulkYear), 10),
        auto_statutory: bulkAutoStatutory,
        epf_mode: bulkEpfMode,
      }).unwrap();

      const gen = res?.data?.generated_count ?? 0;
      const skip = res?.data?.skipped_count ?? 0;
      toast(`Generated ${gen} draft payslips (${skip} already existed).`, 'success');
      setMonthFilter(String(bulkMonth));
      setYearFilter(String(bulkYear));
      setPage(1);
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to run bulk payroll.', 'error');
    }
  };

  const handleSaveEdit = async (publish = false) => {
    if (!editingRecord) return;
    try {
      await updatePayrollRecord({
        id: editingRecord.id,
        data: {
          basic_salary: editTotals.basic,
          allowances: editTotals.allowances,
          epf_deduction: editTotals.epf,
          pt_deduction: editTotals.pt,
          esic_deduction: editTotals.esic,
          lop_days: editTotals.lopDays,
          lop_deduction: editTotals.lop,
          other_deductions: editTotals.other,
          publish: publish ? 1 : 0,
        },
      }).unwrap();

      toast(
        publish
          ? `Payslip updated and sent to ${editingRecord.employee_name}.`
          : 'Draft payslip figures updated.',
        'success',
      );
      setEditingRecord((prev: any) =>
        prev
          ? {
              ...prev,
              basic_salary: editTotals.basic,
              allowances: editTotals.allowances,
              epf_deduction: editTotals.epf,
              pt_deduction: editTotals.pt,
              esic_deduction: editTotals.esic,
              lop_days: editTotals.lopDays,
              lop_deduction: editTotals.lop,
              other_deductions: editTotals.other,
              deductions: editTotals.deductions,
              net_salary: editTotals.net,
              status: publish ? 'published' : prev.status,
            }
          : null,
      );
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to update payslip.', 'error');
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmDialog) return;
    setConfirmBusy(true);
    try {
      if (confirmDialog.type === 'publish_single' && confirmDialog.record) {
        await publishPayroll(confirmDialog.record.id).unwrap();
        toast(`Payslip sent to ${confirmDialog.record.employee_name}.`, 'success');
        if (editingRecord && String(editingRecord.id) === String(confirmDialog.record.id)) {
          setEditingRecord((prev: any) => (prev ? { ...prev, status: 'published' } : null));
        }
      } else if (confirmDialog.type === 'publish_all') {
        const res = await publishAllPayroll({
          ...(monthFilter ? { month: parseInt(monthFilter, 10) } : {}),
          ...(yearFilter ? { year: parseInt(yearFilter, 10) } : {}),
        }).unwrap();
        const count = res?.data?.published_count ?? 0;
        toast(`Published and dispatched ${count} payslips to employees.`, 'success');
      } else if (confirmDialog.type === 'delete' && confirmDialog.record) {
        await deletePayroll(confirmDialog.record.id).unwrap();
        toast('Payroll record deleted.', 'success');
        if (String(selectedRecordId) === String(confirmDialog.record.id)) {
          setSelectedRecordId(null);
        }
        if (editingRecord && String(editingRecord.id) === String(confirmDialog.record.id)) {
          setEditingRecord(null);
          setMode('single');
        }
        if (payrolls.length === 1 && page > 1) setPage(page - 1);
      }
      setConfirmDialog(null);
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Operation failed.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  const downloadOfficialPayslip = async (id: string) => {
    setOpeningId(id);
    try {
      const res = await api.get(`/payslips/${id}/html`, {
        responseType: 'text',
        headers: { Accept: 'text/html' },
      });
      const blob = new Blob([res.data], { type: 'text/html; charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (win) {
        try {
          win.opener = null;
        } catch {}
      } else {
        toast('Pop-up blocked — please allow pop-ups to view the official PDF.', 'warning');
      }
    } catch (err: any) {
      let msg = err?.response?.data?.message;
      if (!msg && typeof err?.response?.data === 'string') {
        try {
          msg = JSON.parse(err.response.data)?.message;
        } catch {}
      }
      toast(msg || err?.message || 'Could not open payslip PDF.', 'error');
    } finally {
      setOpeningId(null);
    }
  };

  const previewContext = useMemo(
    () =>
      buildPayslipPreviewContext({
        mode,
        previewSource,
        companyName: user?.company_name || 'Worexa Technologies',
        employees,
        editingRecord,
        editTotals,
        selectedLedgerRecord,
        singleEmployee,
        singleForm,
        singleTotals,
      }),
    [
      mode,
      previewSource,
      editingRecord,
      selectedLedgerRecord,
      singleEmployee,
      singleForm,
      singleTotals,
      editTotals,
      employees,
      user?.company_name,
    ],
  );

  const totalPages = pagination ? Math.ceil(pagination.total / PER_PAGE) : 1;
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 5 }, (_, i) => currentYear - i);
  const periodText = monthFilter ? `${MONTHS[Number(monthFilter)]} ${yearFilter}` : yearFilter || 'All Periods';

  return (
    <main className="letter-studio">
      {/* Hero Header matching HR Letter Studio */}
      <header className="letter-page-header">
        <div>
          <span className="people-eyebrow">
            <Wallet size={14} /> PEOPLE OPERATIONS · BENGALURU PAYROLL ENGINE
          </span>
          <h1>Payroll Engine</h1>
          <p>
            Auto-calculate Karnataka statutory deductions (EPF, PT, ESIC &amp; attendance LOP)
            with a live payslip preview before publishing.
          </p>
        </div>
        <div className="payroll-header-actions">
          {draftCount > 0 && (
            <button
              type="button"
              className="people-secondary"
              disabled={publishingAll}
              onClick={() =>
                setConfirmDialog({
                  type: 'publish_all',
                  title: 'Publish All Draft Payslips',
                  message: `Send all ${draftCount} draft payslips in ${periodText}? Employees will receive an in-app notification and access their statements immediately.`,
                  confirmLabel: `Send All (${draftCount})`,
                })
              }
            >
              {publishingAll ? (
                <>
                  <Loader2 size={15} className="spin" /> Publishing…
                </>
              ) : (
                <>
                  <Send size={15} /> Send All Drafts ({draftCount})
                </>
              )}
            </button>
          )}
          <button
            type="button"
            className="people-primary"
            onClick={() => window.print()}
            disabled={!previewContext.data}
          >
            <Printer size={16} /> Print / Save PDF
          </button>
        </div>
      </header>

      {/* 3-Card Mode Selector Grid */}
      <div className="letter-template-grid">
        {STUDIO_MODES.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`letter-template-card ${mode === item.id ? 'active' : ''}`}
            onClick={() => handleSwitchMode(item.id)}
          >
            <span className="letter-template-icon">
              <item.Icon size={19} />
            </span>
            <span>
              <strong>{item.label}</strong>
              <small>{item.description}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>

      {/* 2-Column Studio Workspace */}
      <div className="letter-workspace">
        {/* Left Controls Panel */}
        <section className="letter-controls">
          {mode === 'single' && (
            <form onSubmit={handleSingleSubmit}>
              <div className="letter-section-heading">
                <span className="letter-step">01</span>
                <div>
                  <h2>Employee &amp; compensation details</h2>
                  <p>Select an employee to auto-compute Bengaluru statutory &amp; LOP deductions.</p>
                </div>
              </div>

              <label className="letter-field">
                <span>Employee record</span>
                <select
                  value={singleForm.employee_id}
                  onChange={(e) => handleSelectSingleEmployee(e.target.value)}
                  disabled={employeesLoading}
                >
                  <option value="">
                    {employeesLoading ? 'Loading employees…' : 'Select employee'}
                  </option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} · {emp.employee_code || emp.email}
                    </option>
                  ))}
                </select>
              </label>

              {!employeesLoading && employees.length === 0 && (
                <div className="letter-inline-note">
                  No active employees found. Add employees in Employee Directory before running payroll.
                </div>
              )}

              {singleEmployee && (
                <div className="letter-employee-chip">
                  <span className="letter-employee-avatar">
                    {initialsFor(singleEmployee.name)}
                  </span>
                  <span>
                    <strong>{singleEmployee.name}</strong>
                    <small>
                      {singleEmployee.employee_code || 'No ID'} ·{' '}
                      {singleEmployee.designation || singleEmployee.department || singleEmployee.email}
                    </small>
                  </span>
                  <UserRound size={15} />
                </div>
              )}

              <div className="letter-fields-grid">
                <label className="letter-field">
                  <span>Pay month</span>
                  <select
                    value={singleForm.month}
                    onChange={(e) => {
                      const nextMonth = Number(e.target.value);
                      setPreviewSource('form');
                      if (autoStatutorySingle) {
                        applyKarnatakaToSingle({ month: nextMonth });
                      } else {
                        setSingleForm((prev) => ({ ...prev, month: nextMonth }));
                      }
                    }}
                  >
                    {MONTHS.slice(1).map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="letter-field">
                  <span>Pay year</span>
                  <input
                    type="number"
                    min="2020"
                    max="2100"
                    value={singleForm.year}
                    onChange={(e) => {
                      const nextYear = Number(e.target.value);
                      setPreviewSource('form');
                      if (autoStatutorySingle) {
                        applyKarnatakaToSingle({ year: nextYear });
                      } else {
                        setSingleForm((prev) => ({ ...prev, year: nextYear }));
                      }
                    }}
                  />
                </label>

                <label className="letter-field">
                  <span>Basic salary (₹)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={singleForm.basic_salary}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPreviewSource('form');
                      if (autoStatutorySingle) {
                        applyKarnatakaToSingle({ basic_salary: val });
                      } else {
                        setSingleForm((prev) => ({ ...prev, basic_salary: val }));
                      }
                    }}
                    placeholder="0.00"
                  />
                </label>

                <label className="letter-field">
                  <span>Allowances &amp; bonus (₹)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={singleForm.allowances}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPreviewSource('form');
                      if (autoStatutorySingle) {
                        applyKarnatakaToSingle({ allowances: val });
                      } else {
                        setSingleForm((prev) => ({ ...prev, allowances: val }));
                      }
                    }}
                    placeholder="0.00"
                  />
                </label>
              </div>

              {/* Bengaluru / Karnataka Statutory Deductions Breakdown */}
              <div className="payroll-statutory-card">
                <div className="payroll-statutory-head">
                  <div>
                    <strong>Bengaluru statutory &amp; monthly deductions</strong>
                    <small>
                      {estimatingLop
                        ? 'Checking attendance & unpaid leave records…'
                        : 'EPF (12%) · KA PT (₹200 / ₹300 Feb) · ESIC (0.75%) · LOP'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="payroll-recalc-btn"
                    onClick={() => applyKarnatakaToSingle({}, epfMode)}
                  >
                    <Calculator size={12} /> Recalculate
                  </button>
                </div>

                <div className="letter-fields-grid" style={{ marginTop: 8 }}>
                  <label className="letter-field">
                    <span>EPF calculation rule</span>
                    <select
                      value={epfMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as EpfCalculationMode;
                        setEpfMode(nextMode);
                        setPreviewSource('form');
                        applyKarnatakaToSingle({}, nextMode);
                      }}
                    >
                      <option value="capped_15k">Capped ₹15,000 (Max ₹1,800)</option>
                      <option value="capped_25k">Capped ₹25,000 (Max ₹3,000)</option>
                      <option value="actual_basic">Full Basic (12%)</option>
                      <option value="exempt">EPF Exempt (₹0)</option>
                    </select>
                  </label>

                  <label className="letter-field">
                    <span>Release status</span>
                    <select
                      value={singleForm.status}
                      onChange={(e) => {
                        setPreviewSource('form');
                        setSingleForm((prev) => ({ ...prev, status: e.target.value }));
                      }}
                    >
                      <option value="draft">Save as Draft (Review first)</option>
                      <option value="published">Publish &amp; Notify Employee</option>
                    </select>
                  </label>

                  <label className="letter-field">
                    <span>EPF (12%) (₹)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={singleForm.epf_deduction}
                      onChange={(e) => {
                        setPreviewSource('form');
                        setSingleForm((prev) => ({ ...prev, epf_deduction: e.target.value }));
                      }}
                    />
                  </label>

                  <label className="letter-field">
                    <span>Karnataka PT (₹)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={singleForm.pt_deduction}
                      onChange={(e) => {
                        setPreviewSource('form');
                        setSingleForm((prev) => ({ ...prev, pt_deduction: e.target.value }));
                      }}
                    />
                  </label>

                  <label className="letter-field">
                    <span>ESIC (0.75% ≤ ₹21k) (₹)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={singleForm.esic_deduction}
                      onChange={(e) => {
                        setPreviewSource('form');
                        setSingleForm((prev) => ({ ...prev, esic_deduction: e.target.value }));
                      }}
                    />
                  </label>

                  <label className="letter-field">
                    <span>LOP days (unpaid / absent)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="31"
                      placeholder="0"
                      value={singleForm.lop_days}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPreviewSource('form');
                        if (autoStatutorySingle) {
                          applyKarnatakaToSingle({ lop_days: val });
                        } else {
                          setSingleForm((prev) => ({ ...prev, lop_days: val }));
                        }
                      }}
                    />
                  </label>

                  <label className="letter-field">
                    <span>Loss of Pay amount (₹)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={singleForm.lop_deduction}
                      onChange={(e) => {
                        setPreviewSource('form');
                        setSingleForm((prev) => ({ ...prev, lop_deduction: e.target.value }));
                      }}
                    />
                  </label>

                  <label className="letter-field">
                    <span>Other / advance recovery (₹)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={singleForm.other_deductions}
                      onChange={(e) => {
                        setPreviewSource('form');
                        setSingleForm((prev) => ({ ...prev, other_deductions: e.target.value }));
                      }}
                    />
                  </label>
                </div>

                <label className="payroll-toggle-row">
                  <input
                    type="checkbox"
                    checked={autoStatutorySingle}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAutoStatutorySingle(checked);
                      if (checked) applyKarnatakaToSingle({}, epfMode);
                    }}
                  />
                  <span>Auto-update Karnataka statutory &amp; LOP figures when salary or period changes</span>
                </label>
              </div>

              <div className="payroll-summary-box">
                <div className="payroll-summary-row">
                  <span>Gross Earnings (Basic + Allowances)</span>
                  <strong>₹{formatInrAmount(singleTotals.gross)}</strong>
                </div>
                <div className="payroll-summary-row">
                  <span>Statutory (EPF + PT + ESIC)</span>
                  <strong>− ₹{formatInrAmount(singleTotals.statutory)}</strong>
                </div>
                <div className="payroll-summary-row">
                  <span>LOP + Other Deductions</span>
                  <strong>
                    − ₹{formatInrAmount(fromCents(toCents(singleTotals.lop) + toCents(singleTotals.other)))}
                  </strong>
                </div>
                <div className="payroll-summary-divider" />
                <div className="payroll-summary-total">
                  <span>Net Take-Home Pay</span>
                  <strong>₹{formatInrAmount(singleTotals.net)}</strong>
                </div>
              </div>

              <div className="payroll-action-row">
                <button
                  type="button"
                  className="people-secondary"
                  disabled={(!hasSingleFormInput && !selectedLedgerRecord) || submittingSingle}
                  onClick={handleClearSingleForm}
                >
                  Clear
                </button>
                <button
                  type="submit"
                  className="people-primary"
                  disabled={!singleEmployee || submittingSingle}
                >
                  {submittingSingle ? (
                    <>
                      <Loader2 size={15} className="spin" /> Creating…
                    </>
                  ) : singleForm.status === 'published' ? (
                    <>
                      <Send size={15} /> Create &amp; Publish Payslip
                    </>
                  ) : (
                    <>
                      <FilePlus2 size={15} /> Create Draft Payslip
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {mode === 'bulk' && (
            <form onSubmit={handleBulkSubmit}>
              <div className="letter-section-heading">
                <span className="letter-step">01</span>
                <div>
                  <h2>Automated monthly pay run</h2>
                  <p>
                    Generate draft payslips for all active employees with Bengaluru statutory &amp;
                    attendance LOP rules.
                  </p>
                </div>
              </div>

              <div className="letter-fields-grid">
                <label className="letter-field">
                  <span>Target month</span>
                  <select
                    value={bulkMonth}
                    onChange={(e) => setBulkMonth(Number(e.target.value))}
                    required
                  >
                    {MONTHS.slice(1).map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="letter-field">
                  <span>Target year</span>
                  <input
                    type="number"
                    min="2020"
                    max="2100"
                    value={bulkYear}
                    onChange={(e) => setBulkYear(Number(e.target.value))}
                    required
                  />
                </label>

                <label className="letter-field letter-field-wide">
                  <span>EPF calculation rule</span>
                  <select
                    value={bulkEpfMode}
                    onChange={(e) => setBulkEpfMode(e.target.value as EpfCalculationMode)}
                    disabled={!bulkAutoStatutory}
                  >
                    <option value="capped_15k">Capped ₹15,000 wage ceiling (Max ₹1,800/mo)</option>
                    <option value="capped_25k">Capped ₹25,000 wage ceiling (Max ₹3,000/mo)</option>
                    <option value="actual_basic">12% on actual Basic Salary</option>
                    <option value="exempt">EPF Exempt (₹0)</option>
                  </select>
                </label>
              </div>

              <label className="payroll-toggle-row">
                <input
                  type="checkbox"
                  checked={bulkAutoStatutory}
                  onChange={(e) => setBulkAutoStatutory(e.target.checked)}
                />
                <span>Auto-apply Karnataka PT, EPF, ESIC &amp; attendance LOP deductions</span>
              </label>

              <div className="payroll-bulk-metrics">
                <div className="payroll-bulk-metric">
                  <span>Active headcount</span>
                  <strong>{employeesLoading ? '…' : employees.length}</strong>
                </div>
                <div className="payroll-bulk-metric">
                  <span>Pending drafts (view)</span>
                  <strong>{draftCount}</strong>
                </div>
              </div>

              <div className="payroll-bulk-info">
                <strong>Applied Bengaluru deduction schedule ({MONTHS[bulkMonth]} {bulkYear})</strong>
                <span>
                  • <strong>EPF (12%):</strong> Based on selected wage ceiling rule above.
                </span>
                <span>
                  • <strong>Karnataka PT:</strong> ₹0 if gross &lt; ₹25,000; ₹200/month (₹300 in February).
                </span>
                <span>
                  • <strong>ESIC (0.75%):</strong> Applied automatically when gross salary ≤ ₹21,000.
                </span>
                <span>
                  • <strong>Attendance LOP:</strong> Pro-rated deduction for unpaid leave and absent
                  days.
                </span>
              </div>

              <div className="payroll-action-row">
                <button
                  type="submit"
                  className="people-primary"
                  disabled={bulkGenerating || employees.length === 0}
                >
                  {bulkGenerating ? (
                    <>
                      <Loader2 size={15} className="spin" /> Generating Run…
                    </>
                  ) : (
                    <>
                      <Users size={15} /> Generate Draft Payslips
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {mode === 'edit' && (
            <div>
              <div className="letter-section-heading">
                <span className="letter-step">01</span>
                <div>
                  <h2>Adjust saved payslip</h2>
                  <p>Fine-tune itemized earnings or deductions and preview live on the right.</p>
                </div>
              </div>

              {!editingRecord ? (
                <div className="letter-inline-note">
                  Select a record from the Monthly Payroll Ledger below (or click its Edit button)
                  to review and adjust its figures.
                </div>
              ) : (
                <>
                  <div className="letter-employee-chip">
                    <span className="letter-employee-avatar">
                      {initialsFor(editingRecord.employee_name)}
                    </span>
                    <span>
                      <strong>{editingRecord.employee_name}</strong>
                      <small>
                        {MONTHS[editingRecord.month]} {editingRecord.year} ·{' '}
                        {editingRecord.employee_code || 'No ID'} ·{' '}
                        {editingRecord.status === 'published' ? 'Published' : 'Draft'}
                      </small>
                    </span>
                    <ShieldCheck size={15} />
                  </div>

                  <div className="letter-fields-grid">
                    <label className="letter-field">
                      <span>Basic salary (₹)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editForm.basic_salary}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, basic_salary: e.target.value }))
                        }
                      />
                    </label>

                    <label className="letter-field">
                      <span>Allowances &amp; bonus (₹)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editForm.allowances}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, allowances: e.target.value }))
                        }
                      />
                    </label>
                  </div>

                  <div className="payroll-statutory-card">
                    <div className="payroll-statutory-head">
                      <div>
                        <strong>Itemized deductions</strong>
                        <small>Recalculate Karnataka rules or edit any amount manually</small>
                      </div>
                      <button
                        type="button"
                        className="payroll-recalc-btn"
                        onClick={() => {
                          const calc = computeBengaluruSalary({
                            basicSalary: editForm.basic_salary,
                            allowances: editForm.allowances,
                            month: Number(editingRecord.month),
                            year: Number(editingRecord.year),
                            lopDays: editForm.lop_days,
                            otherDeductions: editForm.other_deductions,
                            epfMode: editEpfMode,
                          });
                          setEditForm((prev) => ({
                            ...prev,
                            epf_deduction: String(calc.epfDeduction),
                            pt_deduction: String(calc.ptDeduction),
                            esic_deduction: String(calc.esicDeduction),
                            lop_deduction: String(calc.lopDeduction),
                          }));
                        }}
                      >
                        <Calculator size={12} /> Recalculate KA
                      </button>
                    </div>

                    <div className="letter-fields-grid" style={{ marginTop: 8 }}>
                      <label className="letter-field letter-field-wide">
                        <span>EPF calculation rule (on recalculate)</span>
                        <select
                          value={editEpfMode}
                          onChange={(e) => setEditEpfMode(e.target.value as EpfCalculationMode)}
                        >
                          <option value="capped_15k">Capped ₹15,000 (Max ₹1,800)</option>
                          <option value="capped_25k">Capped ₹25,000 (Max ₹3,000)</option>
                          <option value="actual_basic">Full Basic (12%)</option>
                          <option value="exempt">EPF Exempt (₹0)</option>
                        </select>
                      </label>

                      <label className="letter-field">
                        <span>EPF (12%) (₹)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editForm.epf_deduction}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, epf_deduction: e.target.value }))
                          }
                        />
                      </label>

                      <label className="letter-field">
                        <span>Karnataka PT (₹)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editForm.pt_deduction}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, pt_deduction: e.target.value }))
                          }
                        />
                      </label>

                      <label className="letter-field">
                        <span>ESIC (0.75%) (₹)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editForm.esic_deduction}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, esic_deduction: e.target.value }))
                          }
                        />
                      </label>

                      <label className="letter-field">
                        <span>LOP days</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="31"
                          value={editForm.lop_days}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, lop_days: e.target.value }))
                          }
                        />
                      </label>

                      <label className="letter-field">
                        <span>Loss of Pay (₹)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editForm.lop_deduction}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, lop_deduction: e.target.value }))
                          }
                        />
                      </label>

                      <label className="letter-field">
                        <span>Other deductions (₹)</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editForm.other_deductions}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, other_deductions: e.target.value }))
                          }
                        />
                      </label>
                    </div>
                  </div>

                  <div className="payroll-summary-box">
                    <div className="payroll-summary-row">
                      <span>Gross Earnings</span>
                      <strong>₹{formatInrAmount(editTotals.gross)}</strong>
                    </div>
                    <div className="payroll-summary-row">
                      <span>Total Itemized Deductions</span>
                      <strong>− ₹{formatInrAmount(editTotals.deductions)}</strong>
                    </div>
                    <div className="payroll-summary-divider" />
                    <div className="payroll-summary-total">
                      <span>Calculated Net Pay</span>
                      <strong>₹{formatInrAmount(editTotals.net)}</strong>
                    </div>
                  </div>

                  <div className="payroll-action-row">
                    <button
                      type="button"
                      className="people-secondary"
                      disabled={updating}
                      onClick={() => {
                        setEditingRecord(null);
                        setSelectedRecordId(null);
                        setPreviewSource('form');
                        setMode('single');
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="people-secondary"
                      disabled={updating}
                      onClick={() => handleSaveEdit(false)}
                    >
                      {updating ? 'Saving…' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      className="people-primary"
                      disabled={updating}
                      onClick={() => handleSaveEdit(true)}
                    >
                      {updating ? (
                        <>
                          <Loader2 size={14} className="spin" /> Sending…
                        </>
                      ) : (
                        <>
                          <Send size={14} /> Save &amp; Publish
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* Right Live Pay Slip Preview Panel */}
        <section className="letter-preview-panel">
          <div className="letter-preview-toolbar">
            <div>
              <strong>Live payslip preview</strong>
              <span>
                <CalendarDays size={13} />
                {previewContext.subtitle}
              </span>
            </div>
            <div className="payroll-toolbar-actions">
              {previewContext.savedRecordId && (
                <button
                  type="button"
                  className="people-secondary"
                  disabled={openingId === previewContext.savedRecordId}
                  onClick={() => downloadOfficialPayslip(previewContext.savedRecordId!)}
                  title="Open server-signed official payslip document"
                >
                  {openingId === previewContext.savedRecordId ? (
                    <>
                      <Loader2 size={13} className="spin" /> Opening…
                    </>
                  ) : (
                    <>
                      <FileDown size={13} /> Official PDF
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                className="people-secondary"
                onClick={() => window.print()}
                disabled={!previewContext.data}
              >
                <Printer size={14} /> Print
              </button>
            </div>
          </div>

          {!previewContext.data ? (
            <div className="letter-empty-preview">
              <Receipt size={26} />
              <strong>Your live payslip preview appears here</strong>
              <span>
                Select an employee in Single Payslip mode or click any record in the Monthly
                Payroll Ledger below to preview its itemized salary statement.
              </span>
            </div>
          ) : (
            <PayslipPreviewPaper data={previewContext.data} />
          )}
        </section>
      </div>

      {/* Step 02: Monthly Payroll Ledger Table */}
      <section className="payroll-ledger-card">
        <div className="payroll-ledger-head">
          <div className="letter-section-heading" style={{ marginBottom: 0 }}>
            <span className="letter-step">02</span>
            <div>
              <h2>Monthly payroll ledger</h2>
              <p>
                Click any row to inspect its live payslip above ·{' '}
                {pagination ? `${pagination.total} records` : `${payrolls.length} records`}
              </p>
            </div>
          </div>

          <div className="payroll-ledger-filters">
            <label className="payroll-filter-group">
              <span>Month</span>
              <select
                value={monthFilter}
                onChange={(e) => changeMonth(e.target.value)}
                aria-label="Filter by month"
              >
                <option value="">All Months</option>
                {MONTHS.slice(1).map((m, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <label className="payroll-filter-group">
              <span>Year</span>
              <select
                value={yearFilter}
                onChange={(e) => changeYear(e.target.value)}
                aria-label="Filter by year"
              >
                <option value="">All Years</option>
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>

            <label className="payroll-filter-group">
              <span>Status</span>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by status"
              >
                <option value="all">All Status</option>
                <option value="draft">Drafts Only</option>
                <option value="published">Published / Sent</option>
              </select>
            </label>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => load()}
              aria-label="Refresh payroll ledger"
              style={{ height: 34 }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        {loading && payrolls.length === 0 ? (
          <div className="loading-container">
            <div className="spinner" />
          </div>
        ) : payrolls.length === 0 ? (
          <div className="people-empty">
            <Receipt size={28} />
            <strong>No payroll records for this filter</strong>
            <span>
              Use Single Payslip or Bulk Monthly Pay Run above to generate salary statements for{' '}
              {periodText}.
            </span>
          </div>
        ) : (
          <div className="payroll-table-wrap">
            <table className="payroll-ledger-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Pay Period</th>
                  <th style={{ textAlign: 'right' }}>Basic Salary</th>
                  <th style={{ textAlign: 'right' }}>Allowances</th>
                  <th style={{ textAlign: 'right' }}>Deductions</th>
                  <th style={{ textAlign: 'right' }}>Net Pay</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {payrolls.map((p) => {
                  const isDraft = p.status === 'draft';
                  const isSelected = String(selectedRecordId) === String(p.id);
                  const deductionSummary = summarizeDeductionItems(p);
                  return (
                    <tr
                      key={p.id}
                      className={isSelected ? 'is-selected' : undefined}
                      onClick={() => handleSelectLedgerRow(String(p.id))}
                    >
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                          {p.employee_name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {p.employee_code}
                          {p.department ? ` · ${p.department}` : ''}
                        </div>
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {MONTHS[p.month]} {p.year}
                      </td>
                      <td className="payroll-num" style={{ textAlign: 'right' }}>
                        ₹{formatInrAmount(Number(p.basic_salary ?? 0))}
                      </td>
                      <td className="payroll-num" style={{ textAlign: 'right' }}>
                        ₹{formatInrAmount(Number(p.allowances ?? 0))}
                      </td>
                      <td className="payroll-num" style={{ textAlign: 'right' }}>
                        <div>₹{formatInrAmount(Number(p.deductions ?? 0))}</div>
                        {deductionSummary && (
                          <div className="payroll-deduction-sub">{deductionSummary}</div>
                        )}
                      </td>
                      <td
                        className="payroll-num"
                        style={{ textAlign: 'right', fontWeight: 800, color: 'var(--primary)' }}
                      >
                        ₹{formatInrAmount(Number(p.net_salary ?? 0))}
                      </td>
                      <td>
                        {isDraft ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '3px 9px',
                              borderRadius: 99,
                              fontSize: 11,
                              fontWeight: 700,
                              background: 'rgba(245, 158, 11, 0.14)',
                              color: '#d97706',
                              border: '1px solid rgba(245, 158, 11, 0.32)',
                            }}
                            title="Draft payslip — hidden from employee until published"
                          >
                            <Clock size={11} /> Draft
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '3px 9px',
                              borderRadius: 99,
                              fontSize: 11,
                              fontWeight: 700,
                              background: 'rgba(16, 185, 129, 0.14)',
                              color: '#059669',
                              border: '1px solid rgba(16, 185, 129, 0.32)',
                            }}
                          >
                            <CheckCircle2 size={11} /> Published
                          </span>
                        )}
                      </td>
                      <td
                        style={{ textAlign: 'right' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="payroll-row-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => handleSelectLedgerRow(String(p.id))}
                            title="Load into Live Pay Slip Preview"
                            style={{ padding: '6px 9px' }}
                          >
                            <Eye size={13} />
                          </button>

                          {isDraft && (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => loadRecordIntoEdit(p, true)}
                              title="Edit payslip figures in studio"
                              style={{ padding: '6px 9px' }}
                            >
                              <Edit2 size={13} />
                            </button>
                          )}

                          {isDraft && (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() =>
                                setConfirmDialog({
                                  type: 'publish_single',
                                  record: p,
                                  title: 'Publish Payslip to Employee',
                                  message: `Send the ${MONTHS[p.month]} ${p.year} payslip (₹${formatInrAmount(Number(p.net_salary ?? 0))}) to ${p.employee_name}? They will be notified immediately.`,
                                  confirmLabel: 'Publish & Notify',
                                })
                              }
                              title="Publish payslip to employee"
                              style={{
                                color: '#059669',
                                borderColor: 'rgba(16, 185, 129, 0.35)',
                                background: 'rgba(16, 185, 129, 0.1)',
                                padding: '6px 9px',
                              }}
                            >
                              <Send size={13} />
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => downloadOfficialPayslip(String(p.id))}
                            disabled={openingId === String(p.id)}
                            title="Open Official Payslip PDF"
                            style={{ padding: '6px 9px' }}
                          >
                            {openingId === String(p.id) ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <FileDown size={13} />
                            )}
                          </button>

                          {isDraft && (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              style={{
                                color: '#ef4444',
                                borderColor: 'rgba(239, 68, 68, 0.22)',
                                background: 'rgba(239, 68, 68, 0.08)',
                                padding: '6px 9px',
                              }}
                              onClick={() =>
                                setConfirmDialog({
                                  type: 'delete',
                                  record: p,
                                  title: 'Delete Payroll Record',
                                  message: `Permanently delete the ${MONTHS[p.month]} ${p.year} payslip for ${p.employee_name}? This cannot be undone.`,
                                  confirmLabel: 'Delete Record',
                                  destructive: true,
                                })
                              }
                              title="Delete payroll record"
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

            {pagination && totalPages > 1 && (
              <div className="payroll-pagination">
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Page {page} of {totalPages} &nbsp;·&nbsp; {pagination.total} records
                </span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setPage(1)}
                    disabled={page === 1}
                    aria-label="First page"
                  >
                    «
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setPage(page - 1)}
                    disabled={page === 1}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span style={{ fontSize: 12.5, padding: '0 8px', fontWeight: 600 }}>{page}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setPage(page + 1)}
                    disabled={page >= totalPages}
                    aria-label="Next page"
                  >
                    <ChevronRight size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setPage(totalPages)}
                    disabled={page >= totalPages}
                    aria-label="Last page"
                  >
                    »
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {confirmDialog && (
        <ConfirmModal
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          destructive={confirmDialog.destructive}
          loading={confirmBusy}
          onConfirm={executeConfirmedAction}
          onClose={() => !confirmBusy && setConfirmDialog(null)}
        />
      )}
    </main>
  );
}
