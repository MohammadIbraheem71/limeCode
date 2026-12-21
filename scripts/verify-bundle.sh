#!/usr/bin/env bash
# Extract and launch the release AppImage inside the pinned test container.
set -euo pipefail
cd "$(dirname "$0")/.."

docker build -f docker/test.Dockerfile -t limecode-test . >/dev/null 2>&1
mkdir -p .docker-cargo

docker run --rm \
  -u "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e CARGO_HOME=/tmp/cargo-home \
  -v "$PWD":/app \
  -v "$PWD/.docker-cargo":/tmp/cargo-home \
  -w /app \
  limecode-test \
  bash scripts/verify-bundle-inner.sh
