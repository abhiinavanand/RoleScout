FROM node:24-alpine AS build
RUN apk add --no-cache openssl
WORKDIR /app
COPY package*.json ./
COPY server/package*.json server/
COPY client/package*.json client/
RUN npm ci
COPY . .
RUN npm run prisma:generate --workspace server && npm run build --workspace server

FROM node:24-alpine AS runtime
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package*.json ./
COPY --from=build /app/server/package*.json server/
COPY --from=build /app/client/package*.json client/
# Prisma Client lists the CLI as an optional peer. Remove the release-only CLI
# after installation while retaining optional native PDF dependencies.
RUN PRISMA_SKIP_POSTINSTALL_GENERATE=1 npm ci --omit=dev --workspace server \
    && npm uninstall --no-save --omit=dev --workspace server prisma
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/prisma server/prisma
COPY --from=build /app/scripts/smoke-runtime.mjs scripts/smoke-runtime.mjs
RUN mkdir -p /app/storage/resumes && chown -R node:node /app/storage
USER node
EXPOSE 4000
CMD ["node", "server/dist/server.js"]
