# Imagem de desenvolvimento (Debian + Node), usada só pelo serviço opcional `app` (perfil container-dev).
# O código entra por bind mount; a imagem não copia o repositório.
FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*

# Pré-cria o ponto de montagem do volume node_modules com dono `node` (o volume herda a permissão).
RUN mkdir -p /workspace/node_modules && chown -R node:node /workspace

USER node
WORKDIR /workspace
