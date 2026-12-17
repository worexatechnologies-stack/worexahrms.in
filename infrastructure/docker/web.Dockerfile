# Mirrors apps/web/Dockerfile for centralized infrastructure/docker workflows
FROM node:22-alpine AS builder
WORKDIR /app

ARG NEXT_PUBLIC_API_URL=/api/v1
ARG API_INTERNAL_URL=http://api:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV API_INTERNAL_URL=$API_INTERNAL_URL

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY packages/api-contracts/package.json ./packages/api-contracts/
COPY packages/validation/package.json ./packages/validation/
COPY packages/shared-utils/package.json ./packages/shared-utils/
COPY packages/shared/package.json ./packages/shared/
COPY apps/web/package.json ./apps/web/

RUN npm ci \
  --workspace=@hrms/shared-types \
  --workspace=@hrms/api-contracts \
  --workspace=@hrms/validation \
  --workspace=@hrms/shared-utils \
  --workspace=@hrms/shared \
  --workspace=@hrms/web

COPY packages ./packages
COPY apps/web ./apps/web

RUN npm run build --workspace=@hrms/shared-types \
 && npm run build --workspace=@hrms/api-contracts \
 && npm run build --workspace=@hrms/validation \
 && npm run build --workspace=@hrms/shared-utils \
 && npm run build --workspace=@hrms/shared
RUN npm run build --workspace=@hrms/web

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/tsconfig.base.json ./tsconfig.base.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder /app/apps/web/tsconfig.json ./apps/web/tsconfig.json
COPY --from=builder /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=builder /app/apps/web/src/lib/security ./apps/web/src/lib/security
COPY --from=builder /app/apps/web/public ./apps/web/public
COPY --from=builder /app/apps/web/.next ./apps/web/.next

EXPOSE 3000
CMD ["npm", "run", "start", "--workspace=@hrms/web"]
