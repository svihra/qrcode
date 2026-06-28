# QR Code

A Nextcloud app to generate QR codes — and, uniquely, a QR code for any file's public share link straight from the Files app.

## Features

- **Generator page** (top bar): encode a URL, plain text, email, SMS, geo location, Wi-Fi credentials, or a contact (vCard). Choose foreground/background colour, transparency (on by default), error-correction level, and size. Live preview, download as PNG or SVG.
- **Share-link QR** (Files app): right-click any file → *Show QR code*. It finds or creates the file's public link and shows a scannable QR, ready to download. Password-protected links encode only the URL — never the password.
- **Named colour presets**: define your own named colours in *Personal settings → QR Code*; they appear as one-click swatches in the generator.
- Everything renders in the browser — no content is sent to any external service.
- Themes with light/dark mode. Works on Nextcloud 30 through 33.

## Build

```sh
npm ci && npm run build      # outputs js/
```

## Develop against a local Nextcloud

```sh
docker run -d --name nc-qrcode -p 8080:80 \
    -e NEXTCLOUD_ADMIN_USER=admin -e NEXTCLOUD_ADMIN_PASSWORD=admin \
    -e NEXTCLOUD_TRUSTED_DOMAINS="localhost 127.0.0.1" -e SQLITE_DATABASE=nextcloud \
    nextcloud:30-apache
until curl -s localhost:8080/status.php | grep -q '"installed":true'; do sleep 5; done
docker exec nc-qrcode mkdir -p /var/www/html/custom_apps/qrcode
for d in appinfo lib templates img js composer.json; do docker cp "$d" nc-qrcode:/var/www/html/custom_apps/qrcode/; done
docker exec nc-qrcode chown -R www-data:www-data /var/www/html/custom_apps/qrcode
docker exec -u www-data nc-qrcode php occ app:enable qrcode && docker exec -u www-data nc-qrcode php occ maintenance:repair
```

A host bind-mount into `custom_apps` breaks first-run install, so install first and `docker cp` the build in. After changing the event listener registration, run `occ maintenance:repair` (PHP opcode cache).

## Test

```sh
node test/qr.test.mjs      # payload encoders + qr options
node test/share.test.mjs   # public-link picker
```

## License

AGPL-3.0-or-later.
