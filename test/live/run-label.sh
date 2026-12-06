#!/usr/bin/env bash
# The command run-matrix.sh runs for one label: nc<major> (full mode), nc<major>-unified
# or nc<major>-disabled. Sets the inputs of checks.mjs from the label and the run root.
# Usage: run-label.sh <label>      (QRCODE_LIVE_RUN_ROOT names the run root that run.sh made)
set -euo pipefail

[ "$#" -eq 1 ] || { echo "usage: run-label.sh <label>" >&2; exit 2; }
label="$1"
run_root="${QRCODE_LIVE_RUN_ROOT:?QRCODE_LIVE_RUN_ROOT must name the run root}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ $label =~ ^(nc[0-9]+)(-(unified|disabled))?$ ]]; then
    instance_label="${BASH_REMATCH[1]}"
    mode="${BASH_REMATCH[3]:-full}"
else
    echo "label must be nc<major>, nc<major>-unified or nc<major>-disabled: $label" >&2
    exit 2
fi

export QRCODE_LIVE_INSTANCE="$run_root/instance-$instance_label.json"
export QRCODE_LIVE_PASSWORD_FILE="$run_root/secrets/admin-password"
export QRCODE_LIVE_RUN_DIR="$run_root"
export QRCODE_LIVE_MODE="$mode"
exec node "$here/checks.mjs" "$label"
