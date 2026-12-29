export type AssetHandoverStatus = 'draft' | 'handed_over' | 'partially_returned' | 'returned';
export type AssetItemHandoverMode = 'permanent' | 'temporary';

export interface AssetHandoverItem {
  serial_no: string;
  item_description: string;
  model: string;
  quantity: number;
  handover_status: AssetItemHandoverMode;
  remark: string;
}

export interface AssetHandoverRecord {
  id: string;
  employee_id: string;
  employee_name: string;
  employee_code: string;
  employee_email: string;
  employee_phone: string;
  department: string;
  branch: string;
  designation: string;
  contact_number: string;
  department_branch: string;
  handed_over_by: string;
  handover_date: string | null;
  return_date: string | null;
  items: AssetHandoverItem[];
  item_count: number;
  total_quantity: number;
  status: AssetHandoverStatus;
  requester_signature: string;
  requester_name: string;
  requester_ack_date: string | null;
  issuing_authority_signature: string;
  issuing_authority_name: string;
  return_requester_signature: string;
  return_requester_name: string;
  return_requester_date: string | null;
  asset_received_by: string;
  return_remarks: string;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export const HANDOVER_STATUS_META: Record<
  AssetHandoverStatus,
  { label: string; className: string; dotClassName: string }
> = {
  draft: {
    label: 'Draft',
    className:
      'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
    dotClassName: 'bg-slate-500',
  },
  handed_over: {
    label: 'Handed Over',
    className:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
    dotClassName: 'bg-blue-500',
  },
  partially_returned: {
    label: 'Partially Returned',
    className:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
    dotClassName: 'bg-amber-500',
  },
  returned: {
    label: 'Returned',
    className:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
    dotClassName: 'bg-emerald-500',
  },
};

export function createEmptyAssetItem(): AssetHandoverItem {
  return {
    serial_no: '',
    item_description: '',
    model: '',
    quantity: 1,
    handover_status: 'permanent',
    remark: '',
  };
}

export function formatAssetDate(value?: string | null): string {
  if (!value) return '';
  const clean = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return value;
  const [y, m, d] = clean.split('-');
  return `${d}-${m}-${y}`;
}
