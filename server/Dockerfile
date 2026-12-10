# BookNest admin API. Build:  docker build -t booknest-api server
# Run:    docker run --env-file server/.env -p 5000:5000 -v booknest-uploads:/data/uploads booknest-api
# Before the first start (and after every update) run the migrations in the same image:
#         docker run --rm --env-file server/.env booknest-api npm run migrate:prod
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
RUN useradd --system --uid 10001 --no-create-home booknest && mkdir -p /data/uploads /data/backups && chown -R booknest /data
COPY --from=build --chown=booknest /app/node_modules ./node_modules
COPY --from=build --chown=booknest /app/dist ./dist
COPY --from=build --chown=booknest /app/migrations ./migrations
COPY --chown=booknest package.json ./
USER booknest
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
