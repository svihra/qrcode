// Save a generated QR image into the user's Files via WebDAV.
// Folder picking and toasts use Nextcloud's runtime globals (OC.dialogs,
// OCP.Toast) rather than @nextcloud/dialogs, which peers on a Vue version
// incompatible with this app's Vue 3 frontend.

import axios from '@nextcloud/axios'
import { getCurrentUser } from '@nextcloud/auth'
import { generateRemoteUrl } from '@nextcloud/router'
import { translate as t } from '@nextcloud/l10n'

const APP_ID = 'qrcode'
const DIRECTORY_MIME = 'httpd/unix-directory'

// Join a picked directory and a filename into a single rooted path.
// The picker returns '/' for the Files root and '/Sub/Dir' for nested folders.
function remotePath(directory, filename) {
    const base = directory === '/' ? '' : directory.replace(/\/+$/, '')
    return `${base}/${filename}`
}

// z-index for a save dialog while the folder picker is in front of it: one
// below the picker's modal mask (NcModal .modal-mask, z-index 9998 in
// @nextcloud/vue 8 and 9, NC 30 to 35). The mask then covers the dialog
// without hiding it, so the dialog is back as soon as the picker closes.
export const BELOW_PICKER_Z_INDEX = 9997

// Open the Nextcloud folder picker; resolves with the chosen directory path.
// OC.dialogs.filepicker calls back only on Choose, so closing the picker
// without a choice leaves the promise pending: never hide or lock a dialog
// until it settles.
export function pickDirectory() {
    return new Promise((resolve) => {
        OC.dialogs.filepicker(
            t(APP_ID, 'Choose a folder to save the QR code'),
            (chosenPath) => resolve(chosenPath ?? null),
            false,
            DIRECTORY_MIME,
            true,
            OC.dialogs.FILEPICKER_TYPE_CHOOSE,
        )
    })
}

// Strip path separators and surrounding whitespace from a user-typed name.
// Returns '' when nothing usable remains so the caller can reject it.
export function sanitizeFilename(name) {
    return (name ?? '').toString().replace(/[/\\]/g, '').trim()
}

const FORMATS = {
    png: { extension: 'png', mimeType: 'image/png' },
    svg: { extension: 'svg', mimeType: 'image/svg+xml' },
}

// PUT a QR blob into the user's Files under <directory>/<name>.<ext>.
// Throws on HTTP error so the caller can surface a toast. The session
// requesttoken rides along on @nextcloud/axios. If-None-Match: * makes the
// server refuse (412) instead of silently replacing an existing file.
export async function uploadToFiles({ name, directory, format, blob }) {
    const { extension, mimeType } = FORMATS[format]
    const filename = `${name}.${extension}`
    const { uid } = getCurrentUser()
    // Encode each path segment so names with #, ?, & or + don't break the DAV URL.
    const encodedPath = remotePath(directory, filename).split('/').map(encodeURIComponent).join('/')
    const url = generateRemoteUrl(`dav/files/${uid}`) + encodedPath
    try {
        await axios.put(url, blob, { headers: { 'Content-Type': mimeType, 'If-None-Match': '*' } })
    } catch (e) {
        if (e?.response?.status === 412) {
            // Plain text, like any Error message: the caller's t() escapes it
            // once and the toast decodes it once. Escaping or sanitising here
            // too would show "R&D.png" as "R&amp;D.png".
            throw new Error(t(APP_ID, 'A file named {filename} already exists in this folder. Choose another name.',
                { filename }, { escape: false, sanitize: false }))
        }
        throw e
    }
    return filename
}

// OCP.Toast is the toast API available on every supported version (NC30-35).
// The legacy OC.Notification.showTemporary was removed after NC31, so it must
// not be used. Guarded so a missing API can never break the save flow.
// The message is HTML as t() returns it (placeholders escaped): the toast
// strips tags and decodes entities, so escaped user text shows literally.
function toast(level, message) {
    window.OCP?.Toast?.[level]?.(message)
}

export function notifySuccess(message) {
    toast('success', message)
}

export function notifyError(message) {
    toast('error', message)
}
