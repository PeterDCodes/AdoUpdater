FROM node:24-bookworm-slim

ENV NODE_ENV=production PORT=3000
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src/ ./src/

USER node
EXPOSE 3000
CMD ["node", "src/main.js"]
