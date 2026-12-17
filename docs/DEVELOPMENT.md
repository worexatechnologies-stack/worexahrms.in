# Local Development Guide

## Prerequisites
- Node.js 22+ & npm workspaces
- PostgreSQL 18 running locally (port `5433`, database `worexa_hrms`)

## Setup & Commands
```bash
npm install
npx prisma generate --schema=apps/api/prisma/schema.prisma
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma

# Build all packages, API, and Web app
npm run build

# Run development servers (:4000 API, :3000 Web)
npm run dev

# Verification suite
npm run test --workspace=@hrms/api
npm run typecheck --workspace=@hrms/web
npm run audit:arch
npm run test:e2e
```
