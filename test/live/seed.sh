#!/usr/bin/env bash
# Seed one Nextcloud test instance with the fixtures checks.mjs reads.
# Usage: seed.sh <start json> <password file> <secrets dir>
#   <start json>     the JSON line of nextcloud-instance.sh (base, id, context, version)
#   <password file>  admin password; user bob gets the same one
#   <secrets dir>    mode-700 directory for the curl config files and the link password
# Prints the start JSON plus ids and links as one JSON line. The links are public share
# addresses: keep the output in the run directory, never in a log.
# Follows NextcloudSeeding.md of the deck's ContainerTests skill: the full container ID for
# every docker call, no password in argv, --noproxy for every loopback curl.
set -euo pipefail

[ "$#" -eq 3 ] || { echo "usage: seed.sh <start json> <password file> <secrets dir>" >&2; exit 2; }
start_json="$1"
password_file="$2"
secrets="$3"

base=$(jq -r .base "$start_json")
container_id=$(jq -r .id "$start_json")
export DOCKER_CONTEXT
DOCKER_CONTEXT=$(jq -r '.context // "desktop-linux"' "$start_json")
docker_cmd=(docker --context "$DOCKER_CONTEXT")

if [[ ! $base =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]]; then echo "base is not a loopback URL: $base" >&2; exit 1; fi
found_id=$("${docker_cmd[@]}" inspect --format '{{.Id}}' "$container_id" || true)
[[ -n $container_id && $found_id == "$container_id" ]] || { echo "container id $container_id not found on context $DOCKER_CONTEXT" >&2; exit 1; }
install -d -m 700 "$secrets"

OC_PASS="$(<"$password_file")"
export OC_PASS
if [[ $OC_PASS == *[[:cntrl:]]* ]]; then echo 'password has a control character' >&2; exit 1; fi
curl_pass=${OC_PASS//\\/\\\\}
curl_pass=${curl_pass//\"/\\\"}
for user in admin bob; do
    install -m 600 /dev/null "$secrets/curl-$user.conf"
    printf 'user = "%s:%s"\n' "$user" "$curl_pass" >|"$secrets/curl-$user.conf"
done
as_admin() { curl -q -sS -f --noproxy '*' -K "$secrets/curl-admin.conf" "$@"; }
as_bob() { curl -q -sS -f --noproxy '*' -K "$secrets/curl-bob.conf" "$@"; }

"${docker_cmd[@]}" exec -e OC_PASS -u www-data "$container_id" php occ user:add --password-from-env bob >&2

dav="$base/remote.php/dav/files"
for file in alpha.txt beta.txt gamma.txt shared.txt; do
    printf 'test file %s\n' "$file" | as_admin -T - "$dav/admin/$file" >/dev/null
done
as_admin -X MKCOL "$dav/admin/$(printf 'Ä & Co #1' | jq -sRr @uri)" >/dev/null

shares="$base/ocs/v2.php/apps/files_sharing/api/v1/shares"
share() { as_admin -H 'OCS-APIRequest: true' "$shares?format=json" "$@"; }

alpha_link=$(share --data-urlencode 'path=/alpha.txt' --data-urlencode 'shareType=3' | jq -r '.ocs.data.url')
gamma_one=$(share --data-urlencode 'path=/gamma.txt' --data-urlencode 'shareType=3' | jq -c '.ocs.data')
as_admin -H 'OCS-APIRequest: true' -X PUT "$shares/$(jq -r '.id' <<<"$gamma_one")?format=json" \
    --data-urlencode 'label=Poster' >/dev/null
install -m 600 /dev/null "$secrets/link-password"
printf 'Lp-%s' "$(openssl rand -hex 10)" >|"$secrets/link-password"
gamma_two_url=$(share --data-urlencode 'path=/gamma.txt' --data-urlencode 'shareType=3' \
    --data-urlencode "password@$secrets/link-password" | jq -r '.ocs.data.url')
shared_link=$(share --data-urlencode 'path=/shared.txt' --data-urlencode 'shareType=3' | jq -r '.ocs.data.url')
share --data-urlencode 'path=/shared.txt' --data-urlencode 'shareType=0' --data-urlencode 'shareWith=bob' >/dev/null

file_id() {
    local who="$1" url="$2" id
    id=$("as_$who" -X PROPFIND -H 'Depth: 0' "$url" \
        --data '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>' \
        | grep -o '<oc:fileid>[0-9]*' | grep -o '[0-9]*$' || true)
    [[ $id =~ ^[0-9]+$ ]] || { echo "no single numeric file id for $url" >&2; exit 1; }
    printf '%s' "$id"
}

alpha_id=$(file_id admin "$dav/admin/alpha.txt")
beta_id=$(file_id admin "$dav/admin/beta.txt")
gamma_id=$(file_id admin "$dav/admin/gamma.txt")
documents_id=$(file_id admin "$dav/admin/Documents")
bob_shared_id=$(file_id bob "$dav/bob/shared.txt")

for link in "$alpha_link" "$(jq -r '.url' <<<"$gamma_one")" "$gamma_two_url" "$shared_link"; do
    [[ $link == http*/s/* ]] || { echo "a public link answer carried no /s/ address" >&2; exit 1; }
done

jq -c --arg alpha "$alpha_id" --arg beta "$beta_id" --arg gamma "$gamma_id" \
    --arg documents "$documents_id" --arg bobShared "$bob_shared_id" \
    --arg alphaLink "$alpha_link" --arg gammaOne "$(jq -r '.url' <<<"$gamma_one")" \
    --arg gammaTwo "$gamma_two_url" --arg sharedLink "$shared_link" \
    '. + {ids: {alpha: $alpha, beta: $beta, gamma: $gamma, documents: $documents, bobShared: $bobShared},
          links: {alpha: $alphaLink, gammaOne: $gammaOne, gammaTwo: $gammaTwo, shared: $sharedLink}}' "$start_json"
