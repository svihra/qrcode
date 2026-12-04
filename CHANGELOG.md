# Changelog

All notable changes to this project are documented here, following [Keep a Changelog](https://keepachangelog.com/).

## [0.7.1] - 2026-12-04

### Added

- Public-link QR codes in the sharing sidebar also find links created with Nextcloud 35's Unified Sharing, when an admin switches it on (`sharing.unified_api_enable`). Without a public link, the sidebar then points to the Share button and "Anyone" instead of the Share link section, which that mode removes.

### Changed

- Nextcloud 35 is now supported (closes #1). The supported range is 30 through 35.

### Fixed

- App Store builds now include the translations. Earlier release tarballs left out the `l10n` catalogs, so the app showed English only. The tarball now also carries this changelog, so the App Store shows each release's notes.
- The sharing-sidebar QR now follows the selected file. After switching to another file, the section showed the previous file's QR or disappeared.
- On Nextcloud 35 the sharing-sidebar QR now follows a file that is renamed or moved while the sidebar is open (tested on 35.0.3). On Nextcloud 30 the Files sidebar itself keeps showing the old name after such a rename, so the QR section keeps the old path: its public-link lookup reports an error and hides the QR instead of showing a wrong link, and reopening the sidebar fixes it.
- The sharing-sidebar QR section now appears on every page load. When the app's script loaded before the sharing tab's script, the section was missing.
- In public-link mode the sidebar no longer shows or exports the previous QR while links load or after a failed lookup.
- The generator no longer downloads or saves the previous QR when the current content cannot be encoded, for example because it is too long. The export buttons stay disabled until the QR matches the current input.
- Save to Files no longer replaces an existing file silently. When a file with that name already exists in the chosen folder, an error names the file exactly as typed (also with `&` or `<`) and asks for another name.
- Closing the folder picker without choosing a folder no longer leaves Save to Files unusable. The save dialog, in the generator and in the sidebar, now stays open under the picker and keeps its filename, format and destination.
- On Nextcloud 35 a file shared with you that has a public link no longer shows an empty QR section. Nextcloud 35 hides the link's address from everyone but its owner, so the sidebar now says that the file has a public link whose address only its owner can see. The sidebar offers only links with an http or https address.
- Saving personal settings through the API with only some fields, for example only the size, no longer replaces your presets with the default Black preset. A field left out of the request keeps its saved value.
- A settings request with a wrongly typed field, for example a text for the presets or the size, now gets HTTP 400 with a message and changes nothing. Before, Nextcloud 30 answered HTTP 500 for wrongly typed presets, and a size sent as text such as "abc" was saved as the smallest size.

## [0.7.0] - 2026-06-30

### Added

- Translations for German, French, Spanish, Slovak, Czech, and Polish. The content-type and field labels stored as data in the generator are now extractable through a dedicated string registry, so the type dropdown and form labels translate too. Transifex scaffolding (`.tx/config`, `.l10nignore`, `qrcode.pot`) is in place for future community translations.

## [0.6.0] - 2026-06-30

### Changed

- Colour presets now carry a foreground and a background colour (was a single colour) and one preset is marked the default. The default preset supplies the starting colours for new QR codes in the generator and the sharing sidebar; transparency and error correction come from the appearance defaults. Presets show their name beside the colour swatch and are clickable in both places.
- Personal settings: each preset row has name, foreground, background and a "Default" radio; the standalone foreground/background appearance inputs are removed (colours come from the default preset). The error-correction control uses the same descriptive labels as the generator.

### Added

- A built-in "Black" preset is seeded for users who have none, and marked default.

### Migration

- Existing `{name, color}` presets are migrated on read to `{name, foreground: color, background: #ffffff}`.

## [0.5.2] - 2026-06-30

### Added

- Appearance defaults in Personal settings: transparent background, foreground colour, background colour, and error-correction level, stored per user (validated server-side). The generator and the sharing-sidebar section start from these defaults; both can still be overridden per QR code.

## [0.5.1] - 2026-06-30

### Fixed

- Save to Files now works when picking a destination folder. The folder picker no longer fights the save dialog: the dialog hides while the picker is open and reappears with the chosen path, so Save actually uploads. Applies to both the generator and the sharing sidebar.
- Sharing-sidebar QR preview no longer overflows the narrow sidebar; the canvas scales to fit on screen while the saved and downloaded file keeps the configured pixel size.

### Changed

- Size options are unified to powers of two (128, 256, 512, 1024, 2048) and identical in the generator and personal settings; the settings control is now a dropdown.

## [0.5.0] - 2026-06-30

### Added

- "Default QR size (px)" personal setting, validated server-side (64–4096, default 512) and honoured by both the generator and the sharing-sidebar section for downloaded and saved QR codes.
- Sharing-sidebar "Save to Files…" now opens a consolidated dialog with filename, format (PNG/SVG) and destination folder fields, matching the generator.

### Changed

- Sharing-sidebar QR preview now sits on a neutral checkered backing so any foreground colour stays visible in light and dark themes. The saved file is unchanged: real colours on a transparent background.
- Personal settings page uses the standard Nextcloud section padding instead of rendering flush to the edge.

## [0.4.0] - 2026-06-30

### Fixed

- Sharing-sidebar QR section now renders on Nextcloud 31, 32, 33, and 34. The sidebar switched from Vue 2 to Vue 3 after NC30 and wraps legacy sections in a component that calls the section callback with no element and mounts its return value. The callback now returns a real component on the Vue 3 sidebar (injecting the QR DOM on mount) while keeping the element-injection path for the NC30 Vue 2 sidebar.

### Changed

- Supported Nextcloud range extended to 34.

## [0.3.4] - 2026-06-30

### Fixed

- vCard fields are now escaped: a name, organisation or other field containing `;`, `,` or a newline could previously corrupt the card or inject extra vCard properties.
- The "Save to Files" path is encoded per segment, so filenames or folders containing `#`, `?`, `&` or `+` save to the correct location instead of a broken WebDAV URL.
- Guarded an async race in the sidebar public-link lookup so a slow request can no longer overwrite a newer selection.

### Changed

- Declared `@nextcloud/auth` as a direct dependency (was only transitive) and dropped the now-unused `@nextcloud/files`. Added an `npm test` script and wired it into the release workflow before the build. Synced the npm package version with the app version.

## [0.3.3] - 2026-06-30

### Changed

- App icon now uses the Material Design `qrcode` glyph (24×24, bolder lines) to match Nextcloud's icon style, replacing the thin hand-drawn 16×16 version.

## [0.3.2] - 2026-06-30

### Fixed

- Personal-settings section icon used the white nav icon, so it themed wrong (black in dark mode). Ships a dark `app-dark.svg` for the settings section, matching every other settings icon.

### Changed

- Removed the redundant "QR Code" heading on the generator page (the nav entry already names it) and renamed the first section to "QR code content".

## [0.3.1] - 2026-06-30

### Fixed

- The sidebar QR now refreshes live when share links change. It subscribes to Nextcloud's `files_sharing:share:created/deleted/updated` events, so unsharing a link clears or updates the QR (and creating one shows it) without reopening the sidebar. The previous per-open cache is gone.

## [0.3.0] - 2026-06-29

### Changed

- The sidebar QR panel no longer creates public links. Creating a share from the QR panel could expose a file publicly without it appearing in the share list. The panel is now read-only: it lists the file's existing public links and lets you choose which one to encode. Create links in the normal Share link section.

### Added

- When a file has more than one public link, a selector lets you choose which link the QR encodes.

## [0.2.2] - 2026-06-29

### Fixed

- Sidebar "Public link" QR now resolves the file's existing public link (queried the parent directory before, so it never found one) and reuses it instead of offering to create a duplicate. The "Create public link" button no longer stacks on repeated clicks, and creating targets the file rather than the root folder.

## [0.2.1] - 2026-06-29

### Removed

- The Files row "Show QR code" action. It duplicated Nextcloud core's built-in share-link QR and is superseded by the richer QR section in the sharing sidebar.

## [0.2.0] - 2026-06-29

### Added

- "QR code" section in the Files sharing sidebar: generates a QR for the file's internal link (or its public link), with colour presets, a foreground colour picker, transparent background, PNG/SVG download, and Save to Files. This extends the sharing sidebar beyond the plain public-link QR that core offers.

## [0.1.5] - 2026-06-29

### Changed

- "Save to Files…" now opens a single dialog with filename, format, and destination folder fields instead of a separate format popup followed by the folder picker. Pick the destination with "Choose…" while the dialog stays open, then save.

## [0.1.4] - 2026-06-29

### Added

- "Save to Files…" button stores the generated QR code (PNG or SVG) into a folder of your choice, picked with the Nextcloud folder picker and uploaded via WebDAV.

### Changed

- Download PNG and Download SVG always sit side by side at equal width instead of wrapping.

## [0.1.3] - 2026-06-29

### Changed

- Download buttons moved into the preview panel, directly under the QR code (stay reachable when the preview jumps to the top on narrow screens).
- Title spans the full width so the controls and the QR preview align at the top when side-by-side.

## [0.1.2] - 2026-06-28

### Fixed

- Generator page rendered unstyled: scoped CSS was bundled into the wrong entry once a second entry was added. Switched to per-entry CSS injection (`relativeCSSInjection`).
- App now fills the content area width so the responsive grid lays out side-by-side instead of cramping into a narrow column.

## [0.1.1] - 2026-06-28

### Changed

- Responsive grid layout: controls beside a sticky, fluid QR output panel; collapses to a single column on narrow screens. Controls grouped into Content / Appearance (collapsed by default) / Output cards. Polished native controls and preset swatches.

## [0.1.0] - 2026-06-28

### Added

- Generator page: URL, text, email, SMS, geo, Wi-Fi, and vCard content types with live preview and PNG/SVG download.
- Colour, transparency (default on), error-correction level, and size controls. Light/dark theming via Nextcloud CSS variables.
- Files-app action "Show QR code" that resolves or creates a file's public share link and renders its QR. Only the URL is encoded; passwords are never included.
- User-defined named colour presets, managed in Personal settings and surfaced as swatches in the generator.
- Verified to install and run on Nextcloud 30, 31, 32, and 33.
