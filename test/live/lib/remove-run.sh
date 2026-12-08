#!/usr/bin/env bash
# Remove every container and volume of one test run, then prove that none is left.
# Usage: remove-run.sh <run id>
# Removes the containers labelled qrcode-live.run=<run id> with their anonymous volumes
# (rm -fv), then the volumes with that label, then lists both again.
# Exits 0 only when both listings are empty; otherwise exits 1 and names what is left.
set -euo pipefail

[ "$#" -eq 1 ] || { echo "usage: remove-run.sh <run id>" >&2; exit 2; }
run_id="$1"
[[ $run_id =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || { echo "run id must match [A-Za-z0-9][A-Za-z0-9_.-]*" >&2; exit 2; }
run_filter="label=qrcode-live.run=$run_id"

containers="$(docker ps -aq --filter "$run_filter")"
if [ -n "$containers" ]; then
    # shellcheck disable=SC2086 # one argument per container id
    docker rm -fv $containers >/dev/null || echo "remove-run: docker rm failed; the listing below decides" >&2
fi
volumes="$(docker volume ls -q --filter "$run_filter")"
if [ -n "$volumes" ]; then
    # shellcheck disable=SC2086 # one argument per volume name
    docker volume rm $volumes >/dev/null || echo "remove-run: docker volume rm failed; the listing below decides" >&2
fi

containers_left="$(docker ps -aq --filter "$run_filter")"
volumes_left="$(docker volume ls -q --filter "$run_filter")"
if [ -n "$containers_left" ] || [ -n "$volumes_left" ]; then
    echo "remove-run: run $run_id still has containers [${containers_left//$'\n'/ }] and volumes [${volumes_left//$'\n'/ }]" >&2
    exit 1
fi

count_words() {
    # shellcheck disable=SC2086 # split the listing into words on purpose
    set -- $1
    echo "$#"
}
echo "remove-run: run $run_id, removed $(count_words "$containers") containers and $(count_words "$volumes") volumes, none left"
