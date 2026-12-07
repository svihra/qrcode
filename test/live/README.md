# Live browser tests

These tests run the app in headless Chrome against throwaway Nextcloud containers, one container per Nextcloud version. `npm test` runs only the unit tests under `test/` and does not start these.

## Prerequisites

- Docker, with the daemon running. The scripts call the `docker` command as it is. Set `DOCKER_CONTEXT` if you use a context other than the current one.
- Node.js and npm. Run `npm install` in the repository root once, for `playwright-core` and `jsqr`.
- Google Chrome. Playwright starts the installed Chrome. Set `QRCODE_LIVE_CHROME` to the path of a Chrome or Chromium executable to use another one.
- `jq`, `curl`, `openssl`, `python3` and `shasum` on `PATH`.

The first run pulls the `nextcloud:<major>-apache` images, which takes a few minutes.

## Run

```bash
npm run test:live              # Nextcloud 30, 31, 34 and 35
npm run test:live -- 31 35     # only these versions
```

`test/live/run.sh` does these steps:

```
npm run build, copy the app files into the run directory
  -> lib/start-instance.sh   one container per version on a free 127.0.0.1 port
  -> lib/deploy.sh           copy the build in, compare its sha256, enable the app;
                             then run.sh compares the bundle that the web server serves
  -> seed.sh                 user bob, files, a folder, public links, a share to bob
  -> lib/matrix.sh           full checks on every version
  -> occ config:system:set sharing.unified_api_enable, then the Unified Sharing checks on 35
  -> occ app:disable qrcode, then the app-disabled check on the first version
  -> lib/remove-run.sh       always, also after a failure or Ctrl-C
```

The containers listen on 127.0.0.1 only. Each container and its volume has the label `qrcode-live.run=<run id>`. At the end, `lib/remove-run.sh` removes everything with that label and lists again to prove that nothing is left. The run then deletes its secrets directory. The admin password is in a file in that directory and goes to Docker through an environment variable, never on a command line.

## Settings

| Variable | Default | Effect |
|---|---|---|
| `QRCODE_LIVE_PORT_BASE` | 18930 | First port that the run tries. It takes the next port that nothing answers on. |
| `QRCODE_LIVE_DEADLINE` | 1200 | Seconds for one label. At the deadline the label's process group, Chrome included, is stopped and the label fails. |
| `QRCODE_LIVE_DISABLED_VERSION` | first version | Version for the app-disabled check. |
| `QRCODE_LIVE_CHROME` | installed Chrome | Chrome executable. |
| `NEXTCLOUD_WAIT_SECONDS` | 450 | Seconds that a container may take to finish the Nextcloud install. |

## Modes

Each label is one run of `checks.mjs` against one container.

- `nc<major>` (full): the generator for every content type, the export limits, the save dialog in the generator and in the sidebar, the presets API with its validation matrix, the settings page, the sidebar QR codes for internal and public links, the file switch, the share events, a renamed file, the German catalog, the user bob with a received share, and the presets API without login. It also checks that the app sends no request to the Unified Sharing API while that mode is off.
- `nc35-unified`: Nextcloud 35 with Unified Sharing on. The run makes a public link of `beta.txt` through the Unified Sharing API. That link must appear in the sidebar beside the links made with the old API.
- `nc<major>-disabled`: with the app disabled, the Files sidebar loads without the QR section.

Every mode ends with a check for page errors from the app. Rejections that the core folder picker raises come from Nextcloud core, and the check reports them as INFO.

On Nextcloud 30 and 31, the recipient of a shared file sees the owner's public link. On 34 and 35 the server does not give the recipient the address, and the sidebar must say that only the owner can see it.

### Public link for the Unified Sharing checks

The run makes the public link of `beta.txt` itself, as admin, through the Unified Sharing API. It follows `createUnifiedShare` in Nextcloud 35's own end-to-end helper, [`tests/playwright/support/utils/unifiedSharing.ts`][nc35-helper]. All calls go to `/ocs/v2.php/apps/sharing/api/v1` with form parameters:

```
check the capabilities   sharing.api_versions, the node source type and the view preset are advertised
POST /share                              draft share, gives its id
POST /share/{id}/source                  the node source type with the file id of beta.txt
POST /share/{id}/recipient               the public link recipient type with a new UUID as its value
PUT  /share/{id}/permission/preset       the view preset
PUT  /share/{id}/state                   state=active
GET  /shares                             the link is secret.url of that recipient
```

The server generates the link token. The client picks only the recipient's value, which must be 32 to 255 characters long. A refused step is a FAIL that names the step, the OCS status and the server's message. The next check decodes the sidebar QR code of `beta.txt` and compares it with that link.

[nc35-helper]: https://github.com/nextcloud/server/blob/stable35/tests/playwright/support/utils/unifiedSharing.ts

## Results

Each run writes to `test/live/runs/<run id>/`, which git ignores:

- `run.log`: the whole run.
- `logs-full/`, `logs-unified/`, `logs-disabled/`: one log for each label, with one `PASS`, `FAIL` or `INFO` line for each check.
- `results/results-<label>.json`: the same results as JSON.
- `start-nc<major>.log`, `seed-nc<major>.log`: output of the container start and the seeding.
- `instance-nc<major>.json`: the seeded ids and public links of a container. Keep it out of bug reports.

A label passes when its run exits 0, its log has no line that starts with `FAIL`, and the last line of its log is a summary with no failures, such as `SUMMARY nc31: 78 passed, 0 failed of 79`. The `INFO` lines make up the difference between passed and total. A matrix passes when `lib/matrix.sh` prints `matrix: 0 of <n> labels failed`. The run passes when it prints `== all matrices passed` and the clean-up line ends with `none left`.

## Reading a failure

- `lib/matrix.sh` prints one line per failed label with the reasons, for example `nc34: failed: exit 1; a FAIL line in the log`.
- Search the label's log for `FAIL`. The text after `::` shows what the check saw.
- `run ended early` means an exception stopped the label. Its detail names the step.
- `the deadline of 1200 s ended the run (exit 124)` means the label took too long. Raise `QRCODE_LIVE_DEADLINE`, or look for a check that waits forever.
- `start failed` means a container did not come up. Read `start-nc<major>.log` in the run directory.
- When the clean-up says something is left, run `test/live/lib/remove-run.sh <run id>` again.

## Other scripts

- `capture-unified.sh` and `capture-unified-off.sh` save the Unified Sharing answers of a running container as JSON, with the mode on and off.
- `run-label.sh` is the command that `lib/matrix.sh` runs for each label.
- `lib/deadline-run.py` runs one command under a wall-clock deadline and stops its whole process group.
