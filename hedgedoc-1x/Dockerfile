# Lilith (feature 33): container image.
#   docker compose up -d --build      (see docker-compose.yml and 功能/33-上線前補強/README.md)
# Settings come from environment variables (CMD_*), not from config.json.

# ---- build: dependencies + the webpack bundle ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
# git: four dependencies come from GitHub (yarn.lock); python3/make/g++: sqlite3 compiles
# when no prebuilt binary fits
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases ./.yarn/releases
# yarn.lock patches passport (review fix: the install fails without this file)
COPY .yarn/patches ./.yarn/patches
RUN node .yarn/releases/yarn-4.13.0.cjs install --immutable
COPY . .
RUN node .yarn/releases/yarn-4.13.0.cjs run webpack --config webpack.prod.js \
 && node .yarn/releases/yarn-4.13.0.cjs workspaces focus --production \
 && rm -rf .yarn/cache

# ---- run ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    CMD_HOST=0.0.0.0 \
    CMD_PORT=3000 \
    CMD_DB_URL=sqlite:///data/db.hedgedoc.sqlite \
    CMD_ALLOW_ANONYMOUS=false \
    CMD_ALLOW_ANONYMOUS_EDITS=false \
    CMD_DEFAULT_PERMISSION=private \
    CMD_EMAIL=true \
    CMD_IMAGE_UPLOAD_TYPE=filesystem
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /data /app/public/uploads && chown -R node:node /data /app/public/uploads
USER node
VOLUME ["/data", "/app/public/uploads"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.CMD_PORT || 3000) + '/status').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "app.js"]
