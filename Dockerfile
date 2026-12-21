FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
# Embed licensed Unicode fonts at build time for searchable, vector invoice PDFs.
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core \
  && mkdir -p public/print-fonts \
  && cp /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf /usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf public/print-fonts/ \
  && cp /usr/share/doc/fonts-dejavu-core/copyright public/print-fonts/LICENSE.txt \
  && rm -rf /var/lib/apt/lists/*
RUN ./node_modules/.bin/tsx --test server/b2b-order-reference-schema.test.ts server/b2b-approved-order-filter.test.ts server/b2b-customer-exclusive-products.test.ts server/edm-11047.test.ts server/edm-portal-link.test.ts server/b2b-invoice-sync.test.ts server/edm-invoice-pieces.test.ts server/edm-rebuild-pieces.test.ts
RUN ./node_modules/.bin/tsx --test shared/b2b-slider-banner.test.ts shared/desktop-hero.test.ts server/dukkan-mail.test.ts server/dukkan-logistics.test.ts shared/workspace-tab-state.test.ts shared/freight-areas.test.ts server/dukkan-balance-sync.test.ts server/dukkan-cari-balance-pdf.test.ts server/dukkan-cari-movement-edit.test.ts shared/dukkan-money-input.test.ts server/b2b-sale-arrivals.test.ts client/src/lib/b2b-homepage-products.test.ts mobile/lib/home-arrivals.test.ts server/dukkan-invoice-print-balances.test.ts server/homepage-media.test.ts mobile/lib/home-banner.test.ts client/src/lib/dukkan-b2b-sales-merge.test.ts server/product-report.integration.test.ts
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
EXPOSE 8080
CMD ["npm", "run", "start"]
