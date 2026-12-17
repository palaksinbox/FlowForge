# One Dockerfile, four images:
#   (default)        single service: web + API + worker in one process   -> free hosting (render.yaml)
#   --target api     API only                                              -> docker-compose.yml
#   --target worker  worker only                                           -> docker-compose.yml
#   --target web     nginx serving the web app and proxying /api           -> docker-compose.yml
#
# Containers start Node directly (never through npm or npx): then `docker stop` and Render deploys
# deliver SIGTERM to FlowForge itself, and the worker drains gracefully (packages/runtime/tests/container.test.ts).

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
COPY tools ./tools
RUN npm ci --no-audit --no-fund

FROM deps AS api
ENV NODE_ENV=production
USER node
EXPOSE 3001
CMD ["node", "--import", "tsx", "apps/api/src/main.ts"]

FROM deps AS worker
ENV NODE_ENV=production
USER node
CMD ["node", "--import", "tsx", "apps/worker/src/main.ts"]

FROM deps AS web-build
RUN npm run build -w @flowforge/web

FROM nginx:1.27-alpine AS web
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80

# Last stage = what `docker build .` (and Render) produces.
FROM web-build AS single
ENV NODE_ENV=production \
    RUN_WORKER=true \
    WEB_DIST=/app/apps/web/dist \
    TRUST_PROXY=true \
    PORT=10000
USER node
EXPOSE 10000
CMD ["node", "--import", "tsx", "apps/api/src/main.ts"]
