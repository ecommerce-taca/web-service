FROM node:22-bookworm-slim

WORKDIR /workspace/mobile

COPY package*.json ./

RUN npm install

EXPOSE 8081

CMD ["npx", "expo", "start", "--host", "lan", "--port", "8081"]
