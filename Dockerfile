# یک ایمیج برای همه‌چیز: API + فرانت build‌شده (WEB_DIST). مایگریشن با هر بالا آمدن اجرا می‌شود (AUTO_MIGRATE=1).
# فرانت روی ماشین دیپلوی ساخته می‌شود (scripts/deploy.sh) و apps/web/dist آماده کپی می‌شود؛
# سرور ۲ هسته‌ای است و build فرانت روی آن چند دقیقه طول می‌کشید. اینجا فقط وابستگی‌های production API نصب می‌شود.
FROM node:24-alpine
RUN corepack enable
# agent-reach (ابزار web_search/web_read در MCP): wheel پین‌شده با بررسی SHA-256 از vendor/ (سرور گاهی به GitHub و PyPI نمی‌رسد).
# وابستگی‌هایش از مخزن apk آلپاین نصب می‌شود (همان مخزنی که پیش‌تر هم در دسترس بود)، نه PyPI.
COPY vendor/agent_reach-1.6.0-py3-none-any.whl /tmp/
RUN apk add --no-cache python3 py3-pip py3-loguru py3-yaml py3-requests yt-dlp py3-mutagen py3-pycryptodomex py3-brotli py3-websockets py3-certifi py3-urllib3 \
 && echo "79455eafd94302561aa5f52b0722a0fc359279c3170a27c6990486027fd56830  /tmp/agent_reach-1.6.0-py3-none-any.whl" | sha256sum -c - \
 && python3 -m venv --system-site-packages /opt/reach \
 && /opt/reach/bin/pip install --no-cache-dir --no-index --no-deps /tmp/agent_reach-1.6.0-py3-none-any.whl && rm /tmp/agent_reach-1.6.0-py3-none-any.whl
ENV AGENT_REACH_BIN=/opt/reach/bin/agent-reach AGENT_REACH_HOME=/tmp/agent-reach-home
# رندر سایت‌های JavaScript-محور برای امتیازدهی کشف (مرورگر بدون سر؛ اگر نبود، کشف بدون آن ادامه می‌دهد)
RUN apk add --no-cache chromium
ENV RENDER_CHROME=/usr/bin/chromium
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter "@triboon/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web/dist apps/web/dist
ENV NODE_ENV=production AUTO_MIGRATE=1 WEB_DIST=/app/apps/web/dist API_HOST=0.0.0.0 API_PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["pnpm", "--filter", "@triboon/api", "start"]
