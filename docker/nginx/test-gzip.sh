#!/usr/bin/env bash
# Exercise the Compose template with the production Nginx image and no external network.
set -euo pipefail

cd "$(dirname "$0")"
image=$(awk '$1 == "FROM" && $2 ~ /^nginx:/ {print $2}' ../frontend/Dockerfile | tr -d '\r')
cert=$(mktemp -d)
trap 'rm -f "$cert/fullchain.pem" "$cert/privkey.pem"; rmdir "$cert"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$cert/privkey.pem" -out "$cert/fullchain.pem" 2>/dev/null

docker run --rm --network none --add-host backend:127.0.0.1 \
  -e DOMAIN=localhost -e HTTPS_PORT=443 \
  -v "$cert:/etc/nginx/ssl:ro" \
  -v "$PWD/nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$PWD/nito-explorer.conf:/etc/nginx/templates/default.conf.template:ro" \
  "$image" sh -ec '
    /docker-entrypoint.sh nginx -t
    cd /usr/share/nginx/html
    mkdir -p fr
    nginx
    for asset in main.1234567890abcdef.js fr/styles.1234567890abcdef.css; do
      yes "/* Compressible bundle */" | head -n 150 > "$asset"
      for encoding in gzip identity; do
        curl -fsS --max-time 10 --cacert /etc/nginx/ssl/fullchain.pem -H "Accept-Encoding: $encoding" \
          -D /tmp/headers -o /tmp/body "https://localhost/$asset"
        grep -qi "^Vary: .*Accept-Encoding" /tmp/headers
        grep -qi "^Cache-Control: .*immutable" /tmp/headers
        if [ "$encoding" = gzip ]; then
          grep -qi "^Content-Encoding: gzip" /tmp/headers
          gzip -dc /tmp/body > /tmp/decoded
          cmp "$asset" /tmp/decoded
        else
          cmp "$asset" /tmp/body
        fi
      done
    done
    echo "PASS Nginx gzip and identity responses for root and localized bundles"
  '
