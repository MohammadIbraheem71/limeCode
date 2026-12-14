#!/usr/bin/env bash
# Run the headless GUI smoke test inside the test container.
set -euo pipefail
cd "$(dirname "$0")/.."

docker build -f docker/test.Dockerfile -t limecode-test . >/dev/null
mkdir -p artifacts .docker-cargo

docker run --rm \
  -u "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e CARGO_HOME=/tmp/cargo-home \
  -v "$PWD":/app \
  -v "$PWD/.docker-cargo":/tmp/cargo-home \
  -w /app \
  limecode-test \
  bash scripts/smoke-inner.sh

echo "Screenshots:"
find artifacts -name '*.png' -printf '%p %s bytes\n' 2>/dev/null || true
