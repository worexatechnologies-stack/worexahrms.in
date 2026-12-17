import { DocumentsService } from '../application/services/documents.service';
import { IDocumentsRepository } from '../domain/interfaces/documents-repository.interface';

describe('DocumentsService', () => {
  const hrUser: any = {
    id: 'hr-1',
    companyId: 'comp-1',
    companyName: 'Worexa Technologies',
    companySlug: 'worexa',
    name: 'HR Admin',
    email: 'hr@worexa.com',
    role: 'hr',
  };

  let repo: jest.Mocked<IDocumentsRepository>;
  let auditService: { log: jest.Mock };
  let service: DocumentsService;

  beforeEach(() => {
    repo = {
      employeeExistsInCompany: jest.fn(),
      findManyAndCount: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    service = new DocumentsService(repo, auditService as any);
  });

  it('exposes all 9 company letter and form templates', () => {
    const res = service.getLetterTemplates(hrUser);
    const ids = res.templates.map((t) => t.id);
    expect(ids).toEqual([
      'offer',
      'experience',
      'relieving',
      'increment',
      'designation_change',
      'showcause',
      'warning',
      'termination',
      'exit_form',
    ]);
  });

  it('creates an HR letter record scoped to companyId and logs audit entry', async () => {
    const empId = '11111111-1111-4111-8111-111111111111';
    const letterId = '22222222-2222-4222-8222-222222222222';
    repo.employeeExistsInCompany.mockResolvedValue(true);
    repo.create.mockResolvedValue({
      id: letterId,
      companyId: 'comp-1',
      employeeId: empId,
      templateType: 'relieving',
      subject: 'Relieving Letter',
      letterDate: new Date('2026-12-15T00:00:00Z'),
      status: 'issued',
      formValues: { last_working_date: '2026-12-31' },
      createdBy: 'HR Admin',
      updatedBy: 'HR Admin',
      issuedAt: new Date('2026-12-15T05:00:00Z'),
      createdAt: new Date('2026-12-15T05:00:00Z'),
      updatedAt: new Date('2026-12-15T05:00:00Z'),
      employee: {
        id: empId,
        name: 'Alice',
        employeeCode: 'EMP001',
        email: 'alice@worexa.com',
        department: 'Engineering',
        designation: 'SDE',
      },
    });

    const created = await service.createLetter(hrUser, {
      employee_id: empId,
      template_type: 'relieving',
      letter_date: '2026-12-15',
      status: 'issued',
      form_values: { last_working_date: '2026-12-31' },
    });

    expect(repo.employeeExistsInCompany).toHaveBeenCalledWith('comp-1', empId);
    expect(created.id).toBe(letterId);
    expect(created.status).toBe('issued');
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'hr_letter.created', entityId: letterId }),
    );
  });

  it('updates and deletes an HR letter only within the tenant company', async () => {
    const letterId = '22222222-2222-4222-8222-222222222222';
    const empId = '11111111-1111-4111-8111-111111111111';
    const baseRecord = {
      id: letterId,
      companyId: 'comp-1',
      employeeId: empId,
      templateType: 'increment',
      subject: 'Salary Increment Letter',
      letterDate: new Date('2026-12-15T00:00:00Z'),
      status: 'draft',
      formValues: { revised_salary: '60000' },
      createdBy: 'HR Admin',
      updatedBy: 'HR Admin',
      issuedAt: null,
      createdAt: new Date('2026-12-15T05:00:00Z'),
      updatedAt: new Date('2026-12-15T05:00:00Z'),
      employee: null,
    };

    repo.findById.mockResolvedValue(baseRecord);
    repo.update.mockResolvedValue({ ...baseRecord, status: 'issued', issuedAt: new Date() });

    const updated = await service.updateLetter(hrUser, letterId, {
      status: 'issued',
      form_values: { revised_salary: '65000' },
    });

    expect(updated.status).toBe('issued');
    expect(repo.update).toHaveBeenCalledWith(
      'comp-1',
      letterId,
      expect.objectContaining({ status: 'issued' }),
    );

    const deleted = await service.deleteLetter(hrUser, letterId);
    expect(deleted).toEqual({ deleted: true, id: letterId });
    expect(repo.delete).toHaveBeenCalledWith('comp-1', letterId);
  });

  it('preserves structured custom_overrides wording safely without prototype keys', async () => {
    const empId = '11111111-1111-4111-8111-111111111111';
    const overrides = {
      subject: 'Custom Employment Offer Letter',
      paragraphs: [
        'Dear Alice,',
        'Custom HR wording edited inline directly in preview.',
      ],
      summaryValues: { 'Work Location': 'Bengaluru HQ' },
    };

    repo.employeeExistsInCompany.mockResolvedValue(true);
    repo.create.mockImplementation(async (data) => ({
      id: '33333333-3333-4333-8333-333333333333',
      companyId: data.companyId,
      employeeId: data.employeeId,
      templateType: data.templateType,
      subject: data.subject,
      letterDate: data.letterDate,
      status: data.status,
      formValues: data.formValues,
      createdBy: data.createdBy,
      updatedBy: data.updatedBy,
      issuedAt: data.issuedAt,
      createdAt: new Date(),
      updatedAt: new Date(),
      employee: null,
    }));

    const created = await service.createLetter(hrUser, {
      employee_id: empId,
      template_type: 'offer',
      form_values: { custom_overrides: overrides },
    });

    expect(created.form_values.custom_overrides).toEqual(overrides);
  });

  it('rejects cross-tenant or missing employee / letter IDs', async () => {
    const empId = '11111111-1111-4111-8111-111111111111';
    const letterId = '22222222-2222-4222-8222-222222222222';
    repo.employeeExistsInCompany.mockResolvedValue(false);
    await expect(
      service.createLetter(hrUser, {
        employee_id: empId,
        template_type: 'warning',
        form_values: {},
      }),
    ).rejects.toThrow('Employee not found.');

    repo.findById.mockResolvedValue(null);
    await expect(service.deleteLetter(hrUser, letterId)).rejects.toThrow(
      'HR letter record not found.',
    );
  });
});
