# syntax=docker/dockerfile:1
#
# Image de BUILD et de TEST (pas de lancement de l'interface : une fenêtre
# Tauri a besoin de l'écran de la machine, pas d'un conteneur).
# Usage : voir docker-compose.yml et README.md.

# La version de Rust doit être identique à celle de rust-toolchain.toml.
ARG RUST_VERSION=1.95.0
FROM rust:${RUST_VERSION}-bookworm

# Bibliothèques système requises par Tauri 2 sous Linux (WebView + GTK).
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential pkg-config libssl-dev libgtk-3-dev \
      libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev \
      curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# L'image officielle est « minimale » : on ajoute le formateur et le linter.
RUN rustup component add rustfmt clippy

WORKDIR /app
