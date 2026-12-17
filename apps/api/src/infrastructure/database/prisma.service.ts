import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import {
  applyResilientPostgresPoolParams,
  getDatabaseConfig,
} from '../../config/database.config';

const READ_OPERATIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

const TRANSIENT_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1017']);

function isTransientPrismaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '');
  const message = String((err as Error).message || '');
  return (
    TRANSIENT_PRISMA_CODES.has(code) ||
    message.includes("Can't reach database server") ||
    message.includes('Server has closed the connection')
  );
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const rawDbUrl = getDatabaseConfig().url || process.env.DATABASE_URL;
    const url = rawDbUrl ? applyResilientPostgresPoolParams(rawDbUrl) : undefined;
    super(url ? { datasources: { db: { url } } } : undefined);

    const self = this;
    const extended = this.$extends({
      client: {
        async onModuleInit() {
          await self.onModuleInit();
        },
        async onModuleDestroy() {
          await self.onModuleDestroy();
        },
      },
      query: {
        $allModels: {
          async $allOperations({ operation, args, query }) {
            if (!READ_OPERATIONS.has(operation)) {
              return query(args);
            }

            let lastErr: unknown;
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                return await query(args);
              } catch (err) {
                lastErr = err;
                if (!isTransientPrismaError(err) || attempt === 2) {
                  throw err;
                }
                await self.$connect().catch(() => undefined);
                await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
              }
            }
            throw lastErr;
          },
        },
      },
    });

    return extended as unknown as this;
  }

  async onModuleInit(): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.$connect();
        return;
      } catch (err) {
        if (attempt === 2) throw err;
        this.logger.warn(`Retrying database connection (attempt ${attempt + 2}/3)...`);
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
