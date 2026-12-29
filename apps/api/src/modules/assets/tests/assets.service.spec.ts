import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AssetsService } from '../application/services/assets.service';

describe('AssetsService', () => {
  const hrUser: any = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'HR Admin',
    email: 'hr@worexa.com',
    role: 'hr',
    companyId: '22222222-2222-4222-8222-222222222222',
    companySlug: 'worexa',
    companyName: 'Worexa Technologies',
  };

  const employeeId = '33333333-3333-4333-8333-333333333333';
  const handoverId = '44444444-4444-4444-8444-444444444444';

  const makeService = () => {
    const repo: any = {
      findEmployeeInCompany: jest.fn(),
      findManyAndCount: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new AssetsService(repo, audit);
    return { service, repo, audit };
  };

  const sampleRecord = (overrides: any = {}) => ({
    id: handoverId,
    companyId: hrUser.companyId,
    employeeId,
    contactNumber: '9876543210',
    departmentBranch: 'Engineering / Bengaluru',
    handedOverBy: 'HR Admin',
    handoverDate: new Date('2026-12-20T00:00:00.000Z'),
    returnDate: null,
    items: [
      {
        serial_no: 'SN-001',
        item_description: 'Laptop',
        model: 'MacBook Pro 14',
        quantity: 1,
        handover_status: 'permanent',
        remark: 'Good condition',
      },
      {
        serial_no: 'SN-002',
        item_description: 'Charger',
        model: 'Apple 70W USB-C',
        quantity: 1,
        handover_status: 'permanent',
        remark: 'Included',
      },
    ],
    status: 'handed_over',
    requesterSignature: 'Asha',
    requesterName: 'Asha Rao',
    requesterAckDate: new Date('2026-12-20T00:00:00.000Z'),
    issuingAuthoritySignature: 'HR Admin',
    issuingAuthorityName: 'HR Admin',
    returnRequesterSignature: null,
    returnRequesterName: null,
    returnRequesterDate: null,
    assetReceivedBy: null,
    returnRemarks: null,
    createdBy: 'HR Admin',
    updatedBy: 'HR Admin',
    createdAt: new Date('2026-12-20T05:00:00.000Z'),
    updatedAt: new Date('2026-12-20T05:00:00.000Z'),
    employee: {
      id: employeeId,
      name: 'Asha Rao',
      employeeCode: 'WX-101',
      email: 'asha@worexa.com',
      phone: '9876543210',
      department: 'Engineering',
      branch: 'Bengaluru',
      designation: 'Software Engineer',
    },
    ...overrides,
  });

  it('creates an asset handover with employee defaults and logs audit event', async () => {
    const { service, repo, audit } = makeService();
    repo.findEmployeeInCompany.mockResolvedValue({
      id: employeeId,
      name: 'Asha Rao',
      employeeCode: 'WX-101',
      email: 'asha@worexa.com',
      phone: '9876543210',
      department: 'Engineering',
      branch: 'Bengaluru',
      designation: 'Software Engineer',
    });
    repo.create.mockResolvedValue(sampleRecord());

    const result = await service.createHandover(hrUser, {
      employee_id: employeeId,
      handover_date: '2026-12-20',
      items: [
        {
          serial_no: 'SN-001',
          item_description: 'Laptop',
          model: 'MacBook Pro 14',
          quantity: 1,
          handover_status: 'permanent',
          remark: 'Good condition',
        },
      ],
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: hrUser.companyId,
        employeeId,
        contactNumber: '9876543210',
        departmentBranch: 'Engineering / Bengaluru',
        handedOverBy: 'HR Admin',
        status: 'handed_over',
      }),
    );
    expect(result.item_count).toBe(2);
    expect(result.total_quantity).toBe(2);
    expect(result.employee_code).toBe('WX-101');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'asset_handover.created',
        entityType: 'asset_handover',
      }),
    );
  });

  it('rejects empty item descriptions and unknown employees', async () => {
    const { service, repo } = makeService();
    repo.findEmployeeInCompany.mockResolvedValueOnce(null);

    await expect(
      service.createHandover(hrUser, {
        employee_id: employeeId,
        items: [{ item_description: 'Laptop', handover_status: 'permanent' }],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    repo.findEmployeeInCompany.mockResolvedValueOnce({
      id: employeeId,
      name: 'Asha Rao',
      employeeCode: 'WX-101',
      email: 'asha@worexa.com',
      phone: null,
      department: 'Engineering',
      branch: null,
      designation: null,
    });
    await expect(
      service.createHandover(hrUser, {
        employee_id: employeeId,
        items: [{ item_description: '   ', handover_status: 'permanent' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists, updates, and deletes handovers with tenant scoping', async () => {
    const { service, repo, audit } = makeService();
    repo.findManyAndCount.mockResolvedValue({ items: [sampleRecord()], total: 1 });
    const list = await service.listHandovers(hrUser, { page: 1, per_page: 20 });
    expect(list.handovers).toHaveLength(1);
    expect(list.pagination.total).toBe(1);

    repo.findById.mockResolvedValue(sampleRecord());
    repo.update.mockResolvedValue(sampleRecord({ status: 'returned', assetReceivedBy: 'HR Admin' }));
    const updated = await service.updateHandover(hrUser, handoverId, {
      status: 'returned',
      asset_received_by: 'HR Admin',
      return_requester_date: '2026-12-29',
    });
    expect(updated.status).toBe('returned');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'asset_handover.updated' }),
    );

    const deleted = await service.deleteHandover(hrUser, handoverId);
    expect(deleted).toEqual({ deleted: true, id: handoverId });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'asset_handover.deleted' }),
    );
  });

  it('scopes employee handovers strictly to the signed-in employee and hides drafts', async () => {
    const { service, repo } = makeService();
    const empUser: any = {
      id: employeeId,
      name: 'Asha Rao',
      email: 'asha@worexa.com',
      role: 'employee',
      companyId: hrUser.companyId,
      companySlug: 'worexa',
      companyName: 'Worexa Technologies',
    };

    repo.findManyAndCount.mockResolvedValue({
      items: [
        sampleRecord({ id: 'issued-1', status: 'handed_over' }),
        sampleRecord({ id: 'draft-1', status: 'draft' }),
      ],
      total: 2,
    });
    const mine = await service.listMyHandovers(empUser);
    expect(repo.findManyAndCount).toHaveBeenCalledWith({
      companyId: hrUser.companyId,
      employeeId,
      page: 1,
      perPage: 200,
    });
    expect(mine.handovers.map((h) => h.id)).toEqual(['issued-1']);

    // Blocks another employee's handover ID and draft IDs
    repo.findById.mockResolvedValueOnce(
      sampleRecord({ employeeId: '99999999-9999-4999-8999-999999999999' }),
    );
    await expect(service.getMyHandover(empUser, handoverId)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    repo.findById.mockResolvedValueOnce(sampleRecord({ status: 'draft' }));
    await expect(service.getMyHandover(empUser, handoverId)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    repo.findById.mockResolvedValueOnce(sampleRecord({ status: 'handed_over' }));
    const own = await service.getMyHandover(empUser, handoverId);
    expect(own.id).toBe(handoverId);
  });
});
