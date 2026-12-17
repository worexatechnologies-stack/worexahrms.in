import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { EJSON } from 'bson';
import { MongoClient } from 'mongodb';

function loadMongoUri(): string {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  for (const candidate of [
    path.resolve(__dirname, '../../apps/api/.env'),
    path.resolve(__dirname, '../../.env'),
  ]) {
    if (fs.existsSync(candidate)) {
      const parsed = dotenv.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed.MONGODB_URI) return parsed.MONGODB_URI;
    }
  }
  throw new Error('MONGODB_URI is required (set env or provide apps/api/.env)');
}

async function run() {
  const uri = loadMongoUri();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.resolve(__dirname, '../backups', stamp);
  fs.mkdirSync(backupRoot, { recursive: true });

  const client = new MongoClient(uri);
  await client.connect();
  console.log('[Backup] Connected read-only to MongoDB Atlas.');

  const manifest: Record<string, Record<string, number>> = {};

  try {
    for (const dbName of ['hrms', 'hrms_viyana']) {
      const db = client.db(dbName);
      const cols = await db.listCollections().toArray();
      const dbDir = path.join(backupRoot, dbName);
      fs.mkdirSync(dbDir, { recursive: true });
      manifest[dbName] = {};

      for (const c of cols.sort((a, b) => a.name.localeCompare(b.name))) {
        const docs = await db.collection(c.name).find({}).toArray();
        const sanitized = docs.map((d) => {
          const clone: Record<string, any> = { ...d };
          delete clone.plain_password;
          return clone;
        });
        fs.writeFileSync(
          path.join(dbDir, `${c.name}.ejson.json`),
          EJSON.stringify(sanitized, { relaxed: false }),
          'utf8',
        );
        manifest[dbName][c.name] = sanitized.length;
        console.log(`  [Backup] ${dbName}.${c.name}: ${sanitized.length} documents exported.`);
      }
    }

    fs.writeFileSync(
      path.join(backupRoot, 'manifest.json'),
      JSON.stringify({ timestamp: new Date().toISOString(), databases: manifest }, null, 2),
      'utf8',
    );
    console.log(`[Backup] Completed successfully at migration/backups/${stamp}`);
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error('[Backup] Failed:', err.message);
  process.exit(1);
});
