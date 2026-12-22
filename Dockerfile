# Build stage
FROM node:24-bookworm-slim AS build

WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci

# Copy source and build
COPY . .
RUN npm run build

# Compile server TypeScript in build stage where @types/* packages are available
RUN ./node_modules/.bin/tsc --project tsconfig.server.json

# Final stage
FROM node:24-bookworm-slim

WORKDIR /app

# Install production dependencies for the server
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled server and built frontend from build stage
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server

# Environment variables
ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-server/index.js"]
