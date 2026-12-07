#!/usr/bin/env bash
# Copy an app build into running test containers, prove each holds it, and enable the app.
# Usage: deploy.sh <run id> <app dir> <app id> <check file> <container id>...
# Before the first write, every container must carry the label qrcode-live.run=<run id>,
# and every entry of <app dir> must be readable (docker cp of an unreadable file can hang
# Docker Desktop). For each container: remove /var/www/html/custom_apps/<app id>, copy the
# build there, chown it to www-data, compare the sha256 of <check file> in the container with
# the build's, then occ app:enable. Exits 1 at the first container that fails.
set -euo pipefail

[ "$#" -ge 5 ] || { echo "usage: deploy.sh <run id> <app dir> <app id> <check file> <container id>..." >&2; exit 2; }
run_id="$1"
app_dir="$2"
app_id="$3"
check_file="$4"
shift 4

[[ $app_id =~ ^[a-z0-9_]+$ ]] || { echo "app id must match [a-z0-9_]+" >&2; exit 2; }
[[ $check_file != /* && $check_file != *..* ]] || { echo "check file must be a relative path inside the build" >&2; exit 2; }
[ -f "$app_dir/$check_file" ] || { echo "check file is not in the build: $app_dir/$check_file" >&2; exit 2; }

unreadable="$(find "$app_dir" \( -type f ! -perm -400 -o -type d ! -perm -500 \) -print)"
if [ -n "$unreadable" ]; then
    printf 'deploy: entries without owner read access, nothing was copied:\n%s\n' "$unreadable" >&2
    exit 2
fi

for container_id in "$@"; do
    run_of_container="$(docker inspect --format '{{ index .Config.Labels "qrcode-live.run" }}' "$container_id")"
    if [ "$run_of_container" != "$run_id" ]; then
        echo "deploy: container $container_id has run label '$run_of_container', not $run_id; nothing was copied" >&2
        exit 1
    fi
done

build_hash="$(shasum -a 256 "$app_dir/$check_file" | cut -d ' ' -f 1)"
app_path="/var/www/html/custom_apps/$app_id"
for container_id in "$@"; do
    docker exec "$container_id" rm -rf "$app_path"
    docker cp "$app_dir/." "$container_id:$app_path"
    docker exec "$container_id" chown -R www-data:www-data "$app_path"
    container_hash="$(docker exec "$container_id" sha256sum "$app_path/$check_file" | cut -d ' ' -f 1)"
    if [ "$container_hash" != "$build_hash" ]; then
        echo "deploy: ${container_id:0:12}: $check_file has sha256 $container_hash in the container, the build has $build_hash" >&2
        exit 1
    fi
    docker exec -u www-data "$container_id" php occ app:enable "$app_id" >&2
    echo "deploy: ${container_id:0:12}: $check_file sha256 ${build_hash:0:12} in $app_path, $app_id enabled"
done
