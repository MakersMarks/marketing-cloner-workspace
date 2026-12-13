#!/usr/bin/env bash
# Runs inside the Enzonic server container: fetch the bundle, unpack, start.
set -x
cd /home/container || exit 1
node -v

curl -sSL -o bundle.tgz https://tmpfiles.org/dl/w3A9Ilv18svG/marketing-ai-site.tar.gz || { echo "DOWNLOAD FAILED"; sleep 86400; }
ls -l bundle.tgz
tar xzf bundle.tgz && rm -f bundle.tgz && echo "bundle extracted"

export PORT="${SERVER_PORT:-25685}"
export HOSTNAME=0.0.0.0
export NODE_ENV=production
export NODE_OPTIONS="--max-old-space-size=380"
export DATABASE_PATH=/home/container/.data/marketing-ai.db
export PUBLIC_BASE_URL=https://marketing-ai.enzonic.dev
export ALLOWED_ORIGINS="https://marketing-ai.enzonic.dev http://lon-one.enzonic.com:25685"

mkdir -p /home/container/.data
exec node server.js
