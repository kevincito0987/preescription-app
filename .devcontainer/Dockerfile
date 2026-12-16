# Imagen base ligera sobre Debian 12 Bookworm
ARG BASE_IMAGE=mcr.microsoft.com/devcontainers/base:bookworm
FROM ${BASE_IMAGE}

LABEL org.opencontainers.image.title="prescription-app-dev" \
      org.opencontainers.image.description="Entorno DevContainer Full-Stack JS (NestJS + Prisma + Next.js + PostgreSQL) con pnpm" \
      org.opencontainers.image.version="2.0.0"

ENV DEBIAN_FRONTEND=noninteractive

USER root

# Dependencias base del sistema y cliente de PostgreSQL (sin Docker-in-Docker)
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
    git \
    curl \
    unzip \
    jq \
    gnupg \
    ca-certificates \
    postgresql-client \
    libpq-dev \
    openssl \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

# Node.js LTS + pnpm como único gestor de paquetes
RUN curl -fsSL https://deb.nodesource.com/setup_lts.x | bash - \
 && apt-get update \
 && apt-get install -y --no-install-recommends nodejs \
 && npm install -g pnpm@latest \
 && npm cache clean --force \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

# Directorios de trabajo y caché de pnpm / VS Code para el usuario 'vscode'
RUN mkdir -p \
      /workspaces \
      /home/vscode/.vscode-server \
      /home/vscode/.local/share/pnpm/store \
 && chown -R vscode:vscode /workspaces /home/vscode

ENV PNPM_HOME="/home/vscode/.local/share/pnpm" \
    PATH="/home/vscode/.local/share/pnpm:${PATH}"

WORKDIR /workspaces

USER vscode