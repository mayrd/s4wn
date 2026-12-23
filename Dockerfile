# SCE — Settlers Couch Edition Single-Container Production Image (PixiJS 8 Isometric PWA + Caddy 2 + Couch Relay)
# Build locally:  docker compose up --build -d
# Multi-arch CI:  docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/mayrd/sce:latest .

# ── Stage 1: Build TypeScript/Vite frontend ───────────────────────
FROM node:22-alpine AS builder

WORKDIR /build

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.node.json vite.config.ts index.html ./
COPY scripts/validate_assets.mjs scripts/validate_assets.mjs
COPY src/ src/
COPY assets/ assets/

RUN npm run validate:assets && npm run build

# ── Stage 2: Caddy 2 + Zero-Dep Node Couch WebSocket Relay ────────
FROM caddy:2-alpine

LABEL org.opencontainers.image.title="Settlers Couch Edition (SCE)" \
      org.opencontainers.image.description="Mobile Isometric RTS with 2–4 Player Couch Co-op & AI — PixiJS 8 + Preact PWA" \
      org.opencontainers.image.source="https://github.com/mayrd/sce" \
      org.opencontainers.image.licenses="ISC"

RUN apk add --no-cache dumb-init nodejs

COPY --from=builder /build/dist/ /usr/share/caddy/
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY scripts/mp-relay.mjs /opt/sce/mp-relay.mjs

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:80/healthz || exit 1

EXPOSE 80

ENTRYPOINT ["dumb-init", "--"]
CMD ["sh", "-c", "node /opt/sce/mp-relay.mjs & exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile"]