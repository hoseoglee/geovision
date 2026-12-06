# GeoVision — max 에서 hermes 게이트웨이 뒤 /geovision/ 로 서비스
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# VITE_* 키는 빌드 시 번들에 들어간다(.env 는 docker build 컨텍스트로 전달)
RUN npm run build

# 런타임은 Node 22 — 내장 WebSocket(aisstream 수집)이 필요
FROM node:22-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY server ./server
ENV PORT=8420 DIST_DIR=/app/dist STATE_DIR=/state
# 호스트 소유자(uid 1000)와 같은 node 사용자로 실행 — /state 에 쓴 파일이 root 소유가 되지 않게
USER node
EXPOSE 8420
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8420/healthz >/dev/null || exit 1
CMD ["node", "server/server.mjs"]
