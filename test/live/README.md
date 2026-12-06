# Live browser tests

These tests run the app in headless Chrome against throwaway Nextcloud containers, one per Nextcloud version. `npm test` does not run them: it runs only the unit tests under `test/`.

## Prerequisites

- Docker Desktop, running. The scripts use the context in `DOCKER_CONTEXT` (default `desktop-linux`).
- Google Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. Set `QRCODE_LIVE_CHROME` for another path.
- The deck skills ContainerTests and BrowserChecks, deployed in `.claude/skills/`. The tests import their helpers from there and do not copy them. Set `QRCODE_SKILLS_DIR` when the skills are in another directory. When a helper file is missing, the run stops and names the path.
- `npm install` in the repository root, for `playwright-core` and `jsqr`.
- `jq`, `curl`, `openssl`, `python3`, `shasum` and `trash` on `PATH`.
- The app tracker file `~/.config/app-tracker/apps.toml`, which the container start reads to avoid used ports. Set `APP_TRACKER_FILE=none` on a machine without it.

## Run

```bash
npm run test:live              # Nextcloud 30, 31, 34 and 35
npm run test:live -- 31 35     # only these versions
```

`test/live/run.sh` does these steps:

```
npm run build, stage the app files
  -> nextcloud-instance.sh   one container per version, free loopback port, app enabled
  -> seed.sh                 user bob, files, folder, links, share to bob
  -> deploy-build.sh         copy the build, then compare the bundle the web server serves
  -> run-matrix.sh           full checks on every version
  -> occ config:system:set sharing.unified_api_enable, then the Unified Sharing checks on 35
  -> occ app:disable qrcode, then the app-disabled check on the first version
  -> remove-run.sh           always, also after a failure; the run's secrets go to the trash
```

Environment settings:

| Variable | Default | Effect |
|---|---|---|
| `QRCODE_LIVE_PORT_BASE` | 18930 | First port that the start tries |
| `QRCODE_LIVE_DEADLINE` | 1200 | Seconds for one label before the run is stopped |
| `QRCODE_LIVE_DISABLED_VERSION` | first version | Version for the app-disabled check |

## Modes

Each label is one run of `checks.mjs` against one container.

- `nc<major>` (full): the generator for every content type, the export limits, the save dialog in the generator and in the sidebar, the presets API with its validation matrix, the settings page, the sidebar QR codes for internal and public links, the file switch, the share events, a renamed file, the German catalog, the user bob with a received share, and the presets API without login. It also checks that the app sends no request to the Unified Sharing API while that mode is off.
- `nc35-unified`: Nextcloud 35 with Unified Sharing on. The run makes a public link of `beta.txt` through the Unified Sharing API, and that link must appear in the sidebar beside the links made with the old API.
- `nc<major>-disabled`: with the app disabled, the Files sidebar loads without the QR section.

Every mode ends with a check for page errors from the app. It reports the rejections that the core folder picker raises as INFO, because they come from Nextcloud core.

A recipient of a shared file sees the owner's public link on Nextcloud 30 and 31. On 34 and 35 the server does not give the recipient the address, and the sidebar must say that only the owner can see it.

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

The server generates the link token; the client only picks the recipient's value, which must be 32 to 255 characters long. A refused step is a FAIL that names the step, the OCS status and the server's message. The check that follows decodes the sidebar QR code of `beta.txt` and compares it with that link.

[nc35-helper]: https://github.com/nextcloud/server/blob/stable35/tests/playwright/support/utils/unifiedSharing.ts

## Results

Everything goes to `test/live/runs/<run id>/`, which git ignores:

- `run.log`: the whole run.
- `logs-full/`, `logs-unified/`, `logs-disabled/`: one log for each label, with one `PASS`, `FAIL` or `INFO` line for each check.
- `results/results-<label>.json`: the same results as JSON.
- `instance-nc<major>.json`: the seeded ids and public links of a container. Keep it out of reports.

A matrix passes when `run-matrix.sh` prints `run-matrix: 0 of <n> labels failed`. Each label then ends with a line such as `SUMMARY nc31: 78 passed, 0 failed of 79`. The run passes when it prints `== all matrices passed` and the clean-up line of `remove-run.sh` ends with `none left`.

To find a failure, search the label's log for `FAIL`. The text after `::` shows what the check saw.

## Other scripts

- `capture-unified.sh` and `capture-unified-off.sh` save the Unified Sharing answers of a running container as JSON, with the mode on and off.
- `run-label.sh` is the command that `run-matrix.sh` runs for each label.
