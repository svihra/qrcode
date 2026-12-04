# 0001 - Publishing qrcode to the Nextcloud App Store

- Status: accepted
- Date: 2026-06-28

## Problem

The `qrcode` app (PHP backend + Vue 3 frontend built with Vite into `js/`) is ready to
distribute, but the Nextcloud App Store accepts only signed release tarballs from
registered, certificate-holding publishers. We need a repeatable, tag-triggered release
that produces a runtime-only tarball, signs it, and publishes it through the App Store
API, plus a documented one-time certificate bootstrap.

## Decision

### Certificate (one-time, requires the user's GitHub account)

The App Store binds every app id to a developer certificate. The Common Name **must**
equal the app id (`qrcode`). The user runs locally, once:

```sh
openssl req -nodes -newkey rsa:4096 -keyout qrcode.key -out qrcode.csr -subj "/CN=qrcode"
```

- Keep `qrcode.key` private and offline. It is the only secret that proves authorship.
- Open a PR to [`nextcloud/app-certificate-requests`][certrepo] (default branch `master`)
  adding a single file `qrcode/qrcode.csr` containing the CSR text, ideally linking the
  app source. A Nextcloud maintainer reviews it and commits the signed `qrcode/qrcode.crt`
  back into the same directory; retrieve the `.crt` from there.
- Review is human and **has no published SLA**; treat it as the long pole (see Risk).

Work that proceeds without the cert: the entire app, the CI workflow, the tarball
assembly and the App Store account/token. Only the final publish step is gated on the
approved `.crt` and the first manual app registration on apps.nextcloud.com.

### Signing

Two distinct signatures exist; we rely on the one the App Store actually enforces:

- **App Store binding signature (required, used by CI):** a SHA-512 signature of the
  final tarball with the private key. No Nextcloud server needed:

  ```sh
  openssl dgst -sha512 -sign qrcode.key qrcode.tar.gz | openssl base64 -A
  ```

  The base64 string is sent in the API `signature` field; the store verifies it against
  the registered certificate.

- **Server integrity signature (optional, local only):**
  `occ integrity:sign-app --privateKey=qrcode.key --certificate=qrcode.crt --path=<app>`
  writes `appinfo/signature.json` (SHA-512 hashes of every file + the certificate + a
  signature over the hashes). Nextcloud enforces this only for core/shipped apps, not for
  third-party App Store apps, so CI omits it. The user may run it locally before a release
  to keep the admin "code integrity" report clean.

Key protection: the private key lives only as the `APP_PRIVATE_KEY` GitHub Actions secret
(and the user's offline copy). It is written to a `0600` temp file in CI and deleted in the
same step. The App Store API token is the `APP_STORE_TOKEN` secret, generated at
`https://apps.nextcloud.com/account/token` (GitHub-linked accounts must use token auth, not
a password).

### CI release automation

A tag-triggered (`v*`) workflow (`.github/workflows/release.yml`):

1. `npm ci && npm run build`.
2. Verify the tag matches `<version>` in `appinfo/info.xml`.
3. Assemble `build/qrcode/` from runtime files **only**: `appinfo lib templates img js
   l10n composer.json`, plus `CHANGELOG.md`, which the [App Store release parser][parser]
   reads from the app folder root (`qrcode/CHANGELOG.md`) to fill each release's
   changelog. Excludes
   `node_modules`, `src`, `test`, `package*.json`, `vite.config.js`, and `js/*.map`
   source maps. Tarball stays far under the 20 MB limit.
   The workflow stops before signing if the tarball lacks any `l10n/` catalog.
4. Sign the tarball with `openssl dgst` as above.
5. Publish a GitHub release with the tarball attached, giving a stable HTTPS download URL.
6. `POST https://apps.nextcloud.com/api/v1/apps/releases` with
   `{"download": "<release asset URL>", "signature": "<base64>"}` and
   `Authorization: Token <APP_STORE_TOKEN>`.

The `download` URL must be HTTPS (GitHub release assets qualify). First-ever publish for a
new app id is done once manually in the web UI; subsequent tags flow through CI.

### info.xml version policy

`<nextcloud min-version max-version>` takes Nextcloud **major** numbers, both attributes
required. "30 onwards" maps to `min-version="30"` and a `max-version` set to the newest
major actually tested. We ship:

```xml
<nextcloud min-version="30" max-version="32"/>
```

Policy: bump `max-version` by one major only after smoke-testing on that release. A lagging
`max-version` hides the app from newer servers, so keep it current. (Nextcloud docs do not
state whether `max-version` is inclusive; community convention treats it as inclusive, so
`32` covers NC 32.)

## Risk

The single most likely blocker is **certificate-request review latency**: it is a manual
PR merge by Nextcloud maintainers with no published turnaround, and nothing publishes
until the signed `.crt` lands. Mitigation: open the `app-certificate-requests` PR as the
very first action, in parallel with finishing the app and wiring CI, so the human review
clock runs while the rest is built. Secondary risk: the App Store rejects the upload if the
`signature` does not verify against the registered cert (HTTP 400) or the `info.xml`
version is unregistered; mitigated by signing the exact tarball that is uploaded and by the
tag/version consistency check in CI.

[certrepo]: https://github.com/nextcloud/app-certificate-requests
[parser]: https://github.com/nextcloud/appstore/blob/master/nextcloudappstore/api/v1/release/parser.py
