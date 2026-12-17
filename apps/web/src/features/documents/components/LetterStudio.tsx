'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  FileCheck2,
  FileText,
  FileWarning,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCheck,
  UserRound,
  X,
} from 'lucide-react';
import {
  useCreateHrLetterMutation,
  useDeleteHrLetterMutation,
  useGetEmployeesQuery,
  useGetHrLettersQuery,
  useUpdateHrLetterMutation,
} from '@/hooks/api';
import { useAuth, useToast } from '@/App';
import ConfirmModal from '@/components/ui/ConfirmModal';

const LOGO_SRC = '/logo-payslip.png';

type LetterTemplateId =
  | 'offer'
  | 'experience'
  | 'relieving'
  | 'increment'
  | 'designation_change'
  | 'showcause'
  | 'warning'
  | 'termination'
  | 'exit_form';

interface TemplateMeta {
  id: LetterTemplateId;
  label: string;
  description: string;
  Icon: React.ComponentType<{ size?: number }>;
  requiresReview?: boolean;
}

const TEMPLATES: TemplateMeta[] = [
  {
    id: 'offer',
    label: 'Offer Letter',
    description: 'Employment offer and joining terms',
    Icon: BriefcaseBusiness,
  },
  {
    id: 'experience',
    label: 'Experience Letter',
    description: 'Employment and service confirmation',
    Icon: FileCheck2,
  },
  {
    id: 'relieving',
    label: 'Relieving Letter',
    description: 'Formal release from duties upon exit',
    Icon: UserCheck,
  },
  {
    id: 'increment',
    label: 'Increment Letter',
    description: 'Salary revision & appraisal letter',
    Icon: TrendingUp,
  },
  {
    id: 'designation_change',
    label: 'Designation Change Letter',
    description: 'Promotion or role update confirmation',
    Icon: Award,
  },
  {
    id: 'showcause',
    label: 'Show Cause Letter',
    description: 'Formal explanation & conduct inquiry',
    Icon: FileWarning,
    requiresReview: true,
  },
  {
    id: 'warning',
    label: 'Warning Letter',
    description: 'Written disciplinary caution notice',
    Icon: ShieldAlert,
    requiresReview: true,
  },
  {
    id: 'termination',
    label: 'Termination Letter',
    description: 'Formal employment separation notice',
    Icon: AlertTriangle,
    requiresReview: true,
  },
  {
    id: 'exit_form',
    label: 'Exit Form',
    description: 'Separation & asset clearance form',
    Icon: ClipboardCheck,
  },
];

const TEMPLATE_MAP = Object.fromEntries(TEMPLATES.map((t) => [t.id, t])) as Record<
  LetterTemplateId,
  TemplateMeta
>;

const todayISO = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const formatDate = (value?: string | null) => {
  if (!value) return '________________';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

const currency = (value?: string | number | null) => {
  if (value === '' || value === null || value === undefined) return '________________';
  const n = Number(value);
  return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN')}` : '________________';
};

interface LetterFormValues {
  letter_date: string;
  role: string;
  department: string;
  joining_date: string;
  salary: string;
  employment_type: string;
  work_location: string;
  reporting_manager: string;
  probation_months: string;
  offer_expiry: string;
  start_date: string;
  end_date: string;
  resignation_date: string;
  last_working_date: string;
  effective_date: string;
  reason: string;
  notice_period: string;
  settlement_date: string;
  property_return: string;
  clearance_status: string;
  current_salary: string;
  revised_salary: string;
  increment_percent: string;
  performance_cycle: string;
  previous_designation: string;
  new_designation: string;
  new_department: string;
  incident_date: string;
  response_deadline: string;
  policy_clause: string;
  issue_summary: string;
  required_explanation: string;
  warning_level: string;
  review_period_days: string;
  violation_details: string;
  corrective_action: string;
  leaving_reason: string;
  personal_email: string;
  contact_phone: string;
  it_clearance: string;
  it_remarks: string;
  finance_clearance: string;
  finance_remarks: string;
  manager_clearance: string;
  manager_remarks: string;
  hr_clearance: string;
  exit_feedback: string;
  remarks: string;
  signatory: string;
  signatory_title: string;
}

interface CustomLetterOverrides {
  subject?: string;
  dateText?: string;
  refIdText?: string;
  salutationSign?: string;
  signatoryText?: string;
  signatoryTitleText?: string;
  paragraphs?: string[];
  summaryValues?: Record<string, string>;
  summaryColumnCells?: Record<string, string>;
  exitDetails?: Record<string, string>;
  exitClearanceCells?: Record<string, string>;
  exitFeedbackText?: string;
  exitDeclarationText?: string;
  footerText?: string;
}

function employeeDefaults(employee: any, template: LetterTemplateId): LetterFormValues {
  const date = todayISO();
  const hired = employee?.joining_date ? String(employee.joining_date).slice(0, 10) : date;
  const location = employee?.employment_details?.work_location || employee?.branch || '';
  const basicSalaryStr =
    employee?.basic_salary !== null && employee?.basic_salary !== undefined
      ? String(employee.basic_salary)
      : '';

  return {
    letter_date: date,
    role: employee?.designation || '',
    department: employee?.department || '',
    joining_date: hired,
    salary: basicSalaryStr,
    employment_type: employee?.employment_type || 'full_time',
    work_location: location,
    reporting_manager: employee?.employment_details?.manager_name || employee?.reporting_manager || '',
    probation_months: '3',
    offer_expiry: '',
    start_date: hired,
    end_date:
      template === 'experience'
        ? employee?.exit_date || employee?.last_working_date || date
        : date,
    resignation_date: date,
    last_working_date: employee?.last_working_date || date,
    effective_date: date,
    reason: '',
    notice_period: employee?.employment_details?.notice_period_days || '30',
    settlement_date: '',
    property_return: 'Please return all company-issued devices, access cards, and other property.',
    clearance_status: 'Cleared & Completed',
    current_salary: basicSalaryStr,
    revised_salary: '',
    increment_percent: '',
    performance_cycle: `FY ${new Date().getFullYear()} Annual Appraisal`,
    previous_designation: employee?.designation || '',
    new_designation: '',
    new_department: employee?.department || '',
    incident_date: date,
    response_deadline: '',
    policy_clause: 'Employee Handbook & Workplace Code of Conduct',
    issue_summary: '',
    required_explanation:
      'You are required to submit a written explanation clarifying the above matter within the specified deadline.',
    warning_level: 'First Written Warning',
    review_period_days: '30',
    violation_details: '',
    corrective_action:
      'Maintain strict adherence to company standards, attendance schedules, and reporting guidelines.',
    leaving_reason: 'Better Opportunity',
    personal_email: employee?.personal_profile?.personal_email || '',
    contact_phone: employee?.phone || '',
    it_clearance: 'Cleared',
    it_remarks: 'Laptop, ID badge, and email access verified',
    finance_clearance: 'Cleared',
    finance_remarks: 'No pending advances or dues',
    manager_clearance: 'Cleared',
    manager_remarks: 'Project documentation & tasks handed over',
    hr_clearance: 'Cleared',
    exit_feedback: '',
    remarks: '',
    signatory: '',
    signatory_title: 'Human Resources',
  };
}

interface SummaryRow {
  label: string;
  value: string;
}

interface LetterDocumentContent {
  subject: string;
  summaryRows?: SummaryRow[];
  summaryColumns?: { headers: string[]; rows: string[][] };
  paragraphs: string[];
}

function buildLetterContent(
  template: LetterTemplateId,
  employee: any,
  values: LetterFormValues,
  company: string,
): LetterDocumentContent {
  const name = employee?.name || '________________';
  const role = values.role || '________________';
  const department = values.department || '________________';
  const location = values.work_location || '________________';
  const manager = values.reporting_manager || '________________';

  switch (template) {
    case 'offer':
      return {
        subject: 'Offer of Employment',
        paragraphs: [
          `Dear ${name},`,
          `We are pleased to offer you the position of ${role} in the ${department} team at ${company}. This is a ${String(values.employment_type || 'full_time').replaceAll('_', ' ')} position based at ${location}. You will report to ${manager}.`,
          `Your proposed start date is ${formatDate(values.joining_date)}. Your monthly basic salary will be ${currency(values.salary)} gross, subject to applicable deductions, company policies, and the detailed compensation terms issued separately by Human Resources.`,
          `Your initial probation period will be ${values.probation_months || '3'} months from your joining date. Continued employment is subject to satisfactory completion of onboarding, verification of employment documents, and acceptance of the company’s policies and information security requirements.`,
          values.offer_expiry
            ? `Please confirm your acceptance of this offer by ${formatDate(values.offer_expiry)}. This offer is subject to the final employment agreement and applicable company policies.`
            : 'Please confirm your acceptance of this offer by replying to Human Resources. This offer is subject to the final employment agreement and applicable company policies.',
          'We look forward to having you join the team.',
        ],
      };

    case 'experience':
      return {
        subject: 'Experience Certificate',
        paragraphs: [
          'To Whom It May Concern,',
          `This is to certify that ${name} was employed with ${company} as ${role} in the ${department} team from ${formatDate(values.start_date)} to ${formatDate(values.end_date)}.`,
          `During this tenure, ${name} demonstrated professionalism and carried out all assigned responsibilities diligently in accordance with company standards.`,
          'We thank them for their contributions and wish them every success in their future professional endeavors.',
        ],
      };

    case 'relieving':
      return {
        subject: 'Relieving Letter',
        paragraphs: [
          `Dear ${name},`,
          `With reference to your resignation dated ${formatDate(values.resignation_date)}, this is to formally confirm that your resignation has been accepted and you are relieved from your duties as ${role} in the ${department} department at ${company} effective close of business on ${formatDate(values.last_working_date)}.`,
          `Your clearance status is recorded as "${values.clearance_status || 'Cleared & Completed'}". All company property handover, departmental sign-offs, and full-and-final settlement formalities are processed per company policy.`,
          values.remarks
            ? values.remarks
            : 'We appreciate your service and contributions during your tenure with us and wish you continued success in your future career.',
        ],
        summaryRows: [
          { label: 'Employee Name', value: name },
          { label: 'Employee ID', value: employee?.employee_code || '—' },
          { label: 'Designation & Dept', value: `${role} · ${department}` },
          { label: 'Work Location', value: location },
          { label: 'Date of Joining', value: formatDate(values.joining_date) },
          { label: 'Resignation Date', value: formatDate(values.resignation_date) },
          { label: 'Last Working Day', value: formatDate(values.last_working_date) },
          { label: 'Clearance Status', value: values.clearance_status || 'Cleared & Completed' },
        ],
      };

    case 'increment': {
      const curr = Number(values.current_salary || 0);
      const rev = Number(values.revised_salary || 0);
      const diff = values.revised_salary !== '' && values.current_salary !== '' ? rev - curr : null;
      const pct =
        values.increment_percent !== ''
          ? `${values.increment_percent}%`
          : curr > 0 && values.revised_salary !== ''
            ? `${(((rev - curr) / curr) * 100).toFixed(1)}%`
            : '—';

      return {
        subject: 'Salary Increment Letter',
        paragraphs: [
          `Dear ${name},`,
          `We are pleased to acknowledge your performance and continued dedication to ${company} during ${values.performance_cycle || 'the recent appraisal cycle'}. Following a comprehensive management review, your monthly basic compensation has been revised effective ${formatDate(values.effective_date)}.`,
          values.remarks
            ? values.remarks
            : 'All other allowances, statutory deductions, and terms of your employment remain unchanged unless communicated separately by Human Resources.',
          'Your compensation details are strictly confidential. We congratulate you on this milestone and look forward to your continued impact.',
        ],
        summaryColumns: {
          headers: ['Compensation Component', 'Previous (Monthly)', 'Revised (Monthly)'],
          rows: [
            ['Monthly Basic Salary', currency(values.current_salary), currency(values.revised_salary)],
            [
              'Net Monthly Increment',
              '—',
              diff !== null && Number.isFinite(diff) ? `${diff >= 0 ? '+' : ''}${currency(diff)}` : '—',
            ],
            ['Increment Percentage', '—', pct],
            ['Effective Date', '—', formatDate(values.effective_date)],
          ],
        },
      };
    }

    case 'designation_change':
      return {
        subject: 'Designation Change Letter',
        paragraphs: [
          `Dear ${name},`,
          `Consequent to your performance and organizational alignment at ${company}, management is pleased to revise your official designation from ${values.previous_designation || role} to ${values.new_designation || '________________'} in the ${values.new_department || department} department, effective ${formatDate(values.effective_date)}.`,
          values.remarks
            ? values.remarks
            : 'You are expected to assume the expanded responsibilities associated with this role and continue upholding our operational excellence and team standards.',
          'All other terms and conditions of your employment agreement remain unchanged. We congratulate you on your advancement and wish you continued growth with us.',
        ],
        summaryRows: [
          { label: 'Employee Name', value: name },
          { label: 'Employee ID', value: employee?.employee_code || '—' },
          { label: 'Previous Designation', value: values.previous_designation || role },
          { label: 'New Designation', value: values.new_designation || '________________' },
          { label: 'Department', value: values.new_department || department },
          { label: 'Reporting Manager', value: manager },
          { label: 'Work Location', value: location },
          { label: 'Effective Date', value: formatDate(values.effective_date) },
        ],
      };

    case 'showcause':
      return {
        subject: 'Show Cause Notice',
        paragraphs: [
          `Dear ${name},`,
          `It has been brought to the attention of Human Resources and Management at ${company} that an incident / compliance concern occurred on ${formatDate(values.incident_date)} in relation to ${values.policy_clause || 'company workplace policy'}.`,
          values.issue_summary
            ? `Details of Observation: ${values.issue_summary}`
            : 'Details of Observation: ________________________________',
          `${values.required_explanation || 'You are hereby called upon to submit a written explanation stating why appropriate disciplinary action should not be initiated against you.'} Please submit your signed written response to Human Resources on or before ${formatDate(values.response_deadline)}.`,
          'Failure to provide a satisfactory explanation within the stipulated timeframe will constrain Management to proceed with further review and disciplinary action as deemed fit under company policy.',
        ],
        summaryRows: [
          { label: 'Notice Date', value: formatDate(values.letter_date) },
          { label: 'Incident / Observation Date', value: formatDate(values.incident_date) },
          { label: 'Policy Reference', value: values.policy_clause || 'Workplace Code of Conduct' },
          { label: 'Written Response Due By', value: formatDate(values.response_deadline) },
        ],
      };

    case 'warning':
      return {
        subject: `${values.warning_level || 'Written Warning'} Letter`,
        paragraphs: [
          `Dear ${name},`,
          `This ${String(values.warning_level || 'written warning').toLowerCase()} serves as an official record regarding the workplace / policy concern observed on ${formatDate(values.incident_date)} under ${values.policy_clause || 'company conduct standards'}.`,
          values.violation_details
            ? `Summary of Concern: ${values.violation_details}`
            : 'Summary of Concern: ________________________________',
          `Expected Corrective Action: ${values.corrective_action || 'Immediate adherence to company standards and operational procedures is mandatory.'}`,
          `Your compliance and conduct will be closely monitored over the next ${values.review_period_days || '30'} days from the date of this notice. Any recurrence or failure to demonstrate sustained improvement may result in stricter disciplinary measures, up to and including termination of employment.`,
        ],
        summaryRows: [
          { label: 'Warning Classification', value: values.warning_level || 'First Written Warning' },
          { label: 'Incident Date', value: formatDate(values.incident_date) },
          { label: 'Policy Standard', value: values.policy_clause || 'Workplace Code of Conduct' },
          { label: 'Review Window', value: `${values.review_period_days || '30'} Days` },
        ],
      };

    case 'termination':
      return {
        subject: 'Notice of Employment Termination',
        paragraphs: [
          `Dear ${name},`,
          `This letter confirms that your employment with ${company} as ${role} in the ${department} team will end effective ${formatDate(values.effective_date)}. Your last working day is ${formatDate(values.last_working_date)}.`,
          values.reason
            ? `Reason for separation: ${values.reason}`
            : 'Reason for separation: ________________________________',
          `Your notice period is recorded as ${values.notice_period || '________________'} days, subject to the terms of your employment agreement and applicable policy. Human Resources will coordinate final compensation, benefits, and return-of-property steps.`,
          values.settlement_date
            ? `The expected final settlement date is ${formatDate(values.settlement_date)}.`
            : 'Human Resources will confirm the expected final settlement timeline separately.',
          values.property_return ||
            'Please return all company-issued property and coordinate access handover with your manager.',
          'Please contact Human Resources if you have questions about the separation process or outstanding documentation.',
        ],
      };

    case 'exit_form':
    default:
      return {
        subject: 'Employee Exit & Clearance Form',
        paragraphs: [],
      };
  }
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder = '',
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="letter-field">
      <span>{label}</span>
      <input
        type={type}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  options: string[];
}) {
  return (
    <label className="letter-field">
      <span>{label}</span>
      <select value={value ?? options[0]} onChange={(event) => onChange(event.target.value)}>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </label>
  );
}

function EditableNode({
  as = 'span',
  value,
  editable,
  singleLine = false,
  className = '',
  onCommit,
}: {
  as?: 'span' | 'p' | 'h2' | 'strong';
  value: string;
  editable: boolean;
  singleLine?: boolean;
  className?: string;
  onCommit: (nextValue: string) => void;
}) {
  const Tag = as as any;
  if (!editable) {
    return <Tag className={className}>{value}</Tag>;
  }

  return (
    <Tag
      contentEditable
      suppressContentEditableWarning
      className={`${className} hr-letter-editable`.trim()}
      onPaste={(e: React.ClipboardEvent<HTMLElement>) => {
        e.preventDefault();
        const plain = e.clipboardData.getData('text/plain');
        document.execCommand('insertText', false, singleLine ? plain.replace(/\s+/g, ' ') : plain);
      }}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (singleLine && e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e: React.FocusEvent<HTMLElement>) => {
        const nextText = (e.currentTarget.innerText || '').replace(/\u00a0/g, ' ').trim();
        if (nextText !== value.trim()) {
          onCommit(nextText);
        }
      }}
    >
      {value}
    </Tag>
  );
}

export default function LetterStudio() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { data: employeeResponse, isLoading } = useGetEmployeesQuery({ per_page: 500 });
  const raw = employeeResponse?.data?.employees || employeeResponse?.data || [];
  const employees = Array.isArray(raw) ? raw : [];

  const [template, setTemplate] = useState<LetterTemplateId>('offer');
  const [employeeId, setEmployeeId] = useState('');
  const [editingLetterId, setEditingLetterId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<'draft' | 'issued'>('draft');
  const [editTextMode, setEditTextMode] = useState(false);
  const [customOverrides, setCustomOverrides] = useState<CustomLetterOverrides>({});
  const [values, setValues] = useState<LetterFormValues>(() => employeeDefaults(null, 'offer'));
  const [reviewed, setReviewed] = useState(false);

  const [filterTemplate, setFilterTemplate] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [searchText, setSearchText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const { data: lettersRes, isLoading: loadingLetters } = useGetHrLettersQuery({
    template_type: filterTemplate || undefined,
    status: filterStatus || undefined,
    search: searchText.trim() || undefined,
    per_page: 100,
  });
  const savedLetters = Array.isArray(lettersRes?.data?.letters) ? lettersRes.data.letters : [];

  const [createLetter, { isLoading: creating }] = useCreateHrLetterMutation();
  const [updateLetter, { isLoading: updating }] = useUpdateHrLetterMutation();
  const [deleteLetter, { isLoading: deleting }] = useDeleteHrLetterMutation();
  const isSaving = creating || updating;

  const employee = useMemo(
    () => employees.find((item) => String(item.id) === String(employeeId)),
    [employees, employeeId],
  );

  const selectedTemplate = TEMPLATE_MAP[template] || TEMPLATES[0];
  const companyName = user?.company_name || 'Worexa Technologies Private Limited';
  const baseLetter = buildLetterContent(template, employee, values, companyName);
  const reviewBlocked = Boolean(selectedTemplate.requiresReview && !reviewed);

  const effectiveSubject = customOverrides.subject ?? baseLetter.subject;
  const effectiveParagraphs = customOverrides.paragraphs ?? baseLetter.paragraphs;
  const hasCustomEdits = Object.keys(customOverrides).length > 0;

  const setField = (key: keyof LetterFormValues) => (value: string) => {
    setValues((current) => {
      const next = { ...current, [key]: value };
      if (template === 'increment' && (key === 'current_salary' || key === 'revised_salary')) {
        const curr = Number(key === 'current_salary' ? value : current.current_salary);
        const rev = Number(key === 'revised_salary' ? value : current.revised_salary);
        if (curr > 0 && rev > 0) {
          next.increment_percent = (((rev - curr) / curr) * 100).toFixed(1);
        }
      }
      return next;
    });
  };

  const changeTemplate = (id: LetterTemplateId) => {
    setTemplate(id);
    if (!editingLetterId) {
      setCustomOverrides({});
      setEditTextMode(false);
      setValues((current) => ({
        ...employeeDefaults(employee, id),
        signatory: current.signatory,
        signatory_title: current.signatory_title,
      }));
    }
    setReviewed(false);
  };

  const changeEmployee = (id: string) => {
    setEmployeeId(id);
    setEditingLetterId(null);
    setEditingStatus('draft');
    setCustomOverrides({});
    setEditTextMode(false);
    const next = employees.find((item) => String(item.id) === String(id));
    setValues((current) => ({
      ...employeeDefaults(next, template),
      signatory: current.signatory,
      signatory_title: current.signatory_title,
    }));
    setReviewed(false);
  };

  const resetToNewDraft = () => {
    setEditingLetterId(null);
    setEditingStatus('draft');
    setCustomOverrides({});
    setEditTextMode(false);
    setValues((current) => ({
      ...employeeDefaults(employee, template),
      signatory: current.signatory,
      signatory_title: current.signatory_title,
    }));
    setReviewed(false);
  };

  const loadSavedLetter = (record: any) => {
    const recTemplate = (record.template_type || 'offer') as LetterTemplateId;
    const matchedEmp =
      employees.find((item) => String(item.id) === String(record.employee_id)) || null;
    const defaults = employeeDefaults(matchedEmp, recTemplate);
    const storedValues =
      record.form_values && typeof record.form_values === 'object' ? { ...record.form_values } : {};
    const savedOverrides =
      storedValues.custom_overrides && typeof storedValues.custom_overrides === 'object'
        ? (storedValues.custom_overrides as CustomLetterOverrides)
        : {};
    delete storedValues.custom_overrides;
    delete storedValues.fabric_canvas_json;

    setTemplate(recTemplate);
    setEmployeeId(String(record.employee_id));
    setEditingLetterId(String(record.id));
    setEditingStatus(record.status === 'issued' ? 'issued' : 'draft');
    setCustomOverrides(savedOverrides);
    setEditTextMode(false);
    setValues({
      ...defaults,
      ...storedValues,
      letter_date: record.letter_date || storedValues.letter_date || defaults.letter_date,
    });
    setReviewed(record.status === 'issued');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const updateParagraphText = (idx: number, nextText: string) => {
    setCustomOverrides((prev) => {
      const currentList = [...(prev.paragraphs ?? baseLetter.paragraphs)];
      currentList[idx] = nextText;
      return { ...prev, paragraphs: currentList };
    });
  };

  const addParagraph = () => {
    setCustomOverrides((prev) => {
      const currentList = [...(prev.paragraphs ?? baseLetter.paragraphs)];
      currentList.push('Add your custom clause or message here.');
      return { ...prev, paragraphs: currentList };
    });
  };

  const removeParagraph = (idx: number) => {
    setCustomOverrides((prev) => {
      const currentList = [...(prev.paragraphs ?? baseLetter.paragraphs)];
      if (currentList.length <= 1) return prev;
      currentList.splice(idx, 1);
      return { ...prev, paragraphs: currentList };
    });
  };

  const persistLetter = async (targetStatus: 'draft' | 'issued') => {
    if (!employee) {
      toast('Please select an employee record before saving.', 'error');
      return;
    }
    if (targetStatus === 'issued' && reviewBlocked) {
      toast('Please confirm the HR review checkbox before issuing this document.', 'error');
      return;
    }

    const payload = {
      employee_id: String(employee.id),
      template_type: template,
      subject: effectiveSubject,
      letter_date: values.letter_date || undefined,
      status: targetStatus,
      form_values: {
        ...values,
        custom_overrides: hasCustomEdits ? customOverrides : null,
      },
    };

    try {
      if (editingLetterId) {
        const res = await updateLetter({ id: editingLetterId, data: payload }).unwrap();
        const saved = res?.data;
        if (saved?.id) {
          setEditingLetterId(String(saved.id));
          setEditingStatus(saved.status === 'issued' ? 'issued' : 'draft');
        }
        toast(
          targetStatus === 'issued'
            ? `${selectedTemplate.label} updated & marked as issued in database.`
            : `${selectedTemplate.label} updated in database.`,
          'success',
        );
      } else {
        const res = await createLetter(payload).unwrap();
        const saved = res?.data;
        if (saved?.id) {
          setEditingLetterId(String(saved.id));
          setEditingStatus(saved.status === 'issued' ? 'issued' : 'draft');
        }
        toast(
          targetStatus === 'issued'
            ? `${selectedTemplate.label} saved & issued in database.`
            : `${selectedTemplate.label} saved as draft in database.`,
          'success',
        );
      }
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Failed to save HR letter.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    try {
      await deleteLetter(String(deleteTarget.id)).unwrap();
      if (editingLetterId === String(deleteTarget.id)) {
        resetToNewDraft();
      }
      toast('HR letter deleted permanently from database.', 'success');
      setDeleteTarget(null);
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Failed to delete HR letter.', 'error');
    }
  };

  const printLetter = () => {
    if (!employee || reviewBlocked) return;
    setEditTextMode(false);
    setTimeout(() => window.print(), 40);
  };

  const exitClearanceDefaultRows = [
    ['IT & Assets', 'Laptop, ID card, system & email access', values.it_clearance || 'Cleared', values.it_remarks || '—'],
    ['Finance & Accounts', 'Salary advances, reimbursements & dues', values.finance_clearance || 'Cleared', values.finance_remarks || '—'],
    ['Reporting Manager', 'Knowledge transfer & project handover', values.manager_clearance || 'Cleared', values.manager_remarks || '—'],
    ['Human Resources', 'Exit interview & F&F documentation', values.hr_clearance || 'Cleared', 'Processed per policy'],
  ];

  const defaultFooter = `This document was prepared by Human Resources (${companyName}). Keep a copy for your official records.`;

  return (
    <main className="letter-studio">
      <header className="letter-page-header">
        <div>
          <span className="people-eyebrow">
            <FileText size={14} /> PEOPLE OPERATIONS
          </span>
          <h1>HR Letter Studio</h1>
          <p>
            Draft, edit wording directly in the live preview, save, update, issue, and manage
            official HR letters &amp; exit forms in your company database.
          </p>
        </div>
        <div className="letter-header-actions">
          {editingLetterId && (
            <button type="button" className="people-secondary" onClick={resetToNewDraft}>
              <RotateCcw size={15} /> New Draft
            </button>
          )}
          <button
            type="button"
            className="people-secondary"
            onClick={() => persistLetter('draft')}
            disabled={!employee || isSaving}
          >
            <Save size={15} /> {editingLetterId ? 'Update Draft' : 'Save Draft'}
          </button>
          <button
            type="button"
            className="people-primary"
            onClick={() => persistLetter('issued')}
            disabled={!employee || reviewBlocked || isSaving}
          >
            <Send size={15} /> {editingLetterId ? 'Update & Issue' : 'Save & Issue'}
          </button>
          <button
            type="button"
            className="people-secondary"
            onClick={printLetter}
            disabled={!employee || reviewBlocked}
          >
            <Printer size={15} /> Print / PDF
          </button>
        </div>
      </header>

      <div className="letter-template-grid" role="tablist" aria-label="HR letter templates">
        {TEMPLATES.map((item) => (
          <button
            type="button"
            role="tab"
            aria-selected={template === item.id}
            key={item.id}
            className={`letter-template-card ${template === item.id ? 'active' : ''}`}
            onClick={() => changeTemplate(item.id)}
          >
            <span className="letter-template-icon">
              <item.Icon size={18} />
            </span>
            <span className="letter-template-copy">
              <strong>{item.label}</strong>
              <small>{item.description}</small>
            </span>
            <ChevronRight size={15} className="letter-template-arrow" />
          </button>
        ))}
      </div>

      <div className="letter-workspace">
        <section className="letter-controls">
          <div className="letter-section-heading">
            <span className="letter-step">01</span>
            <div>
              <h2>Employee &amp; Document Details</h2>
              <p>
                {editingLetterId
                  ? `Editing saved ${selectedTemplate.label.toLowerCase()} (${editingStatus === 'issued' ? 'Issued' : 'Draft'}).`
                  : `Choose an employee record, then complete the ${selectedTemplate.label.toLowerCase()} fields.`}
              </p>
            </div>
          </div>

          {editingLetterId && (
            <div className="letter-editing-banner">
              <span>
                <CheckCircle2 size={14} /> Loaded saved record from database — edits will update
                this document.
              </span>
              <button type="button" onClick={resetToNewDraft}>
                Cancel Edit
              </button>
            </div>
          )}

          <label className="letter-field">
            <span>Employee record</span>
            <select
              value={employeeId}
              onChange={(event) => changeEmployee(event.target.value)}
              disabled={isLoading || Boolean(editingLetterId)}
            >
              <option value="">{isLoading ? 'Loading employees…' : 'Select employee'}</option>
              {employees.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.employee_code || item.email}
                  {item.status && item.status !== 'active' ? ` (${item.status})` : ''}
                </option>
              ))}
            </select>
          </label>

          {!isLoading && employees.length === 0 && (
            <div className="letter-inline-note">
              No employees found. Add an employee first in Employee Directory.
            </div>
          )}

          {employee && (
            <div className="letter-employee-chip">
              <span className="letter-employee-avatar">
                {employee.name
                  ?.split(' ')
                  .map((part: string) => part[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </span>
              <span>
                <strong>{employee.name}</strong>
                <small>
                  {employee.employee_code || 'No employee ID'} · {employee.email}
                </small>
              </span>
              <UserRound size={15} />
            </div>
          )}

          <div className="letter-fields-grid">
            <Field
              label={template === 'exit_form' ? 'Form date' : 'Letter date'}
              type="date"
              value={values.letter_date}
              onChange={setField('letter_date')}
            />
            <Field label="Designation / Job title" value={values.role} onChange={setField('role')} />
            <Field label="Department" value={values.department} onChange={setField('department')} />

            {template === 'offer' && (
              <>
                <Field
                  label="Joining date"
                  type="date"
                  value={values.joining_date}
                  onChange={setField('joining_date')}
                />
                <Field
                  label="Monthly basic salary (₹)"
                  type="number"
                  value={values.salary}
                  onChange={setField('salary')}
                />
                <Field
                  label="Employment type"
                  value={values.employment_type}
                  onChange={setField('employment_type')}
                />
                <Field
                  label="Work location"
                  value={values.work_location}
                  onChange={setField('work_location')}
                />
                <Field
                  label="Reporting manager"
                  value={values.reporting_manager}
                  onChange={setField('reporting_manager')}
                />
                <Field
                  label="Probation (months)"
                  type="number"
                  value={values.probation_months}
                  onChange={setField('probation_months')}
                />
                <Field
                  label="Offer valid until"
                  type="date"
                  value={values.offer_expiry}
                  onChange={setField('offer_expiry')}
                />
              </>
            )}

            {template === 'experience' && (
              <>
                <Field
                  label="Employment start date"
                  type="date"
                  value={values.start_date}
                  onChange={setField('start_date')}
                />
                <Field
                  label="Employment end date"
                  type="date"
                  value={values.end_date}
                  onChange={setField('end_date')}
                />
              </>
            )}

            {template === 'relieving' && (
              <>
                <Field
                  label="Date of joining"
                  type="date"
                  value={values.joining_date}
                  onChange={setField('joining_date')}
                />
                <Field
                  label="Resignation date"
                  type="date"
                  value={values.resignation_date}
                  onChange={setField('resignation_date')}
                />
                <Field
                  label="Last working day"
                  type="date"
                  value={values.last_working_date}
                  onChange={setField('last_working_date')}
                />
                <Field
                  label="Work location"
                  value={values.work_location}
                  onChange={setField('work_location')}
                />
                <SelectField
                  label="Clearance status"
                  value={values.clearance_status}
                  onChange={setField('clearance_status')}
                  options={[
                    'Cleared & Completed',
                    'Pending Asset Return',
                    'Pending Final Settlement',
                  ]}
                />
                <label className="letter-field letter-field-wide">
                  <span>Closing appreciation / remarks</span>
                  <textarea
                    rows={2}
                    value={values.remarks}
                    onChange={(event) => setField('remarks')(event.target.value)}
                    placeholder="Optional note on contributions or conduct"
                  />
                </label>
              </>
            )}

            {template === 'increment' && (
              <>
                <Field
                  label="Effective date"
                  type="date"
                  value={values.effective_date}
                  onChange={setField('effective_date')}
                />
                <Field
                  label="Appraisal cycle"
                  value={values.performance_cycle}
                  onChange={setField('performance_cycle')}
                />
                <Field
                  label="Current monthly basic (₹)"
                  type="number"
                  value={values.current_salary}
                  onChange={setField('current_salary')}
                />
                <Field
                  label="Revised monthly basic (₹)"
                  type="number"
                  value={values.revised_salary}
                  onChange={setField('revised_salary')}
                />
                <Field
                  label="Increment (%)"
                  type="number"
                  value={values.increment_percent}
                  onChange={setField('increment_percent')}
                  placeholder="Auto or manual %"
                />
                <label className="letter-field letter-field-wide">
                  <span>Special note / terms</span>
                  <textarea
                    rows={2}
                    value={values.remarks}
                    onChange={(event) => setField('remarks')(event.target.value)}
                    placeholder="Optional performance appreciation or payout note"
                  />
                </label>
              </>
            )}

            {template === 'designation_change' && (
              <>
                <Field
                  label="Effective date"
                  type="date"
                  value={values.effective_date}
                  onChange={setField('effective_date')}
                />
                <Field
                  label="Previous designation"
                  value={values.previous_designation}
                  onChange={setField('previous_designation')}
                />
                <Field
                  label="New designation"
                  value={values.new_designation}
                  onChange={setField('new_designation')}
                  placeholder="e.g. Senior Software Engineer"
                />
                <Field
                  label="New / target department"
                  value={values.new_department}
                  onChange={setField('new_department')}
                />
                <Field
                  label="Reporting manager"
                  value={values.reporting_manager}
                  onChange={setField('reporting_manager')}
                />
                <Field
                  label="Work location"
                  value={values.work_location}
                  onChange={setField('work_location')}
                />
                <label className="letter-field letter-field-wide">
                  <span>Key responsibilities / transition note</span>
                  <textarea
                    rows={2}
                    value={values.remarks}
                    onChange={(event) => setField('remarks')(event.target.value)}
                    placeholder="Optional scope of new responsibilities"
                  />
                </label>
              </>
            )}

            {template === 'showcause' && (
              <>
                <Field
                  label="Incident / observation date"
                  type="date"
                  value={values.incident_date}
                  onChange={setField('incident_date')}
                />
                <Field
                  label="Response due date"
                  type="date"
                  value={values.response_deadline}
                  onChange={setField('response_deadline')}
                />
                <label className="letter-field letter-field-wide">
                  <span>Policy / conduct clause</span>
                  <input
                    type="text"
                    value={values.policy_clause}
                    onChange={(event) => setField('policy_clause')(event.target.value)}
                  />
                </label>
                <label className="letter-field letter-field-wide">
                  <span>Specific concern / observation</span>
                  <textarea
                    rows={3}
                    value={values.issue_summary}
                    onChange={(event) => setField('issue_summary')(event.target.value)}
                    placeholder="Document objective dates, facts, and policy deviation"
                  />
                </label>
                <label className="letter-field letter-field-wide">
                  <span>Required written explanation</span>
                  <textarea
                    rows={2}
                    value={values.required_explanation}
                    onChange={(event) => setField('required_explanation')(event.target.value)}
                  />
                </label>
              </>
            )}

            {template === 'warning' && (
              <>
                <SelectField
                  label="Warning level"
                  value={values.warning_level}
                  onChange={setField('warning_level')}
                  options={[
                    'First Written Warning',
                    'Second Written Warning',
                    'Final Written Warning',
                  ]}
                />
                <Field
                  label="Incident date"
                  type="date"
                  value={values.incident_date}
                  onChange={setField('incident_date')}
                />
                <Field
                  label="Review window (days)"
                  type="number"
                  value={values.review_period_days}
                  onChange={setField('review_period_days')}
                />
                <Field
                  label="Policy breached"
                  value={values.policy_clause}
                  onChange={setField('policy_clause')}
                />
                <label className="letter-field letter-field-wide">
                  <span>Summary of violation / concern</span>
                  <textarea
                    rows={3}
                    value={values.violation_details}
                    onChange={(event) => setField('violation_details')(event.target.value)}
                    placeholder="State the verified policy breach or attendance/performance issue"
                  />
                </label>
                <label className="letter-field letter-field-wide">
                  <span>Expected corrective action</span>
                  <textarea
                    rows={2}
                    value={values.corrective_action}
                    onChange={(event) => setField('corrective_action')(event.target.value)}
                  />
                </label>
              </>
            )}

            {template === 'termination' && (
              <>
                <Field
                  label="Effective date"
                  type="date"
                  value={values.effective_date}
                  onChange={setField('effective_date')}
                />
                <Field
                  label="Last working day"
                  type="date"
                  value={values.last_working_date}
                  onChange={setField('last_working_date')}
                />
                <Field
                  label="Notice period (days)"
                  type="number"
                  value={values.notice_period}
                  onChange={setField('notice_period')}
                />
                <Field
                  label="Final settlement date"
                  type="date"
                  value={values.settlement_date}
                  onChange={setField('settlement_date')}
                />
                <label className="letter-field letter-field-wide">
                  <span>Reason for separation</span>
                  <textarea
                    rows={3}
                    value={values.reason}
                    onChange={(event) => setField('reason')(event.target.value)}
                    placeholder="Enter the approved reason for separation"
                  />
                </label>
                <label className="letter-field letter-field-wide">
                  <span>Return of property / handover</span>
                  <textarea
                    rows={2}
                    value={values.property_return}
                    onChange={(event) => setField('property_return')(event.target.value)}
                  />
                </label>
              </>
            )}

            {template === 'exit_form' && (
              <>
                <Field
                  label="Date of joining"
                  type="date"
                  value={values.joining_date}
                  onChange={setField('joining_date')}
                />
                <Field
                  label="Resignation date"
                  type="date"
                  value={values.resignation_date}
                  onChange={setField('resignation_date')}
                />
                <Field
                  label="Last working day"
                  type="date"
                  value={values.last_working_date}
                  onChange={setField('last_working_date')}
                />
                <SelectField
                  label="Primary reason for exit"
                  value={values.leaving_reason}
                  onChange={setField('leaving_reason')}
                  options={[
                    'Better Opportunity',
                    'Higher Studies',
                    'Relocation',
                    'Personal Reasons',
                    'Health Reasons',
                    'End of Contract',
                    'Mutual Separation',
                  ]}
                />
                <Field
                  label="Personal / forwarding email"
                  type="email"
                  value={values.personal_email}
                  onChange={setField('personal_email')}
                  placeholder="personal@example.com"
                />
                <Field
                  label="Contact phone"
                  value={values.contact_phone}
                  onChange={setField('contact_phone')}
                  placeholder="+91 98XXXXXXXX"
                />
                <SelectField
                  label="IT & Assets clearance"
                  value={values.it_clearance}
                  onChange={setField('it_clearance')}
                  options={['Cleared', 'Pending', 'Not Applicable']}
                />
                <Field
                  label="IT clearance notes"
                  value={values.it_remarks}
                  onChange={setField('it_remarks')}
                />
                <SelectField
                  label="Finance & Accounts clearance"
                  value={values.finance_clearance}
                  onChange={setField('finance_clearance')}
                  options={['Cleared', 'Pending', 'Not Applicable']}
                />
                <Field
                  label="Finance clearance notes"
                  value={values.finance_remarks}
                  onChange={setField('finance_remarks')}
                />
                <SelectField
                  label="Manager handover clearance"
                  value={values.manager_clearance}
                  onChange={setField('manager_clearance')}
                  options={['Cleared', 'Pending', 'Not Applicable']}
                />
                <Field
                  label="Handover remarks"
                  value={values.manager_remarks}
                  onChange={setField('manager_remarks')}
                />
                <SelectField
                  label="HR & Settlement status"
                  value={values.hr_clearance}
                  onChange={setField('hr_clearance')}
                  options={['Cleared', 'Pending', 'Not Applicable']}
                />
                <label className="letter-field letter-field-wide">
                  <span>Exit interview feedback / notes</span>
                  <textarea
                    rows={2}
                    value={values.exit_feedback}
                    onChange={(event) => setField('exit_feedback')(event.target.value)}
                    placeholder="Summary of exit interview, experience feedback, or follow-up items"
                  />
                </label>
              </>
            )}

            <Field
              label="Authorized signatory"
              value={values.signatory}
              onChange={setField('signatory')}
              placeholder="Name"
            />
            <Field
              label="Signatory title"
              value={values.signatory_title}
              onChange={setField('signatory_title')}
            />
          </div>

          {selectedTemplate.requiresReview && (
            <div className="letter-review-box">
              <ShieldCheck size={18} />
              <div>
                <strong>Review before issuing</strong>
                <p>
                  Confirm all dates, factual details, policy references, and HR/management approval
                  before printing or issuing this {selectedTemplate.label.toLowerCase()}.
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(event) => setReviewed(event.target.checked)}
                  />
                  I have reviewed and approved these details.
                </label>
              </div>
            </div>
          )}
        </section>

        <section className="letter-preview-panel">
          <div className="letter-preview-toolbar">
            <div>
              <strong>Live document preview</strong>
              <span>
                <CalendarDays size={13} />
                {selectedTemplate.label}
              </span>
              {hasCustomEdits && <span className="letter-custom-badge">Custom Wording</span>}
            </div>
            <div className="letter-preview-toolbar-actions">
              <button
                type="button"
                className={`people-secondary ${editTextMode ? 'is-editing-active' : ''}`}
                onClick={() => setEditTextMode((prev) => !prev)}
                disabled={!employee}
              >
                {editTextMode ? (
                  <>
                    <Check size={14} /> Done Editing
                  </>
                ) : (
                  <>
                    <Edit3 size={14} /> Edit Text
                  </>
                )}
              </button>
              {hasCustomEdits && employee && (
                <button
                  type="button"
                  className="people-secondary"
                  onClick={() => setCustomOverrides({})}
                  title="Reset edited text back to default template wording"
                >
                  <RotateCcw size={13} /> Reset Text
                </button>
              )}
              <button
                className="people-secondary"
                onClick={printLetter}
                disabled={!employee || reviewBlocked}
              >
                <Printer size={14} /> Print
              </button>
            </div>
          </div>

          {editTextMode && employee && (
            <div className="letter-edit-bar">
              <span>
                Click any underlined text in the preview below to edit wording directly. Borders
                and alignment stay intact.
              </span>
              {template !== 'exit_form' && (
                <button type="button" onClick={addParagraph}>
                  <Plus size={13} /> Add Paragraph
                </button>
              )}
            </div>
          )}

          {!employee ? (
            <div className="letter-empty-preview">
              <FileText size={26} />
              <strong>Your {selectedTemplate.label.toLowerCase()} preview appears here</strong>
              <span>
                Select an employee record or load a saved letter below to draft and format the{' '}
                {selectedTemplate.label.toLowerCase()}.
              </span>
            </div>
          ) : (
            <article className="hr-letter-print-root">
              <div className={`hr-letter-paper ${template === 'exit_form' ? 'is-exit-form' : ''}`}>
                <div className="hr-letter-brand">
                  <img src={LOGO_SRC} alt={companyName} />
                  <div>
                    <strong>{companyName}</strong>
                    <span>HUMAN RESOURCES · PEOPLE &amp; CULTURE</span>
                  </div>
                </div>

                {template === 'exit_form' ? (
                  <>
                    <div className="hr-letter-ref-row">
                      <EditableNode
                        as="span"
                        singleLine
                        editable={editTextMode}
                        value={
                          customOverrides.refIdText ?? `Form ID: EXIT-${employee.employee_code || '001'}`
                        }
                        onCommit={(v) => setCustomOverrides((p) => ({ ...p, refIdText: v }))}
                      />
                      <EditableNode
                        as="span"
                        singleLine
                        editable={editTextMode}
                        value={customOverrides.dateText ?? `Date: ${formatDate(values.letter_date)}`}
                        onCommit={(v) => setCustomOverrides((p) => ({ ...p, dateText: v }))}
                      />
                    </div>

                    <EditableNode
                      as="h2"
                      singleLine
                      editable={editTextMode}
                      value={effectiveSubject}
                      onCommit={(v) => setCustomOverrides((p) => ({ ...p, subject: v }))}
                    />

                    <div className="hr-letter-form-section">
                      <div className="hr-letter-form-title">1. Employee &amp; Separation Details</div>
                      <div className="hr-letter-exit-grid">
                        {[
                          { label: 'Employee Name', value: employee.name || '—' },
                          { label: 'Employee ID', value: employee.employee_code || '—' },
                          { label: 'Designation', value: values.role || '—' },
                          { label: 'Department', value: values.department || '—' },
                          { label: 'Date of Joining', value: formatDate(values.joining_date) },
                          { label: 'Resignation Date', value: formatDate(values.resignation_date) },
                          { label: 'Last Working Day', value: formatDate(values.last_working_date) },
                          { label: 'Reason for Leaving', value: values.leaving_reason || '—' },
                          {
                            label: 'Forwarding Email',
                            value: values.personal_email || employee.email || '—',
                          },
                          { label: 'Contact Number', value: values.contact_phone || '—' },
                        ].map((cell) => (
                          <div key={cell.label} className="hr-letter-exit-cell">
                            <span>{cell.label}</span>
                            <EditableNode
                              as="strong"
                              singleLine
                              editable={editTextMode}
                              value={customOverrides.exitDetails?.[cell.label] ?? cell.value}
                              onCommit={(v) =>
                                setCustomOverrides((p) => ({
                                  ...p,
                                  exitDetails: { ...(p.exitDetails || {}), [cell.label]: v },
                                }))
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="hr-letter-form-section">
                      <div className="hr-letter-form-title">
                        2. Departmental No-Dues Clearance Checklist
                      </div>
                      <table className="hr-letter-clearance-table">
                        <thead>
                          <tr>
                            <th>Department</th>
                            <th>Clearance Scope</th>
                            <th>Status</th>
                            <th>Remarks</th>
                          </tr>
                        </thead>
                        <tbody>
                          {exitClearanceDefaultRows.map((row, rIdx) => (
                            <tr key={row[0]}>
                              <td>{row[0]}</td>
                              <td>
                                <EditableNode
                                  as="span"
                                  singleLine
                                  editable={editTextMode}
                                  value={
                                    customOverrides.exitClearanceCells?.[`${rIdx}-1`] ?? row[1]
                                  }
                                  onCommit={(v) =>
                                    setCustomOverrides((p) => ({
                                      ...p,
                                      exitClearanceCells: {
                                        ...(p.exitClearanceCells || {}),
                                        [`${rIdx}-1`]: v,
                                      },
                                    }))
                                  }
                                />
                              </td>
                              <td>
                                <EditableNode
                                  as="span"
                                  singleLine
                                  editable={editTextMode}
                                  value={
                                    customOverrides.exitClearanceCells?.[`${rIdx}-2`] ?? row[2]
                                  }
                                  onCommit={(v) =>
                                    setCustomOverrides((p) => ({
                                      ...p,
                                      exitClearanceCells: {
                                        ...(p.exitClearanceCells || {}),
                                        [`${rIdx}-2`]: v,
                                      },
                                    }))
                                  }
                                />
                              </td>
                              <td>
                                <EditableNode
                                  as="span"
                                  singleLine
                                  editable={editTextMode}
                                  value={
                                    customOverrides.exitClearanceCells?.[`${rIdx}-3`] ?? row[3]
                                  }
                                  onCommit={(v) =>
                                    setCustomOverrides((p) => ({
                                      ...p,
                                      exitClearanceCells: {
                                        ...(p.exitClearanceCells || {}),
                                        [`${rIdx}-3`]: v,
                                      },
                                    }))
                                  }
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="hr-letter-form-section">
                      <div className="hr-letter-form-title">3. Exit Notes &amp; Employee Declaration</div>
                      <div className="hr-letter-exit-notes">
                        <p>
                          <strong>Exit Feedback: </strong>
                          <EditableNode
                            as="span"
                            editable={editTextMode}
                            value={
                              customOverrides.exitFeedbackText ??
                              (values.exit_feedback ||
                                'No additional remarks recorded during the exit review.')
                            }
                            onCommit={(v) =>
                              setCustomOverrides((p) => ({ ...p, exitFeedbackText: v }))
                            }
                          />
                        </p>
                        <EditableNode
                          as="p"
                          editable={editTextMode}
                          value={
                            customOverrides.exitDeclarationText ??
                            `I confirm that all company assets, access credentials, and proprietary documents in my possession have been returned, and I agree to continue abiding by the confidentiality obligations of ${companyName}.`
                          }
                          onCommit={(v) =>
                            setCustomOverrides((p) => ({ ...p, exitDeclarationText: v }))
                          }
                        />
                      </div>
                    </div>

                    <div className="hr-letter-dual-sign">
                      <div className="hr-letter-signature">
                        <span>Employee Signature</span>
                        <div className="hr-letter-sign-line" />
                        <strong>{employee.name}</strong>
                        <span>Date: {formatDate(values.last_working_date)}</span>
                      </div>
                      <div className="hr-letter-signature is-right">
                        <span>Authorized HR Signatory</span>
                        <div className="hr-letter-sign-line" />
                        <EditableNode
                          as="strong"
                          singleLine
                          editable={editTextMode}
                          value={
                            customOverrides.signatoryText ??
                            (values.signatory || '____________________________')
                          }
                          onCommit={(v) => setCustomOverrides((p) => ({ ...p, signatoryText: v }))}
                        />
                        <EditableNode
                          as="span"
                          singleLine
                          editable={editTextMode}
                          value={
                            customOverrides.signatoryTitleText ??
                            `${values.signatory_title || 'Human Resources'} · ${companyName}`
                          }
                          onCommit={(v) =>
                            setCustomOverrides((p) => ({ ...p, signatoryTitleText: v }))
                          }
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="hr-letter-date">
                      <EditableNode
                        as="span"
                        singleLine
                        editable={editTextMode}
                        value={customOverrides.dateText ?? formatDate(values.letter_date)}
                        onCommit={(v) => setCustomOverrides((p) => ({ ...p, dateText: v }))}
                      />
                    </div>
                    <div className="hr-letter-address">
                      <strong>{employee.name}</strong>
                      {employee.employee_code && <span>Employee ID: {employee.employee_code}</span>}
                      {employee.email && <span>{employee.email}</span>}
                    </div>

                    <EditableNode
                      as="h2"
                      singleLine
                      editable={editTextMode}
                      value={effectiveSubject}
                      onCommit={(v) => setCustomOverrides((p) => ({ ...p, subject: v }))}
                    />

                    <div className="hr-letter-body">
                      {effectiveParagraphs.map((paragraph, index) => (
                        <React.Fragment key={index}>
                          <div className="hr-letter-para-wrap">
                            <EditableNode
                              as="p"
                              editable={editTextMode}
                              value={paragraph}
                              onCommit={(v) => updateParagraphText(index, v)}
                            />
                            {editTextMode && effectiveParagraphs.length > 1 && (
                              <button
                                type="button"
                                className="hr-letter-para-remove"
                                onClick={() => removeParagraph(index)}
                                title="Remove paragraph"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>
                          {index === 1 && baseLetter.summaryRows && (
                            <div className="hr-letter-summary-table">
                              {baseLetter.summaryRows.map((row) => (
                                <div key={row.label} className="hr-letter-summary-row">
                                  <span>{row.label}</span>
                                  <EditableNode
                                    as="strong"
                                    singleLine
                                    editable={editTextMode}
                                    value={customOverrides.summaryValues?.[row.label] ?? row.value}
                                    onCommit={(v) =>
                                      setCustomOverrides((p) => ({
                                        ...p,
                                        summaryValues: {
                                          ...(p.summaryValues || {}),
                                          [row.label]: v,
                                        },
                                      }))
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          {index === 1 && baseLetter.summaryColumns && (
                            <table className="hr-letter-clearance-table is-summary">
                              <thead>
                                <tr>
                                  {baseLetter.summaryColumns.headers.map((h) => (
                                    <th key={h}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {baseLetter.summaryColumns.rows.map((cells, rIdx) => (
                                  <tr key={rIdx}>
                                    {cells.map((cell, cIdx) => (
                                      <td key={cIdx}>
                                        {cIdx === 0 ? (
                                          cell
                                        ) : (
                                          <EditableNode
                                            as="span"
                                            singleLine
                                            editable={editTextMode}
                                            value={
                                              customOverrides.summaryColumnCells?.[
                                                `${rIdx}-${cIdx}`
                                              ] ?? cell
                                            }
                                            onCommit={(v) =>
                                              setCustomOverrides((p) => ({
                                                ...p,
                                                summaryColumnCells: {
                                                  ...(p.summaryColumnCells || {}),
                                                  [`${rIdx}-${cIdx}`]: v,
                                                },
                                              }))
                                            }
                                          />
                                        )}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </React.Fragment>
                      ))}
                    </div>

                    <div className="hr-letter-signature">
                      <EditableNode
                        as="span"
                        singleLine
                        editable={editTextMode}
                        value={customOverrides.salutationSign ?? 'Sincerely,'}
                        onCommit={(v) => setCustomOverrides((p) => ({ ...p, salutationSign: v }))}
                      />
                      <div className="hr-letter-sign-line" />
                      <EditableNode
                        as="strong"
                        singleLine
                        editable={editTextMode}
                        value={
                          customOverrides.signatoryText ??
                          (values.signatory || '____________________________')
                        }
                        onCommit={(v) => setCustomOverrides((p) => ({ ...p, signatoryText: v }))}
                      />
                      <EditableNode
                        as="span"
                        singleLine
                        editable={editTextMode}
                        value={
                          customOverrides.signatoryTitleText ??
                          (values.signatory_title || 'Human Resources')
                        }
                        onCommit={(v) =>
                          setCustomOverrides((p) => ({ ...p, signatoryTitleText: v }))
                        }
                      />
                      <span>{companyName}</span>
                    </div>
                  </>
                )}

                <footer>
                  <EditableNode
                    as="span"
                    singleLine
                    editable={editTextMode}
                    value={customOverrides.footerText ?? defaultFooter}
                    onCommit={(v) => setCustomOverrides((p) => ({ ...p, footerText: v }))}
                  />
                </footer>
              </div>
            </article>
          )}
        </section>
      </div>

      {/* Step 02: Saved HR Letters & Exit Forms Ledger */}
      <section className="letter-ledger-card">
        <div className="letter-ledger-head">
          <div className="letter-section-heading" style={{ marginBottom: 0 }}>
            <span className="letter-step">02</span>
            <div>
              <h2>Saved HR Letters &amp; Exit Forms</h2>
              <p>
                All drafted and issued documents stored in PostgreSQL — load to update or delete
                permanently.
              </p>
            </div>
          </div>

          <div className="letter-ledger-filters">
            <label className="letter-ledger-search">
              <Search size={14} />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search employee or subject..."
              />
            </label>
            <select
              value={filterTemplate}
              onChange={(e) => setFilterTemplate(e.target.value)}
              aria-label="Filter by template type"
            >
              <option value="">All Document Types</option>
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="issued">Issued</option>
            </select>
          </div>
        </div>

        <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="letter-ledger-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Document Type</th>
                <th>Subject</th>
                <th>Letter Date</th>
                <th>Status</th>
                <th>Last Updated</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loadingLetters ? (
                <tr>
                  <td colSpan={7} className="letter-ledger-empty">
                    Loading saved documents...
                  </td>
                </tr>
              ) : savedLetters.length === 0 ? (
                <tr>
                  <td colSpan={7} className="letter-ledger-empty">
                    No saved HR letters or exit forms match your filters yet. Draft a document above
                    and click &ldquo;Save Draft&rdquo; or &ldquo;Save &amp; Issue&rdquo;.
                  </td>
                </tr>
              ) : (
                savedLetters.map((item: any) => {
                  const tMeta = TEMPLATE_MAP[item.template_type as LetterTemplateId];
                  const isActive = editingLetterId === String(item.id);
                  return (
                    <tr key={item.id} className={isActive ? 'is-selected' : ''}>
                      <td>
                        <div className="letter-ledger-emp">
                          <strong>{item.employee_name}</strong>
                          <small>{item.employee_code || item.employee_email || '—'}</small>
                        </div>
                      </td>
                      <td>
                        <span className="letter-type-pill">
                          {tMeta?.label || item.template_type}
                        </span>
                      </td>
                      <td>{item.subject}</td>
                      <td>{item.letter_date ? formatDate(item.letter_date) : '—'}</td>
                      <td>
                        <span
                          className={`letter-status-pill ${item.status === 'issued' ? 'is-issued' : 'is-draft'}`}
                        >
                          {item.status === 'issued' ? 'Issued' : 'Draft'}
                        </span>
                      </td>
                      <td>
                        <small className="letter-ledger-time">{item.updated_at || item.created_at}</small>
                      </td>
                      <td>
                        <div className="letter-ledger-actions">
                          <button
                            type="button"
                            className="letter-row-btn"
                            onClick={() => loadSavedLetter(item)}
                            title="Load into editor to update"
                          >
                            <Edit3 size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            className="letter-row-btn is-danger"
                            onClick={() => setDeleteTarget(item)}
                            title="Delete from database"
                          >
                            <Trash2 size={13} /> Delete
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
      </section>

      {deleteTarget && (
        <ConfirmModal
          title="Delete HR Letter / Form"
          message={`Permanently delete the ${TEMPLATE_MAP[deleteTarget.template_type as LetterTemplateId]?.label || 'document'} for ${deleteTarget.employee_name} from the database? This cannot be undone.`}
          confirmLabel="Delete Permanently"
          destructive
          loading={deleting}
          onConfirm={confirmDelete}
          onClose={() => !deleting && setDeleteTarget(null)}
        />
      )}
    </main>
  );
}
