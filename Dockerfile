# Everything that is installed or built is plain JavaScript, so it runs once on the build machine for all platforms.
FROM --platform=$BUILDPLATFORM node:26-alpine AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM manifests AS web
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @dumpit/web

FROM manifests AS runtime
RUN npm ci --omit=dev -w @dumpit/server --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY --from=web /app/apps/web/dist apps/web/dist
RUN mkdir /data

FROM node:26-alpine
WORKDIR /app/apps/server
ENV NODE_ENV=production
# No RUN here, so arm64 needs no emulation.
COPY --from=runtime /app /app
COPY --from=runtime --chown=node:node /data /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 8080}/api/v1/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/main.ts"]
