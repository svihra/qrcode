#!/usr/bin/env python3
"""Run a command under a wall-clock deadline that ends its whole process group.

    deadline-run.py SECONDS COMMAND [ARG...]

The command starts in a new session, so it and every process it spawns (Chrome included)
share one process group. When the command finishes, or when SECONDS of wall-clock time
pass, the group gets SIGTERM and, if anything survives a grace period, SIGKILL. The same
happens when the wrapper itself gets SIGTERM, SIGHUP or SIGINT.

Exit status: the command's own status; 124 when the deadline ended it; 128 plus the
signal number when the wrapper was stopped by a signal; 2 on a usage error.
"""

import os
import signal
import subprocess
import sys
import time

DEADLINE_EXIT_STATUS = 124
USAGE_EXIT_STATUS = 2
GRACE_SECONDS = 3.0
POLL_SECONDS = 0.2
STOP_SIGNALS = (signal.SIGTERM, signal.SIGHUP, signal.SIGINT)


def group_is_alive(group_id):
    # macOS answers EPERM while the group holds only zombies awaiting reaping, so only a
    # successful probe counts as a live member.
    try:
        os.killpg(group_id, 0)
    except OSError:
        return False
    return True


def signal_group(group_id, signal_number):
    try:
        os.killpg(group_id, signal_number)
    except OSError:
        pass


def end_group(child):
    group_id = child.pid
    signal_group(group_id, signal.SIGTERM)
    grace_end = time.time() + GRACE_SECONDS
    try:
        child.wait(timeout=GRACE_SECONDS)
    except subprocess.TimeoutExpired:
        pass
    while time.time() < grace_end and group_is_alive(group_id):
        time.sleep(POLL_SECONDS)
    if group_is_alive(group_id):
        signal_group(group_id, signal.SIGKILL)
        child.wait()


def exit_on_stop_signal(signal_number, _frame):
    raise SystemExit(128 + signal_number)


def set_stop_signal_handler(handler):
    for signal_number in STOP_SIGNALS:
        signal.signal(signal_number, handler)


def run_with_deadline(seconds, command):
    # Wall clock on purpose: on macOS the monotonic clock stops while the machine sleeps,
    # so a monotonic deadline never fires for a browser left running across a sleep.
    deadline = time.time() + seconds
    # The child runs in its own session, so a signal aimed at this wrapper alone would
    # orphan it; turning the signal into SystemExit lets the finally block end the group.
    set_stop_signal_handler(exit_on_stop_signal)
    child = subprocess.Popen(command, start_new_session=True)
    print(f"deadline-run: process group {child.pid}", file=sys.stderr, flush=True)
    try:
        while child.poll() is None:
            if time.time() >= deadline:
                print(f"deadline-run: {seconds:g} s passed, ending process group {child.pid}", file=sys.stderr, flush=True)
                end_group(child)
                return DEADLINE_EXIT_STATUS
            time.sleep(POLL_SECONDS)
        return child.returncode
    finally:
        set_stop_signal_handler(signal.SIG_IGN)
        end_group(child)


def main(arguments):
    if len(arguments) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return USAGE_EXIT_STATUS
    try:
        seconds = float(arguments[0])
    except ValueError:
        print("deadline-run: SECONDS must be a number", file=sys.stderr)
        return USAGE_EXIT_STATUS
    return run_with_deadline(seconds, arguments[1:])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
