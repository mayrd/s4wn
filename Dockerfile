# S4WN — Single-Container Production Image (Babylon.js + Preact + Caddy 2)
# Build locally:  docker compose up --build -d
# Multi-arch CI:  docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/mayrd/s4wn:latest .

# ── Stage 1: Build TypeScript/Vite frontend ───────────────────────
FROM node:22-alpine AS builder

WORKDIR /build

# Install dependencies (layer-cached)
COPY package.json package-lock.json ./
RUN npm ci

# Copy source, config, validator, and public assets
COPY tsconfig.json tsconfig.node.json vite.config.ts index.html ./
COPY scripts/validate_assets.mjs scripts/validate_assets.mjs
COPY src/ src/
COPY assets/ assets/

# Verify all referenced assets & GLB budgets, then build production bundle
RUN npm run validate:assets && npm run build

# ── Stage 2: Static runtime (Caddy 2) ─────────────────────────────
FROM caddy:2-alpine

LABEL org.opencontainers.image.title="S4WN" \
      org.opencontainers.image.description="Settlers IV Web-Native — Babylon.js + Preact RTS" \
      org.opencontainers.image.source="https://github.com/mayrd/s4wn" \
      org.opencontainers.image.licenses="ISC"

RUN apk add --no-cache dumb-init

# Copy compiled frontend (Vite copies assets/ into dist/ automatically)
COPY --from=builder /build/dist/ /usr/share/caddy/
COPY web/Caddyfile /etc/caddy/Caddyfile

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:80/healthz || exit 1

EXPOSE 80

ENTRYPOINT ["dumb-init", "--"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]