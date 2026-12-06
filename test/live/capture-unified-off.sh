#!/usr/bin/env bash
# Capture what a Nextcloud instance answers with Unified Sharing switched off.
# Usage: capture-unified-off.sh <base url> <password file> <file id> <out dir>
# The admin password reaches curl through a mode-600 config file, never through argv.
set -uo pipefail

[ "$#" -eq 4 ] || { echo "usage: capture-unified-off.sh <base url> <password file> <file id> <out dir>" >&2; exit 2; }
base="$1"
password_file="$2"
file_id="$3"
out="$4"
[[ $base =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]] || { echo "base is not a loopback URL: $base" >&2; exit 1; }
[[ $file_id =~ ^[0-9]+$ ]] || { echo "file id must be a number: $file_id" >&2; exit 1; }

password="$(<"$password_file")" || exit 1
if [[ $password == *[[:cntrl:]]* ]]; then echo 'password has a control character' >&2; exit 1; fi
password=${password//\\/\\\\}
password=${password//\"/\\\"}
curl_config="$(mktemp "${TMPDIR:-/tmp}/capture-unified-off.XXXXXX")" || exit 1
trap 'rm -f "$curl_config"' EXIT
printf 'user = "admin:%s"\n' "$password" >|"$curl_config"
nc_curl() { curl -q -sS --noproxy '*' -K "$curl_config" -H 'OCS-APIRequest: true' -H 'Accept: application/json' "$@"; }

nc_curl "$base/ocs/v2.php/cloud/capabilities?format=json" \
    | jq '.ocs.data.capabilities.sharing // "absent"' >|"$out/capabilities-sharing-off.json"

status=$(nc_curl -G "$base/ocs/v2.php/apps/sharing/api/v1/shares" \
    --data-urlencode 'filterSourceTypeClass=OCA\Files\Sharing\Source\NodeShareSourceType' \
    --data-urlencode "filterSourceTypeValue=$file_id" \
    --data-urlencode 'filterState=active' \
    -o "$out/unified-shares-off.json" -w '%{http_code}')

echo "capabilities.sharing with mode off: $(jq -c 'if type == "object" then keys else . end' "$out/capabilities-sharing-off.json")"
echo "unified list with mode off: HTTP $status, body: $(head -c 300 "$out/unified-shares-off.json")"
