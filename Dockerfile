# CrowdPulse — one image, no keys, no database.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
COPY server/package.json server/package-lock.json server/
COPY web/package.json web/package-lock.json web/
RUN npm --prefix server ci && npm --prefix web ci
COPY . .
RUN npm --prefix web run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build /app/server ./server
COPY --from=build /app/server/node_modules ./server/node_modules
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/README.md ./README.md
EXPOSE 3000
# single process: express serves the API and the built UI on $PORT
CMD ["node", "server/index.js"]
