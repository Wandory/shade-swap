#!/usr/bin/env bash
# Run as root from a new unpacked copy: updates code and units, keeps keys and orders.
set -euo pipefail
cd "$(dirname "$0")/.."
old=$(sha256sum /opt/veil/package-lock.json | cut -d' ' -f1)
rsync -a --delete --exclude '.git' --exclude '.env*' --exclude node_modules --exclude '*.sqlite*' --exclude '.veil-pilot' ./ /opt/veil/
if [ "$old" != "$(sha256sum package-lock.json | cut -d' ' -f1)" ]; then
  (cd /opt/veil && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
fi
chown -R root:root /opt/veil && chmod -R a+rX /opt/veil
id veil-fees >/dev/null 2>&1 || useradd --system --home /nonexistent --shell /usr/sbin/nologin veil-fees
(cd /opt/veil && node deploy/keys.mjs)
install -m 644 deploy/veil.service deploy/veil-topup.service deploy/veil-topup.timer deploy/veil-report.service deploy/veil-report.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now veil-topup.timer veil-report.timer
systemctl restart veil
