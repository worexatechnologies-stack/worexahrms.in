#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
node scripts/check-env.mjs
npm run build
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
node scripts/audit-architecture.mjs
echo "Deployment preparation succeeded."
