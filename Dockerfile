# یک ایمیج برای همه‌چیز: API + فرانت build‌شده (WEB_DIST). مایگریشن با هر بالا آمدن اجرا می‌شود (AUTO_MIGRATE=1).
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter web build

FROM node:24-alpine
RUN corepack enable
WORKDIR /app
COPY --from=build /app /app
ENV NODE_ENV=production AUTO_MIGRATE=1 WEB_DIST=/app/apps/web/dist API_HOST=0.0.0.0 API_PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["pnpm", "--filter", "@triboon/api", "start"]
