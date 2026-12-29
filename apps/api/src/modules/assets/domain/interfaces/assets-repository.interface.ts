export const ASSETS_REPOSITORY = Symbol('ASSETS_REPOSITORY');

export const ASSET_HANDOVER_STATUSES = [
  'draft',
  'handed_over',
  'partially_returned',
  'returned',
] as const;

export type AssetHandoverStatus = (typeof ASSET_HANDOVER_STATUSES)[number];

export const ASSET_ITEM_HANDOVER_MODES = ['permanent', 'temporary'] as const;
export type AssetItemHandoverMode = (typeof ASSET_ITEM_HANDOVER_MODES)[number];

export interface AssetHandoverItem {
  serial_no: string;
  item_description: string;
  model: string;
  quantity: number;
  handover_status: AssetItemHandoverMode;
  remark: string;
}

export interface AssetHandoverEmployeeSummary {
  id: string;
  name: string;
  employeeCode: string;
  email: string;
  phone: string | null;
  department: string | null;
  branch: string | null;
  designation: string | null;
}

export interface AssetHandoverRecord {
  id: string;
  companyId: string;
  employeeId: string;
  contactNumber: string | null;
  departmentBranch: string | null;
  handedOverBy: string | null;
  handoverDate: Date | null;
  returnDate: Date | null;
  items: AssetHandoverItem[];
  status: string;
  requesterSignature: string | null;
  requesterName: string | null;
  requesterAckDate: Date | null;
  issuingAuthoritySignature: string | null;
  issuingAuthorityName: string | null;
  returnRequesterSignature: string | null;
  returnRequesterName: string | null;
  returnRequesterDate: Date | null;
  assetReceivedBy: string | null;
  returnRemarks: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  employee?: AssetHandoverEmployeeSummary | null;
}

export interface AssetHandoverListFilter {
  companyId: string;
  employeeId?: string;
  status?: string;
  search?: string;
  page: number;
  perPage: number;
}

export interface CreateAssetHandoverData {
  companyId: string;
  employeeId: string;
  contactNumber: string | null;
  departmentBranch: string | null;
  handedOverBy: string | null;
  handoverDate: Date | null;
  returnDate: Date | null;
  items: AssetHandoverItem[];
  status: string;
  requesterSignature: string | null;
  requesterName: string | null;
  requesterAckDate: Date | null;
  issuingAuthoritySignature: string | null;
  issuingAuthorityName: string | null;
  returnRequesterSignature: string | null;
  returnRequesterName: string | null;
  returnRequesterDate: Date | null;
  assetReceivedBy: string | null;
  returnRemarks: string | null;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface UpdateAssetHandoverData {
  employeeId?: string;
  contactNumber?: string | null;
  departmentBranch?: string | null;
  handedOverBy?: string | null;
  handoverDate?: Date | null;
  returnDate?: Date | null;
  items?: AssetHandoverItem[];
  status?: string;
  requesterSignature?: string | null;
  requesterName?: string | null;
  requesterAckDate?: Date | null;
  issuingAuthoritySignature?: string | null;
  issuingAuthorityName?: string | null;
  returnRequesterSignature?: string | null;
  returnRequesterName?: string | null;
  returnRequesterDate?: Date | null;
  assetReceivedBy?: string | null;
  returnRemarks?: string | null;
  updatedBy: string | null;
}

export interface IAssetsRepository {
  findEmployeeInCompany(
    companyId: string,
    employeeId: string,
  ): Promise<AssetHandoverEmployeeSummary | null>;
  findManyAndCount(
    filter: AssetHandoverListFilter,
  ): Promise<{ items: AssetHandoverRecord[]; total: number }>;
  findById(companyId: string, id: string): Promise<AssetHandoverRecord | null>;
  create(data: CreateAssetHandoverData): Promise<AssetHandoverRecord>;
  update(
    companyId: string,
    id: string,
    data: UpdateAssetHandoverData,
  ): Promise<AssetHandoverRecord>;
  delete(companyId: string, id: string): Promise<void>;
}
