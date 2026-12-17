import { Injectable, OnModuleDestroy, ShutdownSignal } from '@nestjs/common';
import { Test } from '@nestjs/testing';

@Injectable()
class DummyResourceService implements OnModuleDestroy {
  destroyed = false;

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
  }
}

describe('Graceful shutdown lifecycle', () => {
  it('registers SIGTERM and SIGINT shutdown hooks and runs OnModuleDestroy on app.close()', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [DummyResourceService],
    }).compile();

    const app = moduleRef.createNestApplication();
    const enableSpy = jest.spyOn(app, 'enableShutdownHooks');

    app.enableShutdownHooks([ShutdownSignal.SIGTERM, ShutdownSignal.SIGINT]);
    await app.init();

    const resource = moduleRef.get(DummyResourceService);
    expect(resource.destroyed).toBe(false);
    expect(enableSpy).toHaveBeenCalledWith([
      ShutdownSignal.SIGTERM,
      ShutdownSignal.SIGINT,
    ]);

    await app.close();
    expect(resource.destroyed).toBe(true);
  });
});
