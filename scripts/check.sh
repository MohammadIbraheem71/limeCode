#!/usr/bin/env bash
# Type-check the Rust backend inside the pinned build container.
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
  cargo check --manifest-path src-tauri/Cargo.toml "$@"
