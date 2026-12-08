#!/usr/bin/env bash
# Start one throwaway Nextcloud container on 127.0.0.1, labelled with its run id.
# Usage: start-instance.sh <run id> <major> <port> <password file>
# Refuses a port that already answers on 127.0.0.1. The container and its named volume
# <run id>-nc<major>-html (mounted at /var/www/html) carry the label qrcode-live.run=<run id>,
# so remove-run.sh finds both. A volume of that name that already exists is refused, never reused.
# The admin password reaches docker through the environment (docker run -e NAME), never argv.
# Prints one JSON line {"run","version","base","container","id","volume"} once Nextcloud
# reports installed (wait bound: NEXTCLOUD_WAIT_SECONDS, default 450).
set -euo pipefail

[ "$#" -eq 4 ] || { echo "usage: start-instance.sh <run id> <major> <port> <password file>" >&2; exit 2; }
run_id="$1"
major_version="$2"
port="$3"
password_file="$4"
install_wait_seconds="${NEXTCLOUD_WAIT_SECONDS:-450}"

[[ $run_id =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || { echo "run id must match [A-Za-z0-9][A-Za-z0-9_.-]*" >&2; exit 2; }
[[ $major_version =~ ^[0-9]+$ ]] || { echo "major version must be a number" >&2; exit 2; }
if ! [[ $port =~ ^[1-9][0-9]{0,4}$ ]] || [ "$port" -gt 65535 ]; then
    echo "port must be a number from 1 to 65535" >&2
    exit 2
fi
[[ $install_wait_seconds =~ ^[0-9]+$ ]] || { echo "NEXTCLOUD_WAIT_SECONDS must be a whole number" >&2; exit 2; }
[ -s "$password_file" ] || { echo "password file is missing or empty: $password_file" >&2; exit 2; }

container_name="$run_id-nc$major_version"
volume_name="$container_name-html"
base_url="http://127.0.0.1:$port"
run_label="qrcode-live.run=$run_id"

probe_status=0
curl -q --noproxy '*' -s -o /dev/null -m 2 "$base_url/" || probe_status=$?
# curl exit 7: the connection was refused, so nothing listens on the port.
if [ "$probe_status" -ne 7 ]; then
    echo "port $port already answers on 127.0.0.1 (curl exit $probe_status): pick another port" >&2
    exit 1
fi

# docker volume create returns an existing volume silently, so look first.
if docker volume inspect "$volume_name" >/dev/null 2>&1; then
    echo "$volume_name: volume exists; nothing was created or started" >&2
    exit 1
fi
docker volume create --label "$run_label" "$volume_name" >/dev/null

NEXTCLOUD_ADMIN_PASSWORD="$(<"$password_file")"
export NEXTCLOUD_ADMIN_PASSWORD
container_id="$(docker run -d --name "$container_name" \
    --label "$run_label" \
    -v "$volume_name:/var/www/html" \
    -p "127.0.0.1:$port:80" \
    -e SQLITE_DATABASE=nextcloud \
    -e NEXTCLOUD_ADMIN_USER=admin \
    -e NEXTCLOUD_ADMIN_PASSWORD \
    -e NEXTCLOUD_TRUSTED_DOMAINS="127.0.0.1 localhost" \
    "nextcloud:$major_version-apache")"
unset NEXTCLOUD_ADMIN_PASSWORD

wait_end=$((SECONDS + install_wait_seconds))
until curl -q --noproxy '*' -s -m 5 "$base_url/status.php" | jq -e '.installed == true' >/dev/null 2>&1; do
    if [ "$SECONDS" -ge "$wait_end" ]; then
        echo "$container_name: not installed after $install_wait_seconds s" >&2
        exit 1
    fi
    sleep 5
done

docker exec -u www-data "$container_id" php occ app:disable firstrunwizard >&2

jq -cn --arg run "$run_id" --arg version "$major_version" --arg base "$base_url" --arg container "$container_name" \
    --arg id "$container_id" --arg volume "$volume_name" \
    '{run: $run, version: $version, base: $base, container: $container, id: $id, volume: $volume}'
