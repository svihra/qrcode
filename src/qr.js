// Pure helpers: no DOM, no qrcode import — node-testable.

// Each type declares the fields its form shows; encodePayload turns them into the string to encode.
export const CONTENT_TYPES = [
    { id: 'url', label: 'URL', fields: [{ key: 'url', label: 'URL', type: 'url', placeholder: 'https://example.com' }] },
    { id: 'text', label: 'Text', fields: [{ key: 'text', label: 'Text', type: 'textarea' }] },
    { id: 'email', label: 'Email', fields: [
        { key: 'email', label: 'Address', type: 'email' },
        { key: 'subject', label: 'Subject', type: 'text' },
        { key: 'body', label: 'Body', type: 'textarea' },
    ] },
    { id: 'sms', label: 'SMS', fields: [
        { key: 'phone', label: 'Phone number', type: 'tel' },
        { key: 'message', label: 'Message', type: 'textarea' },
    ] },
    { id: 'geo', label: 'Location', fields: [
        { key: 'lat', label: 'Latitude', type: 'number' },
        { key: 'lng', label: 'Longitude', type: 'number' },
    ] },
    { id: 'wifi', label: 'Wi-Fi', fields: [
        { key: 'ssid', label: 'Network name (SSID)', type: 'text' },
        { key: 'password', label: 'Password', type: 'text' },
        { key: 'encryption', label: 'Security', type: 'select', options: ['WPA', 'WEP', 'nopass'] },
        { key: 'hidden', label: 'Hidden network', type: 'checkbox' },
    ] },
    { id: 'vcard', label: 'Contact', fields: [
        { key: 'firstName', label: 'First name', type: 'text' },
        { key: 'lastName', label: 'Last name', type: 'text' },
        { key: 'org', label: 'Organisation', type: 'text' },
        { key: 'phone', label: 'Phone number', type: 'tel' },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'url', label: 'Website', type: 'url' },
    ] },
]

export const ERROR_LEVELS = ['L', 'M', 'Q', 'H']

// Descriptive error-correction labels shared by the generator and the settings
// page so both show the same wording, not bare L/M/Q/H.
export function errorLevelOptions(translate) {
    const label = typeof translate === 'function' ? translate : (_app, text) => text
    return [
        { value: 'L', label: label('qrcode', 'Low — 7% recovery') },
        { value: 'M', label: label('qrcode', 'Medium — 15% recovery') },
        { value: 'Q', label: label('qrcode', 'Quartile — 25% recovery') },
        { value: 'H', label: label('qrcode', 'High — 30% recovery') },
    ]
}

// Single source of truth for the size options offered in the generator and the
// personal settings. Powers of two; 512 is the default.
export const SIZES = [128, 256, 512, 1024, 2048]
export const DEFAULT_SIZE = 512

export const TRANSPARENT = '#00000000'

// Appearance now holds only transparency and error correction; the starting
// colours come from the default preset. Kept in sync with PresetService PHP.
export const DEFAULT_APPEARANCE = {
    transparent: true,
    errorLevel: 'M',
}

// Seeded preset when the user has none. Mirrors PresetService PHP defaults.
export const DEFAULT_PRESET = {
    name: 'Black',
    foreground: '#000000',
    background: '#ffffff',
}

export const SHARE_TYPE_LINK = 3

// Only an absolute http(s) URL with a host may become a QR code or a link choice.
export function isWebUrl(value) {
    return typeof value === 'string' && /^https?:\/\/[^\s/?#]/i.test(value)
}

function linkShares(shares) {
    return (shares ?? []).filter((share) => Number(share?.share_type) === SHARE_TYPE_LINK)
}

// Public links (share_type 3) from an OCS shares list that carry a usable URL, in order.
export function publicLinks(shares = []) {
    return linkShares(shares).filter((share) => isWebUrl(share.url))
}

// Link shares whose address the server withholds. Nextcloud 35 sends a user
// who did not create the link url null and token "".
export function hiddenPublicLinks(shares = []) {
    return linkShares(shares).filter((share) => !isWebUrl(share.url))
}

// Unified Sharing API (Nextcloud 35, system config sharing.unified_api_enable).
// Class names as in stable35 apps/files_sharing/src/lib/unifiedSharingConstants.ts.
export const SOURCE_TYPE_NODE = 'OCA\\Files\\Sharing\\Source\\NodeShareSourceType'
export const RECIPIENT_TYPE_TOKEN = 'OC\\Core\\Sharing\\Recipient\\TokenShareRecipientType'
export const LABEL_PROPERTY = 'OC\\Core\\Sharing\\Property\\LabelSharePropertyType'

// The same test Nextcloud's own sidebar makes before it lists unified shares:
// the capability advertises the node source type. Absent on NC 30-34 and when
// the mode is off.
export function hasNodeShareSource(capabilities) {
    const sourceTypes = capabilities?.sharing?.source_types
    return Array.isArray(sourceTypes) && sourceTypes.some((type) => type?.class === SOURCE_TYPE_NODE)
}

function shareLabel(share) {
    const property = (share.properties ?? []).find((entry) => entry?.class === LABEL_PROPERTY)
    return typeof property?.value === 'string' ? property.value.trim() : ''
}

// Public links (token recipients of active shares) from a unified shares list,
// as { url, label, token }. The link token is recipient.secret.value, not
// recipient.value. The server sends the absolute link as secret.url; linkFor
// builds it from the token when that is missing.
export function unifiedPublicLinks(shares = [], linkFor = (token) => token) {
    const links = []
    for (const share of shares ?? []) {
        if (share?.state !== 'active') {
            continue
        }
        const label = shareLabel(share)
        for (const recipient of share.recipients ?? []) {
            const token = recipient?.secret?.value
            if (recipient?.class !== RECIPIENT_TYPE_TOKEN || typeof token !== 'string' || token === '') {
                continue
            }
            const serverUrl = recipient.secret.url
            const url = isWebUrl(serverUrl) ? serverUrl : linkFor(token)
            if (isWebUrl(url)) {
                links.push({ url, label, token })
            }
        }
    }
    return links
}

// Old-API links first, in their order, then unified links that are not
// already among them (same token or same URL).
export function mergePublicLinks(legacyLinks = [], unifiedLinks = []) {
    const tokens = new Set(legacyLinks.map((share) => share.token).filter(Boolean))
    const urls = new Set(legacyLinks.map((share) => share.url).filter(Boolean))
    const merged = [...legacyLinks]
    for (const link of unifiedLinks) {
        if (tokens.has(link.token) || urls.has(link.url)) {
            continue
        }
        tokens.add(link.token)
        urls.add(link.url)
        merged.push(link)
    }
    return merged
}

// Wi-Fi / MECARD style escaping: backslash-escape the reserved characters.
function escapeWifi(value) {
    return String(value).replace(/([\\;,:"])/g, '\\$1')
}

// vCard 3.0 text-value escaping: escape backslash, comma, semicolon and
// newlines so a field value can't break the structure or inject properties.
function escapeVcard(value) {
    return String(value).replace(/([\\,;])/g, '\\$1').replace(/\r?\n/g, '\\n')
}

function trimmed(value) {
    return (value ?? '').toString().trim()
}

export function encodePayload(type, fields = {}) {
    switch (type) {
    case 'url':
        return trimmed(fields.url)
    case 'text':
        return fields.text ?? ''
    case 'email': {
        const to = trimmed(fields.email)
        if (!to) {
            return ''
        }
        const query = []
        if (fields.subject) {
            query.push('subject=' + encodeURIComponent(fields.subject))
        }
        if (fields.body) {
            query.push('body=' + encodeURIComponent(fields.body))
        }
        return 'mailto:' + to + (query.length ? '?' + query.join('&') : '')
    }
    case 'sms': {
        const number = trimmed(fields.phone)
        if (!number) {
            return ''
        }
        return 'SMSTO:' + number + (fields.message ? ':' + fields.message : '')
    }
    case 'geo': {
        const lat = trimmed(fields.lat)
        const lng = trimmed(fields.lng)
        if (!lat || !lng) {
            return ''
        }
        return `geo:${lat},${lng}`
    }
    case 'wifi': {
        const ssid = trimmed(fields.ssid)
        if (!ssid) {
            return ''
        }
        const encryption = fields.encryption || 'WPA'
        const hidden = fields.hidden ? 'H:true;' : ''
        return `WIFI:T:${encryption};S:${escapeWifi(ssid)};P:${escapeWifi(fields.password ?? '')};${hidden};`
    }
    case 'vcard': {
        const fullName = [fields.firstName, fields.lastName].filter(Boolean).join(' ')
        if (!fullName && !fields.org) {
            return ''
        }
        const lines = ['BEGIN:VCARD', 'VERSION:3.0']
        lines.push(`N:${escapeVcard(fields.lastName || '')};${escapeVcard(fields.firstName || '')}`)
        lines.push(`FN:${escapeVcard(fullName || fields.org)}`)
        if (fields.org) {
            lines.push('ORG:' + escapeVcard(fields.org))
        }
        if (fields.phone) {
            lines.push('TEL:' + escapeVcard(fields.phone))
        }
        if (fields.email) {
            lines.push('EMAIL:' + escapeVcard(fields.email))
        }
        if (fields.url) {
            lines.push('URL:' + escapeVcard(fields.url))
        }
        lines.push('END:VCARD')
        return lines.join('\n')
    }
    default:
        return ''
    }
}

// Map UI state to the option object the `qrcode` lib expects.
export function qrOptions({
    dark = '#000000',
    light = '#ffffff',
    transparent = true,
    errorLevel = 'M',
    size = 512,
} = {}) {
    return {
        errorCorrectionLevel: ERROR_LEVELS.includes(errorLevel) ? errorLevel : 'M',
        margin: 4,
        width: size,
        color: {
            dark,
            light: transparent ? TRANSPARENT : light,
        },
    }
}
