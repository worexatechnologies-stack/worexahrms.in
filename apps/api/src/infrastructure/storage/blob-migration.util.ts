import {
  FileStorageService,
  parseDataUrl,
} from './file-storage.service';
import { detectVerifiedMime } from '../../shared/utils/file-signature.util';

const AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const DOC_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export interface BlobMigrationReport {
  dryRun: boolean;
  migratedUsers: number;
  migratedEmployees: number;
  migratedDocuments: number;
  migratedOnboardingRecords: number;
  skippedInvalid: number;
  bytesOffloadedFromPostgres: number;
}

export async function migratePostgresBlobsToStorage(
  prisma: any,
  storage: FileStorageService,
  options: { dryRun?: boolean } = {},
): Promise<BlobMigrationReport> {
  const dryRun = Boolean(options.dryRun);
  const report: BlobMigrationReport = {
    dryRun,
    migratedUsers: 0,
    migratedEmployees: 0,
    migratedDocuments: 0,
    migratedOnboardingRecords: 0,
    skippedInvalid: 0,
    bytesOffloadedFromPostgres: 0,
  };

  const migrateProfileRows = async (
    model: { findMany: Function; update: Function },
    kind: 'user' | 'employee',
  ) => {
    const rows = await model.findMany({
      where: { profileImage: { startsWith: 'data:' } },
      select: { id: true, companyId: true, profileImage: true },
    });

    for (const row of rows) {
      const parsed = parseDataUrl(row.profileImage);
      const verifiedMime = parsed ? detectVerifiedMime(parsed.bytes, AVATAR_MIMES) : null;
      if (!parsed || !verifiedMime) {
        report.skippedInvalid += 1;
        continue;
      }

      if (!dryRun) {
        const saved = await storage.saveAvatar(row.companyId, parsed.bytes, verifiedMime);
        try {
          await model.update({
            where: { id: row.id },
            data: { profileImage: saved.storageKey },
          });
        } catch (err) {
          await storage.delete(saved.storageKey);
          throw err;
        }
      }

      report.bytesOffloadedFromPostgres += String(row.profileImage).length;
      if (kind === 'user') report.migratedUsers += 1;
      else report.migratedEmployees += 1;
    }
  };

  if (typeof prisma.user?.findMany === 'function') {
    await migrateProfileRows(prisma.user, 'user');
  }
  if (typeof prisma.employee?.findMany === 'function') {
    await migrateProfileRows(prisma.employee, 'employee');
  }

  if (typeof prisma.employeeOnboarding?.findMany === 'function') {
    const onbRows = await prisma.employeeOnboarding.findMany({
      select: { id: true, companyId: true, employeeId: true, documents: true },
    });

    for (const rec of onbRows) {
      const docs = (rec.documents as Record<string, any>) || {};
      const items = Array.isArray(docs.items) ? docs.items : [];
      if (items.length === 0) continue;

      let changed = false;
      const writtenKeys: string[] = [];
      const nextItems: any[] = [];

      try {
        for (const item of items) {
          if (
            item &&
            typeof item.data_url === 'string' &&
            item.data_url.startsWith('data:') &&
            !item.storage_key
          ) {
            const parsed = parseDataUrl(item.data_url);
            const verifiedMime = parsed
              ? detectVerifiedMime(parsed.bytes, DOC_MIMES)
              : null;
            if (!parsed || !verifiedMime) {
              report.skippedInvalid += 1;
              nextItems.push(item);
              continue;
            }

            report.bytesOffloadedFromPostgres += item.data_url.length;
            report.migratedDocuments += 1;
            changed = true;

            if (dryRun) {
              const { data_url: _drop, ...rest } = item;
              nextItems.push({
                ...rest,
                mime_type: verifiedMime,
                size_bytes: parsed.bytes.length,
                storage_key: `storage://onboarding/${rec.companyId}/${rec.employeeId}/${item.id || 'doc'}`,
              });
            } else {
              const docId = String(item.id || `${Date.now()}`);
              const saved = await storage.saveOnboardingDocument(
                rec.companyId,
                rec.employeeId,
                docId,
                verifiedMime,
                parsed.bytes,
              );
              writtenKeys.push(saved.storageKey);
              const { data_url: _drop, ...rest } = item;
              nextItems.push({
                ...rest,
                mime_type: verifiedMime,
                size_bytes: saved.sizeBytes,
                storage_key: saved.storageKey,
                sha256: saved.sha256,
              });
            }
          } else {
            nextItems.push(item);
          }
        }

        if (changed) {
          if (!dryRun) {
            await prisma.employeeOnboarding.update({
              where: { id: rec.id },
              data: {
                documents: {
                  ...docs,
                  items: nextItems,
                },
              },
            });
          }
          report.migratedOnboardingRecords += 1;
        }
      } catch (err) {
        await storage.deleteMany(writtenKeys);
        throw err;
      }
    }
  }

  return report;
}
