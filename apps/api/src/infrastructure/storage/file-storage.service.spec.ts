import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  FileStorageService,
  isStorageKey,
  parseDataUrl,
} from './file-storage.service';
import { migratePostgresBlobsToStorage } from './blob-migration.util';
import { toPublicAvatarPath } from '../../shared/utils/response.util';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('FileStorageService & Blob Migration', () => {
  let tmpRoot: string;
  let storage: FileStorageService;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'worexa-storage-test-'));
    storage = new FileStorageService(undefined, tmpRoot);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('saves, reads, and deletes protected avatars and onboarding docs atomically', async () => {
    const avatar = await storage.saveAvatar('comp-1', VALID_PNG, 'image/png');
    expect(isStorageKey(avatar.storageKey)).toBe(true);
    expect(avatar.storageKey).toMatch(/^storage:\/\/avatars\/comp-1\/[a-f0-9-]+\.png$/);
    expect(avatar.sizeBytes).toBe(VALID_PNG.length);
    expect(avatar.sha256).toHaveLength(64);

    const readAvatar = await storage.readBytes(avatar.storageKey);
    expect(readAvatar?.equals(VALID_PNG)).toBe(true);

    const doc = await storage.saveOnboardingDocument(
      'comp-1',
      'emp-9',
      'doc-1',
      'image/png',
      VALID_PNG,
    );
    expect(doc.storageKey).toBe('storage://onboarding/comp-1/emp-9/doc-1.png');
    expect((await storage.readBytes(doc.storageKey))?.equals(VALID_PNG)).toBe(true);

    await storage.deleteMany([avatar.storageKey, doc.storageKey, 'data:image/png;base64,ignored']);
    await expect(storage.readBytes(avatar.storageKey)).resolves.toBeNull();
    await expect(storage.readBytes(doc.storageKey)).resolves.toBeNull();
  });

  it('blocks path traversal, backslashes, and non-storage URIs', async () => {
    expect(storage.resolveStoragePath('storage://../../etc/passwd')).toBeNull();
    expect(storage.resolveStoragePath('storage://avatars/../secret.txt')).toBeNull();
    expect(storage.resolveStoragePath('storage://avatars/comp-1\\evil.png')).toBeNull();
    expect(storage.resolveStoragePath('storage://avatars/comp-1/\0evil.png')).toBeNull();
    expect(storage.resolveStoragePath('/etc/passwd')).toBeNull();
    await expect(storage.readBytes('storage://../../etc/passwd')).resolves.toBeNull();
  });

  it('parses data URLs and converts internal storage keys to safe public avatar paths', () => {
    const dataUrl = `data:image/png;base64,${VALID_PNG.toString('base64')}`;
    const parsed = parseDataUrl(dataUrl);
    expect(parsed?.mime).toBe('image/png');
    expect(parsed?.bytes.equals(VALID_PNG)).toBe(true);

    expect(toPublicAvatarPath('emp-1', null)).toBeNull();
    expect(toPublicAvatarPath('emp-1', 'storage://avatars/c1/a.jpg', '2026-12-15T10:00:00Z')).toBe(
      `employees/emp-1/avatar?v=${new Date('2026-12-15T10:00:00Z').getTime()}`,
    );
    expect(toPublicAvatarPath('emp-1', 'https://cdn.example.com/a.png')).toBe(
      'https://cdn.example.com/a.png',
    );
  });

  it('offloads legacy base64 user, employee, and onboarding blobs cleanly in dry-run and write mode', async () => {
    const dataUrl = `data:image/png;base64,${VALID_PNG.toString('base64')}`;
    const prisma: any = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'hr-1', companyId: 'comp-1', profileImage: dataUrl },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
      employee: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'emp-1', companyId: 'comp-1', profileImage: dataUrl },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
      employeeOnboarding: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'onb-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            documents: {
              items: [
                {
                  id: 'doc-1',
                  doc_type: 'PAN Photo',
                  file_name: 'pan.png',
                  mime_type: 'image/png',
                  size_bytes: VALID_PNG.length,
                  data_url: dataUrl,
                },
              ],
              policy_acknowledged: true,
              declaration_accepted: true,
            },
          },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const dryReport = await migratePostgresBlobsToStorage(prisma, storage, { dryRun: true });
    expect(dryReport.migratedUsers).toBe(1);
    expect(dryReport.migratedEmployees).toBe(1);
    expect(dryReport.migratedDocuments).toBe(1);
    expect(prisma.user.update).not.toHaveBeenCalled();

    const realReport = await migratePostgresBlobsToStorage(prisma, storage, { dryRun: false });
    expect(realReport.migratedUsers).toBe(1);
    expect(realReport.migratedEmployees).toBe(1);
    expect(realReport.migratedDocuments).toBe(1);
    expect(realReport.migratedOnboardingRecords).toBe(1);

    const savedUserKey = prisma.user.update.mock.calls[0][0].data.profileImage;
    expect(isStorageKey(savedUserKey)).toBe(true);
    expect((await storage.readBytes(savedUserKey))?.equals(VALID_PNG)).toBe(true);

    const updatedDocs = prisma.employeeOnboarding.update.mock.calls[0][0].data.documents;
    expect(updatedDocs.items[0].data_url).toBeUndefined();
    expect(isStorageKey(updatedDocs.items[0].storage_key)).toBe(true);
    expect((await storage.readBytes(updatedDocs.items[0].storage_key))?.equals(VALID_PNG)).toBe(
      true,
    );
  });
});
