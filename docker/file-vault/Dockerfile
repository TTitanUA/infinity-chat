FROM node:22-alpine

WORKDIR /app

COPY server.mjs /app/server.mjs

ENV FILE_VAULT_HOST=0.0.0.0
ENV FILE_VAULT_PORT=8080
ENV FILE_VAULT_DATA_DIR=/data

RUN mkdir -p /data

EXPOSE 8080

CMD ["node", "/app/server.mjs"]
