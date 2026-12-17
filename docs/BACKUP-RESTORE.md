# Backup, Restore & Migration Operations

## PostgreSQL Backup & Restore
```bash
# Logical backup
pg_dump -h localhost -p 5433 -U postgres -Fc -f worexa_hrms.dump worexa_hrms

# Restore into clean target database
pg_restore -h localhost -p 5433 -U postgres -d worexa_hrms --clean --if-exists worexa_hrms.dump
```

## MongoDB Legacy Read-Only Tools (`migration/`)
- `npm run migrate:backup --workspace=@hrms/migration` (`migration/mongo-backup/backup-mongo.ts`)
- `npm run migrate:dry-run --workspace=@hrms/migration` (`migration/import/migrate-mongo-to-postgres.ts --dry-run`)
- `npm run migrate:run --workspace=@hrms/migration` (`migration/import/migrate-mongo-to-postgres.ts`)
- `npm run migrate:validate --workspace=@hrms/migration` (`migration/reconciliation/validate-migration.ts`)
