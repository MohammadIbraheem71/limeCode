#!/usr/bin/env bash
# Produce release bundles (.deb + .AppImage) inside the pinned build container.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p .docker-cargo

docker run --rm \
  -u "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e CARGO_HOME=/tmp/cargo-home \
  -v "$PWD":/app \
  -v "$PWD/.docker-cargo":/tmp/cargo-home \
  -w /app \
  limecode-dev \
  bash -lc 'npm run tauri build'

echo
echo "Bundles:"
find src-tauri/target/release/bundle -maxdepth 2 -type f \( -name '*.deb' -o -name '*.AppImage' \) 2>/dev/null || true
