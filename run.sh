#!/usr/bin/env bash
# Start the Marketing AI app on a host that gives a Node process and a disk.
set -e
cd "$(dirname "$0")"
# The shell already sets HOSTNAME to the machine name, so do not reuse it here.
export PORT="${PORT:-3000}"
export HOSTNAME=0.0.0.0
export NODE_ENV=production
export DATABASE_PATH="${DATABASE_PATH:-$(pwd)/.data/marketing-ai.db}"
mkdir -p "$(dirname "$DATABASE_PATH")"
exec node server.js
