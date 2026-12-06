#!/usr/bin/env bash
# Run the live browser checks of the qrcode app against throwaway Nextcloud containers.
# Usage: test/live/run.sh [<major>...]            default: 30 31 34 35
#        npm run test:live -- [<major>...]
# One run id for the whole matrix. Starts one container per version on a checked loopback
# port, seeds it, builds the app and deploys the build, runs the full checks on every
# version, the Unified Sharing checks on 35 and the app-disabled check on one version.
# Always ends with remove-run.sh and moves the run's secrets to the trash.
# Environment:
#   QRCODE_SKILLS_DIR              deck skills directory, default <repo root>/.claude/skills
#   DOCKER_CONTEXT                 default desktop-linux
#   QRCODE_LIVE_PORT_BASE          first port tried, default 18930
#   QRCODE_LIVE_DEADLINE           seconds per label, default 1200
#   QRCODE_LIVE_DISABLED_VERSION   version for the app-disabled check, default the first one
# Logs, results and instance files go to test/live/runs/<run id>/ (gitignored).
set -euo pipefail
umask 077

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$here/../.." && pwd)"
export QRCODE_SKILLS_DIR="${QRCODE_SKILLS_DIR:-$repo_root/.claude/skills}"
container_scripts="$QRCODE_SKILLS_DIR/ContainerTests/scripts"

for needed in "$container_scripts/nextcloud-instance.sh" "$container_scripts/deploy-build.sh" \
    "$container_scripts/run-matrix.sh" "$container_scripts/remove-run.sh" \
    "$container_scripts/nextcloud-page.mjs" "$QRCODE_SKILLS_DIR/BrowserChecks/scripts/playwright-helpers.mjs" \
    "$QRCODE_SKILLS_DIR/BrowserChecks/scripts/deadline-run"; do
    if [ ! -f "$needed" ]; then
        echo "run.sh: deck helper missing: $needed. Set QRCODE_SKILLS_DIR to the deployed deck skills directory (now $QRCODE_SKILLS_DIR)." >&2
        exit 2
    fi
done
for tool in docker jq curl openssl node npm python3 shasum trash; do
    command -v "$tool" >/dev/null || { echo "run.sh: $tool not found on PATH" >&2; exit 2; }
done

if [ "$#" -eq 0 ]; then
    versions=(30 31 34 35)
else
    versions=("$@")
fi
for version in "${versions[@]}"; do
    [[ $version =~ ^[0-9]+$ ]] || { echo "run.sh: a version is a Nextcloud major number: $version" >&2; exit 2; }
done
disabled_version="${QRCODE_LIVE_DISABLED_VERSION:-${versions[0]}}"
if [[ " ${versions[*]} " != *" $disabled_version "* ]]; then
    echo "run.sh: QRCODE_LIVE_DISABLED_VERSION $disabled_version is not in the version list ${versions[*]}" >&2
    exit 2
fi
deadline="${QRCODE_LIVE_DEADLINE:-1200}"
port_base="${QRCODE_LIVE_PORT_BASE:-18930}"
tracker="${APP_TRACKER_FILE:-$HOME/.config/app-tracker/apps.toml}"

export DOCKER_CONTEXT="${DOCKER_CONTEXT:-desktop-linux}"
run_id="ct-$(date -u +%Y%m%d%H%M%S)-$(openssl rand -hex 3)"
mkdir -p "$repo_root/test/live/runs"
run_root="$repo_root/test/live/runs/$run_id"
mkdir -m 700 "$run_root"
secrets="$run_root/secrets"
mkdir -m 700 "$secrets"
export QRCODE_LIVE_RUN_ROOT="$run_root"
exec > >(tee "$run_root/run.log") 2>&1
echo "== run $run_id, versions ${versions[*]}, context $DOCKER_CONTEXT, logs in $run_root"

echo "== build"
(cd "$repo_root" && npm run build)
app_dir="$run_root/app/qrcode"
mkdir -p "$app_dir"
(cd "$repo_root" && cp -R appinfo lib templates img js l10n composer.json CHANGELOG.md "$app_dir/")

install -m 600 /dev/null "$secrets/admin-password"
printf 'Qr-%s-Live' "$(openssl rand -hex 12)" >|"$secrets/admin-password"

cleanup() {
    local status=$?
    echo "== clean up"
    "$container_scripts/remove-run.sh" "$run_id" || {
        echo "remove-run.sh failed; run it again: DOCKER_CONTEXT=$DOCKER_CONTEXT $container_scripts/remove-run.sh $run_id"
        status=1
    }
    trash "$secrets" || { echo "trash failed: move $secrets to the trash by hand"; status=1; }
    echo "== run $run_id exit $status"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

used_ports=()
port_free() {
    local port="$1" used probe=0
    if [ "$tracker" != none ] && [ -r "$tracker" ] && grep -Eq "(^|[^0-9])${port}([^0-9]|$)" "$tracker"; then
        return 1
    fi
    # The +"..." form keeps bash 3.2 (macOS) from calling an empty array unbound under set -u.
    for used in ${used_ports[@]+"${used_ports[@]}"}; do
        [ "$used" != "$port" ] || return 1
    done
    curl -q --noproxy '*' -s -o /dev/null -m 2 "http://127.0.0.1:$port/" || probe=$?
    # curl exit 7: connection refused, nothing listens on the port.
    [ "$probe" -eq 7 ]
}

chosen_port=""
pick_port() {
    local port="$port_base"
    until port_free "$port"; do
        port=$((port + 1))
        [ "$port" -lt $((port_base + 200)) ] || { echo "run.sh: no free port from $port_base on" >&2; exit 1; }
    done
    used_ports+=("$port")
    chosen_port="$port"
}

echo "== start"
start_pids=()
for version in "${versions[@]}"; do
    pick_port
    echo "nc$version: port $chosen_port"
    "$container_scripts/nextcloud-instance.sh" "$run_id" "$version" "$chosen_port" "$secrets/admin-password" \
        "$app_dir" qrcode >|"$run_root/start-nc$version.json" 2>|"$run_root/start-nc$version.log" &
    start_pids+=("$!")
done
start_failed=0
for index in "${!versions[@]}"; do
    version="${versions[$index]}"
    if wait "${start_pids[$index]}"; then
        echo "nc$version: started, $(jq -r '.base + " " + .container' "$run_root/start-nc$version.json")"
    else
        echo "nc$version: start failed, see $run_root/start-nc$version.log"
        tail -n 5 "$run_root/start-nc$version.log"
        start_failed=1
    fi
done
[ "$start_failed" -eq 0 ] || exit 1

container_of() {
    jq -r .id "$run_root/start-nc$1.json"
}

occ_in() {
    local version="$1"
    shift
    docker --context "$DOCKER_CONTEXT" exec -u www-data "$(container_of "$version")" php occ "$@"
}

echo "== seed"
for version in "${versions[@]}"; do
    "$here/seed.sh" "$run_root/start-nc$version.json" "$secrets/admin-password" "$secrets/nc$version" \
        >|"$run_root/instance-nc$version.json" 2>|"$run_root/seed-nc$version.log"
    echo "nc$version: seeded, ids $(jq -c .ids "$run_root/instance-nc$version.json")"
done

echo "== deploy"
container_ids=()
for version in "${versions[@]}"; do
    container_ids+=("$(container_of "$version")")
done
"$container_scripts/deploy-build.sh" --run "$run_id" --owner www-data:www-data "$app_dir" js/qrcode-sharing.mjs "${container_ids[@]}"
built_hash=$(shasum -a 256 <"$app_dir/js/qrcode-sharing.mjs" | cut -d ' ' -f 1)
for version in "${versions[@]}"; do
    bundle_url="$(jq -r .base "$run_root/start-nc$version.json")/custom_apps/qrcode/js/qrcode-sharing.mjs"
    served_hash=$(curl -q -sS -f --noproxy '*' "$bundle_url" | shasum -a 256 | cut -d ' ' -f 1)
    if [ "$served_hash" != "$built_hash" ]; then
        echo "nc$version: $bundle_url serves sha256 $served_hash, the build has $built_hash"
        exit 1
    fi
    echo "nc$version: web server serves the built sharing bundle (sha256 ${built_hash:0:12})"
done

matrix_failures=()
end_browsers() {
    local label pattern
    for label in "$@"; do
        pattern="--playwright-run=$run_root/browser/$label( |$)"
        if pgrep -fl -- "$pattern"; then
            pkill -f -- "$pattern" || true
            echo "$label: ended the browser processes listed above"
        else
            echo "$label: no browser process left"
        fi
    done
}

run_matrix() {
    local name="$1"
    shift
    echo "== checks: $name ($*)"
    "$container_scripts/run-matrix.sh" "$deadline" "$run_root/logs-$name" "$here/run-label.sh" "$@" ||
        matrix_failures+=("$name")
    end_browsers "$@"
}

full_labels=()
for version in "${versions[@]}"; do
    full_labels+=("nc$version")
done
run_matrix full "${full_labels[@]}"

if [[ " ${versions[*]} " == *" 35 "* ]]; then
    # The form of enableUnifiedSharing in Nextcloud 35's tests/playwright/support/utils/unifiedSharing.ts.
    occ_in 35 config:system:set sharing.unified_api_enable --value true --type boolean
    run_matrix unified nc35-unified
else
    echo "== checks: unified not run (35 is not in the version list)"
fi

occ_in "$disabled_version" app:disable qrcode
run_matrix disabled "nc$disabled_version-disabled"

if [ "${#matrix_failures[@]}" -gt 0 ]; then
    echo "== failed matrices: ${matrix_failures[*]}; logs in $run_root/logs-<matrix>/"
    exit 1
fi
echo "== all matrices passed; logs in $run_root"
