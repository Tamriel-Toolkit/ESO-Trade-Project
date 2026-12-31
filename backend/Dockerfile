# The API. Build with backend/ as the context; .dockerignore lists the only files that get in.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS packages
# Only needed when sqlite3 has no ready-made build for the machine.
RUN apk add --no-cache python3 make g++
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS api
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* \
    && mkdir -p /data/icons && chown -R node:node /data && chmod 700 /data
WORKDIR /app
COPY --from=packages /app/node_modules ./node_modules
COPY . .
ARG APP_REVISION=
ENV NODE_ENV=production PORT=5001 DB_PATH=/data/eso_catalog.db ICON_CACHE_DIR=/data/icons APP_REVISION=$APP_REVISION
USER node
EXPOSE 5001
# Starting checks the whole item catalog and may upgrade the database, so allow it a few minutes.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5m --start-interval=2s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:5001/health/ready').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]

# Adds restic, which encrypts backups and sends them off the server.
FROM api AS backup
USER root
RUN apk add --no-cache restic
ENV BACKUP_DIR=/data/backup RESTIC_CACHE_DIR=/data/backup/cache API_URL=http://api:5001
USER node
HEALTHCHECK --interval=5m --timeout=10s --start-period=20m --start-interval=30s CMD ["node", "backup/run.js", "status"]
CMD ["node", "backup/run.js"]
