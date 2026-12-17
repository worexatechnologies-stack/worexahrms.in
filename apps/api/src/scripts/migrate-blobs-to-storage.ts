import { PrismaClient } from '@prisma/client';
import { FileStorageService } from '../infrastructure/storage/file-storage.service';
import { migratePostgresBlobsToStorage } from '../infrastructure/storage/blob-migration.util';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const prisma = new PrismaClient();
  const storage = new FileStorageService();

  try {
    const report = await migratePostgresBlobsToStorage(prisma, storage, { dryRun });
    console.log(
      JSON.stringify(
        {
          storageRoot: storage.storageRoot,
          ...report,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Blob migration failed:', err);
  process.exit(1);
});
