import { PrismaClient } from '@prisma/client';

/**
 * Helper returning scoped equality predicate for tenant-isolated queries.
 */
export function forCompany(companyId: string): { companyId: string } {
  return { companyId };
}

export async function pingDatabase(prisma: PrismaClient): Promise<boolean> {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}
