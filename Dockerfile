# GeoVision — max 에서 hermes 게이트웨이 뒤 /geovision/ 로 서비스
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# VITE_* 키는 빌드 시 번들에 들어간다(.env 는 docker build 컨텍스트로 전달)
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
ENV PORT=8420 DIST_DIR=/app/dist
EXPOSE 8420
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8420/healthz >/dev/null || exit 1
CMD ["node", "server/server.mjs"]
