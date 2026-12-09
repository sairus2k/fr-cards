# Native modules (better-sqlite3, sharp) need glibc, so the image is Debian slim, not Alpine.
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.25.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
COPY migrations ./migrations
RUN pnpm build && pnpm prune --prod

FROM node:24-bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/sairus2k/fr-cards
ENV NODE_ENV=production
# pdfinfo and pdftotext read uploaded textbook PDFs.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends poppler-utils \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/migrations ./migrations
# The NAS mounts its data directory here; it must be writable by uid 1000 (node).
RUN mkdir data && chown node:node data
USER node
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://localhost:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/server/index.js"]
