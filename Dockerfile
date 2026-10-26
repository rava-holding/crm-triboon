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
# agent-reach (ابزار web_search/web_read در MCP): CLI پایتونی نسخهٔ پین‌شده با بررسی SHA-256
RUN apk add --no-cache python3 py3-pip \
 && python3 -m venv /opt/reach \
 && wget -qO /tmp/agent_reach-1.6.0-py3-none-any.whl https://github.com/Panniantong/Agent-Reach/releases/download/v1.6.0/agent_reach-1.6.0-py3-none-any.whl \
 && echo "79455eafd94302561aa5f52b0722a0fc359279c3170a27c6990486027fd56830  /tmp/agent_reach-1.6.0-py3-none-any.whl" | sha256sum -c - \
 && /opt/reach/bin/pip install --no-cache-dir /tmp/agent_reach-1.6.0-py3-none-any.whl && rm /tmp/agent_reach-1.6.0-py3-none-any.whl
ENV AGENT_REACH_BIN=/opt/reach/bin/agent-reach AGENT_REACH_HOME=/tmp/agent-reach-home
WORKDIR /app
COPY --from=build /app /app
ENV NODE_ENV=production AUTO_MIGRATE=1 WEB_DIST=/app/apps/web/dist API_HOST=0.0.0.0 API_PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["pnpm", "--filter", "@triboon/api", "start"]
