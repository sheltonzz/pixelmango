#!/usr/bin/env bash
# Alibaba Cloud Linux 3 / systemd / Nginx. Run from the deployed release directory.
set -Eeuo pipefail
umask 077
test "$(id -u)" -eq 0 || { echo 'Run with sudo bash'; exit 1; }
RELEASE=$(cd -- "$(dirname -- "$0")/.." && pwd)
CONF=/etc/nginx/conf.d/pixelmango.conf
test -f "$CONF"
test -d /var/www/pixelmango/shared/data
for tool in node nginx journalctl logrotate systemctl; do command -v "$tool" >/dev/null; done
# Refuse an accidental repeated installation; inspect existing config first.
test ! -e /etc/nginx/conf.d/00-pixelmango-security-format.conf
mkdir -p /var/backups
BACKUP=$(mktemp -d /var/backups/pixelmango-security-XXXXXXXX)
cp -a "$CONF" "$BACKUP/pixelmango.conf"
echo "Backup: $BACKUP"
install -d -m 700 /var/log/pixelmango-archive
install -d -m 750 /var/log/pixelmango-nginx
install -d -m 755 /usr/local/lib/pixelmango /etc/systemd/journald.conf.d
install -m 644 "$RELEASE/deploy/security/nginx-format.conf" /etc/nginx/conf.d/00-pixelmango-security-format.conf
# A server-local access_log overrides inherited logs and omits query credentials.
awk '{print; if ($0 ~ /^[[:space:]]*server[[:space:]]*\{/) print "    access_log /var/log/pixelmango-nginx/access.log pixelmango_security;";}' "$BACKUP/pixelmango.conf" > "$CONF"
chmod 644 "$CONF"
if ! nginx -t; then
    cp -a "$BACKUP/pixelmango.conf" "$CONF"
    rm -f /etc/nginx/conf.d/00-pixelmango-security-format.conf
    echo 'Nginx configuration restored; installation stopped.'
    exit 1
fi
install -m 644 "$RELEASE/deploy/security/nginx-logrotate.conf" /etc/logrotate.d/pixelmango-security
logrotate -d /etc/logrotate.d/pixelmango-security
install -m 644 "$RELEASE/deploy/security/journald.conf" /etc/systemd/journald.conf.d/60-pixelmango-retention.conf
install -m 644 "$RELEASE/scripts/archive-security-logs.cjs" /usr/local/lib/pixelmango/archive-security-logs.cjs
install -m 644 "$RELEASE/deploy/security/pixelmango-log-archive.service" /etc/systemd/system/
install -m 644 "$RELEASE/deploy/security/pixelmango-log-archive.timer" /etc/systemd/system/
mkdir -p /var/log/journal
systemd-tmpfiles --create --prefix /var/log/journal
systemctl restart systemd-journald
journalctl --flush
systemctl reload nginx
systemctl daemon-reload
systemctl enable --now pixelmango-log-archive.timer
echo 'Installed. Restart the updated Pixel Mango application, then run the archive service and verification commands in docs/security-logging.md.'
echo 'No application data was removed. External alerting and independent backup still need configuring.'
