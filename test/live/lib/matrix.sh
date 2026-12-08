#!/usr/bin/env bash
# Run one test command per label in parallel, each under a wall-clock deadline.
# Usage: matrix.sh <seconds> <log dir> <command> <label>...
# Runs "<command> <label>" for each label through deadline-run.py and writes <log dir>/<label>.log.
# A label fails when
#   - its run exits non-zero (124: the deadline ended it),
#   - its log holds a NUL byte or a line starting with FAIL,
#   - the last non-empty line of its log is not "SUMMARY <label>: P passed, F failed of T"
#     with F = 0, P >= 1 and P + F <= T (INFO lines make up the rest of T).
# Prints each label's FAIL and SUMMARY lines, then one verdict line per label and
# "matrix: <n> of <m> labels failed". Exits 0 only when no label failed.
# The log dir must not exist yet; its parent must.
set -euo pipefail

usage() {
    echo "usage: matrix.sh <seconds> <log dir> <command> <label>..." >&2
    exit 2
}

[ "$#" -ge 4 ] || usage
deadline_seconds="$1"
log_dir="$2"
test_command="$3"
shift 3
labels=("$@")
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

[[ $deadline_seconds =~ ^[1-9][0-9]*$ ]] || { echo "matrix: seconds must be a whole number above 0" >&2; exit 2; }
seen_labels=" "
for label in "${labels[@]}"; do
    [[ $label =~ ^[a-z0-9][a-z0-9_.-]*$ ]] || { echo "matrix: label must match [a-z0-9][a-z0-9_.-]*: $label" >&2; exit 2; }
    [[ $seen_labels != *" $label "* ]] || { echo "matrix: repeated label: $label" >&2; exit 2; }
    seen_labels+="$label "
done
mkdir -m 700 -- "$log_dir" || { echo "matrix: cannot create $log_dir: it must not exist yet" >&2; exit 2; }

run_pids=()
for label in "${labels[@]}"; do
    python3 "$here/deadline-run.py" "$deadline_seconds" "$test_command" "$label" >|"$log_dir/$label.log" 2>&1 &
    run_pids+=("$!")
done

run_statuses=()
for index in "${!labels[@]}"; do
    run_status=0
    wait "${run_pids[$index]}" || run_status=$?
    run_statuses+=("$run_status")
done

# Prints the failure reasons of one log, joined with "; ", or nothing when it passed.
log_reasons() {
    local log="$1" label="$2" reasons="" last_line passed failed total
    local summary="^SUMMARY ${label//./\\.}: ([0-9]{1,9}) passed, ([0-9]{1,9}) failed of ([0-9]{1,9})\$"
    if [ "$(LC_ALL=C tr -cd '\000' <"$log" | wc -c)" -ne 0 ]; then
        echo "non-text bytes in the log"
        return
    fi
    if LC_ALL=C grep -q '^FAIL' "$log"; then
        reasons+="; a FAIL line in the log"
    fi
    last_line="$(LC_ALL=C grep -v '^[[:space:]]*$' "$log" | tail -n 1 || true)"
    if [[ $last_line =~ $summary ]]; then
        passed=$((10#${BASH_REMATCH[1]}))
        failed=$((10#${BASH_REMATCH[2]}))
        total=$((10#${BASH_REMATCH[3]}))
        [ "$failed" -eq 0 ] || reasons+="; summary reports $failed failures"
        [ "$passed" -ge 1 ] || reasons+="; no check passed"
        [ $((passed + failed)) -le "$total" ] || reasons+="; summary counts more checks than its total"
    elif LC_ALL=C grep -q '^SUMMARY' "$log"; then
        reasons+="; the last line of the log is not its SUMMARY line for $label"
    else
        reasons+="; no SUMMARY line in the log"
    fi
    echo "${reasons#; }"
}

for label in "${labels[@]}"; do
    LC_ALL=C grep -E '^(FAIL|SUMMARY)' "$log_dir/$label.log" | cut -c 1-300 | sed "s/^/$label: /" || true
done

failed_count=0
for index in "${!labels[@]}"; do
    label="${labels[$index]}"
    run_status="${run_statuses[$index]}"
    reasons="$(log_reasons "$log_dir/$label.log" "$label")"
    case "$run_status" in
        0) ;;
        124) reasons="the deadline of $deadline_seconds s ended the run (exit 124)${reasons:+; $reasons}" ;;
        *) reasons="exit $run_status${reasons:+; $reasons}" ;;
    esac
    if [ -n "$reasons" ]; then
        echo "$label: failed: $reasons"
        failed_count=$((failed_count + 1))
    else
        echo "$label: passed"
    fi
done

echo "matrix: $failed_count of ${#labels[@]} labels failed"
[ "$failed_count" -eq 0 ]
