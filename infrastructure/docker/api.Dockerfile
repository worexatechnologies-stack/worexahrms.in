# Mirrors apps/api/Dockerfile for centralized infrastructure/docker workflows
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY packages/api-contracts/package.json ./packages/api-contracts/
COPY packages/validation/package.json ./packages/validation/
COPY packages/shared-utils/package.json ./packages/shared-utils/
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN npm ci \
  --workspace=@hrms/shared-types \
  --workspace=@hrms/api-contracts \
  --workspace=@hrms/validation \
  --workspace=@hrms/shared-utils \
  --workspace=@hrms/shared \
  --workspace=@hrms/api

COPY packages ./packages
COPY apps/api ./apps/api

RUN npm run build --workspace=@hrms/shared-types \
 && npm run build --workspace=@hrms/api-contracts \
 && npm run build --workspace=@hrms/validation \
 && npm run build --workspace=@hrms/shared-utils \
 && npm run build --workspace=@hrms/shared
RUN npx prisma generate --schema=apps/api/prisma/schema.prisma
RUN npm run build --workspace=@hrms/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/assets ./apps/api/assets
RUN mkdir -p /app/apps/api/storage

EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma && node apps/api/dist/main.js"]
