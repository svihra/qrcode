// Extraction registry: Nextcloud's gettext extractor only collects STRING
// LITERALS passed to t('qrcode', '...'). Several user-facing strings are stored
// as data in qr.js (content-type and field labels) and rendered via
// t('qrcode', field.label) — a variable, which the extractor cannot see.
//
// This module lists every such dynamic string as an explicit literal t() call so
// it lands in the .pot template and the catalogs. It is imported for its side of
// registering strings with the extractor; the calls also run harmlessly at
// runtime. qr.js stays pure (no @nextcloud/l10n import) and keeps the English
// labels as the source of truth; the runtime t('qrcode', label) returns the
// translation when present and the English label otherwise.

import { translate as t } from '@nextcloud/l10n'

export function registerDynamicStrings() {
    return [
        // Content-type labels (CONTENT_TYPES[].label)
        t('qrcode', 'URL'),
        t('qrcode', 'Text'),
        t('qrcode', 'Email'),
        t('qrcode', 'SMS'),
        t('qrcode', 'Location'),
        t('qrcode', 'Wi-Fi'),
        t('qrcode', 'Contact'),

        // Field labels (CONTENT_TYPES[].fields[].label)
        t('qrcode', 'Address'),
        t('qrcode', 'Subject'),
        t('qrcode', 'Body'),
        t('qrcode', 'Phone number'),
        t('qrcode', 'Message'),
        t('qrcode', 'Latitude'),
        t('qrcode', 'Longitude'),
        t('qrcode', 'Network name (SSID)'),
        t('qrcode', 'Password'),
        t('qrcode', 'Security'),
        t('qrcode', 'Hidden network'),
        t('qrcode', 'First name'),
        t('qrcode', 'Last name'),
        t('qrcode', 'Organisation'),
        t('qrcode', 'Website'),

        // Error-correction labels (qr.js errorLevelOptions, built via a passed fn)
        t('qrcode', 'Low — 7% recovery'),
        t('qrcode', 'Medium — 15% recovery'),
        t('qrcode', 'Quartile — 25% recovery'),
        t('qrcode', 'High — 30% recovery'),
    ]
}
