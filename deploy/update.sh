#!/usr/bin/env bash
# Run as root from a new unpacked copy: updates code and units, keeps keys and orders.
set -euo pipefail
cd "$(dirname "$0")/.."
old=$(sha256sum /opt/veil/package-lock.json | cut -d' ' -f1)
export PATH="/usr/local/bin:$PATH"
/usr/local/bin/node -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major===24&&minor>=9?0:1)' || { echo "Expected Node 24.9+ under /usr/local/bin"; exit 1; }
test -x /usr/local/bin/npm || exit 1
npm ci --ignore-scripts --no-audit --no-fund
npm run build
test -s dist/index.html && test -s dist/rabby.html && test -d dist/assets || exit 1
rsync -a --delay-updates --delete-delay --exclude '.git' --exclude '.env*' --exclude node_modules --exclude '*.sqlite*' --exclude '.veil-pilot' ./ /opt/veil/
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
curl -fsS --max-time 5 --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:4173/service/ready >/dev/null
curl -fsS --max-time 5 http://127.0.0.1:4173/ >/dev/null
