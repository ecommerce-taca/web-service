FROM node:22-bookworm-slim

WORKDIR /workspace/mobile

COPY --chown=node:node package*.json ./

RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund

USER node

EXPOSE 8081

CMD ["npx", "expo", "start", "--host", "lan", "--port", "8081"]
