// Pure helpers: no DOM, no qrcode import — node-testable.

export const CONTENT_TYPES = [
    { id: 'url', label: 'URL' },
    { id: 'text', label: 'Text' },
]

export const ERROR_LEVELS = ['L', 'M', 'Q', 'H']

export const TRANSPARENT = '#00000000'

// Build the string to encode from the chosen type and its fields.
export function encodePayload(type, fields = {}) {
    const content = fields.content ?? ''
    if (type === 'url') {
        return content.trim()
    }
    return content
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
