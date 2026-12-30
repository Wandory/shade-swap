#!/usr/bin/env bash
# Run as root on Ubuntu, from the unpacked project: bash deploy/setup.sh example.com
# Safe to repeat: existing keys and the order database are kept.
set -euo pipefail
host=${1:?domain name required}
cd "$(dirname "$0")/.."
export DEBIAN_FRONTEND=noninteractive
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
apt-get update -q && apt-get install -yq caddy curl xz-utils rsync unattended-upgrades
if ! /usr/local/bin/node -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major===24&&minor>=9?0:1)' 2>/dev/null || ! test -x /usr/local/bin/npm; then
  arch=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/')
  tmp=$(mktemp -d)
  base=https://nodejs.org/dist/latest-v24.x
  curl -fsSL $base/SHASUMS256.txt -o "$tmp/sums"
  name=$(grep -o "node-v24[0-9.]*-linux-$arch.tar.xz" "$tmp/sums" | head -1)
  curl -fsSL "$base/$name" -o "$tmp/$name"
  (cd "$tmp" && grep " $name\$" sums | sha256sum -c -)
  tar xJf "$tmp/$name" -C /usr/local --strip-components=1
  rm -rf "$tmp"
fi
id veil >/dev/null 2>&1 || useradd --system --home /opt/veil --shell /usr/sbin/nologin veil
id veil-fees >/dev/null 2>&1 || useradd --system --home /nonexistent --shell /usr/sbin/nologin veil-fees
mkdir -p /opt/veil /etc/veil && chmod 700 /etc/veil
export PATH="/usr/local/bin:$PATH"
/usr/local/bin/node -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major===24&&minor>=9?0:1)' || { echo "Expected Node 24.9+ under /usr/local/bin"; exit 1; }
test -x /usr/local/bin/npm || exit 1
npm ci --ignore-scripts --no-audit --no-fund
npm run build
test -s dist/index.html && test -s dist/rabby.html && test -d dist/assets || exit 1
rsync -a --delay-updates --delete-delay --exclude '.git' --exclude '.env*' --exclude node_modules --exclude '*.sqlite*' --exclude '.veil-pilot' ./ /opt/veil/
(cd /opt/veil && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
chown -R root:root /opt/veil && chmod -R a+rX /opt/veil
(cd /opt/veil && node deploy/keys.mjs)
printf '%s {\n  encode gzip\n  reverse_proxy 127.0.0.1:4173\n}\n' "$host" > /etc/caddy/Caddyfile
install -m 644 deploy/veil.service deploy/veil-topup.service deploy/veil-topup.timer deploy/veil-report.service deploy/veil-report.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable veil caddy veil-topup.timer veil-report.timer
systemctl restart veil caddy veil-topup.timer veil-report.timer
curl -fsS --max-time 5 --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:4173/service/ready >/dev/null
curl -fsS --max-time 5 http://127.0.0.1:4173/ >/dev/null
