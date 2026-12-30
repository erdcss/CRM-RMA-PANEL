FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
# This migration branch is dedicated to the B2B storefront.
ENV VITE_APP_MODE=b2b
RUN ./node_modules/.bin/tsx --test server/b2b-order-reference-schema.test.ts server/homepage-media.test.ts shared/desktop-hero.test.ts client/src/lib/b2b-category-artwork.test.ts
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/apricot-import.mjs ./apricot-import.mjs
COPY --from=build /app/apricot_import.json ./apricot_import.json
COPY --from=build /app/apricot-update.mjs ./apricot-update.mjs
EXPOSE 8080
CMD ["npm", "run", "start"]
