#!/usr/bin/env bash
# Regenerates deploy/cloudflare-ips.env from the lists Cloudflare publishes.
# Usage: deploy/update-cloudflare-ips.sh   (then review `git diff`, commit, deploy; see docs/deploy.md)
set -Eeuo pipefail
out="$(dirname "$0")/cloudflare-ips.env"
ranges="$(
  {
    curl -fsS https://www.cloudflare.com/ips-v4
    echo
    curl -fsS https://www.cloudflare.com/ips-v6
    echo
  } | grep -E '^[0-9a-fA-F:.]+/[0-9]+$' | tr '\n' ' ' | sed 's/ *$//'
)"
[[ "$ranges" == *"/"* ]] || { echo "no ranges downloaded" >&2; exit 1; }
cat > "$out" <<HEADER
# Cloudflare edge IP ranges, space separated, loaded by the caddy service (env_file) and used in deploy/Caddyfile
# both to allow only Cloudflare and as trusted proxies.
#
# Source of truth: https://www.cloudflare.com/ips-v4  and  https://www.cloudflare.com/ips-v6
# Regenerate with deploy/update-cloudflare-ips.sh (docs/deploy.md, "Updating the Cloudflare IP list").
# Last synced: $(date -u +%F). One line, no quotes.
CLOUDFLARE_RANGES=${ranges}
HEADER
echo "updated $out ($(wc -w <<<"$ranges") ranges)"
