# OpenShelves admin API. Build:  docker build -t openshelves-api server
# Run:    docker run --env-file server/.env -p 5000:5000 -v openshelves-uploads:/data/uploads openshelves-api
# Before the first start (and after every update) run the migrations in the same image:
#         docker run --rm --env-file server/.env openshelves-api npm run migrate:prod
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY migrations ./migrations
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5000 UPLOAD_DIR=/data/uploads
WORKDIR /app
# never run as root; the process can write only to the uploads folder
RUN useradd --system --uid 10001 --no-create-home openshelves && mkdir -p /data/uploads /data/backups && chown -R openshelves /data
COPY --from=build --chown=openshelves /app/node_modules ./node_modules
COPY --from=build --chown=openshelves /app/dist ./dist
COPY --from=build --chown=openshelves /app/migrations ./migrations
COPY --chown=openshelves package.json ./
USER openshelves
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
