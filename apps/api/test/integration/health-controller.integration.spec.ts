import { HealthController } from '../../src/modules/health/presentation/controllers/health.controller';
import { HealthService } from '../../src/modules/health/application/services/health.service';
import { DocumentsController } from '../../src/modules/documents/presentation/controllers/documents.controller';
import { DocumentsService } from '../../src/modules/documents/application/services/documents.service';
import { FIXTURE_HR_USER } from '../fixtures/users.fixture';

describe('Health & Documents Module Integration', () => {
  it('returns healthy response envelope via HealthController -> HealthService', async () => {
    const mockPrisma: any = { $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const service = new HealthService(mockPrisma);
    const controller = new HealthController(service);

    const res = await controller.check();
    expect(res.success).toBe(true);
    expect(res.data.database).toBe('postgresql');
  });

  it('returns letter templates via DocumentsController -> DocumentsService', () => {
    const controller = new DocumentsController(
      new DocumentsService({} as any, { log: jest.fn() } as any),
    );
    const res = controller.getTemplates(FIXTURE_HR_USER);

    expect(res.success).toBe(true);
    expect(res.data.company_slug).toBe('worexa');
    expect(res.data.templates.length).toBe(9);
  });
});
