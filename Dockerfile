# ERP Agro-Transporte — imagen de la aplicación (Next.js + Prisma).
# La misma imagen sirve para la PC local y para cualquier VPS con Docker.
FROM node:22-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
# Los paquetes solo se vuelven a instalar si cambió package-lock.json (y la descarga queda en caché).
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
# URL ficticia: la compilación no se conecta a ninguna base.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
# La caché de compilación de Next.js se conserva entre actualizaciones: solo se recompila lo que cambió.
RUN --mount=type=cache,target=/app/.next/cache npx prisma generate && npx next build && npm prune --omit=dev --no-audit --no-fund

FROM base AS runner
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 STORAGE_DIR=/app/storage
RUN addgroup -S erp && adduser -S erp -G erp && mkdir -p /app/storage && chown erp:erp /app/storage
# tsconfig.json: el seed (tsx) lo necesita para resolver los «@/…» de src/lib (FB-293)
COPY --from=build --chown=erp:erp /app/package.json /app/package-lock.json /app/prisma.config.ts /app/next.config.ts /app/tsconfig.json ./
COPY --from=build --chown=erp:erp /app/node_modules ./node_modules
COPY --from=build --chown=erp:erp /app/.next ./.next
COPY --from=build --chown=erp:erp /app/public ./public
COPY --from=build --chown=erp:erp /app/prisma ./prisma
COPY --from=build --chown=erp:erp /app/src ./src
COPY --chown=erp:erp docker/entrypoint.sh /usr/local/bin/erp-entrypoint
RUN chmod +x /usr/local/bin/erp-entrypoint
USER erp
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 CMD wget -qO- http://127.0.0.1:3000/api/salud >/dev/null || exit 1
ENTRYPOINT ["erp-entrypoint"]
