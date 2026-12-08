#!/usr/bin/env bash
# Capture Unified Sharing API responses from a Nextcloud test instance as fixtures.
# Usage: capture-unified.sh <base url> <password file> <file id> <out dir>
# The out dir must not exist yet. The admin password reaches curl through a mode-600
# config file, never through argv.
set -euo pipefail

[ "$#" -eq 4 ] || { echo "usage: capture-unified.sh <base url> <password file> <file id> <out dir>" >&2; exit 2; }
base="$1"
password_file="$2"
file_id="$3"
out="$4"
[[ $base =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]] || { echo "base is not a loopback URL: $base" >&2; exit 1; }
[[ $file_id =~ ^[0-9]+$ ]] || { echo "file id must be a number: $file_id" >&2; exit 1; }
mkdir -m 700 "$out"

password="$(<"$password_file")"
if [[ $password == *[[:cntrl:]]* ]]; then echo 'password has a control character' >&2; exit 1; fi
password=${password//\\/\\\\}
password=${password//\"/\\\"}
curl_config="$(mktemp "${TMPDIR:-/tmp}/capture-unified.XXXXXX")"
trap 'rm -f "$curl_config"' EXIT
printf 'user = "admin:%s"\n' "$password" >|"$curl_config"
nc_curl() { curl -q -sS -f --noproxy '*' -K "$curl_config" -H 'OCS-APIRequest: true' -H 'Accept: application/json' "$@"; }

nc_curl -G "$base/ocs/v2.php/apps/sharing/api/v1/shares" \
    --data-urlencode 'filterSourceTypeClass=OCA\Files\Sharing\Source\NodeShareSourceType' \
    --data-urlencode "filterSourceTypeValue=$file_id" \
    --data-urlencode 'filterState=active' \
    --data-urlencode 'limit=100' \
    -o "$out/unified-shares.json"

nc_curl "$base/ocs/v2.php/cloud/capabilities?format=json" \
    | jq '.ocs.data.capabilities.sharing' >|"$out/capabilities-sharing.json"

nc_curl -G "$base/ocs/v2.php/apps/files_sharing/api/v1/shares" \
    --data-urlencode 'path=/beta.txt' --data-urlencode 'reshares=true' --data-urlencode 'format=json' \
    -o "$out/legacy-shares-beta.json"

jq -c '.ocs.data | length' "$out/unified-shares.json"
jq -c '.ocs.data | length' "$out/legacy-shares-beta.json"
jq -c 'keys' "$out/capabilities-sharing.json"
