import { PayrollService } from '../application/services/payroll.service';
import { IPayrollRepository } from '../domain/interfaces/payroll-repository.interface';

describe('PayrollService', () => {
  let service: PayrollService;
  let repo: jest.Mocked<IPayrollRepository>;
  let notifications: any;
  let audit: any;

  const hrUser: any = {
    id: 'hr-1',
    role: 'hr',
    companyId: 'comp-1',
    companyName: 'Worexa',
    companySlug: 'worexa',
  };

  const empUser: any = {
    id: 'emp-1',
    role: 'employee',
    companyId: 'comp-1',
    companyName: 'Worexa',
    companySlug: 'worexa',
  };

  beforeEach(() => {
    repo = {
      findActiveEmployees: jest.fn().mockResolvedValue([
        { id: 'emp-1', name: 'Alice', basicSalary: '50000' },
        { id: 'emp-2', name: 'Bob', basicSalary: '40000' },
      ]),
      findEmployeeByIdOrLegacy: jest.fn(),
      findByPeriod: jest.fn().mockResolvedValue([]),
      findExistingForEmployeePeriod: jest.fn().mockResolvedValue(null),
      findManyAndCount: jest.fn().mockResolvedValue({
        total: 1,
        rows: [
          {
            id: 'pay-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            month: 11,
            year: 2026,
            basicSalary: '50000.00',
            allowances: '5000.50',
            epfDeduction: '1800.00',
            ptDeduction: '200.00',
            esicDeduction: '0.00',
            lwfDeduction: '0.00',
            tdsDeduction: '500.00',
            lopDays: '0.00',
            lopDeduction: '0.00',
            otherDeductions: '0.00',
            deductions: '2500.00',
            netSalary: '52500.50',
            status: 'published',
            publishedAt: new Date('2026-12-01T06:00:00Z'),
            createdAt: new Date('2026-11-30T06:00:00Z'),
            employee: {
              name: 'Alice',
              employeeCode: 'EMP001',
              department: 'Engineering',
              designation: 'Developer',
            },
          },
        ],
      }),
      findDrafts: jest.fn().mockResolvedValue([]),
      findByIdOrLegacy: jest.fn(),
      countMonthlyLopDaysByEmployee: jest.fn().mockResolvedValue(new Map()),
      createWithPayslip: jest.fn().mockResolvedValue({ id: 'pay-new' }),
      updateById: jest.fn().mockResolvedValue(undefined),
      deleteById: jest.fn().mockResolvedValue(undefined),
      hasNotificationEvent: jest.fn().mockResolvedValue(false),
    };
    notifications = {
      notifyEmployee: jest.fn(),
      createNotification: jest.fn(),
    };
    audit = { log: jest.fn() };

    service = new PayrollService(repo, notifications, audit);
  });

  it('restricts employee payroll queries to own published records only', async () => {
    const res = await service.list(empUser, {});

    expect(repo.findManyAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'comp-1',
        employeeId: 'emp-1',
        excludeDrafts: true,
        includeEmployee: false,
      }),
    );
    expect(res.payroll).toHaveLength(1);
    expect(res.payroll[0].epf_deduction).toBe(1800);
    expect(res.payroll[0].pt_deduction).toBe(200);
    expect(res.payroll[0].net_salary).toBe(52500.5);
  });

  it('allows HR to query across company employees with optional status filtering', async () => {
    await service.list(hrUser, { status: 'draft', month: '11', year: '2026' });

    expect(repo.findManyAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'comp-1',
        status: 'draft',
        month: 11,
        year: 2026,
        excludeDrafts: false,
        includeEmployee: true,
      }),
    );
  });

  it('skips existing payrolls and applies Bengaluru statutory + LOP deductions in bulkGenerate', async () => {
    repo.findByPeriod.mockResolvedValue([{ employeeId: 'emp-1', status: 'draft' }]);
    (repo.countMonthlyLopDaysByEmployee as jest.Mock).mockResolvedValue(new Map([['emp-2', 0]]));

    const res = await service.bulkGenerate(hrUser, { month: 12, year: 2026 });

    expect(res.data.generated_count).toBe(1);
    expect(res.data.skipped_count).toBe(1);
    expect(repo.createWithPayslip).toHaveBeenCalledTimes(1);
    expect(repo.createWithPayslip).toHaveBeenCalledWith(
      expect.objectContaining({
        employeeId: 'emp-2',
        basicSalary: 40000,
        epfDeduction: 1800,
        ptDeduction: 200,
        esicDeduction: 0,
        lwfDeduction: 0,
        deductions: 2000,
        netSalary: 38000,
        status: 'draft',
      }),
    );
  });

  it('renders itemized Bengaluru deduction lines in payslip HTML', async () => {
    repo.findByIdOrLegacy.mockResolvedValue({
      id: 'pay-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      month: 2,
      year: 2026,
      basicSalary: '30000.00',
      allowances: '5000.00',
      epfDeduction: '1800.00',
      ptDeduction: '300.00',
      esicDeduction: '0.00',
      lopDays: '1.00',
      lopDeduction: '1250.00',
      otherDeductions: '150.00',
      deductions: '3500.00',
      netSalary: '31500.00',
      status: 'published',
      publishedAt: new Date(),
      createdAt: new Date(),
      employee: {
        name: 'Alice',
        employeeCode: 'EMP001',
        designation: 'Engineer',
        department: 'Tech',
        joiningDate: new Date('2025-11-01T00:00:00Z'),
        branch: 'Bengaluru',
        employmentType: 'full_time',
        compensationDetails: {
          bank_name: 'HDFC Bank',
          bank_account: '50100123456789',
          pan_number: 'ABCDE1234F',
          pf_no: 'KA/BLR/12345/001',
          uan: '100998877665',
          esi_number: '5300112233',
        },
        employmentDetails: {
          work_location: 'Bengaluru',
        },
      },
    });

    const html = await service.renderPayslipHtml(empUser, 'pay-1');
    expect(html).toContain('Worexa Technologies Private Limited');
    expect(html).toContain('GSTIN No: 29AAECW3454H1Z2');
    expect(html).toContain('Payslip for the month of February 2026');
    expect(html).toContain('EMP EFFECTIVE WORKDAYS:');
    expect(html).toContain('>27<');
    expect(html).toContain('HDFC Bank');
    expect(html).toContain('ABCDE1234F');
    expect(html).toContain('100998877665');
    expect(html).toContain('BASIC');
    expect(html).toContain('HRA');
    expect(html).not.toContain('HEALTH INSURANCE PREMIUM');
    expect(html).toContain('>PF<');
    expect(html).toContain('PROFESSIONAL TAX (PT)');
    expect(html).not.toContain('>LWF<');
    expect(html).not.toContain('>TDS<');
    expect(html).toContain('LOP (1 day)');
    expect(html).toContain('OTHER DEDUCTIONS');
    expect(html).toContain('Gratuity Provision Monthly :');
    expect(html).toContain('This is a system generated payslip and does not require a signature');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).not.toContain('onclick=');
  });

  it('rejects invalid year, month, or status filters in list', async () => {
    await expect(service.list(hrUser, { year: '1990' })).rejects.toThrow('Invalid payroll year filter.');
    await expect(service.list(hrUser, { month: '13' })).rejects.toThrow('Invalid payroll month filter.');
    await expect(service.list(hrUser, { status: 'deleted' })).rejects.toThrow('Invalid payroll status filter.');
  });

  it('rejects NaN month in checkMonthlyDue, rejects negative net_salary, and guards single publish atomically', async () => {
    await expect(service.checkMonthlyDue(hrUser, { month: 'abc', year: '2026' })).rejects.toThrow(
      'Invalid month.',
    );

    repo.findEmployeeByIdOrLegacy.mockResolvedValue({
      id: 'emp-1',
      name: 'Alice',
      basicSalary: '10000',
    });
    repo.findExistingForEmployeePeriod.mockResolvedValue(null);
    await expect(
      service.createSingle(hrUser, {
        employee_id: 'emp-1',
        month: 11,
        year: 2026,
        basic_salary: 10000,
        allowances: 0,
        deductions: 15000,
      }),
    ).rejects.toThrow('Total deductions cannot exceed gross salary.');

    repo.findByIdOrLegacy.mockResolvedValue({
      id: 'pay-draft',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      month: 11,
      year: 2026,
      basicSalary: '30000',
      allowances: '0',
      deductions: '2000',
      netSalary: '28000',
      status: 'published',
      publishedAt: new Date(),
      createdAt: new Date(),
    });
    await expect(service.publish(hrUser, 'pay-draft')).rejects.toThrow(
      'Payslip has already been published.',
    );
  });
});
