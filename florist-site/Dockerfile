# Build the runtime with a disposable florist-only fixture database.
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Kept separate from the public runtime for migrations and maintenance.
FROM deps AS ops
COPY prisma ./prisma
COPY scripts ./scripts
COPY server ./server
COPY tsconfig.json ./
RUN npx prisma generate
ENV NODE_ENV=production
USER node
CMD ["npm", "run", "cleanup"]

FROM deps AS build
COPY . .
RUN --mount=type=secret,id=database_url,required=true \
    DATABASE_URL="$(cat /run/secrets/database_url)" npm run build

FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
