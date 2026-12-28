# One Dockerfile, but one image per service. Each image holds only that service's code
# plus the shared plumbing, so no service can import another service's files.
FROM node:26.15.1-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# docker compose passes SERVICE=orders, SERVICE=payment, and so on.
FROM base AS service
ARG SERVICE
COPY services/shared services/shared
COPY services/${SERVICE} services/${SERVICE}
ENV SERVICE=${SERVICE}
# Node runs TypeScript directly, so there is no build step.
CMD ["sh", "-c", "exec node services/$SERVICE/main.ts"]

FROM node:26.15.1-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web .
RUN npm run build

FROM base AS dashboard
COPY services/shared services/shared
COPY services/dashboard services/dashboard
COPY --from=web /web/dist web/dist
CMD ["node", "services/dashboard/main.ts"]

FROM base AS test
COPY services services
COPY tests tests
CMD ["node", "--test", "tests/integration/*.test.ts"]
