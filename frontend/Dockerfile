# syntax=docker/dockerfile:1.7
# Build from the repo root:  docker build -f frontend/Dockerfile -t rankone-web .

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV MONGOMS_DISABLE_POSTINSTALL=1
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY frontend frontend
# Source maps are for error tracking uploads, never served publicly.
RUN npm run build -w frontend \
  && find frontend/dist -name '*.map' -delete \
  && find frontend/dist -type f -regex '.*\.\(js\|css\|html\|svg\|json\|txt\)$' -exec gzip -9 -k {} \;

# Runs as a non-root user and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine
ENV API_UPSTREAM=http://api:4000 FILES_ORIGIN=""
COPY frontend/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY frontend/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 8080
