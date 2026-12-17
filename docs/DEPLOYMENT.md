# Deployment & Operations Guide

## 1. Docker Compose Deployment

Configure required secrets in `hrms/.env` (never commit `.env` to git):

```bash
POSTGRES_PASSWORD=strong-postgres-password
JWT_ACCESS_SECRET=replace-with-64-char-random-hex-secret
JWT_REFRESH_SECRET=replace-with-64-char-random-hex-secret
```

Build and start PostgreSQL 18, NestJS API (`:4000`), and Next.js Web (`:3000`):

```bash
cd hrms
docker compose up -d --build
```

The API container automatically runs `prisma migrate deploy` before starting Node (`apps/api/dist/main.js`).

## 2. Production Health & Observability

- **API Liveness/Readiness**: `GET /api/v1/health` (executes `SELECT 1` against PostgreSQL).
- **OpenAPI / Swagger**: `GET /api/docs` (documented endpoints, Bearer/Cookie auth schemes, and DTO schemas).
- **Cron Maintenance**: `AttendanceEngineService.scheduledMaintenance()` runs every 5 minutes inside NestJS (`@nestjs/schedule`) to mark absent records and auto-close stale post-9:30 PM IST sessions.

## 3. Standalone Process Deployment (PM2 / Systemd)

1. Build shared package, API, and Web:
   ```bash
   npm run build --workspace=@hrms/shared
   npm run build --workspace=@hrms/api
   npm run build --workspace=@hrms/web
   ```
2. Run database migrations:
   ```bash
   npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
   ```
3. Start processes with reverse proxy (Nginx / Caddy) routing `/api/v1` & `/api/docs` to `:4000` and `/` to `:3000`, setting `COOKIE_SECURE=true` behind HTTPS.
