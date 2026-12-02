#!/usr/bin/env bash
set -euo pipefail
runtime_file=${1:-"$(dirname "$0")/runtime.env"}
set -a
source "$runtime_file"
set +a
domain=${BEOREOK_DOMAIN:?Set BEOREOK_DOMAIN in runtime.env}
server_ip=${BEOREOK_SERVER_IPV4:?Set BEOREOK_SERVER_IPV4 in runtime.env}
port=${BEOREOK_PORT:-8780}
python3 - "$domain" "$server_ip" "$port" <<'PY'
import ipaddress
import re
import sys
domain, address, port = sys.argv[1:]
labels = domain.split('.')
if len(domain) > 253 or len(labels) < 2 or not all(
    re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?', label)
    for label in labels
):
    raise SystemExit('BEOREOK_DOMAIN에 올바른 도메인을 설정하세요.')
ipaddress.IPv4Address(address)
if not port.isdecimal() or not 1 <= int(port) <= 65535:
    raise SystemExit('BEOREOK_PORT는 1~65535 범위여야 합니다.')
PY
if [[ $EUID -ne 0 ]]; then
    echo '관리자 권한으로 실행하세요: sudo bash install-proxy.sh'
    exit 1
fi
addresses=$(getent ahostsv4 "$domain" | awk '{print $1}' | sort -u)
if [[ $addresses != "$server_ip" ]]; then
    echo "$domain A 레코드를 먼저 $server_ip 주소 하나로 설정하세요."
    exit 1
fi
curl --fail --silent --show-error "http://127.0.0.1:$port/healthz"
config=/etc/nginx/sites-available/beoreok-sajang
if [[ -e $config || -e /etc/nginx/sites-enabled/beoreok-sajang ]]; then
    echo '기존 버럭사장 Nginx 설정이 있습니다. 덮어쓰지 않고 종료합니다.'
    exit 1
fi
rendered=$(mktemp)
trap 'rm -f "$rendered"' EXIT
sed -e "s/__BEOREOK_DOMAIN__/$domain/g" -e "s/__BEOREOK_PORT__/$port/g" \
    "$(dirname "$0")/nginx-http.conf.template" > "$rendered"
install -m 644 "$rendered" "$config"
ln -s "$config" /etc/nginx/sites-enabled/beoreok-sajang
if ! nginx -t; then
    rm /etc/nginx/sites-enabled/beoreok-sajang "$config"
    exit 1
fi
systemctl reload nginx
certbot --nginx -d "$domain" --redirect --agree-tos --register-unsafely-without-email --non-interactive
nginx -t
systemctl is-active certbot.timer
curl --fail --silent --show-error "https://$domain/healthz"
